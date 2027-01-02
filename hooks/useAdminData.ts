'use client'
// hooks/useAdminData.ts — v22
// ✅ v22 спрямо v21 — ПО-МАЛКО ТРАФИК:
//   1. Таблото тегли ЛЕК списък с leads (id, email, created_at, subscribed ≈ 260 KB вместо 1,6 MB) —
//      достатъчен за "Нови абонати" и броя. Пълният списък се зарежда САМО при отваряне на таб Email:
//      loadFullLeads() (вика се от app/admin/page.tsx v11). Нови полета: leadsFull, leadsFullLoading.
//   2. Авто-рефрешът е на 5 мин (беше 2) — безплатните планове имат лимит на трафик/CPU.
//   Изисква leads/route.ts v27 (иначе ?lean=1 се игнорира и работи като преди).
//
// v21:
// ✅ v21 спрямо v20 — още по-бързо първо отваряне (работи с orders/route.ts v14 и leads/route.ts v26):
//   1. ДВУФАЗНИ ПОРЪЧКИ: първо лек списък (/api/orders?lean=1 — без артикулите), таблото се отключва от него;
//      после на заден план идва пълният списък с артикулите и го заменя (Поръчки таб).
//   2. ДВУФАЗНИ LEADS: първо само броят (/api/leads?count_only=1 — 1 малка заявка), после пълният списък.
//      stats.leads показва броя веднага. Ново поле: leadsTotal.
//   Ако сървърните файлове още са стари, лекият режим просто се игнорира и всичко работи както във v20.
//
// v20:
// ✅ v20 спрямо v19 — БЪРЗО ЗАРЕЖДАНЕ (таблото вече не чака най-бавната заявка):
//   1. ПРОГРЕСИВНО ЗАРЕЖДАНЕ: setLoading(false) веднага щом дойдат поръчките.
//      Leads / афилиейт / посещения се дозареждат на заден план и пълнят състоянието щом пристигнат.
//   2. ПАРАЛЕЛНА ПАГИНАЦИЯ: след първата страница (дава total) останалите се теглят едновременно,
//      а не една след друга (leads: 6 последователни заявки → 1 + 5 паралелни).
//   3. TIMEOUT 30с на всяка заявка + 1 автоматичен повторен опит за афилиейт кликове и посещения
//      (прекъсващите грешки/студена компилация в dev вече не оставят pageViews = null).
//   4. ДИАГНОСТИКА: console.log('[useAdminData] timings', ...) — колко ms е отнела всяка заявка.
//   5. Ново поле: pageViewsLoading (за да не се показва "не се зареждат" докато още тече).
//   Всичко останало (stats, warnings, lastUpdated, fetchAll, setOrders...) е непроменено.
//
// ✅ v19: статистики в useMemo, без зануляване при грешка, без застъпващи се заявки,
//   авто-рефреш само при видим таб, leads на 10 мин, периоди 7/30 включително днес.

import { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import type { Order, Lead, AffiliateAnalytics } from '@/lib/supabase'

// ── БГ timezone helpers ──────────────────────────────────────────────────────
const bgFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' })   // → yyyy-mm-dd
function toBgDateStr(d?: Date): string {
  return bgFmt.format(d ?? new Date())
}
function bgDateNDaysAgo(now: Date, days: number): string {
  const todayBg     = toBgDateStr(now)
  const utcMidnight = new Date(todayBg + 'T00:00:00Z')
  utcMidnight.setUTCDate(utcMidnight.getUTCDate() - days)
  return toBgDateStr(utcMidnight)
}

export interface AdminStats {
  totalOrders:     number
  revenue:         number
  leads:           number
  newOrders:       number
  todayRevenue:    number
  weekRevenue:     number
  pendingPayments: number
  avgOrderValue:   number
  conversionRate:  number
}

// ── Пълен PageViewStats тип — съвпада с отговора на page_view_stats() ────────
export interface PageViewStats {
  // Броячи
  total:          number
  last30:         number
  last7:          number
  today:          number
  last90:         number

  // Уникални посетители
  unique:         number
  todayUnique:    number
  last7Unique:    number
  last30Unique:   number
  last90Unique:   number

  // Мобилни
  mobilePercent:  number

  // Chart данни
  dailyChart:  { date: string; count: number; unique?: number }[]
  hourlyChart?: { hour: number; count: number; unique: number }[]

  // Топ статистики — default (all данни)
  topPages:     { name: string; count: number }[]
  topReferrers: { name: string; count: number }[]

  // Топ статистики по период
  topPages90?:         { name: string; count: number }[]
  topReferrers90?:     { name: string; count: number }[]
  topPages365?:        { name: string; count: number }[]
  topReferrers365?:    { name: string; count: number }[]
  topPages30?:         { name: string; count: number }[]
  topReferrers30?:     { name: string; count: number }[]
  topPages7?:          { name: string; count: number }[]
  topReferrers7?:      { name: string; count: number }[]
  topPagesToday?:      { name: string; count: number }[]
  topReferrersToday?:  { name: string; count: number }[]

  // 365д
  last365?: number
  last365Unique?: number

  // UTM данни
  topUtm?:       { name: string; count: number }[]
  topCampaigns?: { name: string; count: number }[]
}

// ── Помощни заявки ───────────────────────────────────────────────────────────
const REQUEST_TIMEOUT_MS = 30_000

// Хвърля грешка със СЪРВЪРНОТО съобщение (напр. "функцията page_view_stats липсва"),
// за да се вижда истинската причина, а не само "null". Има timeout.
async function getJson<T>(url: string, label: string, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
  const ctrl  = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const r = await fetch(url, { cache: 'no-store', signal: ctrl.signal })
    if (!r.ok) {
      let detail = ''
      try { const e = await r.json(); detail = e?.detail || e?.error || '' } catch {}
      throw new Error(`${label}: ${r.status}${detail ? ' — ' + detail : ''}`)
    }
    return (await r.json()) as T
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`${label}: изтече времето (${Math.round(timeoutMs / 1000)}с)`)
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}

// Повтаря заявката веднъж при грешка (прекъсващи 500/timeout, студена компилация в dev).
async function withRetry<T>(fn: () => Promise<T>, tries = 2): Promise<T> {
  let lastErr: unknown
  for (let i = 0; i < tries; i++) {
    try { return await fn() } catch (e) {
      lastErr = e
      if (i < tries - 1) await new Promise(res => setTimeout(res, 800))
    }
  }
  throw lastErr
}

// Тегли всички страници: първата дава total, останалите вървят ПАРАЛЕЛНО.
async function fetchAllPaged<T>(
  baseUrl: string, key: string, pageSize: number, maxPages: number, label: string,
): Promise<T[]> {
  type Resp = Record<string, unknown> & { total?: number }
  const sep = baseUrl.includes('?') ? '&' : '?'
  const url = (page: number) => `${baseUrl}${sep}limit=${pageSize}&page=${page}`

  const first = await getJson<Resp>(url(1), label)
  const firstBatch = ((first[key] as T[] | undefined) || [])
  if (firstBatch.length < pageSize) return firstBatch

  if (first.total != null) {
    const pages = Math.min(maxPages, Math.ceil(first.total / pageSize))
    if (pages <= 1) return firstBatch
    const rest = await Promise.all(
      Array.from({ length: pages - 1 }, (_, i) => getJson<Resp>(url(i + 2), label)),
    )
    return rest.reduce<T[]>((acc, r) => acc.concat((r[key] as T[] | undefined) || []), firstBatch)
  }

  // Fallback: route-ът не връща total → последователно
  let all = firstBatch
  for (let page = 2; page <= maxPages; page++) {
    const data  = await getJson<Resp>(url(page), label)
    const batch = (data[key] as T[] | undefined) || []
    all = all.concat(batch)
    if (batch.length < pageSize) break
  }
  return all
}

// Зарежда ВСИЧКИ leads (Supabase връща най-много 1000 реда на заявка → пагинация).
const fetchAllLeads  = () => fetchAllPaged<Lead>('/api/leads',   'leads',  500,  20, 'leads')
// Лек вариант (само id, email, created_at, subscribed) за таблото
const fetchLeanLeads = () => fetchAllPaged<Lead>('/api/leads?lean=1', 'leads', 1000, 20, 'leads (лек)')
// Зарежда ВСИЧКИ поръчки (route-ът кепва limit на 1000 → пагинация).
const fetchAllOrders = () => fetchAllPaged<Order>('/api/orders', 'orders', 1000, 50, 'orders')

// ── Само новите и променените поръчки ────────────────────────────────────────
const OVERLAP_MS = 2 * 60_000   // застъпване, за да не се изпусне запис на границата

// Връща обновения списък или null → трябва пълно зареждане (изтрита поръчка, твърде много промени).
export function mergeOrders(current: Order[], changed: Order[], total: number): Order[] | null {
  if (changed.length >= 1000) return null
  const byId = new Map(current.map(o => [o.id, o]))
  let dirty = false
  for (const o of changed) {
    if (JSON.stringify(byId.get(o.id)) !== JSON.stringify(o)) { byId.set(o.id, o); dirty = true }
  }
  if (byId.size !== total) return null
  if (!dirty) return current
  return Array.from(byId.values()).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
}

async function fetchOrderChanges(current: Order[]): Promise<Order[] | null> {
  const newest = current.reduce((max, o) => Math.max(max, Date.parse(o.updated_at) || 0), 0)
  if (!newest) return null
  const since = new Date(newest - OVERLAP_MS).toISOString()
  const res = await getJson<{ orders: Order[]; total_all?: number }>(
    `/api/orders?changed_since=${encodeURIComponent(since)}`, 'поръчки (промени)')
  if (res.total_all == null) return null
  return mergeOrders(current, res.orders, res.total_all)
}

// ── Статистики, изчислени от текущите данни ──────────────────────────────────
export function computeAdminStats(orders: Order[], leads: Lead[], pv: PageViewStats | null, leadsTotal = 0): AdminStats {
  const now       = new Date()
  const todayBg   = toBgDateStr(now)
  const weekAgoBg = bgDateNDaysAgo(now, 6)    // 7 дни включително днес
  const day30Bg   = bgDateNDaysAgo(now, 29)   // 30 дни включително днес

  let revenue = 0, todayRevenue = 0, weekRevenue = 0
  let active = 0, activeLast30 = 0, newOrders = 0, pendingPayments = 0

  for (const o of orders) {
    if (o.status === 'new') newOrders++
    if (o.status === 'cancelled') continue
    const total = Number(o.total) || 0
    const day   = toBgDateStr(new Date(o.created_at))
    active++
    revenue += total
    if (day === todayBg)  todayRevenue += total
    if (day >= weekAgoBg) weekRevenue  += total
    if (day >= day30Bg)   activeLast30++
    if (o.payment_status === 'pending') pendingPayments++
  }

  return {
    totalOrders:     orders.length,
    revenue,
    leads:           leads.length || leadsTotal,
    newOrders,
    todayRevenue,
    weekRevenue,
    pendingPayments,
    avgOrderValue:   active ? revenue / active : 0,
    // Уникални посетители (не прегледи) в знаменателя — иначе човек, разгледал 5 страници, се брои 5 пъти.
    conversionRate:  pv?.last30Unique && activeLast30
      ? Math.min(99, (activeLast30 / pv.last30Unique) * 100)
      : 0,
  }
}

const REFRESH_MS       = 5 * 60 * 1000    // поръчки / посещения / кликове
const LEADS_REFRESH_MS = 10 * 60 * 1000   // leads са тежки → по-рядко

export function useAdminData() {
  const [orders, setOrders]       = useState<Order[]>([])
  const [leads, setLeads]         = useState<Lead[]>([])
  const [leadsTotal, setLeadsTotal] = useState(0)
  const [leadsFull, setLeadsFull]   = useState(false)           // пълният списък е зареден
  const [leadsFullLoading, setLeadsFullLoading] = useState(false)
  const [analytics, setAnalytics] = useState<AffiliateAnalytics | null>(null)
  const [pageViews, setPageViews] = useState<PageViewStats | null>(null)
  const [loading, setLoading]     = useState(true)
  const [pageViewsLoading, setPageViewsLoading] = useState(true)
  const [analyticsLoading, setAnalyticsLoading] = useState(true)
  const [error, setError]         = useState<string | null>(null)
  const [warnings, setWarnings]   = useState<string[]>([])
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)

  const mounted          = useRef(true)
  const inFlight         = useRef(false)
  const initialFetchDone = useRef(false)
  const lastFetchAt      = useRef(0)
  const lastLeadsAt      = useRef(0)
  const leadsFullRef     = useRef(false)
  const leadsFullBusy    = useRef(false)
  const ordersRef        = useRef<Order[]>([])
  const fullOrdersLoaded = useRef(false)
  useEffect(() => { ordersRef.current = orders }, [orders])

  // ✅ Статистиките следват състоянието веднага (изтриване/смяна на статус → без чакане на рефреш)
  const stats = useMemo(() => computeAdminStats(orders, leads, pageViews, leadsTotal), [orders, leads, pageViews, leadsTotal])

  const load = useCallback(async (withLeads: boolean, onlyChanges = false) => {
    if (inFlight.current) return                      // не застъпваме заявки
    inFlight.current = true
    if (!initialFetchDone.current) setLoading(true)
    setPageViewsLoading(true)
    setAnalyticsLoading(true)

    const warn: string[]                = []
    const timings: Record<string, number> = {}
    const timed = async <T,>(name: string, p: Promise<T>): Promise<T> => {
      const t0 = performance.now()
      try { return await p } finally { timings[name] = Math.round(performance.now() - t0) }
    }
    const msg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback)

    try {
      // Всички заявки тръгват ВЕДНАГА и паралелно; всяка попълва състоянието, щом приключи.
      const ordersTask = (async () => {
        // Фаза 1 (само първо зареждане): лек списък без артикулите → таблото се отключва бързо
        if (!initialFetchDone.current) {
          try {
            const lean = await timed('ordersLean', fetchAllPaged<Order>('/api/orders?lean=1', 'orders', 1000, 50, 'поръчки (лек)'))
            if (mounted.current) {
              setOrders(lean.map(o => ({ ...o, order_items: (o as unknown as { order_items?: unknown[] }).order_items ?? [] }) as Order))
              setError(null)
              setLoading(false)
            }
          } catch (e) {
            console.warn('[useAdminData] lean orders (продължавам с пълния списък):', e)
          }
        }
        // Фаза 2: пълният списък с артикулите
        try {
          // Авто-рефрешът тегли само промените; при нужда минава на пълно зареждане
          if (onlyChanges && fullOrdersLoaded.current) {
            const merged = await timed('ordersChanges', fetchOrderChanges(ordersRef.current))
            if (!mounted.current) return
            if (merged) {
              if (merged !== ordersRef.current) setOrders(merged)
              setError(null)
              return
            }
          }
          const full = await timed('orders', fetchAllOrders())
          if (!mounted.current) return
          fullOrdersLoaded.current = true
          setOrders(full)
          setError(null)
        } catch (reason) {
          console.error('[useAdminData] orders error:', reason)
          if (!mounted.current) return
          setError(`Поръчките не се заредиха (${msg(reason, 'грешка')}).` +
                   (initialFetchDone.current ? ' Показани са последните заредени данни.' : ' Провери Supabase env vars в Vercel.'))
        }
      })().finally(() => {
        // ✅ Таблото се отключва веднага след поръчките — не чака останалите
        initialFetchDone.current = true
        if (mounted.current) setLoading(false)
      })

      const leadsTask: Promise<void> = withLeads
        ? (async () => {
            try {
              // Ако пълният списък вече е зареден (таб Email) → го освежаваме пълен; иначе — лек
              const full  = leadsFullRef.current
              const value = await timed(full ? 'leads' : 'leadsLean', full ? fetchAllLeads() : fetchLeanLeads())
              if (!mounted.current) return
              if (full || !leadsFullRef.current) setLeads(value)   // лекият не презаписва пълния
              setLeadsTotal(value.length)
              lastLeadsAt.current = Date.now()
            } catch (reason) {
              console.error('[useAdminData] leads error:', reason)
              warn.push(msg(reason, 'leads'))
            }
          })()
        : Promise.resolve()

      const affTask = timed('affiliate', withRetry(() => getJson<AffiliateAnalytics>('/api/analytics/affiliate-click', 'афилиейт кликове'))).then(
        value => {
          // датите идват в clicks — сървърът не ги праща втори път като отделен списък
          const clicks = (value as AffiliateAnalytics & { clicks?: [string, string, string][] }).clicks
          if (mounted.current) setAnalytics({ ...value, times: clicks?.map(c => c[0]) } as AffiliateAnalytics)
        },
        reason => {
          console.warn('[useAdminData] affiliate:', reason)
          warn.push(msg(reason, 'афилиейт кликове'))
        },
      ).finally(() => { if (mounted.current) setAnalyticsLoading(false) })

      const pvTask = timed('pageViews', withRetry(() => getJson<PageViewStats>('/api/analytics/page-view', 'посещения'))).then(
        value => { if (mounted.current) setPageViews(value) },
        reason => {
          console.warn('[useAdminData] page-view:', reason)
          warn.push(msg(reason, 'посещения'))
        },
      ).finally(() => { if (mounted.current) setPageViewsLoading(false) })

      await Promise.all([ordersTask, leadsTask, affTask, pvTask])
      if (!mounted.current) return

      // Диагностика: коя заявка е бавната (виж конзолата)
      console.log('[useAdminData] timings (ms):', timings)

      setWarnings(warn)
      setLastUpdated(new Date())
      lastFetchAt.current = Date.now()
    } catch (err: unknown) {
      console.error('[useAdminData] fetchAll error:', err)
      if (mounted.current) setError(`Грешка: ${msg(err, 'Неизвестна')}`)
    } finally {
      inFlight.current = false
      initialFetchDone.current = true
      if (mounted.current) { setLoading(false); setPageViewsLoading(false); setAnalyticsLoading(false) }
    }
  }, [])

  // Без аргументи — page.tsx го подава директно на onClick/onRefresh (идва event, който игнорираме)
  const fetchAll = useCallback(() => load(true), [load])

  useEffect(() => {
    mounted.current = true
    load(true)

    // Авто-рефреш: само при видим таб; leads — по-рядко.
    const tick = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      if (!initialFetchDone.current) return
      load(Date.now() - lastLeadsAt.current >= LEADS_REFRESH_MS, true)
    }
    const id = setInterval(tick, REFRESH_MS)
    // Връщане в таба след дълго отсъствие → веднага свежи данни
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetchAt.current >= REFRESH_MS) tick()
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      mounted.current = false
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load])

  // Пълният списък с leads — вика се при отваряне на таб Email (веднъж)
  const loadFullLeads = useCallback(async () => {
    if (leadsFullRef.current || leadsFullBusy.current) return
    leadsFullBusy.current = true
    setLeadsFullLoading(true)
    try {
      const value = await fetchAllLeads()
      if (!mounted.current) return
      setLeads(value)
      setLeadsTotal(value.length)
      leadsFullRef.current = true
      setLeadsFull(true)
      lastLeadsAt.current = Date.now()
    } catch (e) {
      console.error('[useAdminData] full leads error:', e)
      if (mounted.current) setError(`Контактите не се заредиха (${e instanceof Error ? e.message : 'грешка'}).`)
    } finally {
      leadsFullBusy.current = false
      if (mounted.current) setLeadsFullLoading(false)
    }
  }, [])

  const patchOrder = useCallback(async (orderId: string, body: Record<string, string>) => {
    const res = await fetch(`/api/orders/${orderId}`, {
      method:  'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(body),
    })
    if (!res.ok) {
      let detail = ''
      try { detail = (await res.json())?.error || '' } catch {}
      throw new Error(detail || 'Update failed')
    }
  }, [])

  const updateOrderStatus = useCallback(async (orderId: string, status: string) => {
    await patchOrder(orderId, { status })
    setOrders(prev => prev.map(o =>
      o.id === orderId ? { ...o, status: status as Order['status'] } : o
    ))
  }, [patchOrder])

  const updatePaymentStatus = useCallback(async (orderId: string, payment_status: string) => {
    await patchOrder(orderId, { payment_status })
    setOrders(prev => prev.map(o =>
      o.id === orderId ? { ...o, payment_status: payment_status as Order['payment_status'] } : o
    ))
  }, [patchOrder])

  return {
    orders, leads, leadsTotal, leadsFull, leadsFullLoading, loadFullLeads, analytics, pageViews, stats,
    loading, pageViewsLoading, analyticsLoading, error, warnings, lastUpdated,
    fetchAll, setOrders,
    updateOrderStatus, updatePaymentStatus,
  }
}
