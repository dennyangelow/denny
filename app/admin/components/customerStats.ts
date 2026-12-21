// app/admin/components/customerStats.ts — v1
//
// Чиста функция (без fetch, без React) за метрики по клиенти: нови спрямо повтарящи се, процент
// повтарящи, време до втора поръчка, LTV. Ползва се от DashboardTab (карта) и AnalyticsTab (секция
// "Клиенти"). Работи върху масива с поръчки, който таблото вече има — не прави нови заявки.
//
// Правила:
//   • Клиент = нормализиран телефон (последните 9 цифри, виж customerUtils.normalizeBgPhone) —
//     същото групиране като в OrdersTab/клиентския профил, така че "0888…" и "+359888…" са един човек.
//   • Отказаните поръчки (status 'cancelled') не се броят нито като клиент, нито като покупка.
//   • Поръчка е "повторна", ако същият клиент има по-ранна поръчка (в цялата история, не само в периода).
//   • Клиент в периода е "повтарящ", ако поне една негова поръчка в периода е повторна.

import type { Order } from '@/lib/supabase'
import { type Range, filterByRange, filterPrevPeriod, toBulgarianDateStr } from './rangeUtils'
import { normalizeBgPhone } from './customerUtils'

const DAY = 86_400_000
/** Под толкова клиенти процентите са шум — UI-то показва "малко данни". */
export const MIN_CUSTOMERS_RELIABLE = 30
const MIN_RANGE_CUSTOMERS_RELIABLE = 10

export interface CustomerStats {
  // ── Цялата история ──
  totalCustomers:       number
  repeatCustomers:      number          // с 2+ поръчки
  repeatRate:           number          // %
  avgOrdersPerCustomer: number
  distribution:         { label: string; count: number }[]   // 1, 2, 3, 4+ поръчки
  medianDaysToSecond:   number | null
  avgDaysToSecond:      number | null
  secondWithin:         { d30: number; d60: number; d90: number }  // % от повтарящите, купили втори път до N дни
  avgLtv:               number
  repeatLtv:            number
  singleLtv:            number
  repeatRevenueShare:   number          // % от прихода, дошъл от повтарящи се клиенти
  // ── Избран период ──
  customersInRange:     number
  returningInRange:     number
  newInRange:           number
  rangeRate:            number          // % от клиентите в периода, които са повтарящи
  prevRangeRate:        number          // същото за предишния период (за тренд)
  returningRevenue:     number          // приход от повторни поръчки в периода
  rangeRevenue:         number
  // ── По месеци (цялата история, последните 8) ──
  monthly:              { label: string; newOrders: number; returningOrders: number }[]
  lowData:              boolean         // общо клиенти < MIN_CUSTOMERS_RELIABLE
  lowRangeData:         boolean         // клиенти в периода < MIN_RANGE_CUSTOMERS_RELIABLE
}

interface Slim { id: string; t: number; total: number }

const MONTHS_BG = ['яну', 'фев', 'мар', 'апр', 'май', 'юни', 'юли', 'авг', 'сеп', 'окт', 'ное', 'дек']

function custKey(o: Order): string | null {
  return normalizeBgPhone(o.customer_phone) || null
}

function median(nums: number[]): number | null {
  if (!nums.length) return null
  const s = [...nums].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : 0)

/** За списък поръчки (подмножество на историята): колко клиенти са повтарящи според глобалния набор повторни поръчки. */
function rangeSplit(list: Order[], returningIds: Set<string>) {
  const cust = new Map<string, boolean>()
  let returningRevenue = 0
  let revenue = 0
  for (const o of list) {
    if (o.status === 'cancelled') continue
    const k = custKey(o)
    if (!k) continue
    const isRet = returningIds.has(o.id)
    cust.set(k, (cust.get(k) || false) || isRet)
    revenue += Number(o.total) || 0
    if (isRet) returningRevenue += Number(o.total) || 0
  }
  let returning = 0
  cust.forEach(v => { if (v) returning++ })
  return { customers: cust.size, returning, returningRevenue, revenue }
}

export function computeCustomerStats(orders: Order[], range: Range): CustomerStats {
  // ── 1) история по клиент ──
  const byCust = new Map<string, Slim[]>()
  for (const o of orders) {
    if (o.status === 'cancelled') continue
    const k = custKey(o)
    if (!k) continue
    const t = new Date(o.created_at).getTime()
    if (isNaN(t)) continue
    const arr = byCust.get(k)
    const row = { id: o.id, t, total: Number(o.total) || 0 }
    if (arr) arr.push(row); else byCust.set(k, [row])
  }

  const returningIds = new Set<string>()
  const gaps: number[] = []
  const dist = [0, 0, 0, 0]              // 1, 2, 3, 4+
  let totalRevenue = 0
  let repeatRevenue = 0
  let repeatCount = 0
  let singleRevenue = 0
  let totalOrders = 0

  byCust.forEach(list => {
    list.sort((a, b) => a.t - b.t)
    const sum = list.reduce((s, x) => s + x.total, 0)
    totalRevenue += sum
    totalOrders += list.length
    dist[Math.min(list.length, 4) - 1]++
    if (list.length > 1) {
      repeatCount++
      repeatRevenue += sum
      gaps.push((list[1].t - list[0].t) / DAY)
      for (let i = 1; i < list.length; i++) returningIds.add(list[i].id)
    } else {
      singleRevenue += sum
    }
  })

  const totalCustomers = byCust.size
  const singleCount = totalCustomers - repeatCount

  // ── 2) избран период + предишен период ──
  const cur  = rangeSplit(filterByRange(orders, range), returningIds)
  const prev = rangeSplit(filterPrevPeriod(orders, range), returningIds)

  // ── 3) по месеци ──
  const monthMap = new Map<string, { n: number; r: number }>()
  for (const o of orders) {
    if (o.status === 'cancelled' || !custKey(o)) continue
    const d = new Date(o.created_at)
    if (isNaN(d.getTime())) continue
    const key = toBulgarianDateStr(d).slice(0, 7)          // "2026-07"
    const m = monthMap.get(key) || { n: 0, r: 0 }
    if (returningIds.has(o.id)) m.r++; else m.n++
    monthMap.set(key, m)
  }
  const monthly = Array.from(monthMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-8)
    .map(([key, v]) => ({
      label: `${MONTHS_BG[parseInt(key.slice(5, 7), 10) - 1]} ${key.slice(2, 4)}`,
      newOrders: v.n,
      returningOrders: v.r,
    }))

  return {
    totalCustomers,
    repeatCustomers: repeatCount,
    repeatRate: pct(repeatCount, totalCustomers),
    avgOrdersPerCustomer: totalCustomers ? totalOrders / totalCustomers : 0,
    distribution: [
      { label: '1 поръчка', count: dist[0] },
      { label: '2 поръчки', count: dist[1] },
      { label: '3 поръчки', count: dist[2] },
      { label: '4+ поръчки', count: dist[3] },
    ],
    medianDaysToSecond: median(gaps),
    avgDaysToSecond: gaps.length ? gaps.reduce((s, g) => s + g, 0) / gaps.length : null,
    secondWithin: {
      d30: pct(gaps.filter(g => g <= 30).length, gaps.length),
      d60: pct(gaps.filter(g => g <= 60).length, gaps.length),
      d90: pct(gaps.filter(g => g <= 90).length, gaps.length),
    },
    avgLtv:    totalCustomers ? totalRevenue / totalCustomers : 0,
    repeatLtv: repeatCount ? repeatRevenue / repeatCount : 0,
    singleLtv: singleCount ? singleRevenue / singleCount : 0,
    repeatRevenueShare: pct(repeatRevenue, totalRevenue),

    customersInRange: cur.customers,
    returningInRange: cur.returning,
    newInRange:       cur.customers - cur.returning,
    rangeRate:        pct(cur.returning, cur.customers),
    prevRangeRate:    pct(prev.returning, prev.customers),
    returningRevenue: cur.returningRevenue,
    rangeRevenue:     cur.revenue,

    monthly,
    lowData:      totalCustomers < MIN_CUSTOMERS_RELIABLE,
    lowRangeData: cur.customers < MIN_RANGE_CUSTOMERS_RELIABLE,
  }
}
