// app/api/offers/route.ts — v1
// Заявки от рекламната страница /oferta (Atlas Terra: 300 л платени → +120 л подарък).
//   POST (публичен) — стъпка 1: име + телефон (записва веднага, дори клиентът да не продължи);
//                     стъпка 2: допълва подробности (декари, култури, продукти...) със същия id + token.
//   GET  (САМО админ) — списък за таб „📞 Оферти“ (админ → Email).
// ✅ Веднага след стъпка 1 получаваш имейл (и по желание Discord) със „звънни сега“ — скоростта на
//    обаждане е най-важното за затваряне.
// Изисква таблицата offer_requests (sql/03_offer_requests.sql).
// ⚠️ POST трябва да е в списъка с публични API адреси в middleware.ts (иначе се връща 401).
//
// По желание env:  OFFERS_NOTIFY_EMAIL (по подразбиране support@dennyangelow.com),  DISCORD_OFFERS_WEBHOOK_URL.

import { NextRequest, NextResponse } from 'next/server'
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto'
import { supabaseAdmin } from '@/lib/supabase'
import { rateLimit, getIP } from '@/lib/rate-limit'
import { sendEmail } from '@/lib/mailer'
import { isAdminRequest } from '@/lib/admin-guard'
import { withHistory } from '@/lib/offer-history'
import { offerStats } from '@/lib/offer-stats'
import { addToCallQueue } from '@/lib/offer-queue'

const BOT_UA    = /bot|crawler|spider|headless|lighthouse|pagespeed|python-requests|axios|node-fetch|go-http|curl\//i
const LOCAL_IPS = new Set(['::1', '127.0.0.1', '::ffff:127.0.0.1'])
const UUID_RE   = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ID_RE     = /^[A-Za-z0-9_-]{6,64}$/
const STATUSES  = ['new', 'calling', 'no_answer', 'offer_sent', 'won', 'lost'] as const

const clip = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null
const strList = (v: unknown, maxItems = 12, maxLen = 40): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map(x => x.trim().slice(0, maxLen)).filter(Boolean).slice(0, maxItems) : []
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const sha = (s: string) => createHash('sha256').update(s).digest('hex')

function normPhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  if (/[A-Za-zА-Яа-я]/.test(raw)) return null
  let s = raw.replace(/[^\d+]/g, '')
  if (s.startsWith('00359')) s = '+' + s.slice(2)
  else if (s.startsWith('359')) s = '+' + s
  else if (s.startsWith('0')) s = '+359' + s.slice(1)
  const d = s.replace(/\D/g, '')
  if (d.length < 9 || d.length > 13) return null
  return s.startsWith('+') ? s : '+' + d
}

function hashIp(ip: string): string | null {
  if (!ip || ip === 'unknown') return null
  const salt = process.env.ANALYTICS_SALT || process.env.ADMIN_SECRET || 'dev-analytics-salt'
  return createHmac('sha256', salt).update(ip).digest('hex').slice(0, 32)
}

async function notify(subject: string, rows: [string, string][], phone: string, name: string) {
  const to = process.env.OFFERS_NOTIFY_EMAIL || 'support@dennyangelow.com'
  const tel = phone.replace(/\s/g, '')
  const wa  = `https://wa.me/${tel.replace('+', '')}`
  const table = rows.filter(r => r[1]).map(([k, v]) =>
    `<tr><td style="padding:6px 12px 6px 0;color:#6b7280;vertical-align:top">${esc(k)}</td><td style="padding:6px 0"><b>${esc(v)}</b></td></tr>`).join('')
  const html = `
    <div style="font-family:sans-serif;max-width:560px;color:#111">
      <h2 style="margin:0 0 10px">${esc(subject)}</h2>
      <table style="border-collapse:collapse;font-size:15px">${table}</table>
      <p style="margin:18px 0">
        <a href="tel:${esc(tel)}" style="background:#1b4332;color:#fff;padding:12px 18px;border-radius:9px;text-decoration:none;font-weight:700">📞 Звънни: ${esc(phone)}</a>
        &nbsp; <a href="${esc(wa)}" style="color:#15803d;font-weight:700">WhatsApp</a>
      </p>
      <p style="color:#6b7280;font-size:13px">Управление: админ → Email → 📞 Оферти</p>
    </div>`
  try { await sendEmail({ to, subject: `${subject} — ${name}`, html }) } catch (e) { console.error('[offers] email notify:', e) }
  const hook = process.env.DISCORD_OFFERS_WEBHOOK_URL
  if (hook) {
    try {
      await fetch(hook, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: `**${subject}**\n${rows.filter(r => r[1]).map(([k, v]) => `${k}: ${v}`).join('\n')}\n📞 ${phone}` }),
      })
    } catch (e) { console.error('[offers] discord notify:', e) }
  }
}

export const dynamic = 'force-dynamic'   // без кеш: админът винаги вижда последното
export const fetchCache = 'force-no-store'   // Next кешира заявките към Supabase — без това се виждат стари данни

export async function POST(req: NextRequest) {
  try {
    const ip = getIP(req)
    const rl = rateLimit(`offers:${ip}`, { limit: 8, window: 600 })
    if (!rl.success) return NextResponse.json({ error: 'Твърде много опити. Опитай след малко.' }, { status: 429 })

    const ua = req.headers.get('user-agent') || ''
    if (!ua || BOT_UA.test(ua)) return NextResponse.json({ error: 'Невалидна заявка' }, { status: 400 })

    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Невалидна заявка' }, { status: 400 })

    const excluded = (process.env.ANALYTICS_EXCLUDE_IPS || '').split(',').map(x => x.trim()).filter(Boolean)
    const isInternal =
      process.env.NODE_ENV !== 'production' ||
      LOCAL_IPS.has(ip) || excluded.includes(ip) || /^(localhost|127\.)/.test(req.headers.get('host') || '') ||
      body.internal === true

    const step = Number(body.step)

    // ───────── СТЪПКА 1 — име + телефон ─────────
    if (step === 1) {
      const name  = clip(body.name, 100)
      const phone = normPhone(body.phone)
      if (!name || name.length < 2) return NextResponse.json({ error: 'Въведи име', field: 'name' }, { status: 400 })
      if (!phone)                    return NextResponse.json({ error: 'Невалиден телефон', field: 'phone' }, { status: 400 })

      const token = randomBytes(24).toString('hex')
      const attr  = (body.attr && typeof body.attr === 'object') ? body.attr as Record<string, unknown> : {}
      const vid   = typeof body.visitor_id === 'string' && ID_RE.test(body.visitor_id) ? body.visitor_id : null

      // същият телефон в последните 30 мин → не правим дубликат
      const since = new Date(Date.now() - 30 * 60000).toISOString()
      const { data: dup } = await supabaseAdmin
        .from('offer_requests').select('id').eq('phone', phone).eq('is_internal', isInternal)
        .gte('created_at', since).order('created_at', { ascending: false }).limit(1).maybeSingle()
      if (dup?.id) {
        await supabaseAdmin.from('offer_requests').update({ token_hash: sha(token), updated_at: new Date().toISOString() }).eq('id', dup.id)
        return NextResponse.json({ ok: true, id: dup.id, token, duplicate: true })
      }

      const { data, error } = await supabaseAdmin.from('offer_requests').insert({
        name, phone, stage: 1, status: 'new',
        source: clip(body.source, 40) || 'oferta', landing: clip(body.landing, 120),
        referrer: clip(attr.referrer, 300),
        utm_source: clip(attr.utm_source, 100), utm_medium: clip(attr.utm_medium, 100), utm_campaign: clip(attr.utm_campaign, 100),
        utm_content: clip(attr.utm_content, 100), utm_term: clip(attr.utm_term, 100),
        fbclid: clip(attr.fbclid, 150), gclid: clip(attr.gclid, 150), ttclid: clip(attr.ttclid, 150),
        visitor_id: vid, ip_hash: hashIp(ip), user_agent: ua.slice(0, 300),
        is_internal: isInternal, consent_at: new Date().toISOString(), token_hash: sha(token),
      }).select('id').single()
      if (error || !data) {
        console.error('[offers POST step1]', error?.message)
        return NextResponse.json({ error: 'Грешка при запис' }, { status: 500 })
      }

      if (!isInternal) {
        await addToCallQueue(phone, name)
        await notify('🔔 Нова заявка за оферта Atlas Terra', [
          ['Име', name], ['Телефон', phone],
          ['Източник', [attr.utm_source, attr.utm_campaign].filter(Boolean).join(' / ') || clip(body.source, 40) || ''],
        ], phone, name)
      }
      return NextResponse.json({ ok: true, id: data.id, token })
    }

    // ───────── СТЪПКА 2 — подробности ─────────
    if (step === 2) {
      const id = typeof body.id === 'string' && UUID_RE.test(body.id) ? body.id : null
      const token = typeof body.token === 'string' ? body.token : ''
      if (!id || !token) return NextResponse.json({ error: 'Невалидна заявка' }, { status: 400 })

      const { data: row } = await supabaseAdmin
        .from('offer_requests').select('id, name, phone, token_hash, created_at, is_internal').eq('id', id).maybeSingle()
      if (!row || !row.token_hash) return NextResponse.json({ error: 'Не е намерена' }, { status: 404 })
      const a = Buffer.from(sha(token)), b = Buffer.from(row.token_hash)
      if (a.length !== b.length || !timingSafeEqual(a, b)) return NextResponse.json({ error: 'Невалидна заявка' }, { status: 403 })
      if (Date.now() - new Date(row.created_at).getTime() > 6 * 3600 * 1000) return NextResponse.json({ error: 'Изтекла сесия' }, { status: 410 })

      const area = Number(body.area_dka)
      const email = clip(body.email, 200)
      const upd: Record<string, unknown> = {
        stage: 2, updated_at: new Date().toISOString(),
        area_dka: Number.isFinite(area) && area > 0 && area <= 500000 ? area : null,
        crops: strList(body.crops), products: strList(body.products),
        volume: clip(body.volume, 30), best_time: clip(body.best_time, 40),
        group_order: body.group_order === true, note: clip(body.note, 300),
        email: email && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email.toLowerCase() : null,
        calc: body.calc && typeof body.calc === 'object' ? body.calc : null,
      }
      const { error } = await supabaseAdmin.from('offer_requests').update(upd).eq('id', id)
      if (error) { console.error('[offers POST step2]', error.message); return NextResponse.json({ error: 'Грешка при запис' }, { status: 500 }) }

      // имейл с изрично съгласие → в контактите (без да връщаме отписани и без да презаписваме)
      if (!row.is_internal && upd.email && body.consent === true) {
        const now = new Date().toISOString()
        const { error: leadErr } = await supabaseAdmin.from('leads').upsert(
          { email: upd.email, name: row.name, phone: row.phone, source: 'oferta', subscribed: true, consent_at: now, consent_source: 'oferta' },
          { onConflict: 'email', ignoreDuplicates: true })
        if (leadErr) console.error('[offers] lead:', leadErr.message)
        else await supabaseAdmin.from('leads').update({ consent_at: now, consent_source: 'oferta' }).eq('email', upd.email as string).eq('subscribed', true)
      }

      const hasDetails = upd.area_dka || (upd.crops as string[]).length || (upd.products as string[]).length || upd.volume || upd.note
      if (!row.is_internal && hasDetails) {
        await notify('📝 Допълнени данни към заявка', [
          ['Име', row.name], ['Декари', upd.area_dka ? String(upd.area_dka) : ''],
          ['Култури', (upd.crops as string[]).join(', ')], ['Продукти', (upd.products as string[]).join(', ')],
          ['Литри', String(upd.volume || '')], ['Удобен час', String(upd.best_time || '')],
          ['Обща поръчка', upd.group_order ? 'ДА (с колеги/съседи)' : ''], ['Имейл', String(upd.email || '')], ['Бележка', String(upd.note || '')],
        ], row.phone, row.name)
      }
      return NextResponse.json({ ok: true })
    }

    return NextResponse.json({ error: 'Невалидна стъпка' }, { status: 400 })
  } catch (err) {
    console.error('[offers POST]', err)
    return NextResponse.json({ error: 'Грешка при запис' }, { status: 500 })
  }
}

// ───────── GET — списък за админ ─────────
export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ error: 'Неоторизиран достъп' }, { status: 401 })
  const sp = new URL(req.url).searchParams
  if (sp.get('stats') === '1') {
    try {
      return NextResponse.json({ stats: await offerStats() }, { headers: { 'Cache-Control': 'no-store' } })
    } catch (e) {
      console.error('[offers stats]', e)
      return NextResponse.json({ error: 'Статистиката не може да се изчисли' }, { status: 500 })
    }
  }
  if (sp.get('count_new') === '1') {
    const { count, error: cErr } = await supabaseAdmin.from('offer_requests')
      .select('id', { count: 'exact', head: true }).eq('status', 'new').eq('is_internal', false)
    if (cErr) return NextResponse.json({ error: cErr.message }, { status: 500 })
    return NextResponse.json({ count: count || 0 }, { headers: { 'Cache-Control': 'no-store' } })
  }
  const status = sp.get('status')
  const includeInternal = sp.get('includeInternal') === '1'
  const limit = Math.min(Math.max(parseInt(sp.get('limit') || '300', 10) || 300, 1), 500)

  let q = supabaseAdmin.from('offer_requests').select('*').order('created_at', { ascending: false }).limit(limit)
  if (!includeInternal) q = q.eq('is_internal', false)
  if (status && (STATUSES as readonly string[]).includes(status)) q = q.eq('status', status)
  const { data, error } = await q
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  let cq = supabaseAdmin.from('offer_requests').select('status, order_value')
  if (!includeInternal) cq = cq.eq('is_internal', false)
  const { data: all } = await cq
  const counts: Record<string, number> = { all: 0 }
  let wonValue = 0
  for (const r of all || []) {
    counts.all++; counts[r.status] = (counts[r.status] || 0) + 1
    if (r.status === 'won' && r.order_value) wonValue += Number(r.order_value)
  }
  return NextResponse.json({ offers: await withHistory(data || []), counts, wonValue }, { headers: { 'Cache-Control': 'no-store' } })
}
