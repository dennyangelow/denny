// ФАЙЛ: app/api/leads/route.ts — v28
//
// ПОПРАВКИ v28 (спрямо v27):
//   ✅ Повторно изтегляне (или втори наръчник) вече получава писмо с линка. Преди: ако човекът
//      вече е минал през welcome серията, не получаваше нищо.
//   ✅ Същият наръчник не се праща повторно в рамките на 10 минути.
//   ✅ last_email_sent_at се записва само при реално изпратено писмо.
//
// ПОПРАВКИ v27 (спрямо v26):
//   ✅ GET приема ?lean=1 — връща само id, email, created_at, subscribed (≈5× по-малък отговор).
//      Ползва го таблото за графиката "Нови абонати"; пълният списък (с тагове, utm, телефон…)
//      се тегли само когато отвориш таб Email.
//
// ПОПРАВКИ v26 (спрямо v25):
//   ✅ GET приема ?count_only=1 — връща само броя ({ leads: [], total }) с една лека HEAD-заявка,
//      без да тегли редовете. Таблото (hooks/useAdminData.ts v21) ползва това, за да покаже броя
//      веднага; пълният списък идва после на заден план. POST е непроменен.
//
// ПОПРАВКИ v25 (спрямо v24):
//   ✅ utm_source/utm_medium/utm_campaign вече НЕ се изтриват при повторно изпращане. Преди: lead,
//      дошъл от блога с utm_campaign=blog-<статия>, изтеглил после втори наръчник от друга форма
//      (без utm) → upsert записваше null и атрибуцията изчезваше. Сега utm се презаписва само когато
//      новата заявка носи стойност. (source и naruchnik_slug си остават „последно изтегляне“ — както досега.)
//
// ПОПРАВКИ v24 (спрямо v23):
//   ✅ Отписан човек (subscribed=false) вече НЕ се връща автоматично в абонатите
//      при ново изтегляне на наръчник — запазва се отписването, нови имейли
//      (welcome/automation) не му се пращат, но получава PDF линка на екрана.
//   ✅ email трябва да е string (преди обект/число в JSON чупеше .includes → 500).
//   ✅ naruchnik_slug се валидира (a-z, 0-9, тире); utm_* и source се режат.
//   ✅ 500 отговорът не връща вътрешното съобщение на грешката.
//
// ПОПРАВКИ v23 (спрямо v22):
//   ✅ Когато заявката носи naruchnik_slug, отговорът вече включва
//      { naruchnik: { pdf_url, title } } директно — преди клиентът (вижa
//      BlogHandbookEmbed.tsx/HandbooksPanel.tsx) правеше ВТОРИ round-trip
//      (GET /api/naruchnici?slug=X) само за да вземе pdf_url СЛЕД като
//      POST-ът вече е минал успешно. Едно мрежово заключено "чакане"
//      по-малко точно в момента, в който потребителят гледа spinner-а
//      преди изтеглянето — забележимо при бавна мобилна връзка.
//      Старите извиквачи (които продължават да правят отделен GET) не
//      се чупят — полето е чисто добавка, не премахва нищо съществуващо.

import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { rateLimit, getIP } from '@/lib/rate-limit'
import { welcomeEmail, buildCustomEmail } from '@/lib/email-templates'
import { sendEmail } from '@/lib/mailer'
import { serverValidate } from '@/lib/validation'
import { hasValidMx } from '@/lib/mx-check'
import { enrollAndRunFirstStep } from '@/lib/automations'
import { isAdminRequest } from '@/lib/admin-guard'

// ✅ v28 — директно писмо с наръчника (темплейт naruchnik_welcome от библиотеката, ако го има)
async function sendGuideEmail(leadId: string, email: string, name: string | undefined, slug: string) {
  const sequence = `naruchnik:${slug}`
  const { data: recent } = await supabaseAdmin
    .from('email_logs').select('id')
    .eq('lead_id', leadId).eq('sequence_name', sequence)
    .gt('sent_at', new Date(Date.now() - 10 * 60000).toISOString())
    .limit(1)
  if (recent && recent.length > 0) return

  const { data: tpl } = await supabaseAdmin
    .from('email_templates').select('subject, body_html')
    .eq('template_key', 'naruchnik_welcome').maybeSingle()

  const { subject, html } = tpl?.subject && tpl?.body_html
    ? await buildCustomEmail({ subjectTemplate: tpl.subject, bodyHtmlTemplate: tpl.body_html, email, name, slug })
    : await welcomeEmail({ email, name, slug })

  const result = await sendEmail({ to: email, subject, html, unsubscribeEmail: email })
  const sentAt = new Date().toISOString()
  await supabaseAdmin.from('email_logs').insert({
    lead_id: leadId, sequence_name: sequence, step_number: 1, sent_at: sentAt,
    ses_message_id: result.messageId || null,
  })
  await supabaseAdmin.from('leads').update({ last_email_sent_at: sentAt }).eq('id', leadId)
}

export async function POST(req: NextRequest) {
  const ip = getIP(req)
  const rl = rateLimit(`leads:${ip}`, { limit: 5, window: 600 })
  if (!rl.success) {
    return NextResponse.json(
      { error: `Твърде много заявки. Изчакай ${rl.resetIn} секунди.` },
      { status: 429, headers: { 'Retry-After': String(rl.resetIn) } }
    )
  }

  try {
    const body = await req.json()
    const { email, name, phone, source, utm_source, utm_campaign, utm_medium, naruchnik_slug } = body

    if (typeof email !== 'string' || !email.includes('@') || email.length > 255) {
      return NextResponse.json({ error: 'Невалиден имейл', field: 'email' }, { status: 400 })
    }

    const emailDomain = email.split('@')[1] || ''
    if (/[а-яА-ЯёЁ]/.test(emailDomain)) {
      return NextResponse.json({ error: 'Невалиден имейл адрес', field: 'email' }, { status: 400 })
    }
    if (!/^[a-zA-Z0-9][a-zA-Z0-9\-_.]*\.[a-zA-Z]{2,}$/.test(emailDomain)) {
      return NextResponse.json({ error: 'Невалиден имейл адрес', field: 'email' }, { status: 400 })
    }

    if (phone && /[а-яёА-ЯЁa-zA-Z]/.test(phone)) {
      return NextResponse.json({ error: 'Телефонът трябва да съдържа само цифри', field: 'phone' }, { status: 400 })
    }

    const validation = serverValidate({ email, name, phone })
    if (!validation.ok) {
      return NextResponse.json({ error: validation.error, field: validation.field }, { status: 400 })
    }

    // ✅ домейнът минава regex-а по-горе, но реално съществува ли?
    // (напр. "aasdasd.bg" — синтактично идеален, никога регистриран домейн)
    if (!(await hasValidMx(email))) {
      return NextResponse.json(
        { error: 'Имейл домейнът не изглежда да съществува. Провери за грешка в него.', field: 'email' },
        { status: 400 },
      )
    }

    const slug       = typeof naruchnik_slug === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(naruchnik_slug)
      ? naruchnik_slug
      : 'super-domati'
    const clip       = (v: unknown, max: number) =>
      typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null
    const now        = new Date().toISOString()
    const cleanEmail = email.toLowerCase().trim()
    const cleanName  = name?.trim()  || null
    const cleanPhone = phone?.trim() || null

    // ── Глобален toggle за изпращане (settings таблица) ───────────────────────
    let emailSendingEnabled = true
    try {
      const { data: row } = await supabaseAdmin
        .from('settings').select('value')
        .eq('key', 'resend_enabled')
        .single()
      if (row) emailSendingEnabled = row.value !== 'false'
    } catch { /* default: enabled */ }

    const { data: existingLead } = await supabaseAdmin
      .from('leads')
      .select('id, name, phone, subscribed')
      .eq('email', cleanEmail)
      .maybeSingle()

    // v24: ако човекът се е отписал, пазим решението му
    const wasUnsubscribed = existingLead?.subscribed === false

    const upsertName  = cleanName  || existingLead?.name  || null
    const upsertPhone = cleanPhone || existingLead?.phone || null

    const leadRow: Record<string, unknown> = {
      email:              cleanEmail,
      name:               upsertName,
      phone:              upsertPhone,
      source:             clip(source, 60) || 'naruchnik',
      naruchnik_slug:     slug,
      ...(clip(utm_source, 100)   ? { utm_source:   clip(utm_source, 100) }   : {}),
      ...(clip(utm_medium, 100)   ? { utm_medium:   clip(utm_medium, 100) }   : {}),
      ...(clip(utm_campaign, 100) ? { utm_campaign: clip(utm_campaign, 100) } : {}),
      downloaded_at:      now,
      subscribed:         !wasUnsubscribed,
      updated_at:         now,
    }
    // GDPR: записваме кога и откъде е дадено съгласието (формите показват уведомление)
    const consentRow = body.consent === true ? { consent_at: now, consent_source: clip(source, 60) || 'naruchnik' } : {}

    const doUpsert = (row: Record<string, unknown>) =>
      supabaseAdmin.from('leads').upsert(row, { onConflict: 'email', ignoreDuplicates: false }).select().single()

    let { data: lead, error } = await doUpsert({ ...leadRow, ...consentRow })
    // Ако миграцията още не е пусната (липсват колоните) — пробваме без тях
    if (error && error.code === '42703' && Object.keys(consentRow).length) {
      ;({ data: lead, error } = await doUpsert(leadRow))
    }

    if (error && error.code !== '23505') throw error

    if (lead) {
      await supabaseAdmin
        .rpc('add_naruchnik', { p_email: cleanEmail, p_slug: slug })
        .throwOnError()
    }

    if (emailSendingEnabled && lead && !wasUnsubscribed) {
      // ✅ Ако нова серия има писмо без забавяне, тя праща наръчника; следващите стъпки
      //    поема hourly tick-ът. Иначе (вече записан, няма серия, отложена стъпка) —
      //    пращаме писмото с линка директно.
      let coveredByWorkflow = false
      try {
        coveredByWorkflow = (await enrollAndRunFirstStep('naruchnik_download', lead.id, { naruchnik_slug: slug })).immediate
      } catch (err) {
        console.error('[automations] enrollAndRunFirstStep failed:', err)
      }

      if (!coveredByWorkflow) {
        try {
          await sendGuideEmail(lead.id, cleanEmail, upsertName ?? undefined, slug)
        } catch (err) {
          console.error('[leads] guide email failed:', err)
        }
      }
    }

    // ✅ НОВО v23 — директно в отговора на POST-а, за да спестим на
    //    клиента втория GET round-trip. select('*') (не изрично изброени
    //    колони) — виж bp-handbook-embed резолвъра в app/blog/[slug]/
    //    page.tsx за защо: грешно предположено име на колона иначе гърми
    //    тихо. maybeSingle() вместо single() — ако slug-ът не съществува
    //    (edge case), просто връща null, не чупи целия POST отговор.
    let naruchnik: { pdf_url: string; title: string } | null = null
    if (slug) {
      try {
        const { data: narData } = await supabaseAdmin
          .from('naruchnici')
          .select('pdf_url, title')
          .eq('slug', slug)
          .eq('active', true)
          .maybeSingle()
        if (narData?.pdf_url) naruchnik = { pdf_url: narData.pdf_url, title: narData.title }
      } catch (err) {
        console.error('[leads] naruchnik lookup failed:', err)
      }
    }

    return NextResponse.json({ success: true, naruchnik })
  } catch (error: any) {
    console.error('[leads] Fatal:', error)
    return NextResponse.json({ error: 'Грешка при запис. Моля опитай отново.' }, { status: 500 })
  }
}

export async function GET(req: NextRequest) {
  // ✅ v25: списъкът с имейли/телефони е само за админ (преди разчиташе единствено на middleware)
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Неоторизиран достъп' }, { status: 401 })
  }
  const { searchParams } = new URL(req.url)
  const page       = Math.max(1, parseInt(searchParams.get('page')  || '1'))
  const limit      = Math.min(1000, parseInt(searchParams.get('limit') || '500'))
  const subscribed = searchParams.get('subscribed')

  // ✅ v26: само броят (без редове)
  if (searchParams.get('count_only') === '1') {
    let cq = supabaseAdmin.from('leads').select('id', { count: 'exact', head: true })
    if (subscribed !== null) cq = cq.eq('subscribed', subscribed === 'true')
    const { count, error: cErr } = await cq
    if (cErr) return NextResponse.json({ error: cErr.message }, { status: 500 })
    return NextResponse.json({ leads: [], total: count ?? 0 })
  }

  const lean = searchParams.get('lean') === '1'
  let query = supabaseAdmin
    .from('leads').select(lean ? 'id, email, created_at, subscribed' : '*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range((page - 1) * limit, page * limit - 1)

  if (subscribed !== null) query = query.eq('subscribed', subscribed === 'true')

  const { data, error, count } = await query
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ leads: data, total: count })
}
