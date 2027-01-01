// lib/email-revenue.ts — v1
// Пари от писмата.
//   Директна:  поръчката е направена в посещението, дошло от линк в писмо (utm_source=email).
//   Повлияна:  клик в писмо и поръчка до 5 дни след него (по имейл или телефон).
//              Всеки нов клик започва 5-те дни отначало.
// Всяка поръчка се брои веднъж, към последното кликнато писмо. Отказаните не влизат.

import { supabaseAdmin } from '@/lib/supabase'
import { mobilePhone } from '@/lib/phone'
import { MARKETING_CATEGORIES } from '@/lib/email-links'

export const WINDOW_DAYS = 5
const BOT_MS = 10_000   // клик до секунди след доставянето е защитен филтър, не човек
const DAY = 86_400_000

export interface EmailOrder {
  order_number: string; at: string; name: string; total: number; status: string
  type: 'direct' | 'influenced'; message: { ref: string | null; category: string }
}

const mail = (v: unknown) => String(v || '').toLowerCase().trim()

export async function emailOrders(since: string): Promise<EmailOrder[]> {
  const { data: orders, error } = await supabaseAdmin.from('orders')
    .select('order_number, created_at, total, status, customer_name, customer_email, customer_phone, utm_source, utm_campaign')
    .gte('created_at', since).order('created_at', { ascending: false }).limit(1000)
  if (error) throw new Error(error.message)
  if (!orders?.length) return []

  const from = new Date(new Date(since).getTime() - WINDOW_DAYS * DAY).toISOString()
  // select('*'): работи и преди колоната last_clicked_at да е добавена в базата
  const { data: clicked, error: clickError } = await supabaseAdmin.from('email_messages')
    .select('*').not('clicked_at', 'is', null)
    .gte('created_at', new Date(new Date(from).getTime() - 90 * DAY).toISOString())
    .order('created_at', { ascending: false }).limit(5000)
  if (clickError) throw new Error(clickError.message)
  // всяко писмо дава до два момента: първия и последния клик
  const clicks = ((clicked || []) as any[])
    .filter(m => MARKETING_CATEGORIES.includes(m.category))
    .flatMap(m => [m.clicked_at, m.last_clicked_at]
      .filter(t => t && !(m.delivered_at && Math.abs(Date.parse(t) - Date.parse(m.delivered_at)) < BOT_MS))
      .map(t => ({ ...m, time: Date.parse(t) })))
    .sort((x, y) => y.time - x.time)

  // телефонът на кликналите, за поръчки без имейл
  const phoneOf = new Map<string, string>()
  const emails = Array.from(new Set(clicks.map(m => mail(m.to_email))))
  for (let i = 0; i < emails.length; i += 200) {
    const { data: leads } = await supabaseAdmin.from('leads').select('email, phone').in('email', emails.slice(i, i + 200))
    for (const l of (leads || []) as any[]) {
      const phone = mobilePhone(l.phone)
      if (phone) phoneOf.set(mail(l.email), phone)
    }
  }

  const out: EmailOrder[] = []
  for (const o of orders as any[]) {
    if (o.status === 'cancelled') continue
    const email = mail(o.customer_email)
    const phone = mobilePhone(o.customer_phone)
    const at = Date.parse(o.created_at)
    const base = { order_number: String(o.order_number), at: o.created_at, name: o.customer_name || '', total: Number(o.total) || 0, status: o.status }

    if (o.utm_source === 'email' && o.utm_campaign) {
      const ref = String(o.utm_campaign)
      const hit = clicks.find(m => String(m.ref || '').slice(0, 100) === ref)
      const category = hit?.category || (ref.startsWith('campaign:') ? 'campaign' : ref.startsWith('naruchnik:') ? 'guide' : 'guide_series')
      out.push({ ...base, type: 'direct', message: { ref: hit?.ref || ref, category } })
      continue
    }
    // clicks са подредени от най-новия → първото съвпадение е последният клик преди поръчката
    const last = clicks.find(m => {
      if (m.time > at || at - m.time > WINDOW_DAYS * DAY) return false
      const to = mail(m.to_email)
      return (!!email && to === email) || (!!phone && phoneOf.get(to) === phone)
    })
    if (last) out.push({ ...base, type: 'influenced', message: { ref: last.ref, category: last.category } })
  }
  return out
}
