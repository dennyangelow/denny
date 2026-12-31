// app/api/email-health/route.ts — v1
// Обобщава email_events (пълни се от /api/webhooks/brevo) за последните N дни.
// Само за админ (middleware.ts защитава всеки /api/*, който не е изрично публичен).

import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

interface Ev { message_id: string; email: string; event: string; category: string; subject: string; link: string; reason: string; happened_at: string }
interface Msg { email: string; category: string; subject: string; ev: Set<string> }
interface Counts { sent: number; delivered: number; opened: number; clicked: number; bounced: number; soft: number; blocked: number; spam: number; unsubscribed: number }

const empty = (): Counts => ({ sent: 0, delivered: 0, opened: 0, clicked: 0, bounced: 0, soft: 0, blocked: 0, spam: 0, unsubscribed: 0 })

function add(c: Counts, m: Msg) {
  const has = (...names: string[]) => names.some(n => m.ev.has(n))
  c.sent++
  if (has('delivered', 'opened', 'unique_opened', 'click')) c.delivered++
  if (has('opened', 'unique_opened', 'click')) c.opened++
  if (has('click')) c.clicked++
  if (has('hard_bounce', 'invalid_email')) c.bounced++
  if (has('soft_bounce')) c.soft++
  if (has('blocked')) c.blocked++
  if (has('spam')) c.spam++
  if (has('unsubscribed')) c.unsubscribed++
}

export async function GET(req: NextRequest) {
  const days  = Math.min(90, Math.max(1, parseInt(req.nextUrl.searchParams.get('days') || '30', 10) || 30))
  const since = new Date(Date.now() - days * 86_400_000).toISOString()

  const rows: Ev[] = []
  for (let from = 0; from < 50_000; from += 1000) {
    const { data, error } = await supabaseAdmin.from('email_events')
      .select('message_id, email, event, category, subject, link, reason, happened_at')
      .gte('happened_at', since).order('happened_at', { ascending: false }).range(from, from + 999)
    if (error) {
      const missing = error.code === '42P01' || error.code === 'PGRST205'
      return NextResponse.json({ error: missing ? 'Таблицата email_events още не е създадена — пусни supabase-email-events.sql' : error.message }, { status: 500 })
    }
    rows.push(...((data || []) as Ev[]))
    if (!data || data.length < 1000) break
  }

  const messages = new Map<string, Msg>()
  for (const r of rows) {
    const key = `${r.message_id}|${r.email}`
    const m = messages.get(key) || { email: r.email, category: '', subject: '', ev: new Set<string>() }
    m.ev.add(r.event)
    if (r.category) m.category = r.category
    if (r.subject)  m.subject  = r.subject
    messages.set(key, m)
  }

  const total = empty()
  const byCategory = new Map<string, Counts>()
  const byDomain   = new Map<string, Counts>()
  const group = (map: Map<string, Counts>, key: string, m: Msg) => {
    const c = map.get(key) || empty()
    add(c, m); map.set(key, c)
  }
  for (const m of Array.from(messages.values())) {
    if (m.category === 'admin' || m.category === 'test') continue   // писмата до теб не са статистика
    add(total, m)
    group(byCategory, m.category || 'other', m)
    group(byDomain, m.email.split('@')[1] || '?', m)
  }

  const links = new Map<string, number>()
  for (const r of rows) {
    if (r.event !== 'click' || !r.link || /unsubscribe/i.test(r.link)) continue
    const url = r.link.split('?')[0]
    links.set(url, (links.get(url) || 0) + 1)
  }

  const PROBLEMS = ['hard_bounce', 'invalid_email', 'soft_bounce', 'blocked', 'spam', 'error', 'unsubscribed']
  const problems = rows.filter(r => PROBLEMS.includes(r.event)).slice(0, 40)
    .map(r => ({ email: r.email, event: r.event, reason: r.reason, at: r.happened_at }))

  const list = (map: Map<string, Counts>) =>
    Array.from(map.entries()).map(([key, c]) => ({ key, ...c })).sort((a, b) => b.sent - a.sent)

  return NextResponse.json({
    days, total,
    byCategory: list(byCategory),
    byDomain:   list(byDomain).slice(0, 8),
    topLinks:   Array.from(links.entries()).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([url, clicks]) => ({ url, clicks })),
    problems,
  })
}
