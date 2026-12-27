// lib/offer-history.ts — история на клиента по телефон (за таб „Лендинг страници“)
import { supabaseAdmin } from '@/lib/supabase'
import { normalizeBgPhone } from '@/app/admin/components/customerUtils'

export interface History { orders: number; spent: number; last: string | null; products: string[]; lead: boolean }

async function all<T>(query: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await query(from, from + 999)
    if (error) throw new Error(error.message)
    const page = (data || []) as T[]
    rows.push(...page)
    if (page.length < 1000) return rows
  }
}

export async function withHistory<T extends { phone: string }>(offers: T[]): Promise<(T & { history?: History })[]> {
  if (!offers.length) return offers
  try {
    const map = new Map<string, History>()
    for (const o of offers) {
      const k = normalizeBgPhone(o.phone)
      if (k) map.set(k, { orders: 0, spent: 0, last: null, products: [], lead: false })
    }
    const [orders, leads] = await Promise.all([
      all<any>((a, b) => supabaseAdmin.from('orders')
        .select('customer_phone, total, status, created_at, order_items(product_name)')
        .order('created_at', { ascending: false }).order('id').range(a, b)),
      all<any>((a, b) => supabaseAdmin.from('leads').select('phone').not('phone', 'is', null).order('id').range(a, b)),
    ])
    for (const o of orders) {
      const h = map.get(normalizeBgPhone(o.customer_phone) || '')
      if (!h || o.status === 'cancelled') continue
      h.orders++
      if (o.status === 'delivered') h.spent += Number(o.total) || 0
      h.last = h.last || o.created_at
      for (const i of o.order_items || []) {
        const parts = String(i.product_name).replace(/^\[[^\]]*\]\s*/, '').replace(/\s*\(.*\)$/, '').split(' — ')
        const short = /литр|\d\s*л/.test(parts[parts.length - 1]) && parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1]}` : parts[0]
        if (h.products.length < 6 && !h.products.includes(short)) h.products.push(short)
      }
    }
    for (const l of leads) {
      const h = map.get(normalizeBgPhone(l.phone) || '')
      if (h) h.lead = true
    }
    return offers.map(o => ({ ...o, history: map.get(normalizeBgPhone(o.phone) || '') }))
  } catch (e) {
    console.error('[offer-history]', e)
    return offers   // без история, но заявките се виждат
  }
}
