// Данни по клиент (по всички поръчки) + CRM от /api/customers/overview
import { useState, useEffect, useMemo, useCallback } from 'react'
import type { Order } from '@/lib/supabase'
import { normalizeBgPhone } from './customerUtils'
import { CHANGED, bgDay } from './CallButtons'

export interface Customer { orders: number; spent: number; last: number; lastCall: number; outcome: string; next: string }
export const phoneKey = (p: string) => normalizeBgPhone(p) ?? p

export const VIEWS = {
  all:    { label: 'Всички поръчки', sort: 'date',     test: (_: Customer) => true },
  top:    { label: 'Най-ценни',      sort: 'spent',    test: (c: Customer) => c.spent > 0 },
  today:  { label: 'За звънене',     sort: 'date',     test: (c: Customer) => !!c.next && c.next <= bgDay() && c.outcome !== 'not_interested' },
  called: { label: 'Звъннати',       sort: 'lastCall', test: (c: Customer) => !!c.lastCall },
  repeat: { label: 'Купили пак',     sort: 'count',    test: (c: Customer) => c.orders > 1 },
  single: { label: 'С 1 поръчка',    sort: 'date',     test: (c: Customer) => c.orders === 1 && c.outcome !== 'not_interested' },
  asleep: { label: 'Над 90 дни без поръчка', sort: 'spent', test: (c: Customer) => Date.now() - c.last > 90 * 86_400_000 && c.outcome !== 'not_interested' },
} as const
export type ViewKey = keyof typeof VIEWS

export function useCustomers(orders: Order[]) {
  const [crm, setCrm] = useState<any[]>([])
  const [failed, setFailed] = useState(false)
  const load = useCallback(() => {
    fetch('/api/customers/overview', { cache: 'no-store' })
      .then(r => { if (!r.ok) throw new Error(); return r.json() })
      .then(d => { setCrm(d.customers); setFailed(false) })
      .catch(() => setFailed(true))
  }, [])
  useEffect(() => {
    load()
    window.addEventListener(CHANGED, load)
    return () => window.removeEventListener(CHANGED, load)
  }, [load])

  const customers = useMemo(() => {
    const map = new Map<string, Customer>()
    for (const o of orders) {
      if (o.status === 'cancelled') continue
      const key = phoneKey(o.customer_phone)
      let c = map.get(key)
      if (!c) map.set(key, c = { orders: 0, spent: 0, last: 0, lastCall: 0, outcome: '', next: '' })
      c.orders++
      c.last = Math.max(c.last, +new Date(o.created_at))
      if (o.status === 'delivered') c.spent += Number(o.total) || 0
    }
    for (const r of crm) {
      const c = map.get(r.phone_normalized)
      if (c) Object.assign(c, { lastCall: r.last_call ? +new Date(r.last_call) : 0, outcome: r.outcome || '', next: r.next_contact_date || '' })
    }
    return map
  }, [orders, crm])
  return { customers, failed }
}
