'use client'
// app/admin/components/OrdersTab.tsx — v13
// ✅ v13: ИЗТОЧНИК на поръчката (orders.utm_source, който вече се попълва и без UTM — виж lib/traffic-source.ts):
//    колона "Източник" в таблицата, бадж в мобилната карта, филтър по източник (с брой поръчки),
//    колона в CSV и търсене по източник. Поръчките отпреди промяната нямат източник → показват се като "—".
// ✅ v12: избраните чекбоксове се чистят и при смяна на търсене/оферта/Discord филтър —
//    преди скрити (невидими) поръчки оставаха избрани и влизаха в "Изтрий N" / масова смяна на статус.
// ✅ v11: Трайно изтриване на поръчки (единично от модала + масово с чекбоксове) през
//    <DeleteOrdersDialog> → POST /api/orders/purge (трие и свързаните клиенти/колички/leads по избор).
//    Бутон "Избери всички N резултата" — за да изтриеш всички тестови поръчки наведнъж.
// ✅ v10: Инлайн call-queue блокът е заменен с общ shared <CallQueueCard>
//    (./CallQueueCard) — вече има snooze (+3д/+7д) и готово (✓) бутони.
// ✅ v9: Date range filter за таблицата с поръчки (preset + custom от/до)
// ✅ Заменен productStats блок с <ProductStatsSection> (с собствен date picker)
// ✅ Discord статус индикатор (discord_sent колона)
// ✅ Бутон "Изпрати пропуснати в Discord" — само за admin
// ✅ Мобилен изглед — карти вместо таблица
// ✅ Подобрен десктоп дизайн

import { useState, useMemo, useEffect, useCallback, useRef } from 'react'
import type { Order } from '@/lib/supabase'
import { STATUS_LABELS, PAYMENT_LABELS, COURIER_LABELS, ORDER_STATUSES, type OrderStatus } from '@/lib/constants'
import { useCurrency } from './CurrencyContext'
import { OrderModal } from './OrderModal'
import { toast } from '@/components/ui/Toast'
import { toBulgarianDateStr } from './rangeUtils'
import { CustomerProfileModal } from './CustomerProfileModal'
import { normalizeBgPhone } from './customerUtils'
import { CallButtons, OUTCOMES } from './CallButtons'
import { useCustomers, phoneKey, VIEWS, type ViewKey } from './useCustomers'
import { DeleteOrdersDialog } from './DeleteOrdersDialog'

import { CallQueueCard } from './CallQueueCard'
import { ProductStatsSection } from './ProductStatsSection'

const ageDays = (d: string) => Math.floor((Date.now() - +new Date(d)) / 86_400_000)

const PAGE_SIZE = 15

type SortField = 'date' | 'total' | 'name' | 'status' | 'spent' | 'count' | 'lastCall'
type SortDir   = 'asc' | 'desc'

// ─── OFFER DETECTION ──────────────────────────────────────────────────────────
export type OfferType = 'post_purchase' | 'cart_upsell' | 'cross_sell'

// Връща ВСИЧКИ активни оферти за поръчката (масив)
export function getOfferTypes(o: Order & { offer_type?: string | null; has_post_purchase_upsell?: boolean }): OfferType[] {
  const notes = o.customer_notes || ''
  const items = o.order_items || []
  const found = new Set<OfferType>()

  // Post-purchase — [POST-PURCHASE] префикс в order_items или notes маркер
  if (
    (o as any).has_post_purchase_upsell ||
    o.offer_type === 'post_purchase' ||
    notes.includes('[POST-PURCHASE') ||
    items.some(i => (i.product_name || '').startsWith('[POST-PURCHASE]') ||
                    (i.product_name || '').toLowerCase().includes('(post-purchase'))
  ) found.add('post_purchase')

  // Cart upsell — [UPSELL] префикс (нов) или notes маркер (стар)
  if (
    o.offer_type === 'cart_upsell' ||
    notes.includes('[CART-UPSELL]') ||
    notes.includes('[HAS-OFFER]') ||
    items.some(i => (i.product_name || '').startsWith('[UPSELL]')) ||
    items.some(i => !(i.product_name || '').startsWith('[POST-PURCHASE]') &&
                    !(i.product_name || '').startsWith('[CROSS]') &&
                    (i.product_name || '').toLowerCase().includes('upsell'))
  ) found.add('cart_upsell')

  // Cross-sell — [CROSS] префикс (нов) или notes маркер (стар)
  if (
    o.offer_type === 'cross_sell' ||
    notes.includes('[CROSS-SELL]') ||
    items.some(i => (i.product_name || '').startsWith('[CROSS]')) ||
    items.some(i =>
      !(i.product_name || '').startsWith('[POST-PURCHASE]') &&
      !(i.product_name || '').startsWith('[UPSELL]') && (
        /\(-\d+%\)/.test(i.product_name || '') ||
        (i.product_name || '').toLowerCase().includes('cross-sell')
      )
    )
  ) found.add('cross_sell')

  return Array.from(found)
}

// Обратна съвместимост — само първия тип
export function getOfferType(o: Order & { offer_type?: string | null; has_post_purchase_upsell?: boolean }): OfferType | null {
  const types = getOfferTypes(o)
  return types.length > 0 ? types[0] : null
}

export function hasAnyOffer(o: Order): boolean {
  return getOfferTypes(o).length > 0
}

export const OFFER_META: Record<NonNullable<OfferType>, { label: string; icon: string; color: string; bg: string; border: string }> = {
  post_purchase: { label: 'Post-purchase', icon: '⚡', color: '#dc2626', bg: '#fff1f2', border: '#fecaca' },
  cart_upsell:   { label: 'Ъпсел',         icon: '⬆️', color: '#7c3aed', bg: '#f5f3ff', border: '#ede9fe' },
  cross_sell:    { label: 'Крос-сел',       icon: '🔀', color: '#1d4ed8', bg: '#eff6ff', border: '#bfdbfe' },
}

// ─── ИЗТОЧНИК (utm_source) ────────────────────────────────────────────────────
const SOURCE_META: Record<string, { label: string; icon: string; color: string; bg: string; border: string }> = {
  facebook:  { label: 'Facebook',  icon: '📘', color: '#1d4ed8', bg: '#eff6ff', border: '#bfdbfe' },
  instagram: { label: 'Instagram', icon: '📸', color: '#be185d', bg: '#fdf2f8', border: '#fbcfe8' },
  tiktok:    { label: 'TikTok',    icon: '🎵', color: '#111827', bg: '#f3f4f6', border: '#d1d5db' },
  youtube:   { label: 'YouTube',   icon: '▶️', color: '#dc2626', bg: '#fef2f2', border: '#fecaca' },
  google:    { label: 'Google',    icon: '🔎', color: '#15803d', bg: '#f0fdf4', border: '#bbf7d0' },
  viber:     { label: 'Viber',     icon: '💬', color: '#7c3aed', bg: '#f5f3ff', border: '#ddd6fe' },
  direct:    { label: 'Директно',  icon: '🔗', color: '#6b7280', bg: '#f9fafb', border: '#e5e7eb' },
}
const SOURCE_FALLBACK = { icon: '🌐', color: '#92400e', bg: '#fffbeb', border: '#fde68a' }

/** Нормализиран източник; '' = няма данни (стари поръчки). */
export function orderSource(o: Order): string {
  return (o.utm_source || '').trim().toLowerCase()
}
function sourceMeta(src: string) {
  const m = SOURCE_META[src]
  return m ?? { label: src, ...SOURCE_FALLBACK }
}
function SourceBadge({ o }: { o: Order }) {
  const src = orderSource(o)
  if (!src) return <span style={{ fontSize: 11, color: '#d1d5db' }}>—</span>
  const m = sourceMeta(src)
  return (
    <span title={o.utm_campaign ? `Кампания: ${o.utm_campaign}` : undefined} style={{
      display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10.5, fontWeight: 700,
      padding: '2px 8px', borderRadius: 99, border: `1px solid ${m.border}`,
      background: m.bg, color: m.color, whiteSpace: 'nowrap' as const, maxWidth: 140,
      overflow: 'hidden', textOverflow: 'ellipsis',
    }}>
      {m.icon} {m.label}
    </span>
  )
}

interface Props {
  orders:          Order[]
  onStatusChange:  (id: string, status: string) => Promise<void>
  onPaymentChange: (id: string, payment_status: string) => Promise<void>
  initialOrder?:   Order | null
  initialCustomerPhone?: string | null
  setOrders?:      React.Dispatch<React.SetStateAction<Order[]>>
}

// ─── Inline status dropdown ───────────────────────────────────────────────────
function InlineStatusSelect({ order, onStatusChange }: {
  order: Order; onStatusChange: (id: string, status: string) => Promise<void>
}) {
  const [open, setOpen]       = useState(false)
  const [loading, setLoading] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const s   = STATUS_LABELS[order.status]

  useEffect(() => {
    const handler = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const change = async (key: string) => {
    if (key === order.status) { setOpen(false); return }
    setLoading(true); setOpen(false)
    try {
      await onStatusChange(order.id, key)
      toast.success(`→ ${STATUS_LABELS[key]?.label}`)
    } catch { toast.error('Грешка') }
    finally { setLoading(false) }
  }

  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-block' }}>
      <button
        onClick={e => { e.stopPropagation(); setOpen(!open) }}
        disabled={loading}
        style={{ padding: '3px 9px', borderRadius: 99, fontSize: 11, fontWeight: 700,
          background: s.bg, color: s.color, border: `1px solid ${s.color}33`,
          cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4,
          opacity: loading ? .6 : 1, whiteSpace: 'nowrap' as const, fontFamily: 'inherit' }}>
        {loading ? '⏳' : s.label}
        <span style={{ fontSize: 8, opacity: .6 }}>▼</span>
      </button>
      {open && (
        <div style={{
          position: 'absolute', top: '100%', left: 0, marginTop: 4,
          background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10,
          boxShadow: '0 8px 24px rgba(0,0,0,.12)', zIndex: 100, minWidth: 150, padding: 4,
        }}>
          {Object.entries(STATUS_LABELS).map(([key, cfg]) => (
            <button key={key} onClick={e => { e.stopPropagation(); change(key) }}
              style={{
                display: 'flex', alignItems: 'center', gap: 8, width: '100%',
                padding: '7px 10px', border: 'none', background: key === order.status ? cfg.bg : 'none',
                cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, fontWeight: 600,
                color: cfg.color, borderRadius: 6, textAlign: 'left' as const,
              }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: cfg.color, flexShrink: 0 }} />
              {cfg.label}
              {key === order.status && <span style={{ marginLeft: 'auto', fontSize: 10 }}>✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Sort header ──────────────────────────────────────────────────────────────
function SortTh({ label, field, sort, dir, onSort }: {
  label: string; field: SortField; sort: SortField; dir: SortDir; onSort: (f: SortField) => void
}) {
  const active = sort === field
  return (
    <th onClick={() => onSort(field)} style={{
      padding: '11px 14px', textAlign: 'left' as const, fontSize: 11, fontWeight: 700,
      color: active ? '#1b4332' : 'var(--muted)', textTransform: 'uppercase' as const,
      letterSpacing: '.05em', borderBottom: '1px solid var(--border)',
      background: '#f9fafb', whiteSpace: 'nowrap' as const, cursor: 'pointer', userSelect: 'none' as const,
    }}>
      {label} {active ? (dir === 'asc' ? '↑' : '↓') : <span style={{ opacity: .3 }}>↕</span>}
    </th>
  )
}

// ─── Discord dot indicator ────────────────────────────────────────────────────
function DiscordDot({ sent }: { sent: boolean }) {
  return (
    <span
      title={sent ? 'Discord изпратен ✅' : 'Discord НЕ изпратен ⚠️'}
      style={{
        display: 'inline-block',
        width: 8, height: 8, borderRadius: '50%',
        background: sent ? '#22c55e' : '#f59e0b',
        flexShrink: 0,
        boxShadow: sent ? '0 0 0 2px #dcfce7' : '0 0 0 2px #fef3c7',
      }}
    />
  )
}

// ─── Mobile order card ────────────────────────────────────────────────────────
function OrderCard({ o, onOpen, onOpenCustomer, orderCount, formatPrice }: {
  o: Order & { discord_sent?: boolean }
  onOpen: () => void
  onOpenCustomer: () => void
  orderCount: number
  formatPrice: (n: number) => string
}) {
  const offerTypes  = getOfferTypes(o)
  const offerType   = offerTypes[0] ?? null
  const offerM      = offerType ? OFFER_META[offerType] : null
  const s           = STATUS_LABELS[o.status]
  const hasPP       = offerTypes.includes('post_purchase')
  const discordSent = (o as any).discord_sent ?? true

  return (
    <div onClick={onOpen} style={{
      background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12,
      padding: '14px 16px', cursor: 'pointer', transition: 'box-shadow .15s',
      boxShadow: '0 1px 3px rgba(0,0,0,.04)',
    }}
    onMouseEnter={e => (e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,.1)')}
    onMouseLeave={e => (e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,.04)')}
    >
      {/* Row 1: number + status + discord */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontFamily: 'monospace', fontSize: 12, color: '#6b7280', fontWeight: 600 }}>
            {o.order_number}
          </span>
          <DiscordDot sent={discordSent} />
        </div>
        <span style={{
          padding: '3px 9px', borderRadius: 99, fontSize: 11, fontWeight: 700,
          background: s.bg, color: s.color, border: `1px solid ${s.color}33`,
        }}>
          {s.label}
        </span>
      </div>

      {/* Row 2: name (кликаемо → клиентски профил) + phone */}
      <div style={{ marginBottom: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span onClick={e => { e.stopPropagation(); onOpenCustomer() }}
            style={{ fontSize: 14, fontWeight: 700, color: '#111', cursor: 'pointer', textDecoration: 'underline', textDecorationColor: '#e5e7eb', textUnderlineOffset: 2 }}>
            {o.customer_name}
          </span>
          {orderCount > 1 && (
            <span style={{ fontSize: 10, fontWeight: 700, color: '#1b4332', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 99, padding: '1px 7px' }}>
              ×{orderCount}
            </span>
          )}
        </div>
        <div style={{ fontSize: 12, color: '#6b7280' }}>{o.customer_phone} · {o.customer_city}</div>
        {orderSource(o) && <div style={{ marginTop: 5 }}><SourceBadge o={o} /></div>}
      </div>

      {/* Row 3: offer + total + date */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
          {offerTypes.length > 0 ? offerTypes.map(ot => {
            const m = OFFER_META[ot]
            return (
              <span key={ot} style={{
                display: 'inline-flex', alignItems: 'center', gap: 3,
                fontSize: 9.5, fontWeight: 800, padding: '2px 7px',
                borderRadius: 99, border: `1px solid ${m.border}`,
                background: m.bg, color: m.color,
              }}>
                {m.icon} {m.label}
              </span>
            )
          }) : (
            <span style={{ fontSize: 11, color: '#d1d5db' }}>без оферта</span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 11, color: '#9ca3af' }}>
            {new Date(o.created_at).toLocaleDateString('bg-BG', { day: '2-digit', month: 'short' })}
          </span>
          <span style={{ fontSize: 15, fontWeight: 800, color: '#16a34a' }}>
            {formatPrice(o.total)}
          </span>
        </div>
      </div>
    </div>
  )
}

// ─── MAIN OrdersTab ───────────────────────────────────────────────────────────
export function OrdersTab({ orders, onStatusChange, onPaymentChange, initialOrder, initialCustomerPhone, setOrders }: Props) {
  const { fmt: formatPrice }           = useCurrency()
  const [filter, setFilter]            = useState<OrderStatus>('all')
  const [offerFilter, setOfferFilter]  = useState<'all' | 'has_offer' | 'post_purchase' | 'cart_upsell' | 'cross_sell'>('all')
  const [discordFilter, setDiscordFilter] = useState<'all' | 'sent' | 'unsent'>('all')
  const [sourceFilter, setSourceFilter]   = useState<string>('all')   // 'all' | '__none' | utm_source
  const [search, setSearch]            = useState('')
  const [page, setPage]                = useState(1)
  const [selected, setSelected]        = useState<Order | null>(null)
  const [customerPhone, setCustomerPhone] = useState<string | null>(null)
  const [checked, setChecked]          = useState<Set<string>>(new Set())
  const [bulkStatus, setBulkStatus]    = useState('')
  const [bulkLoading, setBulkLoading]  = useState(false)
  const [sort, setSort]                = useState<SortField>('date')
  const [sortDir, setSortDir]          = useState<SortDir>('desc')
  const [density, setDensity]          = useState<'comfortable' | 'compact'>('comfortable')
  const [isMobile, setIsMobile]        = useState(false)
  const [sendingMissed, setSendingMissed] = useState(false)
  const [toDelete, setToDelete]        = useState<Order[] | null>(null)

  // ── Date range filter за таблицата ────────────────────────────────────────
  type DatePreset = 'all' | 'today' | '7d' | '30d' | '90d' | 'custom'
  const [datePreset,     setDatePreset]     = useState<DatePreset>('all')
  const [dateFrom,       setDateFrom]       = useState<string>('')
  const [dateTo,         setDateTo]         = useState<string>('')
  const [showDatePicker, setShowDatePicker] = useState(false)

  const todayBg = useMemo(() => toBulgarianDateStr(), [])

  function bgNDaysAgo(days: number): string {
    const utcMid = new Date(todayBg + 'T00:00:00Z')
    utcMid.setUTCDate(utcMid.getUTCDate() - days)
    return new Date(utcMid).toLocaleDateString('en-CA', { timeZone: 'Europe/Sofia' })
  }

  const activeDateRange = useMemo((): { start: string | null; end: string | null } => {
    if (datePreset === 'all')    return { start: null, end: null }
    if (datePreset === 'today')  return { start: todayBg, end: todayBg }
    if (datePreset === '7d')     return { start: bgNDaysAgo(6),  end: todayBg }
    if (datePreset === '30d')    return { start: bgNDaysAgo(29), end: todayBg }
    if (datePreset === '90d')    return { start: bgNDaysAgo(89), end: todayBg }
    if (datePreset === 'custom') return { start: dateFrom || null, end: dateTo || null }
    return { start: null, end: null }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datePreset, dateFrom, dateTo, todayBg])

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768)
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  }, [])

  useEffect(() => { if (initialOrder) setSelected(initialOrder) }, [initialOrder])
  useEffect(() => { if (initialCustomerPhone) setCustomerPhone(initialCustomerPhone) }, [initialCustomerPhone])

  // ── Изгледи по клиент: по един ред (последната поръчка) на човек ──
  const [view, setView] = useState<ViewKey>('all')
  const { customers, failed: crmFailed } = useCustomers(orders)
  const byCustomer = view !== 'all'
  const pickView = (v: ViewKey) => { setView(v); setSort(VIEWS[v].sort); setSortDir('desc'); setPage(1); setChecked(new Set()) }
  const customerLine = (phone: string) => {
    const c = customers.get(phoneKey(phone))
    if (!c) return null
    const days = c.lastCall ? Math.floor((Date.now() - c.lastCall) / 86_400_000) : null
    return (
      <div style={{ fontSize: 11, color: '#2d6a4f', marginTop: 2 }}>
        Поръчки: {c.orders}, доставени за {formatPrice(c.spent)}.
        {days !== null && ` Звъннат ${days ? `преди ${days} дни` : 'днес'} (${OUTCOMES[c.outcome] || ''}).`}
        {c.next && ` Следващо: ${c.next.split('-').reverse().join('.')}`}
      </div>
    )
  }

  const handleSort = (field: SortField) => {
    if (sort === field) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSort(field); setSortDir('desc') }
  }

  // ── Брой поръчки по клиент (нормализиран телефон) — за баджа до името ──────
  const orderCountByPhone = useMemo(() => {
    const map = new Map<string, number>()
    for (const o of orders) {
      const key = normalizeBgPhone(o.customer_phone) ?? o.customer_phone
      map.set(key, (map.get(key) || 0) + 1)
    }
    return map
  }, [orders])

  const getOrderCount = (phone: string) => orderCountByPhone.get(normalizeBgPhone(phone) ?? phone) || 1

  // ── Discord stats ──────────────────────────────────────────────────────────
  const discordStats = useMemo(() => {
    const unsent = orders.filter(o => (o as any).discord_sent === false)
    const sent   = orders.filter(o => (o as any).discord_sent === true)
    return { unsent: unsent.length, sent: sent.length }
  }, [orders])

  // ── Източници (за филтъра) — брой поръчки по utm_source ────────────────────
  const sourceOptions = useMemo(() => {
    const m = new Map<string, number>()
    let none = 0
    for (const o of orders) {
      const s = orderSource(o)
      if (!s) { none++; continue }
      m.set(s, (m.get(s) || 0) + 1)
    }
    const list = Array.from(m.entries()).sort((a, b) => b[1] - a[1])
    return { list, none }
  }, [orders])

  // ── Offer stats ────────────────────────────────────────────────────────────
  const offerStats = useMemo(() => {
    const active     = orders.filter(o => o.status !== 'cancelled')
    // ✅ Ползваме getOfferTypes() (масив) — поръчка с multiple оферти се брои правилно в ВСЕКИ тип
    const postPurch  = active.filter(o => getOfferTypes(o).includes('post_purchase'))
    const cartUpsell = active.filter(o => getOfferTypes(o).includes('cart_upsell'))
    const crossSell  = active.filter(o => getOfferTypes(o).includes('cross_sell'))
    const withOffer  = active.filter(o => getOfferTypes(o).length > 0)
    const offerRevenue = withOffer.reduce((s, o) => s + Number(o.total), 0)
    const totalRevenue = active.reduce((s, o) => s + Number(o.total), 0)
    return {
      total: withOffer.length, postPurch: postPurch.length,
      cartUpsell: cartUpsell.length, crossSell: crossSell.length,
      offerRevenue,
      offerRate: active.length ? Math.round(withOffer.length / active.length * 100) : 0,
      revenueShare: totalRevenue ? Math.round(offerRevenue / totalRevenue * 100) : 0,
    }
  }, [orders])


  // productStats — премахнато, заменено с <ProductStatsSection orders={orders} formatPrice={formatPrice} />
  // (ProductStatsSection има собствен date picker и изчислява всичко вътрешно)

  // ── Filtered & sorted ─────────────────────────────────────────────────────
  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim()
    const { start, end } = activeDateRange
    let result = orders
      .filter(o => filter === 'all' || o.status === filter)
      .filter(o => {
        if (!start && !end) return true
        const d = new Date(o.created_at).toLocaleDateString('en-CA', { timeZone: 'Europe/Sofia' })
        if (start && d < start) return false
        if (end   && d > end)   return false
        return true
      })
      .filter(o => {
        // ✅ Ползваме getOfferTypes() (масив) — поръчка с multiple оферти се match-ва правилно
        if (offerFilter === 'has_offer')     return getOfferTypes(o).length > 0
        if (offerFilter === 'post_purchase') return getOfferTypes(o).includes('post_purchase')
        if (offerFilter === 'cart_upsell')   return getOfferTypes(o).includes('cart_upsell')
        if (offerFilter === 'cross_sell')    return getOfferTypes(o).includes('cross_sell')
        return true
      })
      .filter(o => {
        if (discordFilter === 'sent')   return (o as any).discord_sent === true
        if (discordFilter === 'unsent') return (o as any).discord_sent === false
        return true
      })
      .filter(o => {
        if (sourceFilter === 'all')    return true
        if (sourceFilter === '__none') return !orderSource(o)
        return orderSource(o) === sourceFilter
      })
      .filter(o => !q ||
        orderSource(o).includes(q) ||
        o.order_number?.toLowerCase().includes(q) ||
        o.customer_name?.toLowerCase().includes(q) ||
        o.customer_phone?.includes(q) ||
        o.customer_city?.toLowerCase().includes(q)
      )
    if (view !== 'all') {
      const latest = new Map<string, (typeof result)[number]>()
      for (const o of result) {
        const k = phoneKey(o.customer_phone)
        const c = customers.get(k)
        if (!c || o.status === 'cancelled' || !VIEWS[view].test(c)) continue
        const prev = latest.get(k)
        if (!prev || +new Date(o.created_at) > +new Date(prev.created_at)) latest.set(k, o)
      }
      result = Array.from(latest.values())
    }
    result = [...result].sort((a, b) => {
      let diff = 0
      const ca = customers.get(phoneKey(a.customer_phone)), cb = customers.get(phoneKey(b.customer_phone))
      if (sort === 'spent')    diff = (ca?.spent || 0) - (cb?.spent || 0)
      if (sort === 'count')    diff = (ca?.orders || 0) - (cb?.orders || 0)
      if (sort === 'lastCall') diff = (ca?.lastCall || 0) - (cb?.lastCall || 0)
      if (sort === 'date')   diff = new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      if (sort === 'total')  diff = Number(a.total) - Number(b.total)
      if (sort === 'name')   diff = a.customer_name.localeCompare(b.customer_name, 'bg')
      if (sort === 'status') diff = a.status.localeCompare(b.status)
      return sortDir === 'asc' ? diff : -diff
    })
    return result
  }, [orders, filter, offerFilter, discordFilter, sourceFilter, search, sort, sortDir, activeDateRange, view, customers])

  const hasOffers = filtered.some(o => getOfferTypes(o).length > 0)
  const hasSource = filtered.some(o => !!orderSource(o))
  const totalPages   = Math.ceil(filtered.length / PAGE_SIZE)
  const paginated    = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const totalRevenue = filtered.filter(o => o.status !== 'cancelled').reduce((s, o) => s + Number(o.total), 0)

  const toggleCheck = (id: string) => setChecked(prev => {
    const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next
  })
  const toggleAll = () => setChecked(checked.size === paginated.length ? new Set() : new Set(paginated.map(o => o.id)))
  const selectAllFiltered = () => setChecked(new Set(filtered.map(o => o.id)))

  // След успешно изтриване: махаме поръчките от списъка и от всички отворени прозорци
  const handleDeleted = (deletedIds: string[]) => {
    const gone = new Set(deletedIds)
    if (setOrders) setOrders(prev => prev.filter(o => !gone.has(o.id)))
    else window.location.reload()
    setChecked(prev => new Set([...prev].filter(id => !gone.has(id))))
    setSelected(prev => (prev && gone.has(prev.id) ? null : prev))
    setPage(1)
  }

  const applyBulk = useCallback(async () => {
    if (!bulkStatus || checked.size === 0) return
    setBulkLoading(true)
    try {
      await Promise.all([...checked].map(id => onStatusChange(id, bulkStatus)))
      toast.success(`${checked.size} поръчки → ${STATUS_LABELS[bulkStatus]?.label}`)
      setChecked(new Set()); setBulkStatus('')
    } catch { toast.error('Грешка') }
    finally { setBulkLoading(false) }
  }, [checked, bulkStatus, onStatusChange])

  // ── Изпрати пропуснатите в Discord ────────────────────────────────────────
  const sendMissedDiscord = async () => {
    const unsent = orders.filter(o => (o as any).discord_sent === false)
    if (unsent.length === 0) { toast.success('Няма пропуснати поръчки! ✅'); return }

    setSendingMissed(true)
    let success = 0
    let failed  = 0
    const successIds: string[] = []

    for (const order of unsent) {
      try {
        // ✅ Новият notify route чете всичко от DB сам — подаваме само force:true
        const notifyRes = await fetch(`/api/orders/${order.id}/notify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ force: true }),
        })

        const result = await notifyRes.json().catch(() => ({}))

        if (notifyRes.ok && result.ok) {
          success++
          successIds.push(order.id)
        } else if (notifyRes.status === 503) {
          // DISCORD_WEBHOOK_URL не е настроен в Vercel
          setSendingMissed(false)
          toast.error('⚠️ DISCORD_WEBHOOK_URL не е настроен в Vercel Environment Variables!')
          return
        } else {
          console.error(`Discord грешка за поръчка ${order.id}:`, result)
          failed++
        }

      } catch { failed++ }
    }

    // ✅ Обновяваме локалния state за успешно изпратените
    if (successIds.length > 0 && setOrders) {
      setOrders((prev: Order[]) =>
        prev.map(o => successIds.includes(o.id) ? { ...o, discord_sent: true } as any : o)
      )
    }

    setSendingMissed(false)
    if (failed === 0) toast.success(`✅ Изпратени ${success} поръчки в Discord!`)
    else toast.error(`${success} изпратени, ${failed} грешки`)
  }

  const exportCSV = () => {
    const rows = [
      ['Номер','Клиент','Телефон','Адрес','Град','Куриер','Статус','Оферта','PP Upsell','Discord','Източник','Кампания','Сума','Дата'],
      ...filtered.map(o => {
        const ot = getOfferType(o)
        return [
          o.order_number, o.customer_name, o.customer_phone,
          o.customer_address, o.customer_city,
          o.courier ? COURIER_LABELS[o.courier]?.label : 'Еконт',
          STATUS_LABELS[o.status]?.label,
          ot ? OFFER_META[ot].label : '—',
          (o as any).has_post_purchase_upsell ? 'Да' : '—',
          (o as any).discord_sent ? 'Да' : 'Не',
          orderSource(o) || '—',
          o.utm_campaign || '',
          Number(o.total).toFixed(2),
          new Date(o.created_at).toLocaleDateString('bg-BG'),
        ]
      }),
    ]
    const csv  = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' })
    const a    = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = `orders-${new Date().toISOString().slice(0, 10)}.csv`; a.click()
    toast.success(`Изтеглени ${filtered.length} поръчки`)
  }

  const rowPad = density === 'compact' ? '2px 14px' : '12px 14px'

  return (
    <div style={{ padding: isMobile ? '16px' : '24px 28px' }}>
      <style>{`
        .order-tr { transition: background .1s; cursor: pointer }
        .order-tr:hover td { background: #f9fafb !important }
        .filter-btn { transition: all .15s; cursor: pointer; font-family: inherit }
        .offer-badge {
          display: inline-flex; align-items: center; gap: 3px;
          font-size: 9.5px; font-weight: 800; padding: 2px 7px;
          border-radius: 99px; border: 1px solid; white-space: nowrap;
        }
        .pp-badge {
          display: inline-flex; align-items: center; gap: 3px;
          font-size: 9px; font-weight: 800; padding: 1px 6px;
          border-radius: 5px; background: #fff1f2; color: #dc2626;
          border: 1px solid #fecaca; margin-left: 4px;
        }
        @media (max-width: 767px) {
          .desktop-only { display: none !important; }
        }
        @media (min-width: 768px) {
          .mobile-only { display: none !important; }
        }
      `}</style>

      {/* ── Discord alert banner ── */}
      {discordStats.unsent > 0 && (
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          flexWrap: 'wrap', gap: 10,
          background: 'linear-gradient(135deg, #fff7ed, #fef3c7)',
          border: '1px solid #fde68a', borderRadius: 12,
          padding: '14px 18px', marginBottom: 20,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 20 }}>⚠️</span>
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#92400e' }}>
                {discordStats.unsent} поръчки не са изпратени в Discord
              </div>
              <div style={{ fontSize: 12, color: '#b45309', marginTop: 2 }}>
                Клиентите са затворили страницата преди Discord-ът да е изпратен
              </div>
            </div>
          </div>
          <button
            onClick={sendMissedDiscord}
            disabled={sendingMissed}
            style={{
              background: sendingMissed ? '#d97706' : 'linear-gradient(135deg,#d97706,#b45309)',
              color: '#fff', border: 'none', borderRadius: 9,
              padding: '10px 18px', cursor: sendingMissed ? 'default' : 'pointer',
              fontFamily: 'inherit', fontSize: 13, fontWeight: 700,
              display: 'flex', alignItems: 'center', gap: 7,
              opacity: sendingMissed ? .7 : 1,
              boxShadow: '0 2px 8px rgba(180,83,9,.3)',
              whiteSpace: 'nowrap' as const,
            }}>
            {sendingMissed
              ? <><span style={{ animation: 'spin 1s linear infinite', display: 'inline-block' }}>⏳</span> Изпраща се...</>
              : <>📣 Изпрати {discordStats.unsent} в Discord</>
            }
          </button>
        </div>
      )}

      {discordStats.unsent === 0 && orders.length > 0 && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8,
          background: '#f0fdf4', border: '1px solid #bbf7d0',
          borderRadius: 10, padding: '10px 16px', marginBottom: 16,
          fontSize: 13, color: '#065f46',
        }}>
          <span>✅</span>
          <span><strong>Всички поръчки</strong> са изпратени в Discord</span>
        </div>
      )}

      <details style={{ marginBottom: 12 }}>
        <summary style={{ cursor: 'pointer', fontSize: 13, fontWeight: 700, color: '#6b7280', marginBottom: 8 }}>Статистики за продукти и оферти</summary>
        <ProductStatsSection orders={orders} formatPrice={formatPrice} />
      {/* ── Offer performance cards ── */}
      {offerStats.total > 0 && (
        <div style={{ display: 'flex', gap: 10, marginBottom: 20, flexWrap: 'wrap' }}>
          {[
            { label: '📣 С ОФЕРТА',      value: offerStats.total,      sub: 'поръчки',            bg: 'linear-gradient(135deg,#7c3aed,#6d28d9)' },
            { label: '⚡ POST-PURCHASE', value: offerStats.postPurch,  sub: 'след поръчка',        bg: 'linear-gradient(135deg,#dc2626,#b91c1c)' },
            { label: '⬆️ ЪПСЕЛ',        value: offerStats.cartUpsell, sub: 'в количката',         bg: 'linear-gradient(135deg,#7c3aed,#5b21b6)' },
            { label: '🔀 КРОС-СЕЛ',     value: offerStats.crossSell,  sub: 'допълващ продукт',    bg: 'linear-gradient(135deg,#0369a1,#1d4ed8)' },
          ].map(card => (
            <div key={card.label} style={{ flex: '1 1 110px', minWidth: 110, background: card.bg, borderRadius: 12, padding: '12px 14px', color: '#fff' }}>
              <div style={{ fontSize: 9, opacity: .75, fontWeight: 700, marginBottom: 3, textTransform: 'uppercase' as const, letterSpacing: '.04em' }}>{card.label}</div>
              <div style={{ fontSize: 26, fontWeight: 900, lineHeight: 1 }}>{card.value}</div>
              <div style={{ fontSize: 10, opacity: .65, marginTop: 2 }}>{card.sub}</div>
            </div>
          ))}
          <div style={{ flex: '1 1 110px', minWidth: 110, background: 'linear-gradient(135deg,#059669,#047857)', borderRadius: 12, padding: '12px 14px', color: '#fff' }}>
            <div style={{ fontSize: 9, opacity: .75, fontWeight: 700, marginBottom: 3, textTransform: 'uppercase' as const, letterSpacing: '.04em' }}>💶 ОТ ОФЕРТИ</div>
            <div style={{ fontSize: 18, fontWeight: 900, lineHeight: 1 }}>{formatPrice(offerStats.offerRevenue)}</div>
            <div style={{ fontSize: 10, opacity: .65, marginTop: 2 }}>{offerStats.revenueShare}% от общия</div>
          </div>
          <div style={{ flex: '1 1 110px', minWidth: 110, background: '#f9fafb', border: '1px solid #e5e7eb', borderRadius: 12, padding: '12px 14px' }}>
            <div style={{ fontSize: 9, color: '#9ca3af', fontWeight: 700, marginBottom: 3, textTransform: 'uppercase' as const, letterSpacing: '.04em' }}>📊 КОНВЕРСИЯ</div>
            <div style={{ fontSize: 26, fontWeight: 900, color: '#7c3aed', lineHeight: 1 }}>{offerStats.offerRate}%</div>
            <div style={{ marginTop: 8, background: '#e9d5ff', borderRadius: 99, height: 4, overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${offerStats.offerRate}%`, background: '#7c3aed', borderRadius: 99, transition: 'width .6s' }} />
            </div>
          </div>
        </div>
      )}

      </details>

      <CallQueueCard onOpenCustomer={(phone) => setCustomerPhone(phone)} maxVisible={3} />

      {/* ── Header ── */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 16, gap: 12, flexWrap: 'wrap' as const }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text)', letterSpacing: '-.02em', margin: 0 }}>Поръчки</h1>
          <p style={{ fontSize: 13, color: 'var(--muted)', marginTop: 2 }}>
            {filtered.length} резултата · <strong style={{ color: '#16a34a' }}>{formatPrice(totalRevenue)}</strong> приход
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' as const }}>
          {/* Density toggle — desktop only */}
          <div className="desktop-only" style={{ display: 'flex', background: '#f3f4f6', borderRadius: 8, padding: 3, gap: 2 }}>
            {(['comfortable', 'compact'] as const).map(d => (
              <button key={d} onClick={() => setDensity(d)} style={{
                padding: '5px 10px', borderRadius: 6, border: 'none', fontFamily: 'inherit', fontSize: 11, fontWeight: 600, cursor: 'pointer',
                background: density === d ? '#fff' : 'transparent',
                color: density === d ? '#111' : '#9ca3af',
                boxShadow: density === d ? '0 1px 3px rgba(0,0,0,.1)' : 'none',
              }}>
                {d === 'comfortable' ? '⬛ Комфортен' : '▪ Компактен'}
              </button>
            ))}
          </div>
          <input placeholder="🔍 Търси..."
            value={search} onChange={e => { setSearch(e.target.value); setPage(1); setChecked(new Set()) }}
            style={{ padding: '9px 14px', border: '1px solid var(--border)', borderRadius: 9, fontFamily: 'inherit', fontSize: 16, width: isMobile ? '100%' : 260, background: '#fff', color: 'var(--text)', outline: 'none' }}
            onFocus={e => e.target.style.borderColor = '#2d6a4f'}
            onBlur={e => e.target.style.borderColor = 'var(--border)'}
          />
          <button onClick={exportCSV} className="desktop-only" style={{ background: '#fff', border: '1px solid var(--border)', borderRadius: 8, padding: '9px 14px', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, color: 'var(--text)', whiteSpace: 'nowrap' as const }}>
            ↓ CSV
          </button>
        </div>
      </div>

      {/* ── Date range filter ── */}
      <div style={{ marginBottom: 10 }}>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' as const, alignItems: 'center' }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: '#9ca3af', marginRight: 2 }}>📅</span>
          {([
            { key: 'all',    label: 'Всички дати' },
            { key: 'today',  label: 'Днес'   },
            { key: '7d',     label: '7 дни'  },
            { key: '30d',    label: '30 дни' },
            { key: '90d',    label: '3 мес'  },
            { key: 'custom', label: '📅 По дати' },
          ] as const).map(opt => {
            const isActive = datePreset === opt.key
            return (
              <button key={opt.key} className="filter-btn"
                onClick={() => {
                  setDatePreset(opt.key)
                  setPage(1)
                  setChecked(new Set())
                  if (opt.key === 'custom') {
                    if (!dateFrom) setDateFrom(bgNDaysAgo(29))
                    if (!dateTo)   setDateTo(todayBg)
                    setShowDatePicker(true)
                  } else {
                    setShowDatePicker(false)
                  }
                }}
                style={{
                  padding: '4px 11px', borderRadius: 99, fontSize: 11, fontWeight: isActive ? 700 : 500,
                  border: `1px solid ${isActive ? '#1b4332' : 'var(--border)'}`,
                  background: isActive ? '#1b4332' : '#fff',
                  color: isActive ? '#fff' : 'var(--muted)',
                  whiteSpace: 'nowrap' as const,
                }}>
                {opt.label}
              </button>
            )
          })}
          {/* Active range label */}
          {datePreset !== 'all' && datePreset !== 'custom' && (
            <span style={{ fontSize: 11, color: '#6b7280', marginLeft: 4, fontStyle: 'italic' }}>
              {datePreset === 'today'
                ? todayBg.split('-').reverse().slice(0,2).join('.')
                : `${activeDateRange.start?.slice(5).split('-').reverse().join('.')} – ${activeDateRange.end?.slice(5).split('-').reverse().join('.')}`
              }
            </span>
          )}
        </div>

        {/* Custom picker */}
        {datePreset === 'custom' && showDatePicker && (
          <div style={{
            display: 'flex', gap: 10, marginTop: 8, flexWrap: 'wrap' as const, alignItems: 'center',
            background: '#f9fafb', border: '1px solid #e5e7eb', borderRadius: 10,
            padding: '10px 14px',
          }}>
            <label style={{ fontSize: 11, fontWeight: 600, color: '#374151', display: 'flex', alignItems: 'center', gap: 6 }}>
              От:
              <input type="date" value={dateFrom} max={dateTo || todayBg}
                onChange={e => { setDateFrom(e.target.value); setPage(1); setChecked(new Set()) }}
                style={{ padding: '5px 9px', borderRadius: 7, border: '1px solid #d1d5db', fontFamily: 'inherit', fontSize: 12, color: '#111', background: '#fff', outline: 'none', cursor: 'pointer' }}
              />
            </label>
            <label style={{ fontSize: 11, fontWeight: 600, color: '#374151', display: 'flex', alignItems: 'center', gap: 6 }}>
              До:
              <input type="date" value={dateTo} min={dateFrom} max={todayBg}
                onChange={e => { setDateTo(e.target.value); setPage(1); setChecked(new Set()) }}
                style={{ padding: '5px 9px', borderRadius: 7, border: '1px solid #d1d5db', fontFamily: 'inherit', fontSize: 12, color: '#111', background: '#fff', outline: 'none', cursor: 'pointer' }}
              />
            </label>
            <button onClick={() => setShowDatePicker(false)}
              style={{ padding: '5px 12px', borderRadius: 7, border: 'none', background: '#1b4332', color: '#fff', fontFamily: 'inherit', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
              ✓ Приложи
            </button>
            {/* Shortcuts */}
            {([
              { label: 'Тази сед.',  from: bgNDaysAgo(new Date().getDay() === 0 ? 6 : new Date().getDay() - 1), to: todayBg },
              { label: 'Този мес.',  from: todayBg.slice(0, 7) + '-01', to: todayBg },
            ]).map(s => (
              <button key={s.label}
                onClick={() => { setDateFrom(s.from); setDateTo(s.to); setPage(1) }}
                style={{ padding: '3px 9px', borderRadius: 99, fontSize: 10, fontWeight: 600, border: '1px solid #d1fae5', background: '#ecfdf5', color: '#065f46', cursor: 'pointer', fontFamily: 'inherit' }}>
                {s.label}
              </button>
            ))}
            <button onClick={() => { setDatePreset('all'); setShowDatePicker(false); setPage(1) }}
              style={{ padding: '3px 9px', borderRadius: 99, fontSize: 10, fontWeight: 600, border: '1px solid #fee2e2', background: '#fef2f2', color: '#dc2626', cursor: 'pointer', fontFamily: 'inherit' }}>
              ✕ Изчисти
            </button>
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: 5, marginBottom: 8, flexWrap: 'wrap' as const, alignItems: 'center' }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: '#6b7280' }}>👤 Клиенти:</span>
        {(Object.keys(VIEWS) as ViewKey[]).map(k => (
          <button key={k} onClick={() => pickView(k)} aria-pressed={view === k}
            style={{ padding: '5px 12px', borderRadius: 99, border: '1px solid var(--border)', cursor: 'pointer', fontSize: 12, fontWeight: 700,
              background: view === k ? '#2d6a4f' : '#fff', color: view === k ? '#fff' : '#374151' }}>
            {VIEWS[k].label}
          </button>
        ))}
        {byCustomer && <span style={{ fontSize: 12, color: '#6b7280' }}>Клиенти в списъка: {filtered.length} (по един ред, с последната поръчка)</span>}
        {crmFailed && <span style={{ fontSize: 12, color: '#991b1b' }}>Данните за обажданията не се заредиха. Презареди страницата.</span>}
      </div>

      {/* ── Status filter tabs ── */}
      <div style={{ display: 'flex', gap: 5, marginBottom: 8, flexWrap: 'wrap' as const, overflowX: isMobile ? 'auto' : 'visible' }}>
        {ORDER_STATUSES.map(s => {
          const count    = orders.filter(o => s === 'all' ? true : o.status === s).length
          const cfg      = s !== 'all' ? STATUS_LABELS[s] : null
          const isActive = filter === s
          return (
            <button key={s} className="filter-btn"
              onClick={() => { setFilter(s); setPage(1); setChecked(new Set()) }}
              style={{
                padding: '6px 11px', borderRadius: 99, fontSize: 12, fontWeight: 500,
                border: `1px solid ${isActive && cfg ? cfg.color + '55' : 'var(--border)'}`,
                background: isActive ? (cfg ? cfg.bg : '#111') : '#fff',
                color: isActive ? (cfg ? cfg.color : '#fff') : 'var(--muted)',
                display: 'flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' as const,
              }}>
              {s === 'all' ? 'Всички' : cfg?.label}
              <span style={{ background: 'rgba(0,0,0,.08)', borderRadius: 99, padding: '1px 5px', fontSize: 10 }}>{count}</span>
            </button>
          )
        })}
      </div>

      {/* ── Offer + Discord filter row ── */}
      <div style={{ display: 'flex', gap: 5, marginBottom: 14, flexWrap: 'wrap' as const, alignItems: 'center' }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: '#9ca3af', marginRight: 2 }}>📣</span>
        {([
          { key: 'all',           label: 'Всички',           color: '#6b7280', bg: '#f3f4f6' },
          { key: 'has_offer',     label: '✨ С оферта',       color: '#7c3aed', bg: '#f5f3ff' },
          { key: 'post_purchase', label: '⚡ Post-purchase',  color: '#dc2626', bg: '#fff1f2' },
          { key: 'cart_upsell',   label: '⬆️ Ъпсел',         color: '#7c3aed', bg: '#f5f3ff' },
          { key: 'cross_sell',    label: '🔀 Крос-сел',       color: '#1d4ed8', bg: '#eff6ff' },
        ] as const).map(opt => (
          <button key={opt.key} className="filter-btn"
            onClick={() => { setOfferFilter(opt.key); setPage(1); setChecked(new Set()) }}
            style={{
              padding: '4px 10px', borderRadius: 99, fontSize: 11.5, cursor: 'pointer',
              border: `1px solid ${offerFilter === opt.key ? opt.color + '55' : 'var(--border)'}`,
              background: offerFilter === opt.key ? opt.bg : '#fff',
              fontWeight: offerFilter === opt.key ? 700 : 500,
              color: offerFilter === opt.key ? opt.color : 'var(--muted)',
              whiteSpace: 'nowrap' as const,
            }}>
            {opt.label}
          </button>
        ))}

        {/* Discord filter */}
        <span style={{ fontSize: 11, fontWeight: 700, color: '#9ca3af', marginLeft: 8, marginRight: 2 }}>📣 Discord:</span>
        {([
          { key: 'all',    label: 'Всички' },
          { key: 'sent',   label: '🟢 Изпратени' },
          { key: 'unsent', label: '🟡 Пропуснати' },
        ] as const).map(opt => (
          <button key={opt.key} className="filter-btn"
            onClick={() => { setDiscordFilter(opt.key); setPage(1); setChecked(new Set()) }}
            style={{
              padding: '4px 10px', borderRadius: 99, fontSize: 11.5, cursor: 'pointer',
              border: `1px solid ${discordFilter === opt.key ? '#2d6a4f55' : 'var(--border)'}`,
              background: discordFilter === opt.key ? '#f0fdf4' : '#fff',
              fontWeight: discordFilter === opt.key ? 700 : 500,
              color: discordFilter === opt.key ? '#065f46' : 'var(--muted)',
              whiteSpace: 'nowrap' as const,
            }}>
            {opt.label}
          </button>
        ))}

        {/* ✅ v13 — филтър по източник */}
        <span style={{ fontSize: 11, fontWeight: 700, color: '#9ca3af', marginLeft: 8, marginRight: 2 }}>🧭 Източник:</span>
        <select value={sourceFilter}
          onChange={e => { setSourceFilter(e.target.value); setPage(1); setChecked(new Set()) }}
          style={{
            padding: '4px 10px', borderRadius: 99, fontSize: 11.5, cursor: 'pointer', fontFamily: 'inherit',
            border: `1px solid ${sourceFilter !== 'all' ? '#2d6a4f55' : 'var(--border)'}`,
            background: sourceFilter !== 'all' ? '#f0fdf4' : '#fff',
            color: sourceFilter !== 'all' ? '#065f46' : 'var(--muted)',
            fontWeight: sourceFilter !== 'all' ? 700 : 500, outline: 'none',
          }}>
          <option value="all">Всички ({orders.length})</option>
          {sourceOptions.list.map(([src, cnt]) => (
            <option key={src} value={src}>{sourceMeta(src).icon} {sourceMeta(src).label} ({cnt})</option>
          ))}
          {sourceOptions.none > 0 && <option value="__none">— без данни ({sourceOptions.none})</option>}
        </select>
      </div>

      {/* ── Bulk bar ── */}
      {checked.size > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 10, padding: '10px 14px', flexWrap: 'wrap' as const }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: '#065f46' }}>{checked.size} избрани</span>
          <select value={bulkStatus} onChange={e => setBulkStatus(e.target.value)}
            style={{ padding: '6px 12px', border: '1px solid #bbf7d0', borderRadius: 8, fontFamily: 'inherit', fontSize: 16, outline: 'none', background: '#fff' }}>
            <option value="">— Смени статус —</option>
            {Object.entries(STATUS_LABELS).map(([key, cfg]) => <option key={key} value={key}>{cfg.label}</option>)}
          </select>
          <button onClick={applyBulk} disabled={!bulkStatus || bulkLoading}
            style={{ background: '#065f46', color: '#fff', border: 'none', borderRadius: 8, padding: '7px 16px', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 700, opacity: (!bulkStatus || bulkLoading) ? .5 : 1 }}>
            {bulkLoading ? 'Обновява...' : '✓ Приложи'}
          </button>
          {checked.size < filtered.length && (
            <button onClick={selectAllFiltered}
              style={{ background: '#fff', border: '1px solid #bbf7d0', borderRadius: 8, padding: '7px 12px', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, color: '#065f46', fontWeight: 600 }}>
              Избери всички {filtered.length}
            </button>
          )}
          <button onClick={() => setToDelete(orders.filter(o => checked.has(o.id)))}
            style={{ background: '#dc2626', color: '#fff', border: 'none', borderRadius: 8, padding: '7px 16px', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 700 }}>
            🗑 Изтрий {checked.size}
          </button>
          <button onClick={() => setChecked(new Set())}
            style={{ background: 'transparent', border: '1px solid #bbf7d0', borderRadius: 8, padding: '7px 12px', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, color: '#6b7280' }}>
            Изчисти
          </button>
        </div>
      )}

      {/* ── MOBILE: карти ── */}
      <div className="mobile-only" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {paginated.length === 0 && (
          <div style={{ textAlign: 'center', color: 'var(--muted)', padding: 48, fontSize: 14 }}>
            <div style={{ fontSize: 32, marginBottom: 8 }}>🔍</div>Няма поръчки
          </div>
        )}
        {paginated.map(o => (
          <div key={o.id}>
            <OrderCard o={o as any} onOpen={() => setSelected(o)}
              onOpenCustomer={() => setCustomerPhone(o.customer_phone)}
              orderCount={getOrderCount(o.customer_phone)}
              formatPrice={formatPrice} />
            {byCustomer && <div style={{ padding: '4px 4px 12px' }}>
              {customerLine(o.customer_phone)}
              <CallButtons phone={o.customer_phone} name={o.customer_name} city={o.customer_city} />
            </div>}
          </div>
        ))}
      </div>

      {/* ── DESKTOP: таблица ── */}
      <div className="desktop-only" style={{ background: '#fff', border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5, minWidth: 750 }}>
            <thead>
              <tr>
                <th style={{ width: 40, padding: '11px 14px', background: '#f9fafb', borderBottom: '1px solid var(--border)' }}>
                  <input type="checkbox" checked={checked.size === paginated.length && paginated.length > 0} onChange={toggleAll} style={{ cursor: 'pointer' }} />
                </th>
                <SortTh label="Номер"  field="date"   sort={sort} dir={sortDir} onSort={handleSort} />
                <SortTh label="Клиент" field="name"   sort={sort} dir={sortDir} onSort={handleSort} />
                <th style={{ padding: '11px 14px', textAlign: 'left' as const, fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase' as const, letterSpacing: '.05em', borderBottom: '1px solid var(--border)', background: '#f9fafb', whiteSpace: 'nowrap' as const }}>Куриер</th>
                <SortTh label="Статус" field="status" sort={sort} dir={sortDir} onSort={handleSort} />
{hasOffers && <th style={{ padding: '11px 14px', textAlign: 'left' as const, fontSize: 11, fontWeight: 700, color: '#7c3aed', textTransform: 'uppercase' as const, letterSpacing: '.05em', borderBottom: '1px solid var(--border)', background: '#f9fafb', whiteSpace: 'nowrap' as const }}>📣 Оферта</th>}
{hasSource && <th style={{ padding: '11px 14px', textAlign: 'left' as const, fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase' as const, letterSpacing: '.05em', borderBottom: '1px solid var(--border)', background: '#f9fafb', whiteSpace: 'nowrap' as const }}>🧭 Източник</th>}
                <th style={{ padding: '11px 14px', textAlign: 'center' as const, fontSize: 11, fontWeight: 700, color: '#5865F2', textTransform: 'uppercase' as const, letterSpacing: '.05em', borderBottom: '1px solid var(--border)', background: '#f9fafb', whiteSpace: 'nowrap' as const }}>Discord</th>
                <SortTh label="Сума"   field="total"  sort={sort} dir={sortDir} onSort={handleSort} />
                <SortTh label="Дата"   field="date"   sort={sort} dir={sortDir} onSort={handleSort} />
              </tr>
            </thead>
            <tbody>
              {paginated.length === 0 && (
                <tr><td colSpan={10} style={{ textAlign: 'center' as const, color: 'var(--muted)', padding: 48, fontSize: 14 }}>
                  <div style={{ fontSize: 32, marginBottom: 8 }}>🔍</div>Няма поръчки
                </td></tr>
              )}
              {paginated.map(o => {
                const offerTypes  = getOfferTypes(o)
                const offerType   = offerTypes[0] ?? null
                const offerM      = offerType ? OFFER_META[offerType] : null
                const hasPP       = offerTypes.includes('post_purchase')
                const discordSent = (o as any).discord_sent ?? true // стари поръчки = true (вече изпратени)
                return (
                  <tr key={o.id} className="order-tr"
                    style={{ background: checked.has(o.id) ? '#f0fdf4' : o.status === 'new' && ageDays(o.created_at) > 2 ? '#fef2f2' : hasPP ? '#fffbfb' : '' }}>
                    <td style={{ padding: rowPad, borderBottom: '1px solid #f5f5f5' }} onClick={e => e.stopPropagation()}>
                      <input type="checkbox" checked={checked.has(o.id)} onChange={() => toggleCheck(o.id)} style={{ cursor: 'pointer' }} />
                    </td>
                    <td style={{ padding: rowPad, borderBottom: '1px solid #f5f5f5' }} onClick={() => setSelected(o)}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                        <span style={{ fontFamily: 'monospace', fontSize: 12, color: 'var(--muted)' }}>{o.order_number}</span>
                        {o.status === 'new' && ageDays(o.created_at) > 2 && <span style={{ fontSize: 11, fontWeight: 700, color: '#b91c1c' }}>чака {ageDays(o.created_at)} дни</span>}
                        {hasPP && offerType !== 'post_purchase' && (
                          <span title="Има добавен post-purchase upsell" style={{ fontSize: 12 }}>⚡</span>
                        )}
                      </div>
                    </td>
                    <td style={{ padding: rowPad, borderBottom: '1px solid #f5f5f5' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' as const }}>
                        <span onClick={e => { e.stopPropagation(); setCustomerPhone(o.customer_phone) }}
                          title="Виж клиентски профил"
                          style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', cursor: 'pointer', textDecoration: 'underline', textDecorationColor: '#e5e7eb', textUnderlineOffset: 2 }}>
                          {o.customer_name}
                        </span>
                        {getOrderCount(o.customer_phone) > 1 && (
                          <span style={{ fontSize: 10, fontWeight: 700, color: '#1b4332', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 99, padding: '0px 6px' }}>
                            ×{getOrderCount(o.customer_phone)}
                          </span>
                        )}
                      </div>
                      {density === 'comfortable' && <div style={{ fontSize: 11, color: 'var(--muted)' }} onClick={() => setSelected(o)}>{o.customer_phone}</div>}
                      {byCustomer && <>
                        {customerLine(o.customer_phone)}
                        <div style={{ display: 'flex', marginTop: 4 }}><CallButtons phone={o.customer_phone} name={o.customer_name} city={o.customer_city} /></div>
                      </>}
                    </td>
                    <td style={{ padding: rowPad, borderBottom: '1px solid #f5f5f5', fontSize: 12, color: '#6b7280' }} onClick={() => setSelected(o)}>
                      {o.courier ? COURIER_LABELS[o.courier]?.label : 'Еконт'}
                    </td>
                    <td style={{ padding: rowPad, borderBottom: '1px solid #f5f5f5' }} onClick={e => e.stopPropagation()}>
                      <InlineStatusSelect order={o} onStatusChange={onStatusChange} />
                    </td>
                    {/* Offer badge — показваме ВСИЧКИ оферти */}
                    {hasOffers && <td style={{ padding: rowPad, borderBottom: '1px solid #f5f5f5' }} onClick={() => setSelected(o)}>
                      {offerTypes.length > 0 ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' as const }}>
                          {offerTypes.map(ot => {
                            const m = OFFER_META[ot]
                            return (
                              <span key={ot} className="offer-badge" style={{ background: m.bg, color: m.color, borderColor: m.border }}>
                                {m.icon} {m.label}
                              </span>
                            )
                          })}
                        </div>
                      ) : (
                        <span style={{ fontSize: 11, color: '#d1d5db' }}>—</span>
                      )}
                    </td>}
                    {/* Източник */}
                    {hasSource && <td style={{ padding: rowPad, borderBottom: '1px solid #f5f5f5' }} onClick={() => setSelected(o)}>
                      <SourceBadge o={o} />
                    </td>}
                    {/* Discord column */}
                    <td style={{ padding: rowPad, borderBottom: '1px solid #f5f5f5', textAlign: 'center' as const }} onClick={() => setSelected(o)}>
                      <span
                        title={discordSent ? 'Изпратено в Discord ✅' : 'НЕ е изпратено в Discord ⚠️'}
                        style={{
                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                          width: 22, height: 22, borderRadius: '50%',
                          background: discordSent ? '#dcfce7' : '#fef3c7',
                          fontSize: 12,
                        }}>
                        {discordSent ? '✅' : '⚠️'}
                      </span>
                    </td>
                    <td style={{ padding: rowPad, borderBottom: '1px solid #f5f5f5', fontWeight: 700, textAlign: 'right' as const, color: '#16a34a', whiteSpace: 'nowrap' as const }} onClick={() => setSelected(o)}>
                      {formatPrice(o.total)}
                    </td>
                    <td style={{ padding: rowPad, borderBottom: '1px solid #f5f5f5', fontSize: 12, color: 'var(--muted)', whiteSpace: 'nowrap' as const }} onClick={() => setSelected(o)}>
                      {new Date(o.created_at).toLocaleDateString('bg-BG', { day: '2-digit', month: 'short' })}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Pagination ── */}
      {totalPages > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 18, flexWrap: 'wrap' }}>
          <button disabled={page === 1} onClick={() => setPage(p => p - 1)}
            style={{ padding: '7px 16px', border: '1px solid var(--border)', borderRadius: 8, background: '#fff', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, opacity: page === 1 ? .4 : 1 }}>
            ← Назад
          </button>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {(() => {
              // ✅ Smart pagination: показва всички ако <= 7, иначе current ± 2 + first/last
              if (totalPages <= 7) {
                return Array.from({ length: totalPages }, (_, i) => i + 1)
              }
              const pages = new Set([1, totalPages, page, page-1, page-2, page+1, page+2].filter(p => p >= 1 && p <= totalPages))
              return Array.from(pages).sort((a,b) => a-b).reduce<(number|'...')[]>((acc, p, i, arr) => {
                if (i > 0 && p - (arr[i-1] as number) > 1) acc.push('...')
                acc.push(p)
                return acc
              }, [])
            })().map((p, i) => p === '...'
              ? <span key={`e${i}`} style={{ width:32, textAlign:'center', color:'#9ca3af', fontSize:13, lineHeight:'32px' }}>…</span>
              : <button key={p} onClick={() => setPage(p as number)}
                  style={{ width: 32, height: 32, borderRadius: 8, border: '1px solid var(--border)', fontFamily: 'inherit', fontSize: 13, cursor: 'pointer',
                    background: page === p ? '#1b4332' : '#fff', color: page === p ? '#fff' : 'var(--text)', fontWeight: page === p ? 700 : 400 }}>
                  {p}
                </button>
            )}
          </div>
          <button disabled={page === totalPages} onClick={() => setPage(p => p + 1)}
            style={{ padding: '7px 16px', border: '1px solid var(--border)', borderRadius: 8, background: '#fff', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, opacity: page === totalPages ? .4 : 1 }}>
            Напред →
          </button>
        </div>
      )}

      {selected && (
        <OrderModal order={selected} onClose={() => setSelected(null)}
          onStatusChange={async (id, status) => {
            await onStatusChange(id, status)
            setSelected(prev => prev ? { ...prev, status: status as Order['status'] } : null)
          }}
          onPaymentChange={async (id, ps) => {
            await onPaymentChange(id, ps)
            setSelected(prev => prev ? { ...prev, payment_status: ps as Order['payment_status'] } : null)
          }}
          onOpenCustomer={(phone) => setCustomerPhone(phone)}
          onDelete={(order) => setToDelete([order])}
        />
      )}

      {toDelete && (
        <DeleteOrdersDialog
          orders={toDelete}
          onClose={() => setToDelete(null)}
          onDeleted={handleDeleted}
        />
      )}

      {customerPhone && (
        <CustomerProfileModal
          phone={customerPhone}
          onClose={() => setCustomerPhone(null)}
          onOpenOrder={(order) => setSelected(order)}
        />
      )}
    </div>
  )
}
