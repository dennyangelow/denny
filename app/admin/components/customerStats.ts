// app/admin/components/customerStats.ts — v4
// ✅ v4: + channels — клиентите по КАНАЛ на първата им поръчка (orders.utm_source): брой, върнали се, %, приход, LTV.
//    Поръчките отпреди проследяването нямат източник → отиват в "без данни" и НЕ влизат в сравнението.
//    customerList получава `source` (за CSV). lowChannelData = под MIN_CHANNEL_CUSTOMERS клиенти с известен източник.
// ✅ v3: + cohorts (по месец на първата поръчка: колко % са се върнали) и customerList (всички клиенти за експорт —
//    напр. предсезонна кампания през февруари/март).
// ✅ v2: + last30 (последните 30 дни, независимо от избрания период) и candidates (клиенти с 1 доставена
//    поръчка отпреди 25–90 дни — кандидати за втора покупка).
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
/** Под толкова клиенти с известен източник сравнението по канал е шум. */
export const MIN_CHANNEL_CUSTOMERS = 30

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
  // ── Последните 30 дни (не зависи от избрания период) ──
  last30:               { customers: number; returning: number; rate: number; revenue: number }
  // ── Кандидати за втора покупка ──
  candidates:           Candidate[]     // най-скорошните първо (най-"топли")
  // ── Кохорти по месец на първата поръчка ──
  cohorts:              Cohort[]
  // ── Всички клиенти (за CSV експорт) ──
  customerList:         CustomerRow[]
  withEmail:            number          // колко клиента имат имейл (за автоматизациите по имейл)
  channels:             ChannelRow[]    // по канал на първата поръчка (само известните)
  channelUnknown:       number          // клиенти без известен източник (стари поръчки)
  channelKnown:         number          // клиенти с известен източник
  lowChannelData:       boolean         // channelKnown < MIN_CHANNEL_CUSTOMERS
  lowData:              boolean         // общо клиенти < MIN_CUSTOMERS_RELIABLE
  lowRangeData:         boolean         // клиенти в периода < MIN_RANGE_CUSTOMERS_RELIABLE
}

interface Slim { src: string; id: string; t: number; total: number; status: string; name: string; phone: string; email: string; city: string }

/** Клиент с една доставена поръчка, който още не се е върнал — кандидат за съобщение "повторна покупка". */
export interface Candidate {
  name: string; phone: string; email: string; city: string
  daysSince: number      // дни от доставката (или от поръчката, ако няма delivered_at)
  total: number
  date: string           // yyyy-mm-dd на поръчката (БГ)
}
/** Кохорта = клиентите с първа поръчка в даден месец. По-младите кохорти имат по-малко време да се върнат. */
export interface Cohort { label: string; customers: number; returned: number; rate: number }

/** Канал (utm_source на първата поръчка): колко клиента е довел и колко от тях са купили повторно. */
export interface ChannelRow { source: string; customers: number; returned: number; rate: number; revenue: number; ltv: number }

/** Ред за експорт на всички клиенти. */
export interface CustomerRow {
  source: string
  name: string; phone: string; email: string; city: string
  orders: number; firstDate: string; lastDate: string; total: number; daysSinceLast: number
}
export const CANDIDATE_MIN_DAYS = 25
export const CANDIDATE_MAX_DAYS = 90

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
    const oo = o as any
    const dt = oo.delivered_at ? new Date(oo.delivered_at).getTime() : NaN
    const row: Slim = {
      src: String(oo.utm_source || '').trim().toLowerCase(),
      id: o.id, t, total: Number(o.total) || 0, status: String(o.status || ''),
      name: String(oo.customer_name || ''), phone: String(o.customer_phone || ''),
      email: String(oo.customer_email || ''), city: String(oo.customer_city || ''),
    }
    ;(row as any).dt = isNaN(dt) ? t : dt
    if (arr) arr.push(row); else byCust.set(k, [row])
  }

  const returningIds = new Set<string>()
  const candidates: Candidate[] = []
  const cohortMap = new Map<string, { n: number; r: number }>()
  const customerList: CustomerRow[] = []
  const chMap = new Map<string, { n: number; r: number; rev: number }>()
  let channelUnknown = 0
  let withEmail = 0
  const nowMs = Date.now()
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
    {
      const first = list[0], last = list[list.length - 1]
      const ck = toBulgarianDateStr(new Date(first.t)).slice(0, 7)
      const c = cohortMap.get(ck) || { n: 0, r: 0 }
      c.n++; if (list.length > 1) c.r++
      cohortMap.set(ck, c)
      const mail = list.map(x => x.email).find(e => !!e) || ''
      if (mail) withEmail++
      if (first.src) {
        const ch = chMap.get(first.src) || { n: 0, r: 0, rev: 0 }
        ch.n++; if (list.length > 1) ch.r++; ch.rev += sum
        chMap.set(first.src, ch)
      } else channelUnknown++
      customerList.push({
        source: first.src,
        name: last.name || first.name, phone: last.phone, email: mail, city: last.city || first.city,
        orders: list.length, firstDate: toBulgarianDateStr(new Date(first.t)), lastDate: toBulgarianDateStr(new Date(last.t)),
        total: sum, daysSinceLast: Math.floor((nowMs - last.t) / DAY),
      })
    }
    if (list.length > 1) {
      repeatCount++
      repeatRevenue += sum
      gaps.push((list[1].t - list[0].t) / DAY)
      for (let i = 1; i < list.length; i++) returningIds.add(list[i].id)
    } else {
      singleRevenue += sum
      const only = list[0]
      if (only.status === 'delivered') {
        const days = (nowMs - ((only as any).dt as number)) / DAY
        if (days >= CANDIDATE_MIN_DAYS && days <= CANDIDATE_MAX_DAYS) {
          candidates.push({
            name: only.name, phone: only.phone, email: only.email, city: only.city,
            daysSince: Math.floor(days), total: only.total, date: toBulgarianDateStr(new Date(only.t)),
          })
        }
      }
    }
  })
  candidates.sort((a, b) => a.daysSince - b.daysSince)
  customerList.sort((a, b) => a.daysSinceLast - b.daysSinceLast)
  const channels: ChannelRow[] = Array.from(chMap.entries())
    .map(([source, v]) => ({ source, customers: v.n, returned: v.r, rate: pct(v.r, v.n), revenue: v.rev, ltv: v.n ? v.rev / v.n : 0 }))
    .sort((a, b) => b.customers - a.customers)
  const channelKnown = channels.reduce((s, c) => s + c.customers, 0)
  const cohorts: Cohort[] = Array.from(cohortMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, v]) => ({
      label: `${MONTHS_BG[parseInt(key.slice(5, 7), 10) - 1]} ${key.slice(2, 4)}`,
      customers: v.n, returned: v.r, rate: pct(v.r, v.n),
    }))

  const totalCustomers = byCust.size
  const singleCount = totalCustomers - repeatCount

  // ── 2) избран период + предишен период ──
  const cur  = rangeSplit(filterByRange(orders, range), returningIds)
  const prev = rangeSplit(filterPrevPeriod(orders, range), returningIds)
  const l30  = rangeSplit(filterByRange(orders, 30), returningIds)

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
    last30: { customers: l30.customers, returning: l30.returning, rate: pct(l30.returning, l30.customers), revenue: l30.revenue },
    candidates,
    cohorts,
    customerList,
    withEmail,
    channels,
    channelUnknown,
    channelKnown,
    lowChannelData: channelKnown < MIN_CHANNEL_CUSTOMERS,
    lowData:      totalCustomers < MIN_CUSTOMERS_RELIABLE,
    lowRangeData: cur.customers < MIN_RANGE_CUSTOMERS_RELIABLE,
  }
}
