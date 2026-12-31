// app/api/leads/broadcast/route.ts — v7
// ✅ v7: праща САМО на абонирани със записано съгласие (consent_at), независимо какво
//    подаде клиентът. List-Unsubscribe хедър. Пълните кампании идват на по-късен етап.
//
//
// ПОПРАВКИ v6: изисква админ и тук (defense-in-depth) — иначе ендпойнтът, който праща имейл до ВСИЧКИ
//   абонати, разчита само на middleware. Други промени няма.
//
// ПОПРАВКИ v5 — изпращане на ПОРЦИИ (работи за хиляди абонати):
//   Заявката обработва най-много CHUNK абоната (от `offset`) и връща
//   nextOffset. Админ панелът (LeadsTab v-chunked) вика маршрута в цикъл,
//   докато nextOffset стане null. Така нито една заявка не доближава лимита
//   от 300 сек. на Vercel, независимо колко са абонатите.
//   Cooldown слотът се резервира САМО при offset=0 (първата порция).
//
//
// ПОПРАВКИ v4 (спрямо v3):
//   ✅ HTML инжекция: {{name}} (и самото име от формата) се escape-ват —
//      преди име като <a href=...> влизаше суров HTML в писмото.
//   ✅ Входът се валидира ПРЕДИ да се резервира cooldown слотът — грешна
//      заявка (празна тема) вече не блокира 10 минути.
//   ✅ maxDuration = 300 за Vercel (цикълът праща по 1 писмо последователно).
//      ⚠️ При >~1500 абонати това пак е тясно — тогава изпращането трябва
//      да се премести във фонова опашка (cron/automations).
//   ✅ Грешките към клиента не носят вътрешни съобщения; errors се режат до 20.
// Изпращането минава през lib/mailer.ts (Amazon SES).
//
// ПОПРАВКИ v3 (спрямо v2) — реален bug, намерен при прегледа:
//   ⚠️ COOLDOWN-ът (`let lastBroadcast` — обикновена module-level променлива)
//      НЕ работи надеждно в serverless среда (Vercel):
//      1. ПРАЗНИНА (TOCTOU race): две почти едновременни POST заявки минават
//         ПРЕДИ нито една да е обновила lastBroadcast → и двете тръгват да
//         пращат broadcast едновременно → всеки абонат получава писмото
//         ДВА ПЪТИ. Автоматизациите (lib/automations.ts) имат точно за това
//         claim()-based lease защита — тук я нямаше изобщо.
//      2. ПАМЕТТА НЕ Е СПОДЕЛЕНА между инстанции/cold starts: Vercel може да
//         стартира нов process за всяка заявка (или след известно бездействие) —
//         lastBroadcast тогава пак е 0, все едно cooldown-ът изобщо не
//         съществува. Т.е. 10-минутният cooldown реално защитаваше само "една
//         и съща топла инстанция, бързо последователни заявки" — тънка защита.
//   ✅ ФИКС: cooldown-ът вече се пази в `settings` таблицата (key
//      'last_broadcast_at'), споделена между всички инстанции. "Claim"-ваме
//      слота с UPDATE, условен на старата стойност (compare-and-swap, same
//      трик както at-most-once semantics другаде в проекта) — ако заявка Б
//      дойде секунда след заявка А, UPDATE-ът на Б вижда вече новия timestamp
//      на А и НЕ минава условието → Б получава ясна грешка "вече тече
//      broadcast / изчакай", вместо тихо да изпрати дубликат.
//
// ПОПРАВКИ v2 (запазени):
//   ✅ Unsubscribe линкът в footer-а носи подписан &token= (lib/
//      unsubscribe-token.ts) — /api/leads/unsubscribe/route.ts v2 изисква
//      валиден token, иначе всеки линк с чужд email щеше да отписва
//      произволен контакт без проверка.

import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { sendEmail } from '@/lib/mailer'
import { buildUnsubscribeUrl } from '@/lib/unsubscribe-token'
import { isAdminRequest } from '@/lib/admin-guard'

export const maxDuration = 300

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const CHUNK = 250 // абоната на заявка (~250 × 0.2 сек ≈ 1 мин)
const COOLDOWN_MS = 10 * 60 * 1000
const SETTINGS_KEY = 'last_broadcast_at'

// Последните 7 дни по email_events. Липсваща таблица / грешка → не блокира.
async function deliverabilityRisk(): Promise<string | null> {
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString()
  const count = async (event: string) => {
    const { count, error } = await supabaseAdmin.from('email_events')
      .select('id', { count: 'exact', head: true }).eq('event', event).gte('happened_at', since)
    return error ? 0 : count ?? 0
  }
  const [sent, bounced, spam] = await Promise.all([count('request'), count('hard_bounce'), count('spam')])
  if (sent < 100) return null
  if (bounced >= 5 && bounced / sent > 0.05) return `Спряно за защита: ${bounced} несъществуващи адреса от ${sent} писма за 7 дни. Виж „Email статистики“.`
  if (spam >= 2 && spam / sent > 0.003) return `Спряно за защита: ${spam} оплаквания за спам от ${sent} писма за 7 дни. Виж „Email статистики“.`
  return null
}

/**
 * Опитва се да "резервира" broadcast слота в `settings` таблицата.
 * Връща { ok:true } ако заявката е първата за последните COOLDOWN_MS,
 * или { ok:false, resetIn } ако друга заявка вече го държи.
 *
 * Не е 100% атомарно без истинска DB транзакция/row-lock, но затваря
 * почти целия race-прозорец от стария in-memory вариант: условният UPDATE
 * (.eq/.lt на старата стойност) гарантира, че само ЕДНА от две едновременни
 * заявки вижда засегнат ред → печели claim-а.
 */
async function claimBroadcastSlot(): Promise<{ ok: true } | { ok: false; resetIn: number }> {
  const nowIso = new Date().toISOString()
  const cutoffIso = new Date(Date.now() - COOLDOWN_MS).toISOString()

  const { data: existing } = await supabaseAdmin
    .from('settings')
    .select('value')
    .eq('key', SETTINGS_KEY)
    .maybeSingle()

  if (!existing) {
    // Първи broadcast изобщо — insert-ваме реда.
    const { error } = await supabaseAdmin
      .from('settings')
      .insert({ key: SETTINGS_KEY, value: nowIso })
    if (error) {
      // Race: друга заявка е insert-нала междувременно (unique violation) → третираме като "зает слот"
      return { ok: false, resetIn: Math.ceil(COOLDOWN_MS / 1000) }
    }
    return { ok: true }
  }

  const lastAt = existing.value
  if (lastAt && lastAt > cutoffIso) {
    const remainingMs = COOLDOWN_MS - (Date.now() - new Date(lastAt).getTime())
    return { ok: false, resetIn: Math.max(1, Math.ceil(remainingMs / 1000)) }
  }

  // Условен UPDATE: само ако стойността в базата е все още старата, която
  // прочетохме (= никой друг не е claim-нал слота междувременно).
  const { data: claimed, error } = await supabaseAdmin
    .from('settings')
    .update({ value: nowIso })
    .eq('key', SETTINGS_KEY)
    .eq('value', lastAt)
    .select('key')

  if (error || !claimed || claimed.length === 0) {
    // Друга заявка е спечелила състезанието междувременно.
    return { ok: false, resetIn: Math.ceil(COOLDOWN_MS / 1000) }
  }

  return { ok: true }
}

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Неоторизиран достъп' }, { status: 401 })
  }
  let payload: any
  try { payload = await req.json() } catch { payload = null }
  const { subject, body, tags } = payload || {}
  const offset = Number.isInteger(payload?.offset) && payload.offset > 0 ? payload.offset : 0
  if (typeof subject !== 'string' || typeof body !== 'string' || !subject.trim() || !body.trim()) {
    return NextResponse.json({ error: 'Темата и съдържанието са задължителни' }, { status: 400 })
  }
  if (subject.length > 200 || body.length > 50000) {
    return NextResponse.json({ error: 'Темата или съдържанието са твърде дълги' }, { status: 400 })
  }

  // Предпазител: при много bounce/спам спираме, преди доставчикът да спре акаунта
  const risk = await deliverabilityRisk()
  if (risk) return NextResponse.json({ error: risk }, { status: 429 })

  const claim = offset === 0 ? await claimBroadcastSlot() : ({ ok: true } as const)
  if (!claim.ok) {
    return NextResponse.json(
      { error: `Изчакай още ${claim.resetIn} секунди преди следващото изпращане` },
      { status: 429 }
    )
  }

  try {
    let query = supabaseAdmin.from('leads').select('email, name', { count: 'exact' })
    query = query.eq('subscribed', true).not('consent_at', 'is', null)
    if (Array.isArray(tags) && tags.length > 0) query = query.overlaps('tags', tags)

    const { data: leads, count, error } = await query.order('email', { ascending: true }).range(offset, offset + CHUNK - 1)
    if (error) throw error
    const total = count ?? offset + (leads?.length ?? 0)
    if (offset === 0 && (!leads || leads.length === 0)) {
      return NextResponse.json({ error: 'Няма подходящи абонати' }, { status: 400 })
    }

    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://dennyangelow.com'
    let sent      = 0
    const errors: string[] = []

    // По-малки батчове и по-дълга пауза заради SES rate limit (1/сек в sandbox,
    // по-висок след production access, но пак остава смислено да не бием на месо)
    const BATCH = 5
    const list = leads || []
    for (let i = 0; i < list.length; i += BATCH) {
      const batch = list.slice(i, i + BATCH)
      for (const lead of batch) {
        try {
          const safeName = escapeHtml(String(lead.name || 'приятелю'))
          const personalBody = body.replace(/\{\{name\}\}/g, () => safeName)
          const unsubUrl = await buildUnsubscribeUrl(siteUrl, lead.email)
          await sendEmail({
            tag:     'campaign',
            ref:     `campaign:${subject}`,
            to:      lead.email,
            subject,
            unsubscribeEmail: lead.email,
            html: `
              <div style="font-family:sans-serif;max-width:600px;margin:0 auto;color:#1a1a1a">
                ${personalBody.replace(/\n/g, '<br>')}
                <hr style="border:none;border-top:1px solid #eee;margin:32px 0">
                <p style="font-size:12px;color:#9ca3af">
                  Ако не желаеш да получаваш повече имейли:
                  <a href="${unsubUrl}" style="color:#9ca3af">отпиши се тук</a>.
                </p>
              </div>
            `,
          })
          sent++
        } catch (e: any) {
          errors.push(`${lead.email}: ${e.message}`)
        }
        await new Promise(r => setTimeout(r, 150))
      }
    }

    const nextOffset = offset + (leads?.length ?? 0) < total && (leads?.length ?? 0) > 0 ? offset + leads!.length : null
    return NextResponse.json({
      success: true,
      sent,
      total,
      nextOffset,
      errors: errors.length > 0 ? errors.slice(0, 20) : undefined,
    })
  } catch (err: any) {
    console.error('Broadcast error:', err)
    return NextResponse.json({ error: 'Грешка при изпращането' }, { status: 500 })
  }
}
