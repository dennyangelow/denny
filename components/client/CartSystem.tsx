'use client'
// components/client/CartSystem.tsx — (+ колички само с телефон) v16
// ✅ v16: имейлът е след офиса на Еконт (по желание); при фактура се мести в нея и е задължителен.
//    Абонамент за подобни продукти с възможност за отказ (чл. 261, ал. 2 ЗЕС).
// ✅ v15: подсказка при сгрешен домейн на имейла.
// ✅ v14: поръчката получава източник и когато линкът няма UTM (referrer / приложение / първи досег до 30 дни) —
//    виж lib/traffic-source.ts. Явните UTM имат предимство, както досега.
// ✅ НОВО: cart:add event listener → OwnProduktClient изпраща CartItem директно
//    (CartSystem е единственият owner на state — без директен localStorage от product)
// ✅ Econt cities regex разширен: поддържа цифри и () в имена на градове
// ✅ TypeScript: всички `any` заменени с конкретни типове
// ✅ AtlasProduct: добавени seo_title/seo_description/image_alt за TS съвместимост
// ✅ Всички предишни fix-ове от v12

import React, { useState, useCallback, useEffect, useRef, useMemo } from 'react'
import { createPortal } from 'react-dom'
import Image from 'next/image'
import { resolveOrderSource } from '@/lib/traffic-source'
import { mobilePhone } from '@/lib/phone'
import { EmailTypoHint } from '@/components/client/EmailTypoHint'

// ✅ ФИКС: 'Outfit' беше регистриран тук, но CartHeaderButton (винаги видим в
//    header-а на ВСЯКА страница) живее в същия модул — затова Outfit се
//    зареждаше сайтово, дори количката да не е отворена. Мрежовата диагностика
//    показа 718ms critical path latency заради това (шрифтов файл, чакащ зад
//    отделен CSS chunk). Понеже Outfit беше само козметичен избор за drawer-а,
//    маха се изцяло — .cart-drawer вече ползва вече глобално наличния DM Sans.

// ── Детекция на мобилен (≤640px) — синхронна, без flash ──────────────────────
function useIsMobile() {
  const [isMobile, setIsMobile] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)')
    setIsMobile(mq.matches)
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])
  return isMobile
}

// ── Динамично измерване на долния ръб на sticky header ──────────────────────
// ✅ ФИКС (Chrome trace, "Minimize main-thread work" — Style & Layout 3.5s):
// старата версия викаше header.getBoundingClientRect() + offsetHeight на
// ВСЕКИ scroll/resize event — 320 forced synchronous layout-а в рамките на
// 4.3s (медиана 6.4ms между всеки), класически layout-thrashing подпис.
// .site-header е sticky top:0 — реалната му височина/бордър се сменя само
// при resize, mobile-menu toggle или breakpoint смяна (.scrolled класа
// сменя само box-shadow, не height) — никога при обикновен scroll. Затова
// ResizeObserver е точният инструмент: реагира само когато размерът РЕАЛНО
// се е променил, вместо да измерва на всеки пиксел скрол.
function useHeaderBottom() {
  const [bottom, setBottom] = useState(60)
  useEffect(() => {
    const header = document.querySelector('.site-header') as HTMLElement | null
    if (!header) return

    const measure = () => {
      const rect = header.getBoundingClientRect()
      const measured = Math.round(rect.bottom)
      const fallback = header.offsetHeight || 60
      setBottom(Math.max(fallback, measured > 0 ? measured : fallback))
    }

    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(header)
    return () => ro.disconnect()
  }, [])
  return bottom
}

// ─── Econt cities cache key ───────────────────────────────────────────────────
const ECONT_CITIES_SESSION_KEY = 'econt_cities_v1'
const ECONT_CITIES_TTL = 6 * 60 * 60 * 1000 // 6 часа

function loadCitiesFromSession(): EcontCity[] | null {
  try {
    const raw = sessionStorage.getItem(ECONT_CITIES_SESSION_KEY)
    if (!raw) return null
    const { cities, savedAt } = JSON.parse(raw)
    if (Date.now() - savedAt > ECONT_CITIES_TTL) { sessionStorage.removeItem(ECONT_CITIES_SESSION_KEY); return null }
    return Array.isArray(cities) ? cities : null
  } catch { return null }
}

function saveCitiesToSession(cities: EcontCity[]) {
  try { sessionStorage.setItem(ECONT_CITIES_SESSION_KEY, JSON.stringify({ cities, savedAt: Date.now() })) } catch {}
}

// ─── Econt offices session cache ──────────────────────────────────────────────
const ECONT_OFFICES_TTL = 60 * 60 * 1000 // 1 час

function officesCacheKey(cityId: number) { return `econt_offices_v1_${cityId}` }

function loadOfficesFromSession(cityId: number): EcontOffice[] | null {
  try {
    const raw = sessionStorage.getItem(officesCacheKey(cityId))
    if (!raw) return null
    const { offices, savedAt } = JSON.parse(raw)
    if (Date.now() - savedAt > ECONT_OFFICES_TTL) { sessionStorage.removeItem(officesCacheKey(cityId)); return null }
    return Array.isArray(offices) ? offices : null
  } catch { return null }
}

function saveOfficesToSession(cityId: number, offices: EcontOffice[]) {
  try { sessionStorage.setItem(officesCacheKey(cityId), JSON.stringify({ offices, savedAt: Date.now() })) } catch {}
}

// Prefetch градовете веднъж на страницата (singleton promise)
let _citiesPrefetchPromise: Promise<EcontCity[]> | null = null
function prefetchCities(): Promise<EcontCity[]> {
  if (_citiesPrefetchPromise) return _citiesPrefetchPromise
  const cached = loadCitiesFromSession()
  if (cached) { _citiesPrefetchPromise = Promise.resolve(cached); return _citiesPrefetchPromise }
  _citiesPrefetchPromise = fetch('/api/econt/cities')
    .then(r => r.ok ? r.json() : { cities: [] })
    .then(d => {
      const bgOnly = (d.cities || []).filter((c: EcontCity) =>
        /^[\u0400-\u04FF\s\-\.0-9()]+$/.test(c.name)
      )
      saveCitiesToSession(bgOnly)
      return bgOnly
    })
    .catch(() => [])
  return _citiesPrefetchPromise
}

// ─── CartHeaderButton ─────────────────────────────────────────────────────────
export function CartHeaderButton() {
  const [count, setCount] = useState(0)
  useEffect(() => {
    try {
      const raw = localStorage.getItem('denny_cart_v2')
      if (raw) {
        const parsed = JSON.parse(raw)
        const total = Array.isArray(parsed.items)
          ? parsed.items.reduce((s: number, i: { qty?: number; quantity?: number }) => s + (i.qty ?? i.quantity ?? 0), 0) : 0
        setCount(total)
      }
    } catch {}
    const handler = (e: Event) => setCount((e as CustomEvent).detail)
    window.addEventListener('cart:count', handler)
    return () => window.removeEventListener('cart:count', handler)
  }, [])
  return (
    <button
      className={`cart-btn${count > 0 ? ' cart-btn--active' : ''}`}
      onClick={() => window.dispatchEvent(new Event('cart:open'))}
      onMouseEnter={() => prefetchCities()}
      onFocus={() => prefetchCities()}
      aria-label={`Количка${count > 0 ? ` (${count})` : ''}`}
    >
      🛒 Количка
      {count > 0 && <span className="cart-btn-badge">{count}</span>}
    </button>
  )
}

// ─── Типове ───────────────────────────────────────────────────────────────────
// ✅ BundleRequirement / UpsellOffer / MarketingSettings и цялата чиста match-ваща
// логика (offerMatches, computeBundleProgress, isPairingManagedOffer...) вече
// живеят в lib/offers.ts — единствен източник на истина, споделен и с
// OffersShowcase.tsx (homepage + продуктова страница), за да не се разминава
// поведението между количката и промо секциите на страниците.
import type {
  BundleRequirement, UpsellOffer, MarketingSettings,
  OfferVariantLike as ProductVariant,
} from '@/lib/offers'
import { withoutSuperseded } from '@/lib/offers'
import {
  requirementsMet, offerMatches, isSelfRewardBundle, reciprocalOfferLoses,
  computeBundleProgress, bundleHasProgress, offerIsSelfRewardAtOfferLevel,
  isPairingManagedOffer, bundleFulfillmentQty, computeOfferItemPricing,
  selfRewardAvailableQty, computeProportionalRewardSplit, bundleProgressIntoCurrentSet,
  shortProductLabel,
} from '@/lib/offers'
interface AtlasProduct {
  id: string; slug: string; name: string; subtitle: string; desc: string; badge: string; emoji: string; img: string
  price: number; comparePrice: number; priceLabel: string; features: string[]; variants?: ProductVariant[]
  outOfStock?: boolean  // true = продуктът / всички активни варианти са с stock=0
  stock?: number        // директен stock (за продукти без варианти)
  // ✅ SEO полета — генерирани в page.tsx, не се ползват в CartSystem UI
  // но трябват за TypeScript съвместимост при подаване от page.tsx
  image_alt?: string
  seo_title?: string
  seo_description?: string
  seo_keywords?: string
}
interface CartItem {
  productId: string; variantId: string; productName: string; variantLabel: string
  price: number; comparePrice: number; qty: number; emoji: string; img: string; size_liters: number
  fromOffer?: boolean; offerType?: 'cart_upsell' | 'cross_sell' | 'bundle'
  // ── За авто-връщане на нормална цена, ако тригерният продукт бъде премахнат ──
  offerId?: string
  originalPrice?: number
  originalComparePrice?: number
  originalVariantLabel?: string
}
// ─── Фактура ──────────────────────────────────────────────────────────────────
type InvoiceType = 'none' | 'company' | 'person'
interface InvoiceData {
  type: InvoiceType
  // Вътрешно поле за toggle на фактура — не се изпраща към API
  _savedType?: string
  // Фирма
  company_name?:    string
  company_eik?:     string
  company_address?: string
  company_mol?:     string
  company_vat_registered?: boolean  // ДДС регистрация
  company_vat_number?:     string   // BG123456789
  // Физическо лице
  person_names?:   string
  person_egn?:     string
  person_address?: string
  person_phone?:   string
}

interface Props {
  atlasProducts: AtlasProduct[]; shippingPrice: number; freeShippingAbove: number
  siteEmail: string; sitePhone: string; currencySymbol?: string
  /** true → не рендира ProductCard grid (само drawer+ъпсели). Ползва се на продуктова страница. */
  hideProductGrid?: boolean
  /** ✅ SSR-нати маркетинг настройки от page.tsx (същия Promise.all с останалите
   * заявки) — премахва клиентския fetch('/api/marketing') round-trip при mount.
   * Ако липсва (стари извиквания без този prop) — компонентът пада обратно на
   * стария клиентски fetch, за обратна съвместимост. */
  initialMarketingSettings?: MarketingSettings | null
}

// ─── localStorage ─────────────────────────────────────────────────────────────
const CART_KEY = 'denny_cart_v2'
const CART_TTL = 7 * 24 * 60 * 60 * 1000

function loadCartFromStorage(): CartItem[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem(CART_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (Date.now() - (parsed.savedAt || 0) > CART_TTL) { localStorage.removeItem(CART_KEY); return [] }
    return Array.isArray(parsed.items) ? parsed.items : []
  } catch { return [] }
}
function saveCartToStorage(items: CartItem[]) {
  if (typeof window === 'undefined') return
  try { localStorage.setItem(CART_KEY, JSON.stringify({ items, savedAt: Date.now() })) } catch {}
}
function clearCartStorage() {
  if (typeof window === 'undefined') return
  try { localStorage.removeItem(CART_KEY) } catch {}
}
function makeFmt(sym: string) {
  return {
    fmt: (n: number) => n.toFixed(2) + ' ' + sym,
    fmtLiter: (n: number) => n.toFixed(2) + ' ' + sym + '/л',
  }
}
// Връща артикула към нормалната му (недисконтирана) цена и премахва офертните флагове —
// ползва се, когато тригерният продукт е премахнат от количката.
function revertOfferPricing(item: CartItem): CartItem {
  return {
    productId: item.productId,
    variantId: item.variantId,
    productName: item.productName,
    variantLabel: item.originalVariantLabel ?? item.variantLabel,
    price: item.originalPrice ?? item.price,
    comparePrice: item.originalComparePrice ?? item.comparePrice,
    qty: item.qty,
    emoji: item.emoji,
    img: item.img,
    size_liters: item.size_liters,
    // fromOffer / offerType / offerId / original* умишлено НЕ се пренасят — вече е нормален артикул
  }
}

// ✅ Уникален идентификатор за РЕД в количката. Преди — цялата количка беше keyed
// само по variantId, значи МАКСИМУМ 1 ред на вариант можеше да съществува. Затова
// добавяне на безплатен подарък за вариант, който вече имаше платени бройки, се
// сливаше тихо в СЪЩИЯ ред (виждаше само qty+1 на старата пълна цена — подаръкът
// изчезваше). Сега офертен ред (за конкретна оферта) за СЪЩИЯ вариант се пази като
// ОТДЕЛЕН ред — клиентът вижда изрично кои бройки са платени и кои са подарък, без
// никаква блендирана/осреднена цена.
function lineKey(item: Pick<CartItem, 'variantId' | 'fromOffer' | 'offerId'>): string {
  return item.fromOffer ? `${item.variantId}::offer::${item.offerId || ''}` : item.variantId
}
// Слива редове, които (вече) споделят същия lineKey — напр. след revert на офертна
// цена обратно към нормална, докато вече съществуваше отделен обикновен ред за
// същия вариант. Пази данните на ПЪРВИЯ съвпадащ ред, само сумира количеството.
function coalesceLines(items: CartItem[]): CartItem[] {
  const map = new Map<string, CartItem>()
  for (const it of items) {
    const k = lineKey(it)
    const existing = map.get(k)
    map.set(k, existing ? { ...existing, qty: existing.qty + it.qty } : it)
  }
  return Array.from(map.values())
}

// ✅ Замества няколко реда (pool) с новоизчислени редове, запазвайки позицията на
// ПЪРВИЯ съвпадащ ред в масива (вместо да ги трупа накрая) — ползва се от
// количествено-ограниченото "чифтосване" на cross-sell офертите по-долу.
function replacePoolLines(arr: CartItem[], pool: CartItem[], replacement: CartItem[]): CartItem[] {
  const poolSet = new Set(pool)
  let inserted = false
  const result: CartItem[] = []
  for (const item of arr) {
    if (poolSet.has(item)) {
      if (!inserted) { result.push(...replacement); inserted = true }
      continue
    }
    result.push(item)
  }
  if (!inserted) result.push(...replacement)
  return result
}


// ✅ За визуалния таг "🔗 Част от активна оферта" върху ОБИКНОВЕНИ (не офертни) редове,
// които в момента действат като тригер/условие за вече активирана "чифтосваща" оферта —
// за да е ясно на клиента кои продукти "отключват" отстъпката, не само кой е отстъпен.
function computeActiveTriggerVariantIds(ms: MarketingSettings | null, items: CartItem[]): Set<string> {
  const set = new Set<string>()
  if (!ms) return set
  for (const o of ms.offers) {
    if (!isPairingManagedOffer(o, ms.offers)) continue
    // ⚠️ bundleFulfillmentQty() само проверява дали ТРИГЕР условието абстрактно е
    // изпълнено (напр. тригер продуктът присъства) — но НЕ дали офертният/наградният
    // продукт изобщо е в количката. Затова само с тригер продукта, без наградния,
    // тагът грешно се показваше ("Част от оферта" на AMINO, докато базата липсва).
    // Истинският сигнал за "офертата Е активна" е дали РЕАЛНО има ред, оценен по
    // тази оферта в момента — проверяваме директно това.
    const hasActiveReward = items.some(i => i.fromOffer && i.offerId === o.id)
    if (!hasActiveReward) continue
    if (o.trigger_type === 'product_in_cart' && o.trigger_value) {
      items.forEach(i => {
        if (i.productId === o.trigger_value && (!o.trigger_variant_id || i.variantId === o.trigger_variant_id)) set.add(i.variantId)
      })
    } else if (o.trigger_type === 'bundle_requirements') {
      for (const r of (o.bundle_requirements || [])) {
        items.forEach(i => {
          const match = r.product_ids && r.product_ids.length > 0
            ? r.product_ids.includes(i.productId) && (!r.size_liters || Number(i.size_liters) === Number(r.size_liters))
            : i.productId === r.product_id && (!r.variant_id || i.variantId === r.variant_id)
          if (match) set.add(i.variantId)
        })
      }
    }
  }
  return set
}


interface EcontCity   { id: number; name: string; postCode: string; regionName: string }
interface EcontOffice { id: number; code: string; name: string; address: string; phones: string; workingTimeFrom: string; workingTimeTo: string }

// ─── EcontOfficePicker ────────────────────────────────────────────────────────
// ─── Запомнени данни: пазят се САМО в браузъра на клиента ───────────────────
// Нарочно не търсим клиент по телефон на сървъра — така чужд човек би видял адреса му.
const CUSTOMER_KEY = 'da_customer_v1'
// фактурата се помни без ЕГН — него клиентът пише всеки път
interface SavedCustomer { name: string; phone: string; email: string; econt?: { city: EcontCity; office: EcontOffice }; invoice?: InvoiceData }
function loadCustomer(): SavedCustomer | null {
  try {
    const d = JSON.parse(localStorage.getItem(CUSTOMER_KEY) || 'null')
    return d && typeof d.phone === 'string' ? d : null
  } catch { return null }
}

function EcontOfficePicker({ initial, onSelect, onPick }: {
  initial?: SavedCustomer['econt']
  onPick: (econt: SavedCustomer['econt']) => void
  onSelect: (city: string, office: string, officeCode: string) => void
}) {
  const [cityQuery, setCityQuery]         = useState(initial?.city.name ?? '')
  const [cities, setCities]               = useState<EcontCity[]>([])
  const [citiesLoading, setCitiesLoading] = useState(false)
  const [citiesLoaded, setCitiesLoaded]   = useState(false)
  const [showCities, setShowCities]       = useState(false)
  const [selectedCity, setSelectedCity]   = useState<EcontCity | null>(initial?.city ?? null)

  const [offices, setOffices]               = useState<EcontOffice[]>([])
  const [officesLoading, setOfficesLoading] = useState(false)
  const [selectedOffice, setSelectedOffice] = useState<EcontOffice | null>(initial?.office ?? null)
  const [officeQuery, setOfficeQuery]       = useState('')
  const [showOffices, setShowOffices]       = useState(false)

  const cityRef   = useRef<HTMLDivElement>(null)
  const officeRef = useRef<HTMLDivElement>(null)

  // Зареждаме градовете — използваме prefetch/session cache (instant ако вече е заредено)
  useEffect(() => {
    if (citiesLoaded) return
    const cached = loadCitiesFromSession()
    if (cached && cached.length > 0) {
      setCities(cached); setCitiesLoaded(true); return
    }
    setCitiesLoading(true)
    prefetchCities()
      .then(bgOnly => { setCities(bgOnly); setCitiesLoaded(true) })
      .finally(() => setCitiesLoading(false))
  }, [citiesLoaded])

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (!cityRef.current?.contains(e.target as Node))   setShowCities(false)
      if (!officeRef.current?.contains(e.target as Node)) setShowOffices(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  useEffect(() => {
    if (!selectedCity) return
    // ✅ Нулираме веднага — да не останат офисите от предишния град
    setOffices([])
    setOfficeQuery('')

    // Проверяваме session cache — кешираме и ПРАЗЕН резултат (няма офиси)
    const cacheKey = officesCacheKey(selectedCity.id)
    try {
      const raw = sessionStorage.getItem(cacheKey)
      if (raw) {
        const { offices: cachedOffices, savedAt } = JSON.parse(raw)
        if (Date.now() - savedAt <= ECONT_OFFICES_TTL) {
          setOffices(Array.isArray(cachedOffices) ? cachedOffices : [])
          return
        } else {
          sessionStorage.removeItem(cacheKey)
        }
      }
    } catch {}

    setOfficesLoading(true)
    // ✅ Подаваме и cityName за по-прецизен резултат от Еконт
    fetch(`/api/econt/offices?cityId=${selectedCity.id}&cityName=${encodeURIComponent(selectedCity.name)}`)
      .then(r => r.ok ? r.json() : { offices: [] })
      .then(d => {
        const list = d.offices || []
        // Кешираме — включително празен масив
        try { sessionStorage.setItem(cacheKey, JSON.stringify({ offices: list, savedAt: Date.now() })) } catch {}
        setOffices(list)
      })
      .catch(() => setOffices([]))
      .finally(() => setOfficesLoading(false))
  }, [selectedCity])

  // запомненият офис може вече да е затворен
  useEffect(() => {
    if (selectedOffice && offices.length && !offices.some(o => o.code === selectedOffice.code)) {
      setSelectedOffice(null); onPick(undefined); onSelect('', '', '')
    }
  }, [offices]) // eslint-disable-line react-hooks/exhaustive-deps

  const filteredCities = cityQuery.length >= 1
    ? cities.filter(c =>
        c.name.toLowerCase().startsWith(cityQuery.toLowerCase()) ||
        c.postCode?.startsWith(cityQuery)
      ).slice(0, 30)
    : []

  // ✅ ПОПРАВКА: Показваме всички офиси — без .slice(0,40) ограничение
  // Само при търсене слайсваме до 100 за перформанс
  const filteredOffices = officeQuery.trim().length >= 1
    ? offices.filter(o =>
        o.name.toLowerCase().includes(officeQuery.toLowerCase()) ||
        o.address.toLowerCase().includes(officeQuery.toLowerCase())
      ).slice(0, 100)
    : offices

  const handleCitySelect = (city: EcontCity) => {
    if (city.id !== selectedCity?.id) { setSelectedOffice(null); onPick(undefined); onSelect('', '', '') }
    setSelectedCity(city); setCityQuery(city.name); setShowCities(false)
  }

  const handleOfficeSelect = (office: EcontOffice) => {
    setSelectedOffice(office); setOfficeQuery(''); setShowOffices(false)
    if (selectedCity) {
      onPick({ city: selectedCity, office })
      onSelect(selectedCity.name, `Офис Еконт: ${office.name}, ${office.address}`, office.code)
    }
  }

  const resetCity = () => {
    setSelectedCity(null); setCityQuery('')
    setOffices([]); setSelectedOffice(null); setOfficeQuery('')
    onPick(undefined)
    onSelect('', '', '')
  }
  const resetOffice = () => {
    setSelectedOffice(null); setOfficeQuery(''); onPick(undefined); onSelect('', '', '')
  }

  const dropdownStyle: React.CSSProperties = {
    position: 'absolute', zIndex: 9999, top: 'calc(100% + 4px)',
    left: 0, right: 0, background: '#fff',
    border: '1.5px solid #e2e8f0', borderRadius: 13,
    boxShadow: '0 12px 32px rgba(0,0,0,.13), 0 2px 8px rgba(0,0,0,.06)',
    maxHeight: 240, overflowY: 'auto', scrollbarWidth: 'thin',
  }

  const iconStyle: React.CSSProperties = {
    position: 'absolute', left: 13, top: '50%',
    transform: 'translateY(-50%)', fontSize: 15,
    pointerEvents: 'none', lineHeight: 1,
  }

  const mkInputStyle = (active: boolean): React.CSSProperties => ({
    width: '100%', boxSizing: 'border-box',
    padding: '11px 38px 11px 38px',
    fontSize: 16, fontWeight: 500,
    border: `1.5px solid ${active ? '#16a34a' : '#d1d5db'}`,
    borderRadius: 11, outline: 'none', background: '#fff',
    color: '#0f172a', transition: 'border-color .18s', marginBottom: 0,
  })

  const clearBtnStyle: React.CSSProperties = {
    position: 'absolute', right: 10, top: '50%',
    transform: 'translateY(-50%)',
    background: '#f1f5f9', border: 'none', borderRadius: '50%',
    width: 20, height: 20, cursor: 'pointer',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 11, color: '#64748b', padding: 0,
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>

      {/* ═══ Стъпки индикатор ════════════════════════════════════════════════ */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 0, marginBottom: 2 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <div style={{
            width: 22, height: 22, borderRadius: '50%', flexShrink: 0,
            background: selectedCity ? '#16a34a' : '#3b82f6',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 11, fontWeight: 900, color: '#fff',
          }}>{selectedCity ? '✓' : '1'}</div>
          <span style={{ fontSize: 12, fontWeight: 700, color: selectedCity ? '#16a34a' : '#3b82f6' }}>Избери град</span>
        </div>
        <div style={{ flex: 1, height: 2, background: selectedCity ? '#bbf7d0' : '#e2e8f0', margin: '0 10px', borderRadius: 99 }} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <div style={{
            width: 22, height: 22, borderRadius: '50%', flexShrink: 0,
            background: selectedOffice ? '#16a34a' : selectedCity ? '#3b82f6' : '#e2e8f0',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 11, fontWeight: 900, color: selectedCity ? '#fff' : '#94a3b8',
          }}>{selectedOffice ? '✓' : '2'}</div>
          <span style={{ fontSize: 12, fontWeight: 700, color: selectedOffice ? '#16a34a' : selectedCity ? '#3b82f6' : '#94a3b8' }}>Избери офис</span>
        </div>
      </div>

      {/* ═══ Поле за Град ════════════════════════════════════════════════════ */}
      <div ref={cityRef} style={{ position: 'relative' }}>
        <div style={{ position: 'relative' }}>
          <span style={iconStyle}>📍</span>
          <input
            style={mkInputStyle(!!selectedCity)}
            placeholder={citiesLoading ? '⏳ Зареждане...' : 'Напиши град или пощ. код...'}
            value={cityQuery}
            onChange={e => {
              setCityQuery(e.target.value); setShowCities(true)
              if (selectedCity && e.target.value !== selectedCity.name) resetCity()
            }}
            onFocus={() => { if (!selectedCity) setShowCities(true) }}
            autoComplete="off"
            readOnly={!!selectedCity}
          />
          {selectedCity
            ? <button style={clearBtnStyle} onMouseDown={resetCity} title="Смени град">✕</button>
            : cityQuery.length > 0 && <button style={clearBtnStyle} onMouseDown={() => { setCityQuery(''); setShowCities(false) }}>✕</button>
          }
        </div>

        {showCities && !selectedCity && filteredCities.length > 0 && (
          <div style={dropdownStyle}>
            {filteredCities.map((city, i) => (
              <div key={city.id} onMouseDown={() => handleCitySelect(city)}
                style={{ padding: '9px 14px', cursor: 'pointer', borderBottom: i < filteredCities.length - 1 ? '1px solid #f1f5f9' : 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                onMouseEnter={e => (e.currentTarget.style.background = '#f0fdf4')}
                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 13 }}>🏙️</span>
                  <span style={{ fontSize: 13.5, fontWeight: 700, color: '#0f172a' }}>{city.name}</span>
                </div>
                <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 500 }}>
                  {city.postCode}{city.regionName ? ` · ${city.regionName}` : ''}
                </span>
              </div>
            ))}
          </div>
        )}
        {showCities && !selectedCity && cityQuery.length >= 2 && filteredCities.length === 0 && !citiesLoading && (
          <div style={{ ...dropdownStyle, maxHeight: 'none' as React.CSSProperties['maxHeight'], padding: 14, textAlign: 'center' as const, fontSize: 13, color: '#94a3b8' }}>
            🔍 Няма намерен град „{cityQuery}"
          </div>
        )}
      </div>

      {/* ═══ Поле за Офис (само след избор на град) ══════════════════════════ */}
      {selectedCity && (
        <div ref={officeRef} style={{ position: 'relative' }}>

          {officesLoading && (
            <div style={{ padding: '12px 14px', fontSize: 13, color: '#64748b', background: 'linear-gradient(135deg,#f8fafc,#f0fdf4)', borderRadius: 11, border: '1.5px solid #e2e8f0', textAlign: 'center' }}>
              ⏳ Зареждане на офиси за <strong>{selectedCity.name}</strong>...
            </div>
          )}

          {!officesLoading && offices.length === 0 && (
            <div style={{ padding: '12px 14px', fontSize: 13, color: '#dc2626', background: '#fff1f2', borderRadius: 11, border: '1px solid #fecaca', textAlign: 'center' }}>
              ⚠️ Няма намерени офиси за {selectedCity.name}
            </div>
          )}

          {/* Избран офис — красива карта */}
          {!officesLoading && selectedOffice && (
            <div style={{ padding: '12px 14px', background: 'linear-gradient(135deg,#f0fdf4,#dcfce7)', border: '1.5px solid #86efac', borderRadius: 13, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', gap: 9, alignItems: 'flex-start' }}>
                  <span style={{ fontSize: 20, flexShrink: 0, marginTop: 1 }}>📦</span>
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 800, color: '#14532d' }}>{selectedOffice.name}</div>
                    <div style={{ fontSize: 12.5, color: '#166534', marginTop: 2, lineHeight: 1.4 }}>{selectedOffice.address}</div>
                    {selectedOffice.workingTimeFrom && (
                      <div style={{ fontSize: 11.5, color: '#15803d', marginTop: 4 }}>
                        🕐 {selectedOffice.workingTimeFrom} – {selectedOffice.workingTimeTo} ч.
                      </div>
                    )}
                  </div>
                </div>
                <div style={{ background: '#16a34a', color: '#fff', borderRadius: '50%', width: 24, height: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 900, flexShrink: 0 }}>✓</div>
              </div>
              <button onMouseDown={resetOffice}
                style={{ alignSelf: 'flex-start', fontSize: 11.5, color: '#4b5563', background: 'rgba(255,255,255,0.7)', border: '1px solid #d1d5db', borderRadius: 7, padding: '3px 10px', cursor: 'pointer', fontWeight: 600 }}>
                ↩ Промени офис
              </button>
            </div>
          )}

          {/* Input + dropdown за офис */}
          {!officesLoading && offices.length > 0 && !selectedOffice && (
            <>
              <div style={{ position: 'relative' }}>
                <span style={iconStyle}>🏢</span>
                <input
                  style={mkInputStyle(false)}
                  placeholder={`Търси офис в ${selectedCity.name}... (${offices.length} налични)`}
                  value={officeQuery}
                  onChange={e => { setOfficeQuery(e.target.value); setShowOffices(true) }}
                  onFocus={() => setShowOffices(true)}
                  autoComplete="off"
                />
                {officeQuery.length > 0 && (
                  <button style={clearBtnStyle} onMouseDown={() => { setOfficeQuery(''); setShowOffices(true) }}>✕</button>
                )}
              </div>

              {showOffices && (
                <div style={dropdownStyle}>
                  <div style={{ padding: '7px 14px 5px', fontSize: 11, color: '#94a3b8', fontWeight: 600, letterSpacing: '0.04em', borderBottom: '1px solid #f1f5f9', background: '#fafafa', borderRadius: '13px 13px 0 0' }}>
                    {filteredOffices.length} офиса{officeQuery.trim() ? ` за „${officeQuery}"` : ` в ${selectedCity.name}`}
                    {!officeQuery.trim() && offices.length > 5 ? ' (пиши за да стесниш)' : ''}
                  </div>
                  {filteredOffices.length === 0 ? (
                    <div style={{ padding: 14, fontSize: 13, color: '#94a3b8', textAlign: 'center' }}>🔍 Няма офис „{officeQuery}"</div>
                  ) : filteredOffices.map((office, i) => (
                    <div key={office.id} onMouseDown={() => handleOfficeSelect(office)}
                      style={{ padding: '10px 14px', cursor: 'pointer', borderBottom: i < filteredOffices.length - 1 ? '1px solid #f1f5f9' : 'none' }}
                      onMouseEnter={e => (e.currentTarget.style.background = '#f0fdf4')}
                      onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a', lineHeight: 1.3 }}>{office.name}</div>
                          <div style={{ fontSize: 12, color: '#64748b', marginTop: 3, lineHeight: 1.4 }}>{office.address}</div>
                        </div>
                        {office.workingTimeFrom && (
                          <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 500, whiteSpace: 'nowrap', flexShrink: 0, marginTop: 2 }}>
                            🕐 {office.workingTimeFrom}–{office.workingTimeTo}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Discord — изпраща се от СЪРВЪРА чрез /api/orders/[id]/notify ────────────
// Браузърът само праща данните към нашия сървър.
// Сървърът проверява discord_sent в DB → изпраща webhook → маркира като изпратено.
// keepalive: true означава че fetch-ът завършва дори ако страницата се затвори.
async function sendDiscordNotification(order: {
  order_number: string; customer_name: string; customer_phone: string
  customer_city: string; customer_address: string; customer_notes?: string | null
  courier: string; payment_method: string
  subtotal: number; shipping: number; total: number; total_savings: number
  items: Array<{
    product_name: string; quantity: number; unit_price: number; total_price: number
    from_offer?: boolean; offer_type?: string; compare_price?: number; offer_discount_pct?: number
  }>
  has_upsell: boolean; has_cross_sell: boolean; currency_symbol: string
  post_purchase?: { product_name: string; unit_price: number; original_price?: number; discount_pct?: number } | null
  // ✅ Notify endpoint-ът добавя този артикул в DB сам (supabaseAdmin) — без PATCH от браузъра
  post_purchase_item?: { product_name: string; quantity: number; unit_price: number; total_price: number } | null
  invoice?: InvoiceData | null
  _orderId?: string
  _force?: boolean // ✅ force=true заобикаля discord_sent check — ползва се при PP
}) {
  try {
    const orderId = order._orderId
    if (!orderId) { console.warn('sendDiscordNotification: липсва _orderId'); return }
    const { _force, ...payload } = order
    await fetch(`/api/orders/${orderId}/notify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify(_force ? { ...payload, force: true } : payload),
    })
  } catch (e) {
    console.error('Discord notify error:', e)
  }
}


// ─── Body scroll lock ─────────────────────────────────────────────────────────
// ✅ ФИКС ("количката спира да работи" бъг): ако lock-ът по някаква причина
// (бърз двоен клик, прекъснато unmount, странна навигация) не се отключи
// коректно, body оставаше ЗАКЛЕЩЕН в position:fixed/overflow:hidden ТРАЙНО,
// без изобщо да има отворена количка — страницата изглеждаше "замръзнала",
// кликове не работеха никъде. Причината: старата версия пазеше оригиналните
// overflow/position стойности в closure (`ov`, `op`) — ако някога втори lock
// стартираше, докато първият вече беше приложил 'hidden'/'fixed', вторият
// щеше да "запомни" ТЕЗИ вече заключени стойности като "оригинал" и да ги
// възстанови обратно като заключени при затваряне.
// Ново: data атрибут на body пази дали lock вече е активен (guard срещу
// вложени/презастъпващи locks), плюс защитен fallback — ако нещо се обърка,
// винаги връщаме към '' (напълно отключено), никога към заключено състояние.
function useLockBodyScroll(lock: boolean) {
  useEffect(() => {
    if (!lock) return
    const body = document.body
    const alreadyLocked = body.dataset.cartLockActive === '1'
    if (alreadyLocked) return // друг lock вече активен — не презаписваме оригинала

    const ov = body.style.overflow, op = body.style.position
    const scrollY = window.scrollY
    body.dataset.cartLockActive = '1'
    body.style.overflow = 'hidden'
    body.style.position = 'fixed'
    body.style.top = `-${scrollY}px`
    body.style.width = '100%'

    return () => {
      const savedTop = parseInt(body.style.top || '0', 10)
      const restoreY = isNaN(savedTop) ? scrollY : -savedTop
      delete body.dataset.cartLockActive
      // Никога не връщаме 'hidden'/'fixed' обратно — ако оригиналните
      // стойности по някаква причина вече бяха заключени, просто отключваме.
      body.style.overflow = ov === 'hidden' ? '' : ov
      body.style.position = op === 'fixed' ? '' : op
      body.style.top = ''
      body.style.width = ''
      window.scrollTo({ top: restoreY, behavior: 'instant' as ScrollBehavior })
    }
  }, [lock])
}

// ─── Progress Bar ─────────────────────────────────────────────────────────────
function CartProgressBar({ subtotal, freeShippingAbove, ms, fmt }: {
  subtotal: number; freeShippingAbove: number; ms: MarketingSettings | null; fmt: (n: number) => string
}) {
  const goal  = ms?.progress_bar_enabled ? (ms.progress_goal_amount || freeShippingAbove) : freeShippingAbove
  const label = ms?.progress_goal_label || 'Безплатна доставка'
  const pct   = Math.min(100, (subtotal / goal) * 100)
  const left  = goal - subtotal
  const done  = subtotal >= goal
  return (
    <div style={{ background: done ? 'linear-gradient(135deg,#14532d,#166534)' : 'linear-gradient(135deg,#f0fdf4,#f7fef9)', border: done ? 'none' : '1.5px solid #bbf7d0', borderRadius: 14, padding: '12px 16px', marginBottom: 14, transition: 'all .4s cubic-bezier(.4,0,.2,1)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span style={{ fontWeight: 800, fontSize: 13, color: done ? '#86efac' : '#166534', display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 16 }}>{done ? '🎉' : '🚚'}</span>
          {done ? `${label} отключена!` : label}
        </span>
        {!done && <span style={{ fontSize: 12, color: '#6b7280', fontWeight: 600 }}>остават <strong style={{ color: '#16a34a' }}>{fmt(left)}</strong></span>}
      </div>
      <div style={{ background: done ? 'rgba(255,255,255,.15)' : 'rgba(255,255,255,.7)', borderRadius: 99, height: 8, overflow: 'hidden', boxShadow: 'inset 0 1px 3px rgba(0,0,0,.06)' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: done ? 'linear-gradient(90deg,#4ade80,#86efac)' : 'linear-gradient(90deg,#16a34a,#4ade80)', borderRadius: 99, transition: 'width .6s cubic-bezier(.4,0,.2,1)', boxShadow: done ? 'none' : '0 0 8px rgba(22,163,74,.4)' }} />
      </div>
    </div>
  )
}

// ─── Offer Card ───────────────────────────────────────────────────────────────
const OFFER_META = {
  cart_upsell:   { color: '#7c3aed', icon: '⬆️', label: 'Ъпгрейд' },
  cross_sell:    { color: '#0369a1', icon: '🔀', label: 'Добавя се с' },
  post_purchase: { color: '#dc2626', icon: '⚡', label: 'Само веднъж' },
  bundle:        { color: '#ea580c', icon: '📦', label: 'Бонус пакет' },
}

function OfferCard({ offer, products, onAddToCart, fmt, cartItems }: {
  offer: UpsellOffer; products: AtlasProduct[]; onAddToCart: (item: CartItem) => void
  fmt: (n: number) => string; cartItems: CartItem[]
}) {
  const isProportional = offer.reward_mode === 'proportional'
  // ✅ "Клиентът избира сам" — вместо фиксиран offer_product_id, показваме бутони с
  // няколко продукта и изчакваме изричен избор, преди да се знае кой е "продукт"/"вариант".
  const isChoice = !isProportional && !!offer.reward_choice_product_ids?.length
  const meta = OFFER_META[offer.type]

  // ── "Пропорционално съотношение" — напр. 300Л/120Л офертата ────────────────
  // Наградата се смята автоматично от съотношението на вече ПЛАТЕНИТЕ бройки в
  // количката (виж selfRewardAvailableQty/computeProportionalRewardSplit в
  // lib/offers.ts) и се повтаря на всеки нов пълен праг — не е еднократна.
  const [justAddedProportional, setJustAddedProportional] = useState(false)
  if (isProportional) {
    const availableQty = selfRewardAvailableQty(offer, cartItems)
    if (availableQty <= 0 && !justAddedProportional) return null

    const sizeLiters = offer.reward_choice_size_liters
    const splits = computeProportionalRewardSplit(offer, availableQty, cartItems)
    const rows = splits
      .map(s => {
        const product = products.find(p => p.id === s.product_id)
        const variant = product?.variants?.find(v => sizeLiters ? v.size_liters === sizeLiters : v.active !== false)
        return product && variant ? { product, variant, qty: s.qty } : null
      })
      .filter((r): r is { product: AtlasProduct; variant: ProductVariant; qty: number } => !!r)
    const totalLiters = rows.reduce((s, r) => s + (r.variant.size_liters || 0) * r.qty, 0)

    const handleAddProportional = () => {
      if (rows.length === 0) return
      for (const r of rows) {
        onAddToCart({
          productId: r.product.id, variantId: r.variant.id, productName: r.product.name,
          variantLabel: r.variant.label + ' (🎁 подарък)',
          price: 0, comparePrice: r.variant.price,
          qty: r.qty, emoji: r.product.emoji, img: r.product.img || '', size_liters: r.variant.size_liters,
          fromOffer: true, offerType: 'bundle', offerId: offer.id,
          originalPrice: r.variant.price, originalComparePrice: Number(r.variant.compare_price ?? 0),
          originalVariantLabel: r.variant.label,
        })
      }
      setJustAddedProportional(true)
      setTimeout(() => setJustAddedProportional(false), 1800)
    }

    return (
      <div className="offer-card-wrap" style={{ background: '#fff', border: `1.5px solid ${meta.color}22`, borderLeft: `3px solid ${meta.color}`, borderRadius: 11, display: 'flex', flexDirection: 'column' as const, gap: 7, padding: 10 }}>
        <div style={{ display: 'flex', gap: 9, alignItems: 'flex-start' }}>
          <div style={{ width: 44, height: 44, borderRadius: 10, flexShrink: 0, overflow: 'hidden', background: `${meta.color}0d`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, border: `1px solid ${meta.color}20` }}>
            {offer.image_url ? <img src={offer.image_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain', padding: 2 }} /> : <span>{offer.emoji || meta.icon}</span>}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' as const }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: '#0f172a', lineHeight: 1.25 }}>{offer.title}</div>
              {offer.badge_text && (
                <span style={{ fontSize: 9, fontWeight: 800, color: '#fff', background: offer.badge_color || meta.color, padding: '1px 6px', borderRadius: 99, flexShrink: 0 }}>{offer.badge_text}</span>
              )}
            </div>
            {/* ✅ Веднъж стигнат прага, дългото обяснително описание вече не е нужно —
                показваме кратка честитка вместо него. Пълното описание си остава на
                прогрес банера/началната страница, докато клиентът още гради към прага. */}
            <div style={{ fontSize: 10.5, color: meta.color, fontWeight: 700, marginTop: 2 }}>🎉 Честито! Спечели {totalLiters}Л подарък</div>
          </div>
        </div>
        {rows.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap' as const, gap: 5 }}>
            {rows.map(r => (
              <span key={r.product.id} style={{ fontSize: 10.5, fontWeight: 700, color: '#9a3412', background: '#fff7ed', border: '1.5px solid #fed7aa', borderRadius: 8, padding: '3px 8px' }}>
                {r.qty}×{r.variant.size_liters}Л {shortProductLabel(r.product.name)}
              </span>
            ))}
          </div>
        )}
        <button onClick={handleAddProportional} disabled={rows.length === 0 || justAddedProportional}
          style={{ height: 32, borderRadius: 9, border: 'none', background: justAddedProportional ? '#059669' : meta.color, color: '#fff', cursor: rows.length === 0 ? 'default' : 'pointer', fontFamily: 'inherit', fontSize: 12, fontWeight: 800, width: '100%' }}>
          {justAddedProportional ? '✓ Добавен' : (offer.cta_label || `+ Добави ${totalLiters}Л подарък`)}
        </button>
        {offer.urgency_text && (
          <div style={{ fontSize: 10, color: '#b45309', fontWeight: 700, textAlign: 'center' as const }}>{offer.urgency_text}</div>
        )}
      </div>
    )
  }

  // ── Останалата логика — непроменена (Фиксиран продукт / Клиентът избира сам) ──
  const [chosenProductId, setChosenProductId] = useState('')
  const product = isChoice
    ? products.find(p => p.id === chosenProductId)
    : products.find(p => p.id === offer.offer_product_id)
  const variant = isChoice
    ? product?.variants?.find(v => offer.reward_choice_size_liters ? v.size_liters === offer.reward_choice_size_liters : v.active !== false)
    : product?.variants?.find(v => offer.offer_variant_id ? v.id === offer.offer_variant_id : v.active !== false)
  // ✅ Проверяваме дали НАГРАДАТА на ТАЗИ оферта вече е добавена — не просто дали продуктът съществува
  //    (важно за bundle подаръци, където офертният продукт може да е СЪЩИЯТ като изискването, напр. +1×20л подарък)
  //    За "избери сам" — наградата е "взета", ако тази оферта вече е добавила КАКЪВТО И ДА Е избран артикул.
  const alreadyInCart = isChoice
    ? cartItems.some(i => i.fromOffer && i.offerId === offer.id) && !(offer.type === 'bundle' && selfRewardAvailableQty(offer, cartItems) > 0)
    : !!variant && (isSelfRewardBundle(offer, variant.id)
        ? cartItems.some(i => i.variantId === variant.id && i.fromOffer && i.offerId === offer.id)
        : cartItems.some(i => i.variantId === variant.id))
  const [justAdded, setJustAdded] = useState(false)
  const [wasAdded, setWasAdded]   = useState(false)
  const imgSrc = offer.image_url || product?.img || ''

  useEffect(() => {
    if (alreadyInCart) setWasAdded(true); else setWasAdded(false)
  }, [alreadyInCart])

  const variantPrice    = variant?.price ?? 0
  const variantCompare  = Number(variant?.compare_price ?? 0)

  // ✅ Ценова логика (bundle_price / discount_pct) — споделена с авто-прилагането в CartSystem
  const pricing = variant ? computeOfferItemPricing(offer, variant, cartItems) : null
  const hasBundlePrice  = pricing?.hasBundlePrice ?? false
  const hasPctDiscount  = pricing?.hasPctDiscount ?? false
  const discountedPrice = pricing?.discountedPrice ?? variantPrice
  const oldPrice         = pricing?.oldPrice ?? 0
  const showOld         = oldPrice > discountedPrice
  const savePct         = showOld && oldPrice > 0 ? Math.round(((oldPrice - discountedPrice) / oldPrice) * 100) : 0

  const handleAdd = () => {
    if (!product || !variant || alreadyInCart) return
    if (isChoice && !chosenProductId) return // изчакваме изричен избор
    onAddToCart({
      productId: product.id, variantId: variant.id, productName: product.name,
      variantLabel: variant.label + (hasBundlePrice ? ' (🎁 пакет)' : discountedPrice <= 0 ? ' (🎁 подарък)' : hasPctDiscount ? ` (-${offer.discount_pct}%)` : ''),
      price: discountedPrice, comparePrice: oldPrice > discountedPrice ? oldPrice : discountedPrice,
      qty: offer.reward_qty || 1, emoji: product.emoji, img: product.img || '', size_liters: variant.size_liters,
      fromOffer: true, offerType: offer.type === 'cross_sell' ? 'cross_sell' : offer.type === 'bundle' ? 'bundle' : 'cart_upsell',
      // ── за авто-връщане на цената, ако тригерът изчезне от количката ──
      offerId: offer.id,
      originalPrice: variantPrice,
      originalComparePrice: variantCompare,
      originalVariantLabel: variant.label,
    })
    setJustAdded(true); setTimeout(() => setJustAdded(false), 1800)
  }

  useEffect(() => {
    if (offer.type === 'bundle' && isChoice && chosenProductId) { handleAdd(); setChosenProductId('') }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosenProductId])

  if (wasAdded && alreadyInCart && !(offer.type === 'bundle' && selfRewardAvailableQty(offer, cartItems) > 0)) return null

  const isGift = offer.type === 'bundle' && isChoice

  const choiceCandidates = isChoice ? (offer.reward_choice_product_ids || []).map(pid => products.find(p => p.id === pid)).filter((p): p is AtlasProduct => !!p) : []

  return (
    <div className="offer-card-wrap" style={{ background: '#fff', border: `1.5px solid ${meta.color}22`, borderLeft: `3px solid ${meta.color}`, borderRadius: 11, display: 'flex', gap: 9, alignItems: 'center', flexWrap: 'wrap' as const , ...(isGift ? { background: '#fff7ed', border: '2px solid #fb923c', borderRadius: 12, padding: '6px 4px' } : {}) }}>
      <div style={{ width: 44, height: 44, borderRadius: 10, flexShrink: 0, overflow: 'hidden', background: `${meta.color}0d`, display: isGift ? 'none' : 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, border: `1px solid ${meta.color}20` }}>
        {imgSrc ? <img src={imgSrc} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain', padding: 2 }} /> : <span>{offer.emoji || meta.icon}</span>}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 12, fontWeight: 800, color: '#0f172a', lineHeight: 1.25, marginBottom: 1 }}>
          {isGift ? <span style={{ fontSize: 13, color: '#c2410c' }}>🎁 Избери подарък туба</span> : offer.title}
          <span hidden={isGift} className="offer-desc-inline" style={{ fontSize: 10.5, color: '#64748b', fontWeight: 500, marginLeft: 4 }}>{offer.description}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' as const }}>
          {product && variant && <span style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600 }}>{product.name} · {variant.label}</span>}
          {isChoice && !product && <span style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600 }}>{isGift ? '' : 'Избери подарък отдолу ↓'}</span>}
          {variant && <>
            <span style={{ fontSize: 12.5, fontWeight: 900, color: meta.color }}>{discountedPrice <= 0 ? 'БЕЗПЛАТНО' : fmt(discountedPrice)}</span>
            {showOld && <span style={{ fontSize: 10, color: '#9ca3af', textDecoration: 'line-through' }}>{fmt(oldPrice)}</span>}
            {discountedPrice > 0 && savePct > 0 && <span style={{ fontSize: 9, fontWeight: 800, background: '#fee2e2', color: '#dc2626', padding: '1px 5px', borderRadius: 4 }}>-{savePct}%</span>}
            {offer.badge_text
              ? <span style={{ fontSize: 9, fontWeight: 800, color: '#fff', background: offer.badge_color || meta.color, padding: '1px 6px', borderRadius: 99 }}>{offer.badge_text}</span>
              : discountedPrice <= 0 ? <span style={{ fontSize: 9, fontWeight: 800, color: '#fff', background: '#ea580c', padding: '1px 6px', borderRadius: 99 }}>🎁 Подарък</span>
              : hasBundlePrice && <span style={{ fontSize: 9, fontWeight: 800, color: '#fff', background: '#b45309', padding: '1px 6px', borderRadius: 99 }}>🎁 Пакет</span>}
          </>}
        </div>
        {/* ✅ "Избери сам" — бутони с кандидат-продукти, показват се докато наградата не е взета */}
        {isChoice && !alreadyInCart && choiceCandidates.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap' as const, gap: 5, marginTop: 6, ...(isGift ? { flexWrap: 'nowrap' as const, gap: 6 } : {}) }}>
            {choiceCandidates.map(p => {
              const selected = chosenProductId === p.id
              return (
                <button key={p.id} type="button" onClick={() => setChosenProductId(p.id)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 4, padding: '4px 8px', borderRadius: 8,
                    border: selected ? `1.5px solid ${meta.color}` : '1.5px solid #e2e8f0',
                    background: selected ? `${meta.color}14` : '#fff',
                    fontSize: 10.5, fontWeight: 700, color: selected ? meta.color : '#475569',
                    ...(isGift ? { flex: 1, padding: '7px 4px', fontSize: 11.5, background: selected ? '#ffedd5' : '#fff', border: selected ? '2px solid #ea580c' : '1.5px solid #fed7aa' } : {}),
                    cursor: 'pointer', fontFamily: 'inherit',
                  }}>
                  {selected ? '✓ ' : ''}{p.emoji} {p.name.split(' — ')[0].replace('Atlas Terra ', '') || p.name}
                </button>
              )
            })}
          </div>
        )}
      </div>
      <div style={{ flexShrink: 0, alignSelf: 'center', minWidth: 64, paddingRight: 8, ...(isGift ? { display: 'none' } : {}) }}>
        {justAdded ? (
          <div style={{ fontSize: 10.5, fontWeight: 800, color: '#059669', background: '#f0fdf4', border: '1.5px solid #bbf7d0', borderRadius: 8, padding: '5px 8px', textAlign: 'center' as const }}>✓ Добавен</div>
        ) : (
          <button onClick={handleAdd} disabled={alreadyInCart || (isChoice && !chosenProductId)} style={{ height: 32, borderRadius: 9, border: 'none', background: alreadyInCart ? '#059669' : (isChoice && !chosenProductId) ? '#cbd5e1' : meta.color, color: '#fff', cursor: alreadyInCart || (isChoice && !chosenProductId) ? 'default' : 'pointer', fontFamily: 'inherit', fontSize: 12, fontWeight: 800, padding: '0 12px', width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, transition: 'all .2s', boxShadow: !alreadyInCart && !(isChoice && !chosenProductId) ? `0 2px 8px ${meta.color}45` : 'none', whiteSpace: 'nowrap' as const }}>
            {alreadyInCart ? '✓ Добавен' : (offer.reward_qty || 1) > 1 ? `+ Добави ×${offer.reward_qty}` : '+ Добави'}
          </button>
        )}
      </div>
    </div>
  )
}

// ─── Bundle Progress Card ───────────────────────────────────────────────────
// Показва се, когато клиентът е добавил НЯКОЛКО от условията на bundle-а, но още не
// достатъчно — напр. "Имаш 2 от 5 20л туби (Atlas Terra/AMINO/NITRO) — добави още 3".
function BundleProgressCard({ offer, products, cartItems }: {
  offer: UpsellOffer; products: AtlasProduct[]; cartItems: CartItem[]
}) {
  const isProportional = offer.reward_mode === 'proportional'
  if (isProportional) {
    // Ако вече има готова за взимане награда — OfferCard показва картата за взимане,
    // тук не дублираме нищо.
    if (selfRewardAvailableQty(offer, cartItems) > 0) return null

    const claimedQty = cartItems.filter(i => i.fromOffer && i.offerId === offer.id).reduce((s, i) => s + i.qty, 0)
    const hasClaimedBefore = claimedQty > 0

    const into = bundleProgressIntoCurrentSet(offer, cartItems)
    if (!into) return null
    // Първи път — изчакваме поне 1 добавена бройка, преди да покажем банера.
    // Втори+ път — показваме веднага (дори на 0/15), за да не изчезва усещането
    // за прогрес веднага след взимането на подаръка.
    if (!hasClaimedBefore && into.have <= 0) return null

    const missing = into.need - into.have
    const pct = Math.min(100, Math.round((into.have / into.need) * 100))
    const req = offer.bundle_requirements?.[0]
    const names = (req?.product_ids || [])
      .map(id => products.find(p => p.id === id)?.name?.split(' — ')[0])
      .filter((n): n is string => !!n)
      .map(shortProductLabel)
    const sizeLiters = req?.size_liters || 0

    if (hasClaimedBefore) {
      // ✅ "Продължаващ" вариант — различен цвят (зелен, не оранжев) от
      // първоначалната покана, кумулативни числа ("стигни 600Л общо → вземи
      // общо 240Л"), без да повтаря дългото обяснение.
      const rewardPerSet = (offer.reward_qty || 1) * sizeLiters
      const setLiters = (req?.qty || 0) * sizeLiters
      const setsClaimed = Math.max(1, Math.round(claimedQty / (offer.reward_qty || 1)))
      const nextSetLiters = setLiters * (setsClaimed + 1)
      const cumulativeReward = rewardPerSet * (setsClaimed + 1)
      const missingLiters = missing * sizeLiters

      // ✅ "До X€ стойност" — горна граница по НАЙ-СКЪПИЯ продукт в пула, на
      // база РЕДОВНАТА му цена (не текуща промо цена — подаръкът е 100%
      // безплатен независимо от активни отстъпки). Умишлено "до", не точна
      // сума — реалният състав на наградата зависи от бъдещи покупки и все
      // още не е финален, а "до X" винаги остава вярно твърдение.
      const rewardTubes = sizeLiters > 0 ? cumulativeReward / sizeLiters : 0
      const poolUnitPrices = (req?.product_ids || [])
        .map(id => products.find(p => p.id === id)?.variants?.find(v => v.size_liters === sizeLiters)?.price)
        .filter((p): p is number => typeof p === 'number' && p > 0)
      const maxValue = poolUnitPrices.length > 0 ? Math.max(...poolUnitPrices) * rewardTubes : 0

      return (
        <div style={{ background: '#ecfdf5', border: '1.5px solid #a7f3d0', borderRadius: 11, padding: '10px 12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, gap: 8 }}>
            <span style={{ fontSize: 12, fontWeight: 800, color: '#065f46', display: 'flex', alignItems: 'center', gap: 5 }}>
              <span>🎉</span>Стигни {nextSetLiters}Л — вземи общо {cumulativeReward}Л Подарък
            </span>
            <span style={{ fontSize: 10.5, fontWeight: 800, color: '#059669', flexShrink: 0 }}>{into.have}/{into.need}</span>
          </div>
          <div style={{ background: '#a7f3d088', borderRadius: 99, height: 6, overflow: 'hidden', marginBottom: 6 }}>
            <div style={{ width: `${pct}%`, height: '100%', background: '#10b981', borderRadius: 99, transition: 'width .4s ease' }} />
          </div>
          <div style={{ fontSize: 11, color: '#065f46', fontWeight: 600, lineHeight: 1.35 }}>
            Остават <strong>{missingLiters}Л</strong> ({missing}×{sizeLiters}Л {names.join(' / ')}) за общо {cumulativeReward}Л подарък!
            {maxValue > 0 && (
              <span style={{ display: 'inline-block', marginLeft: 6, fontSize: 10.5, fontWeight: 800, color: '#059669' }}>
                🏷 Спестяваш до {maxValue.toFixed(2)} €
              </span>
            )}
          </div>
        </div>
      )
    }

    const label = `${sizeLiters ? sizeLiters + 'Л туби' : 'бройки'}${names.length ? ' от ' + names.join(' / ') : ''} (в каквато и да е комбинация)`
    return (
      <div style={{ background: '#fff7ed', border: '1.5px solid #fed7aa', borderRadius: 11, padding: '10px 12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, gap: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 800, color: '#9a3412', display: 'flex', alignItems: 'center', gap: 5 }}>
            <span>{offer.emoji || '🎁'}</span>{offer.title}
          </span>
          <span style={{ fontSize: 10.5, fontWeight: 800, color: '#c2410c', flexShrink: 0 }}>{into.have}/{into.need}</span>
        </div>
        <div style={{ background: '#fed7aa88', borderRadius: 99, height: 6, overflow: 'hidden', marginBottom: 6 }}>
          <div style={{ width: `${pct}%`, height: '100%', background: '#ea580c', borderRadius: 99, transition: 'width .4s ease' }} />
        </div>
        <div style={{ fontSize: 11, color: '#9a3412', fontWeight: 600, lineHeight: 1.35 }}>
          Добави още <strong>{missing}</strong> × {label} и получаваш следващия подарък!
        </div>
      </div>
    )
  }

  // ── Останалата логика — непроменена ──────────────────────────────────────
  const progress = computeBundleProgress(offer, cartItems)
  const unmet = progress.filter(p => p.have < p.need)
  if (unmet.length === 0) return null
  // Показваме условието с НАЙ-МАЛКА липса — най-близо до отключване
  const primary = unmet.reduce((best, p) => (p.need - p.have) < (best.need - best.have) ? p : best)
  const missing = primary.need - primary.have
  const pct = Math.min(100, Math.round((primary.have / primary.need) * 100))

  let label: string
  if (primary.req.product_ids && primary.req.product_ids.length > 0) {
    const names = primary.req.product_ids.map(id => products.find(p => p.id === id)?.name?.split(' — ')[0]).filter(Boolean)
    label = `${primary.req.size_liters ? primary.req.size_liters + 'л туби' : 'бройки'}${names.length ? ' от ' + names.join(' / ') : ''} (в каквато и да е комбинация)`
  } else {
    const p = products.find(pp => pp.id === primary.req.product_id)
    const v = p?.variants?.find(vv => vv.id === primary.req.variant_id)
    label = v ? `${p?.name || ''} · ${v.label}` : (p?.name || 'продукта')
  }

  return (
    <div style={{ background: '#fff7ed', border: '1.5px solid #fed7aa', borderRadius: 11, padding: '10px 12px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 800, color: '#9a3412', display: 'flex', alignItems: 'center', gap: 5 }}>
          <span>{offer.emoji || '🎁'}</span>{offer.title}
        </span>
        <span style={{ fontSize: 10.5, fontWeight: 800, color: '#c2410c', flexShrink: 0 }}>{primary.have}/{primary.need}</span>
      </div>
      <div style={{ background: '#fed7aa88', borderRadius: 99, height: 6, overflow: 'hidden', marginBottom: 6 }}>
        <div style={{ width: `${pct}%`, height: '100%', background: '#ea580c', borderRadius: 99, transition: 'width .4s ease' }} />
      </div>
      <div style={{ fontSize: 11, color: '#9a3412', fontWeight: 600, lineHeight: 1.35 }}>
        Добави още <strong>{missing}</strong> × {label} и получаваш подаръка!
      </div>
    </div>
  )
}


function PostPurchaseModal({ offer, products, onAccept, onDismiss, customerData, originalOrderId, originalOrderNumber, currencySymbol, fmt, originalOrderItems, originalSubtotal, originalShipping, originalTotal, originalSavings, onClaimDiscord }: {
  offer: UpsellOffer; products: AtlasProduct[]; onAccept: () => void; onDismiss: () => void
  customerData: { name: string; phone: string; city: string; address: string; notes: string; courier: string }
  originalOrderId: string; originalOrderNumber: string; currencySymbol: string; fmt: (n: number) => string
  originalOrderItems: Array<{ product_name: string; quantity: number; unit_price: number; total_price: number; from_offer?: boolean; offer_type?: string; compare_price?: number; offer_discount_pct?: number }>
  originalSubtotal: number; originalShipping: number; originalTotal: number; originalSavings: number
  onClaimDiscord: () => void
}) {
  const product = products.find(p => p.id === offer.offer_product_id)
  const variant = product?.variants?.find(v => offer.offer_variant_id ? v.id === offer.offer_variant_id : v.active !== false)
  const [adding, setAdding] = useState(false); const [done, setDone] = useState(false)
  const discountedPrice = variant && offer.discount_pct ? +(variant.price * (1 - offer.discount_pct / 100)).toFixed(2) : variant?.price ?? 0

  const handleAccept = async () => {
    if (!product || !variant) { onDismiss(); return }
    setAdding(true)
    try {
      const productName = `${product.name} — ${variant.label}`

      // ── Поемаме Discord от fallback таймера ─────────────────────────────
      onClaimDiscord()

      // ── Изпращаме към /notify с post_purchase_item ───────────────────────
      // Notify endpoint-ът (сървър с supabaseAdmin):
      //   1) Добавя PP артикула в DB (order_items + total update)
      //   2) Изпраща Discord с force=true
      // Браузърът НЕ вика PATCH директно — PATCH е protected с admin auth.
      await sendDiscordNotification({
        order_number: originalOrderNumber,
        customer_name: customerData.name,
        customer_phone: customerData.phone,
        customer_city: customerData.city,
        customer_address: customerData.address,
        customer_notes: customerData.notes
          ? customerData.notes + ' [POST-PURCHASE UPSELL]'
          : '[POST-PURCHASE UPSELL]',
        courier: customerData.courier,
        payment_method: 'cod',
        subtotal: originalSubtotal,
        shipping: originalShipping,
        total: originalTotal + discountedPrice,
        total_savings: originalSavings + (offer.discount_pct && variant.price > discountedPrice ? variant.price - discountedPrice : 0),
        items: originalOrderItems,
        has_upsell: originalOrderItems.some(i => i.from_offer && i.offer_type === 'cart_upsell'),
        has_cross_sell: originalOrderItems.some(i => i.from_offer && i.offer_type === 'cross_sell'),
        currency_symbol: currencySymbol,
        post_purchase: {
          product_name: productName,
          unit_price: discountedPrice,
          original_price: offer.discount_pct ? variant.price : undefined,
          discount_pct: offer.discount_pct || undefined,
        },
        // ✅ Notify-ът ще запише това в DB сам — без нужда от отделен PATCH
        post_purchase_item: {
          product_name: `[POST-PURCHASE] ${productName}`,
          quantity: 1,
          unit_price: discountedPrice,
          total_price: discountedPrice,
        },
        _orderId: originalOrderId,
        _force: true,
      })

      setDone(true)
      setTimeout(onAccept, 1800)
    } catch (err) {
      console.error('PP handleAccept error:', err)
      onDismiss()
    } finally {
      setAdding(false)
    }
  }

  return (
    <>
      <style>{`@keyframes ppIn{from{transform:translateY(40px) scale(.95);opacity:0}to{transform:translateY(0) scale(1);opacity:1}}`}</style>
      <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.65)', zIndex: 1000000, backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
        <div style={{ background: '#fff', borderRadius: 24, width: '100%', maxWidth: 400, overflow: 'hidden', animation: 'ppIn .4s cubic-bezier(.34,1.56,.64,1)', boxShadow: '0 32px 80px rgba(0,0,0,.35)' }}>
          <div style={{ background: 'linear-gradient(135deg,#dc2626,#b91c1c)', padding: '22px 24px 18px' }}>
            <div style={{ fontSize: 10, fontWeight: 900, color: 'rgba(255,255,255,.65)', textTransform: 'uppercase' as const, letterSpacing: '0.1em', marginBottom: 6 }}>⚡ Специална оферта само веднъж</div>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <span style={{ fontSize: 36 }}>{offer.emoji}</span>
              <div>
                <div style={{ fontSize: 20, fontWeight: 900, color: '#fff', lineHeight: 1.2 }}>{offer.title}</div>
                {offer.badge_text && <span style={{ fontSize: 10, fontWeight: 900, background: '#fff', color: '#dc2626', padding: '2px 8px', borderRadius: 99, display: 'inline-block', marginTop: 5 }}>{offer.badge_text}</span>}
              </div>
            </div>
          </div>
          <div style={{ padding: '20px 24px' }}>
            {offer.description && <p style={{ fontSize: 14, color: '#374151', lineHeight: 1.65, marginBottom: 16 }}>{offer.description}</p>}
            {product && variant && (
              <div style={{ background: '#f9fafb', borderRadius: 14, padding: 16, marginBottom: 16, display: 'flex', gap: 14, alignItems: 'center', border: '1px solid #f1f5f9' }}>
                <div style={{ width: 58, height: 58, borderRadius: 12, overflow: 'hidden', flexShrink: 0, background: 'linear-gradient(135deg,#f0fdf4,#dcfce7)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {product.img ? <img src={product.img} alt={product.name} style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : <span style={{ fontSize: 28 }}>{product.emoji}</span>}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, color: '#111' }}>{product.name}</div>
                  <div style={{ fontSize: 12, color: '#6b7280' }}>{variant.label}</div>
                  <div style={{ marginTop: 5, display: 'flex', alignItems: 'center', gap: 7 }}>
                    <span style={{ fontSize: 20, fontWeight: 900, color: '#dc2626' }}>{fmt(discountedPrice)}</span>
                    {offer.discount_pct ? <><span style={{ fontSize: 13, color: '#9ca3af', textDecoration: 'line-through' }}>{fmt(variant.price)}</span><span style={{ fontSize: 10, fontWeight: 800, background: '#fee2e2', color: '#dc2626', padding: '2px 7px', borderRadius: 6 }}>-{offer.discount_pct}%</span></> : null}
                  </div>
                </div>
              </div>
            )}
            {done && <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 10, padding: '10px 14px', marginBottom: 14, fontSize: 13, color: '#166534', fontWeight: 700, textAlign: 'center' as const }}>✅ Добавено към поръчката!</div>}
            <button onClick={handleAccept} disabled={adding || done} style={{ width: '100%', padding: 14, background: done ? '#059669' : 'linear-gradient(135deg,#dc2626,#b91c1c)', color: '#fff', border: 'none', borderRadius: 14, fontWeight: 900, fontSize: 16, cursor: done ? 'default' : 'pointer', fontFamily: 'inherit', marginBottom: 10, boxShadow: done ? 'none' : '0 4px 16px rgba(220,38,38,.4)', transition: 'all .2s' }}>
              {adding ? '⏳ Добавяне...' : done ? '✓ Добавено!' : `⚡ Да, искам${offer.discount_pct ? ` (-${offer.discount_pct}%)` : ''}!`}
            </button>
            <button onClick={onDismiss} style={{ width: '100%', padding: 11, background: 'transparent', color: '#9ca3af', border: 'none', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit' }}>Не, благодаря</button>
          </div>
        </div>
      </div>
    </>
  )
}

// ─── Cart Item Row ────────────────────────────────────────────────────────────
function CartItemRow({ item, onUpdateQty, onRemove, fmt, isActiveTrigger }: {
  item: CartItem; onUpdateQty: (lineKey: string, qty: number) => void; onRemove: (lineKey: string) => void; fmt: (n: number) => string
  isActiveTrigger?: boolean
}) {
  const saving = item.comparePrice > item.price ? (item.comparePrice - item.price) * item.qty : 0
  return (
    <div style={{ display: 'flex', gap: 12, padding: '13px 0', borderBottom: '1px solid #f1f5f9', alignItems: 'center' }}>
      <div style={{ width: 58, height: 58, flexShrink: 0, borderRadius: 13, overflow: 'hidden', background: 'linear-gradient(135deg,#f0fdf4,#dcfce7)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #e2e8f0' }}>
        {item.img ? <img src={item.img} alt={item.productName.split(' — ')[0]} style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : <span style={{ fontSize: 26 }}>{item.emoji}</span>}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13.5, fontWeight: 700, color: '#0f172a', marginBottom: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' as const }}>{item.productName.split(' — ')[0]}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 3, flexWrap: 'wrap' as const }}>
          <span style={{ fontSize: 11.5, color: '#94a3b8', fontWeight: 500 }}>{item.variantLabel}</span>
          {item.fromOffer && (item.price <= 0
            ? <span style={{ fontSize: 9.5, fontWeight: 800, color: '#b45309', background: '#fff7ed', border: '1px solid #fed7aa', padding: '1px 7px', borderRadius: 99 }}>🎁 Подарък</span>
            : <span style={{ fontSize: 9.5, fontWeight: 800, color: '#7c3aed', background: '#f5f3ff', border: '1px solid #ede9fe', padding: '1px 7px', borderRadius: 99 }}>✨ Оферта</span>)}
          {/* ✅ Обикновен ред, който в момента "отключва" активна чифтосана оферта за
              друг продукт — показваме дискретен таг, за да е ясно, че точно тази бройка
              участва в комбото (не само отстъпеният ред трябва да изглежда "офертен"). */}
          {!item.fromOffer && isActiveTrigger && (
            <span style={{ fontSize: 9.5, fontWeight: 800, color: '#0369a1', background: '#f0f9ff', border: '1px solid #bae6fd', padding: '1px 7px', borderRadius: 99 }}>🔗 Част от оферта</span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' as const }}>
          <span style={{ fontSize: 15, fontWeight: 900, color: '#16a34a' }}>{fmt(item.price * item.qty)}</span>
          {item.comparePrice > item.price && <>
            <span style={{ fontSize: 11.5, color: '#9ca3af', textDecoration: 'line-through' }}>{fmt(item.comparePrice * item.qty)}</span>
            <span style={{ fontSize: 10, fontWeight: 800, background: '#fee2e2', color: '#dc2626', padding: '1px 6px', borderRadius: 5 }}>-{Math.round(((item.comparePrice - item.price) / item.comparePrice) * 100)}%</span>
          </>}
        </div>
        {saving > 0 && <div style={{ fontSize: 10.5, color: '#059669', fontWeight: 700, marginTop: 2 }}>🏷 Спестяваш {fmt(saving)}</div>}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column' as const, alignItems: 'center', gap: 5, flexShrink: 0 }}>
        {/* ⚠️ Офертни/подарък редове НЕ се вдигат ръчно с "+" — количеството е фиксирано
            от офертата (reward_qty) и се променя само чрез повторно изпълнение на
            условието (напр. пак 5 бр.), не чрез стъпера. Позволено е само премахване. */}
        {item.fromOffer ? (
          <div style={{ display: 'flex', alignItems: 'center', background: '#f1f5f9', borderRadius: 11, overflow: 'hidden', border: '1px solid #e2e8f0', opacity: 0.6 }}>
            <button disabled title="Количеството на подарък/офертен ред не се променя ръчно" style={{ width: 36, height: 36, border: 'none', background: 'transparent', cursor: 'not-allowed', fontSize: 18, color: '#cbd5e1', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>−</button>
            <span style={{ fontSize: 14, fontWeight: 800, minWidth: 26, textAlign: 'center' as const, color: '#0f172a' }}>{item.qty}</span>
            <button disabled title="Количеството на подарък/офертен ред не се променя ръчно" style={{ width: 36, height: 36, border: 'none', background: 'transparent', cursor: 'not-allowed', fontSize: 18, color: '#cbd5e1', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>+</button>
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', background: '#f1f5f9', borderRadius: 11, overflow: 'hidden', border: '1px solid #e2e8f0' }}>
            <button onClick={() => onUpdateQty(lineKey(item), item.qty - 1)} style={{ width: 36, height: 36, border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 18, color: '#475569', display: 'flex', alignItems: 'center', justifyContent: 'center', WebkitTapHighlightColor: 'transparent' }}>−</button>
            <span style={{ fontSize: 14, fontWeight: 800, minWidth: 26, textAlign: 'center' as const, color: '#0f172a' }}>{item.qty}</span>
            <button onClick={() => onUpdateQty(lineKey(item), item.qty + 1)} style={{ width: 36, height: 36, border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 18, color: '#475569', display: 'flex', alignItems: 'center', justifyContent: 'center', WebkitTapHighlightColor: 'transparent' }}>+</button>
          </div>
        )}
        <button onClick={() => onRemove(lineKey(item))} style={{ fontSize: 11, color: '#ef4444', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', padding: '3px 7px', borderRadius: 5, WebkitTapHighlightColor: 'transparent' }}>🗑</button>
      </div>
    </div>
  )
}

// ─── Offers Group ─────────────────────────────────────────────────────────────
function OffersGroup({ upsellOffers, crossSellOffers, products, onAddToCart, fmt, cartItems }: {
  upsellOffers: UpsellOffer[]; crossSellOffers: UpsellOffer[]; products: AtlasProduct[]
  onAddToCart: (item: CartItem) => void; fmt: (n: number) => string; cartItems: CartItem[]
}) {
  const allOffers = [...upsellOffers, ...crossSellOffers]
  if (allOffers.length === 0) return null

  // Намираме оферти чиито продукти НЕ са все още в количката
  // (изключение: self-reward bundle подарък — там броим само добавеното ОТ ТАЗИ оферта)
  // ⚠️ ПОПРАВКА: "Клиентът избира сам" офертите нямат offer_product_id (той е празен —
  // изборът е измежду няколко продукта), затова product/variant тук винаги излизаше
  // undefined и офертата грешно отпадаше от activeOffers — а ако беше единствената
  // активна оферта, ЦЯЛАТА секция се скриваше, въпреки че условието е изпълнено.
  const activeOffers = allOffers.filter(offer => {
    if (offer.reward_mode === 'proportional') {
      return selfRewardAvailableQty(offer, cartItems) > 0
    }
    if (offer.reward_choice_product_ids?.length) {
      return offer.type === 'bundle'
        ? selfRewardAvailableQty(offer, cartItems) > 0 || !cartItems.some(i => i.fromOffer && i.offerId === offer.id)
        : !cartItems.some(i => i.fromOffer && i.offerId === offer.id)
    }
    const product = products.find(p => p.id === offer.offer_product_id)
    const variant  = product?.variants?.find(v => offer.offer_variant_id ? v.id === offer.offer_variant_id : v.active !== false)
    if (!variant) return false
    return isSelfRewardBundle(offer, variant.id)
      ? !cartItems.some(i => i.variantId === variant.id && i.fromOffer && i.offerId === offer.id)
      : !cartItems.some(i => i.variantId === variant.id)
  })

  // Всички оферти са добавени → скриваме цялата секция
  if (activeOffers.length === 0) return null

  return (
    <div style={{ marginBottom: 6 }}>
      <div style={{ fontSize: 9.5, fontWeight: 800, color: '#94a3b8', textTransform: 'uppercase' as const, letterSpacing: '0.09em', marginBottom: 4 }}>✨ Може да те заинтересува</div>
      <div style={{ display: 'flex', flexDirection: 'column' as const, gap: 5 }}>
        {allOffers.map(offer => <OfferCard key={offer.id} offer={offer} products={products} onAddToCart={onAddToCart} fmt={fmt} cartItems={cartItems} />)}
      </div>
    </div>
  )
}

// ─── Product Card ─────────────────────────────────────────────────────────────
function ProductCard({ product, onAddToCart, fmt, fmtLiter }: {
  product: AtlasProduct; onAddToCart: (item: CartItem) => void; fmt: (n: number) => string; fmtLiter: (n: number) => string
}) {
  const variants = (product.variants || []).filter(v => v.active !== false)
  const [selectedVariantId, setSelectedVariantId] = useState(variants[0]?.id || '')
  const [added, setAdded] = useState(false)
  const selectedVariant = variants.find(v => v.id === selectedVariantId) ?? variants[0]
  const discount = selectedVariant && selectedVariant.compare_price > selectedVariant.price
    ? Math.round(((selectedVariant.compare_price - selectedVariant.price) / selectedVariant.compare_price) * 100) : 0

  // ── Out-of-stock логика ────────────────────────────────────────────────────
  // Ако продуктът има варианти → изчерпан само когато избраният вариант е stock=0
  // Ако няма варианти → ползваме outOfStock флага подаден от page.tsx
  const selectedVariantOutOfStock = selectedVariant ? selectedVariant.stock === 0 : false
  const isOutOfStock = variants.length > 0 ? selectedVariantOutOfStock : (product.outOfStock === true)

  const handleAdd = () => {
    if (!selectedVariant || isOutOfStock) return
    onAddToCart({ productId: product.id, variantId: selectedVariant.id, productName: product.name, variantLabel: selectedVariant.label, price: selectedVariant.price, comparePrice: Number(selectedVariant.compare_price) > Number(selectedVariant.price) ? Number(selectedVariant.compare_price) : 0, qty: 1, emoji: product.emoji, img: product.img || '', size_liters: selectedVariant.size_liters })
    setAdded(true); setTimeout(() => setAdded(false), 1800)
  }

  return (
    <div
      style={{ background: '#fff', borderRadius: 20, overflow: 'hidden', boxShadow: '0 4px 32px rgba(0,0,0,.07)', border: `1.5px solid ${isOutOfStock ? '#fee2e2' : '#f0f0f0'}`, display: 'flex', flexDirection: 'column', transition: 'transform .2s, box-shadow .2s', opacity: isOutOfStock ? 0.85 : 1 }}
      onMouseEnter={e => { if (!isOutOfStock) { const el = e.currentTarget as HTMLElement; el.style.transform = 'translateY(-4px)'; el.style.boxShadow = '0 12px 48px rgba(0,0,0,.12)' } }}
      onMouseLeave={e => { const el = e.currentTarget as HTMLElement; el.style.transform = ''; el.style.boxShadow = '0 4px 32px rgba(0,0,0,.07)' }}>
      {/* Горна секция */}
      <div style={{ position: 'relative', background: isOutOfStock ? 'linear-gradient(135deg,#fef2f2,#fee2e2)' : 'linear-gradient(135deg,#f0fdf4,#dcfce7)', minHeight: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        {isOutOfStock
          ? <div style={{ position: 'absolute', top: 14, left: 14, background: '#dc2626', color: '#fff', fontSize: 11, fontWeight: 800, padding: '4px 12px', borderRadius: 30, letterSpacing: '0.05em', textTransform: 'uppercase' as const, boxShadow: '0 2px 8px rgba(220,38,38,0.3)' }}>⛔ Изчерпан</div>
          : product.badge && <div style={{ position: 'absolute', top: 14, left: 14, background: '#16a34a', color: '#fff', fontSize: 11, fontWeight: 800, padding: '4px 12px', borderRadius: 30, letterSpacing: '0.05em', textTransform: 'uppercase' as const }}>{product.badge}</div>
        }
        {discount > 0 && !isOutOfStock && <div style={{ position: 'absolute', top: 14, right: 14, background: '#dc2626', color: '#fff', fontSize: 12, fontWeight: 900, padding: '4px 10px', borderRadius: 30 }}>-{discount}%</div>}
        {product.img
          ? <Image
              src={product.img}
              alt={product.name}
              width={280}
              height={280}
              // ✅ ФИКС "Improve image delivery": CSS-ът показва снимката с
              // maxHeight:160 (реален render ~160px), но без sizes Next/Image
              // генерира srcset базиран на intrinsic width={280} — теглейки
              // 600x600 вариант вместо нужния. sizes="160px" казва точния
              // реален размер, quality={70} маха допълнителен waste.
              sizes="160px"
              quality={70}
              // ✅ ФИКС "has either width or height modified, but not the other":
              // height:'auto' беше зададено в style, но width — не (maxWidth:'100%'
              // не се брои за същото). Next/Image изисква и двете да са 'auto'
              // заедно, за да пресметне правилно пропорцията. width:'auto' добавен.
              style={{ maxHeight: 160, maxWidth: '100%', width: 'auto', height: 'auto', objectFit: 'contain', filter: isOutOfStock ? 'grayscale(35%)' : 'none', transition: 'filter .2s' }}
            />
          : <span style={{ fontSize: 72, filter: isOutOfStock ? 'grayscale(50%)' : 'none' }}>{product.emoji}</span>
        }
      </div>
      {/* Долна секция */}
      <div style={{ padding: '20px 22px 22px', flex: 1, display: 'flex', flexDirection: 'column' }}>
        <div style={{ fontSize: 11, fontWeight: 800, color: isOutOfStock ? '#9ca3af' : '#16a34a', letterSpacing: '0.07em', textTransform: 'uppercase' as const, marginBottom: 6 }}>{product.emoji} {product.subtitle}</div>
        <h3 style={{ fontFamily: "var(--font-cormorant), serif", fontSize: 22, fontWeight: 800, color: '#111', margin: '0 0 10px', lineHeight: 1.2 }}>{product.name}</h3>
        <p style={{ fontSize: 13, color: '#6b7280', lineHeight: 1.65, marginBottom: 16 }}>{product.desc}</p>
        {product.features?.length > 0 && (
          <ul style={{ margin: '0 0 18px', padding: 0, listStyle: 'none' }}>
            {product.features.slice(0, 3).map((f, i) => (
              <li key={i} style={{ fontSize: 12.5, color: '#374151', padding: '5px 0', display: 'flex', gap: 8, alignItems: 'flex-start', borderBottom: '1px solid #f5f5f5' }}>
                <span style={{ background: isOutOfStock ? '#d1d5db' : '#16a34a', color: '#fff', width: 15, height: 15, borderRadius: 4, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 8, fontWeight: 900, flexShrink: 0, marginTop: 1 }}>✓</span>{f}
              </li>
            ))}
          </ul>
        )}
        {variants.length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#6b7280', marginBottom: 8, textTransform: 'uppercase' as const, letterSpacing: '0.05em' }}>Избери количество:</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' as const }}>
              {variants.map(v => {
                const sel = v.id === selectedVariantId
                const variantOut = v.stock === 0
                const savePct = v.compare_price > v.price ? Math.round(((v.compare_price - v.price) / v.compare_price) * 100) : 0
                return (
                  <button key={v.id} onClick={() => setSelectedVariantId(v.id)}
                    style={{ flex: '1 1 calc(50% - 4px)', padding: '10px 12px', borderRadius: 12, border: sel ? `2px solid ${variantOut ? '#f87171' : '#16a34a'}` : `1.5px solid ${variantOut ? '#fecaca' : '#e5e7eb'}`, background: sel ? (variantOut ? '#fff1f1' : '#f0fdf4') : (variantOut ? '#fafafa' : '#fafafa'), cursor: 'pointer', textAlign: 'left' as const, transition: 'all .15s', fontFamily: 'inherit', position: 'relative' as const, opacity: variantOut ? 0.7 : 1 }}>
                    {/* Ribbon "ИЗЧЕРПАН" за варианта */}
                    {variantOut && (
                      <div style={{ position: 'absolute' as const, top: 0, right: 0, background: 'linear-gradient(135deg,#ef4444,#dc2626)', color: '#fff', fontSize: 8, fontWeight: 900, padding: '3px 8px', borderRadius: '0 10px 0 8px', letterSpacing: '0.05em' }}>
                        ИЗЧЕРПАН
                      </div>
                    )}
                    <div style={{ fontSize: 13, fontWeight: 800, color: variantOut ? '#9ca3af' : (sel ? '#15803d' : '#374151') }}>{v.label}</div>
                    <div style={{ fontSize: 16, fontWeight: 900, color: variantOut ? '#d1d5db' : (sel ? '#16a34a' : '#111'), marginTop: 2, textDecoration: variantOut ? 'line-through' : 'none' }}>{fmt(v.price)}</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2, flexWrap: 'wrap' as const }}>
                      {v.compare_price > v.price && !variantOut && <span style={{ fontSize: 11, color: '#9ca3af', textDecoration: 'line-through' }}>{fmt(v.compare_price)}</span>}
                      {!variantOut && <span style={{ fontSize: 11, fontWeight: 700, color: '#059669', background: '#d1fae5', padding: '1px 6px', borderRadius: 6 }}>{fmtLiter(v.price_per_liter)}</span>}
                    </div>
                    {savePct > 0 && v.size_liters >= 20 && !variantOut && <div style={{ fontSize: 10, fontWeight: 800, color: '#dc2626', marginTop: 3 }}>🔥 Спестяваш {savePct}%</div>}
                  </button>
                )
              })}
            </div>
          </div>
        )}
        {selectedVariant && !isOutOfStock && (
          <div style={{ background: '#f0fdf4', borderRadius: 12, padding: '12px 14px', marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: 11, color: '#6b7280', fontWeight: 600 }}>Избрано: {selectedVariant.label}</div>
              <div style={{ fontSize: 11, color: '#059669', fontWeight: 700 }}>{fmtLiter(selectedVariant.price_per_liter)} · {selectedVariant.size_liters}л</div>
            </div>
            <div style={{ textAlign: 'right' as const }}>
              <div style={{ fontSize: 22, fontWeight: 900, color: '#16a34a' }}>{fmt(selectedVariant.price)}</div>
              {selectedVariant.compare_price > selectedVariant.price && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, justifyContent: 'flex-end' }}>
                  <span style={{ fontSize: 12, color: '#9ca3af', textDecoration: 'line-through' }}>{fmt(selectedVariant.compare_price)}</span>
                  <span style={{ fontSize: 10, fontWeight: 800, background: '#fee2e2', color: '#dc2626', padding: '1px 6px', borderRadius: 5 }}>-{Math.round(((selectedVariant.compare_price - selectedVariant.price) / selectedVariant.compare_price) * 100)}%</span>
                </div>
              )}
            </div>
          </div>
        )}
        {/* ── БУТОН: нормален при наличност, красив out-of-stock при изчерпан ── */}
        {isOutOfStock ? (
          <div style={{ marginTop: 'auto' }}>
            {/* Изчерпан бутон */}
            <button
              disabled
              style={{ width: '100%', padding: '13px 20px', background: 'linear-gradient(135deg,#f1f5f9,#e2e8f0)', color: '#94a3b8', border: '1.5px solid #e2e8f0', borderRadius: 14, fontWeight: 800, fontSize: 15, cursor: 'not-allowed', fontFamily: 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, letterSpacing: '-0.01em' }}>
              <span style={{ fontSize: 16 }}>⛔</span> Временно изчерпан
            </button>
            {/* Call-to-action: насочва към другите продукти */}
            <div style={{ marginTop: 12, background: 'linear-gradient(135deg,#fff7ed,#ffedd5)', border: '1.5px solid #fed7aa', borderRadius: 14, padding: '13px 15px' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                <span style={{ fontSize: 20, flexShrink: 0, marginTop: 1 }}>💡</span>
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 800, color: '#92400e', marginBottom: 4, lineHeight: 1.3 }}>
                    Разгледай другите ни продукти
                  </div>
                  <div style={{ fontSize: 11.5, color: '#b45309', lineHeight: 1.55 }}>
                    Докато се допълват наличностите, Atlas Terra и AMINO са в наличност и доставяме до <strong>24 часа</strong>.
                  </div>
                </div>
              </div>
              <button
                onClick={() => { const el = document.getElementById('atlas') || document.querySelector('[data-section="products"]'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); else window.scrollTo({ top: 0, behavior: 'smooth' }) }}
                style={{ width: '100%', marginTop: 10, padding: '9px 14px', background: 'linear-gradient(135deg,#f97316,#ea580c)', color: '#fff', border: 'none', borderRadius: 10, fontWeight: 800, fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, boxShadow: '0 3px 12px rgba(249,115,22,0.35)', transition: 'all .2s' }}
                onMouseEnter={e => { (e.currentTarget as HTMLElement).style.filter = 'brightness(1.08)' }}
                onMouseLeave={e => { (e.currentTarget as HTMLElement).style.filter = '' }}>
                <span>👀</span> Виж наличните продукти
              </button>
            </div>
          </div>
        ) : (
          <div style={{ marginTop: 'auto' }}>
            <button
              onClick={handleAdd}
              disabled={!selectedVariant}
              style={{ display: 'block', width: '100%', padding: '13px 20px', background: added ? '#059669' : '#16a34a', color: '#fff', border: 'none', borderRadius: 12, fontWeight: 800, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit', transition: 'all .2s', transform: added ? 'scale(0.98)' : 'scale(1)' }}>
              {added ? '✓ Добавено!' : '🛒 Добави в количката'}
            </button>
            {product.slug && (
              <a
                href={`/products/${product.slug}`}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, marginTop: 10, fontSize: 12.5, color: '#059669', fontWeight: 600, textDecoration: 'none', opacity: 0.85, padding: '4px 0' }}
              >
                <span>📖</span>
                <span>Не си сигурен? Прочети повече →</span>
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
// ─── Cart Drawer ──────────────────────────────────────────────────────────────
function CartDrawer({
  items, shippingPrice, freeShippingAbove, sitePhone,
  onClose, onUpdateQty, onRemove, onAddToCart, onClearCart, products, marketingSettings, currencySymbol,
}: {
  items: CartItem[]; shippingPrice: number; freeShippingAbove: number; sitePhone: string
  onClose: () => void; onUpdateQty: (id: string, qty: number) => void; onRemove: (id: string) => void
  onAddToCart: (item: CartItem) => void; onClearCart: () => void; products: AtlasProduct[]
  marketingSettings: MarketingSettings | null; currencySymbol?: string
}) {
  const [step, setStep]               = useState<'cart' | 'checkout'>('cart')
  const [saved] = useState(loadCustomer)
  const [form, setForm]               = useState({ name: saved?.name ?? '', phone: saved?.phone ?? '', email: saved?.email ?? '', notes: '' })
  const [econtCity, setEcontCity]     = useState(saved?.econt?.city.name ?? '')   // "София"
  const [econtOffice, setEcontOffice] = useState(saved?.econt ? `Офис Еконт: ${saved.econt.office.name}, ${saved.econt.office.address}` : '')
  const [econtOfficeCode, setEcontOfficeCode] = useState(saved?.econt?.office.code ?? '') // "1234"
  const [econt, setEcont]             = useState(saved?.econt)
  const [remember, setRemember]       = useState(true)
  const [optOut, setOptOut]           = useState(false)   // „Не искам имейли с оферти“
  const [prefilled, setPrefilled]     = useState(!!saved)
  const [pickerKey, setPickerKey]     = useState(0)
  const forgetCustomer = () => {
    try { localStorage.removeItem(CUSTOMER_KEY) } catch {}
    setForm(f => ({ ...f, name: '', phone: '', email: '' }))
    setEcontCity(''); setEcontOffice(''); setEcontOfficeCode(''); setEcont(undefined)
    setInvoice({ type: 'none' })
    setOptOut(false)
    setPrefilled(false); setPickerKey(k => k + 1)
  }
  const [invoice, setInvoice]         = useState<InvoiceData>(saved?.invoice ?? { type: 'none' })

  // ── Abandoned cart tracking ──────────────────────────────────────────────
  // Debounced draft запис веднага щом клиентът въведе валиден имейл, докато
  // все още има артикули в количката — преди финалния бутон "Поръчай".
  // Без това не можем да достигнем хора, които попълват данни, но
  // напускат преди submit (истинската "изоставена количка").
  useEffect(() => {
    const email = form.email.trim().toLowerCase()
    const isValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    // Достатъчен е телефон ИЛИ имейл (повечето клиенти не пишат имейл)
    if (step !== 'checkout' || (!isValidEmail && !mobilePhone(form.phone)) || items.length === 0) return

    const timeoutId = setTimeout(() => {
      fetch('/api/carts/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: isValidEmail ? email : null,
          name: form.name.trim() || null,
          phone: form.phone.trim() || null,
          items: items.map(i => ({
            product_name: `${i.productName} — ${i.variantLabel}`,
            quantity: i.qty, unit_price: i.price,
          })),
          total: +items.reduce((s, i) => s + i.price * i.qty, 0).toFixed(2),
        }),
      }).catch(() => { /* best-effort — не пречи на checkout-а при грешка */ })
    }, 1500) // изчакваме клиентът да спре да пише

    return () => clearTimeout(timeoutId)
  }, [form.email, form.name, form.phone, items, step])
  const [submitting, setSubmitting]   = useState(false)
  const [done, setDone]               = useState(false)
  const [orderNumber, setOrderNumber] = useState('')
  const [orderId, setOrderId]         = useState('')
  // ✅ За визуалния "🔗 Част от оферта" таг върху обикновени редове, които в момента
  // действат като тригер за активна чифтосана оферта (виж computeActiveTriggerVariantIds)
  const activeTriggerVariantIds = useMemo(() => computeActiveTriggerVariantIds(marketingSettings, items), [marketingSettings, items])
  // ✅ orderIdRef — същото ID но в ref, обновява се СИНХРОННО.
  // useState е асинхронен → ако PostPurchaseModal се рендира преди React да е
  // приложил новия orderId state, originalOrderId ще е '' и PATCH-ът ще гърми.
  // Ref-ът се обновява веднага и винаги съдържа правилния ID.
  const orderIdRef                    = useRef('')
  const [error, setError]             = useState('')
  const [postPurchaseOffer, setPostPurchaseOffer] = useState<UpsellOffer | null>(null)
  // Запазваме данните на поръчката за да ги пратим в Discord при post-purchase
  const [lastOrderItems, setLastOrderItems]       = useState<any[]>([])
  const [lastOrderSubtotal, setLastOrderSubtotal] = useState(0)
  const [lastOrderShipping, setLastOrderShipping] = useState(0)
  const [lastOrderTotal, setLastOrderTotal]       = useState(0)
  const [lastOrderSavings, setLastOrderSavings]   = useState(0)
  // Discord: pending send — чакаме post-purchase решение (макс. 60с) преди изпращане
  const discordPendingRef = useRef<{
    timerHandle: ReturnType<typeof setTimeout> | null
    orderData: Parameters<typeof sendDiscordNotification>[0] | null
    sent: boolean
  }>({ timerHandle: null, orderData: null, sent: false })
  const innerRef = useRef<HTMLDivElement>(null)

  const headerBottom = useHeaderBottom()
  const isMobile     = useIsMobile()
  useLockBodyScroll(true)

  // ✅ ФИКС: рендваме overlay+drawer през React Portal директно в
  //    document.body, вместо на мястото им в JSX дървото (вътре в секция
  //    "atlas", вложена дълбоко в страницата). Причина: position:fixed
  //    спира да работи спрямо viewport-а, ако КОЙТО И ДА Е родител по веригата
  //    носи transform/filter/perspective/will-change:transform/contain —
  //    такъв родител може да бъде вкаран от browser extension, GTM тагове,
  //    A/B testing скриптове и т.н., извън нашия контрол. Portal напълно
  //    заобикаля риска, защото overlay+drawer вече не са DOM descendant-и
  //    на нищо от съдържанието на страницата.
  //    mounted guard: document.body съществува само client-side — изчакваме
  //    mount, за да няма hydration mismatch при евентуален SSR render.
  const [mounted, setMounted] = useState(false)
  useEffect(() => { setMounted(true) }, [])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  const sym               = currencySymbol ?? '€'
  const { fmt, fmtLiter } = makeFmt(sym)
  const subtotal          = items.reduce((s, i) => s + i.price * i.qty, 0)
  const totalSavings      = items.reduce((s, i) => i.comparePrice > i.price ? s + (i.comparePrice - i.price) * i.qty : s, 0)
  const shipping          = subtotal >= freeShippingAbove ? 0 : shippingPrice
  const total             = subtotal + shipping
  const ms                = marketingSettings

  // ── Тежки пратки: >1 бр. × 20л канистра → предупреждение ──────────────────
  const heavyItemsQty   = items.filter(i => i.size_liters >= 20).reduce((s, i) => s + i.qty, 0)
  const isHeavyShipment = heavyItemsQty > 1

  const upsellOffers: UpsellOffer[]    = ms?.upsell_enabled    ? ms.offers.filter(o => o.type === 'cart_upsell'  && offerMatches(o, items, subtotal)) : []
  const crossSellOffers: UpsellOffer[] = ms?.cross_sell_enabled ? ms.offers.filter(o => o.type === 'cross_sell'   && offerMatches(o, items, subtotal)) : []
  const bundleOffers: UpsellOffer[]    = ms?.cross_sell_enabled ? ms.offers.filter(o => o.type === 'bundle'       && offerMatches(o, items, subtotal)) : []
  // ✅ Bundle-и, чиито условия още НЕ са напълно изпълнени, но клиентът вече е започнал
  // (напр. има 2 от 5 нужни 20л туби) — показваме прогрес банер, не пълната оферта.
  const allProgressOffers: UpsellOffer[] = ms?.cross_sell_enabled
    ? ms.offers.filter(o => {
        if (o.type !== 'bundle' || !o.active || o.trigger_type !== 'bundle_requirements') return false
        if (o.reward_mode === 'proportional') {
          // Повтарящи се прагове: показваме прогрес, докато няма ГОТОВА за взимане
          // награда. Ако вече е взимал поне веднъж, показваме веднага (дори 0/15) —
          // за да не изчезва усещането за прогрес след всяко взимане на подарък.
          if (selfRewardAvailableQty(o, items) > 0) return false
          const claimedQty = items.filter(i => i.fromOffer && i.offerId === o.id).reduce((s, i) => s + i.qty, 0)
          if (claimedQty > 0) return true
          const into = bundleProgressIntoCurrentSet(o, items)
          return !!into && into.have > 0
        }
        return !offerMatches(o, items, subtotal) && bundleHasProgress(o, items)
      })
    : []

  // ✅ Една подкана на разфасовка — само за най-близкия следващ праг (100л, после 300л).
  const missingFor = (o: UpsellOffer) => {
    const r = o.bundle_requirements?.[0]
    if (!r) return Infinity
    const have = items.filter(i => !i.fromOffer && !!r.product_ids?.includes(i.productId) && Number(i.size_liters) === Number(r.size_liters))
      .reduce((s, i) => s + i.qty, 0)
    return (o.reward_mode === 'proportional' ? (Math.floor(have / r.qty) + 1) * r.qty : r.qty) - have
  }
  const bundleProgressOffers = allProgressOffers.filter(o => {
    const size = o.bundle_requirements?.[0]?.size_liters
    if (!size) return true
    const unclaimed = bundleOffers.some(b => b.reward_mode !== 'proportional' && !!b.reward_choice_product_ids?.length &&
      b.bundle_requirements?.[0]?.size_liters === size && selfRewardAvailableQty(b, items) > 0)
    if (unclaimed) return false
    const same = allProgressOffers.filter(x => x.bundle_requirements?.[0]?.size_liters === size)
    return same.sort((x, y) => missingFor(x) - missingFor(y))[0].id === o.id
  })

  // ✅ Ако cross-sell И bundle (или два bundle-а) съвпаднат едновременно и предлагат ЕДИН И СЪЩ
  //    продукт+вариант като награда, показваме само тази с най-висок приоритет — приоритетът е
  //    поредната ѝ позиция в списъка с оферти в админ панела (по-нагоре = по-приоритетна).
  const offerRank = new Map<string, number>((ms?.offers ?? []).map((o, i) => [o.id, i]))
  function dedupeByReward(offers: UpsellOffer[]): UpsellOffer[] {
    const winnerIdByKey = new Map<string, string>()
    for (const o of offers) {
      if (!o.offer_product_id) continue
      const key = `${o.offer_product_id}::${o.offer_variant_id || ''}`
      const curId = winnerIdByKey.get(key)
      if (!curId || (offerRank.get(o.id) ?? 0) < (offerRank.get(curId) ?? 0)) winnerIdByKey.set(key, o.id)
    }
    return offers.filter(o => !o.offer_product_id || winnerIdByKey.get(`${o.offer_product_id}::${o.offer_variant_id || ''}`) === o.id)
  }
  const dedupedCrossAndBundle = dedupeByReward([...crossSellOffers, ...bundleOffers])

  // Едно поле за имейл, показвано на едно от двете места (виж по-долу)
  const emailField = (required: boolean) => (
    <>
      <input className="cart-input" type="email" autoComplete="email" aria-label="Имейл"
        placeholder={required ? 'Имейл * (там получаваш фактурата)' : 'Имейл (по желание)'}
        value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
        style={{ marginBottom: 0 }} />
      <EmailTypoHint email={form.email} onAccept={email => setForm(f => ({ ...f, email }))} />
      {!form.email.trim() ? (
        !required && <div style={{ marginTop: 5, fontSize: 11.5, color: '#64748b' }}>Ако искаш детайлите на поръчката и на имейл.</div>
      ) : (
        <div style={{ marginTop: 6, fontSize: 11.5, color: '#64748b', lineHeight: 1.5 }}>
          Понякога ще ти пращаме съвети и оферти за подобни продукти.
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 3, cursor: 'pointer' }}>
            <input type="checkbox" checked={optOut} onChange={e => setOptOut(e.target.checked)} />
            Не искам такива имейли
          </label>
        </div>
      )}
    </>
  )

  const handleOrder = async () => {
    if (!form.name.trim() || !form.phone.trim()) {
      setError('Моля попълни имена и телефон.'); return
    }
    if (!econtCity || !econtOffice) {
      setError('Моля избери офис на Еконт за доставка.'); return
    }
    // Валидация на фактурните данни
    if (invoice.type === 'company') {
      if (!invoice.company_name?.trim() || !invoice.company_eik?.trim() || !invoice.company_address?.trim()) {
        setError('За фактура на фирма: попълни Име, ЕИК и адрес на регистрация.'); return
      }
    }
    if (invoice.type === 'person') {
      if (!invoice.person_names?.trim() || !invoice.person_egn?.trim() || !invoice.person_address?.trim()) {
        setError('За фактура на физ. лице: попълни три имена, ЕГН и адрес.'); return
      }
    }
    const email = form.email.trim()
    if (invoice.type !== 'none' && !email) {
      setError('За фактура въведи имейл — там ще я получиш.'); return
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      setError(invoice.type !== 'none' ? 'Провери имейла — изглежда непълен.' : 'Провери имейла или изтрий полето — не е задължително.'); return
    }
    setSubmitting(true); setError('')
    try {
      const orderItems = items.map(i => {
        const baseName = `${i.productName} — ${i.variantLabel}`
        // [UPSELL]/[CROSS] префикс → запазва се в DB, чете се от admin
        const productName = i.fromOffer
          ? i.offerType === 'cross_sell' ? `[CROSS] ${baseName}` : `[UPSELL] ${baseName}`
          : baseName
        return {
          product_name: productName,
          variant_id: i.variantId || undefined,
          quantity: i.qty, unit_price: i.price, total_price: +(i.price * i.qty).toFixed(2),
          from_offer: i.fromOffer || false,
          offer_type: i.offerType || undefined,
          compare_price: i.comparePrice > i.price ? i.comparePrice : undefined,
          offer_discount_pct: (() => {
            const match = i.variantLabel.match(/\(-?(\d+)%\)/)
            return match ? parseInt(match[1]) : undefined
          })(),
        }
      })
      const hasUpsell   = items.some(i => i.fromOffer && i.offerType === 'cart_upsell')
      const hasCross    = items.some(i => i.fromOffer && i.offerType === 'cross_sell')
      const hasAnyOffer = items.some(i => i.fromOffer)
      const offerMarkers: string[] = []
      if (hasUpsell || (hasAnyOffer && !hasCross)) offerMarkers.push('[CART-UPSELL]')
      if (hasCross) offerMarkers.push('[CROSS-SELL]')

      const notesValue = (() => {
        const base = form.notes.trim()
        return offerMarkers.length > 0 ? [base, ...offerMarkers].filter(Boolean).join(' ').trim() : base || null
      })()

      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: form.name.trim(), customer_phone: form.phone.trim(),
          customer_email: form.email.trim() || null,
          marketing_consent: !!form.email.trim() && !optOut,
          marketing_optout:  !!form.email.trim() && optOut,
          customer_city: econtCity,
          customer_address: econtOffice,
          customer_notes: notesValue,
          offer_type: hasUpsell ? 'cart_upsell' : hasCross ? 'cross_sell' : null,
          courier: 'econt', econt_office_code: econtOfficeCode,
          payment_method: 'cod',
          items: orderItems.map(({ from_offer, ...rest }) => rest),
          // ✅ Източник на поръчката: явни UTM → referrer/приложение → първи досег (виж lib/traffic-source.ts)
          ...resolveOrderSource(),
          subtotal: +subtotal.toFixed(2), shipping: +shipping.toFixed(2), total: +total.toFixed(2),
          invoice: invoice.type !== 'none' ? (({ _savedType, ...inv }) => inv)(invoice) : null,
        }),
      })
      if (!res.ok) {
        let errMsg = `Грешка ${res.status}`
        try { const errData = await res.json(); errMsg = errData.error || errMsg } catch {}
        throw new Error(errMsg)
      }
      const data = await res.json()
      const newOrderNumber = data.order_number || ''
      const newOrderId     = data.id || data.order_id || ''
      setOrderNumber(newOrderNumber); setOrderId(newOrderId)
      // ✅ Обновяваме ref-а СИНХРОННО — веднага достъпен без чакане на React render
      orderIdRef.current = newOrderId

      // ── Snapshot ПРЕДИ изчистване на количката ────────────────────────────
      // items и subtotal ще са [] и 0 след onClearCart() по-долу.
      // Пазим копие в локални променливи — живеят в closure-а на функцията.
      const itemsSnapshot    = [...items]
      const subtotalSnapshot = subtotal

      // Запазваме snapshot на поръчката преди да изчистим количката
      setLastOrderItems(orderItems)
      setLastOrderSubtotal(+subtotal.toFixed(2))
      setLastOrderShipping(+shipping.toFixed(2))
      setLastOrderTotal(+total.toFixed(2))
      setLastOrderSavings(+totalSavings.toFixed(2))
      try {
        if (remember) localStorage.setItem(CUSTOMER_KEY, JSON.stringify({ name: form.name.trim(), phone: form.phone.trim(), email: form.email.trim(), econt, invoice: invoice.type !== 'none' ? { ...invoice, person_egn: undefined, _savedType: undefined } : undefined }))
        else localStorage.removeItem(CUSTOMER_KEY)
      } catch {}
      setDone(true); onClearCart()

      // Маркираме abandoned-cart drafta (ако има) като завършен — spre reminder-a
      if (form.email.trim()) {
        fetch('/api/carts/track', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: form.email.trim().toLowerCase() }),
        }).catch(() => {})
      }

      // ── Discord: изчакваме post-purchase решението (макс. 60с) ──────────
      // Ако няма post-purchase оферта → изпращаме след 3с (буфер за запазване на поръчката)
      // Ако има pp оферта → изчакваме 60с; ако клиентът я приеме → handleAccept изпраща
      // сам с post_purchase поле; ако не → таймерът изпраща без нея.
      const baseDiscordPayload: Parameters<typeof sendDiscordNotification>[0] = {
        order_number: newOrderNumber, customer_name: form.name.trim(),
        customer_phone: form.phone.trim(), customer_city: econtCity,
        customer_address: econtOffice, customer_notes: notesValue,
        courier: 'econt', payment_method: 'cod',
        subtotal: +subtotal.toFixed(2), shipping: +shipping.toFixed(2), total: +total.toFixed(2),
        total_savings: +totalSavings.toFixed(2), items: orderItems,
        has_upsell: hasUpsell, has_cross_sell: hasCross, currency_symbol: sym,
        invoice: invoice.type !== 'none' ? (({ _savedType, ...inv }) => inv)(invoice) : null,
        _orderId: newOrderId,
      }

      // ── Зареждаме маркетинг настройките ако още не са заредени ──────────
      // ms може да е null ако потребителят е поръчал много бързо след зареждане —
      // fetch('/api/marketing') все още не е завършил. Извикваме го синхронно тук.
      let currentMs = ms
      if (!currentMs) {
        try {
          const r = await fetch('/api/marketing', { cache: 'no-store' })
          if (r.ok) currentMs = await r.json()
        } catch {
          // Ако гръмне — продължаваме без PP оферта, поръчката не е засегната
        }
      }

      // ✅ Ползваме currentMs + itemsSnapshot (не изчистените стойности)
      const hasPPOffer = currentMs?.post_purchase_enabled &&
        currentMs.offers.some(o => o.type === 'post_purchase' && offerMatches(o, itemsSnapshot, subtotalSnapshot))

      // Отменяме евентуален предишен таймер
      if (discordPendingRef.current.timerHandle) clearTimeout(discordPendingRef.current.timerHandle)
      discordPendingRef.current.sent = false
      discordPendingRef.current.orderData = baseDiscordPayload

      const discordDelay = hasPPOffer ? 60_000 : 3_000
      discordPendingRef.current.timerHandle = setTimeout(() => {
        if (!discordPendingRef.current.sent && discordPendingRef.current.orderData) {
          discordPendingRef.current.sent = true
          void sendDiscordNotification(discordPendingRef.current.orderData)
        }
      }, discordDelay)

      // ── Post-purchase upsell ──────────────────────────────────────────────
      if (hasPPOffer) {
        // ✅ currentMs + itemsSnapshot — не изчистените стойности
        const pp = currentMs!.offers.filter(o => o.type === 'post_purchase' && offerMatches(o, itemsSnapshot, subtotalSnapshot))
        if (pp.length > 0) setTimeout(() => setPostPurchaseOffer(pp[0]), Math.max(0, (currentMs!.post_purchase_delay ?? 2)) * 1000)
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Грешка при изпращане. Моля опитай отново.')
    } finally { setSubmitting(false) }
  }

  // Преди mount (или при евентуален SSR pass) няма document.body → нищо
  // не рендваме, вместо да гърми createPortal(..., undefined).
  if (!mounted) return null

  return createPortal(
    <>
      <style>{`

        /* ══ OVERLAY ══════════════════════════════════════════════ */
        .cart-overlay {
          position: fixed; left: 0; right: 0; bottom: 0; top: 60px;
          background: rgba(15,23,42,.5); z-index: 999998;
          backdrop-filter: blur(3px); -webkit-backdrop-filter: blur(3px);
          cursor: pointer; touch-action: none;
        }

        /* ══ DRAWER ДЕСКТОП ═══════════════════════════════════════ */
        .cart-drawer {
          position: fixed; right: 0; top: 60px; bottom: 0;
          width: 100%; max-width: 460px;
          background: #fff; z-index: 999999;
          display: flex; flex-direction: column;
          box-shadow: -20px 0 60px rgba(0,0,0,.18);
          animation: cartSlideIn .28s cubic-bezier(.4,0,.2,1);
          font-family: var(--font-dm-sans), sans-serif;
          overflow: hidden; border-radius: 0 0 0 14px;
          /* ✅ FIX: Гарантираме drawer да не излиза от viewport */
          max-height: calc(100vh - 60px);
        }

        /* ══ МОБИЛНИ ≤ 640px: ЦЯЛ ЕКРАН ══════════════════════════
           top: 0 — покрива целия екран (urgency bar + header са под overlay)
           Drawer се анимира отдолу нагоре
           ══════════════════════════════════════════════════════════ */
        @media (max-width: 640px) {
          .cart-overlay { top: 0 !important; }
          .cart-drawer {
            top: 0 !important;
            left: 0; right: 0; bottom: 0;
            max-width: 100%; border-radius: 0;
            max-height: 100dvh !important;
            animation: cartSlideUp .3s cubic-bezier(.4,0,.2,1);
          }
        }

        @keyframes cartSlideIn { from { transform: translateX(105%); opacity:.5 } to { transform:translateX(0); opacity:1 } }
        @keyframes cartSlideUp  { from { transform: translateY(100%) } to { transform: translateY(0) } }

        /* ══ CART HEADER ══════════════════════════════════════════ */
        .cart-header {
          padding: 10px 16px 9px;
          border-bottom: 1.5px solid #f1f5f9; background: #fff;
          flex-shrink: 0; position: sticky; top: 0; z-index: 10;
        }
        @media (max-width: 640px) {
          /* На мобилни drawer е full-screen (top:0) — показваме header с drag+title+X */
          .cart-header { padding: 8px 16px 9px; border-bottom: 1.5px solid #f1f5f9; }
          .cart-header-content { display: flex !important; }
        }

        .cart-drag-handle { display: none; }
        @media (max-width: 640px) {
          .cart-drag-handle {
            display: block; width: 36px; height: 4px;
            background: #e2e8f0; border-radius: 99px; margin: 0 auto 6px;
          }
        }

        /* ══ SCROLL AREA ══════════════════════════════════════════
           overscroll-behavior:contain — спира scroll на фона
           touch-action:pan-y — Safari scroll fix
           ══════════════════════════════════════════════════════════ */
        .cart-inner {
          flex: 1; overflow-y: auto; -webkit-overflow-scrolling: touch;
          overscroll-behavior: contain; overscroll-behavior-y: contain;
          padding: 12px 16px; min-height: 0; touch-action: pan-y;
        }
        .cart-inner::-webkit-scrollbar { width: 3px }
        .cart-inner::-webkit-scrollbar-thumb { background: #e2e8f0; border-radius: 99px }

        /* ══ OFFER CARD — компактен на мобилни ═══════════════════ */
        .offer-card-wrap { padding: 10px 10px 10px 11px; }
        @media (max-width: 640px) {
          .offer-card-wrap { padding: 7px 7px 7px 9px; }
          .offer-desc-inline { display: none; }
        }

        /* ══ FOOTER ══════════════════════════════════════════════ */
        .cart-footer {
          padding: 10px 16px;
          padding-bottom: max(14px, env(safe-area-inset-bottom, 14px));
          border-top: 1px solid #f1f5f9; background: #fff; flex-shrink: 0;
        }
        @media (max-width: 640px) {
          .cart-footer { padding-bottom: max(24px, env(safe-area-inset-bottom, 24px)); }
        }

        /* ══ INPUTS ═══════════════════════════════════════════════ */
        .cart-input {
          width: 100%; padding: 10px 12px; border: 1.5px solid #e2e8f0;
          border-radius: 10px; font-family: inherit; font-size: 16px;
          outline: none; box-sizing: border-box; margin-bottom: 7px;
          color: #0f172a; background: #fff;
          transition: border-color .15s, box-shadow .15s;
          -webkit-appearance: none; appearance: none;
        }
        @media (max-width: 640px) { .cart-input { font-size: 16px; } }
        .cart-input:focus { border-color: #16a34a; box-shadow: 0 0 0 2.5px rgba(22,163,74,.1) }
        .cart-input::placeholder { color: #c8d4e0 }

        /* ══ БУТОНИ ═══════════════════════════════════════════════ */
        .cart-btn-primary {
          width: 100%; padding: 14px;
          background: linear-gradient(135deg,#16a34a,#15803d);
          color: #fff; border: none; border-radius: 13px;
          font-weight: 800; font-size: 15px; cursor: pointer;
          font-family: inherit; transition: all .2s;
          box-shadow: 0 4px 14px rgba(22,163,74,.3);
          letter-spacing: -.01em; touch-action: manipulation;
          -webkit-tap-highlight-color: transparent;
        }
        .cart-btn-primary:disabled { opacity:.5; cursor:not-allowed; box-shadow:none }
        .cart-btn-primary:hover:not(:disabled) { filter:brightness(1.06); box-shadow:0 6px 20px rgba(22,163,74,.4) }
        .cart-btn-primary:active:not(:disabled) { transform:scale(.98) }

        .cart-btn-secondary {
          width: 100%; padding: 11px; background: #f8fafc; color: #64748b;
          border: 1px solid #f1f5f9; border-radius: 12px; font-weight: 700;
          font-size: 13.5px; cursor: pointer; font-family: inherit; margin-top: 7px;
          transition: all .15s; touch-action: manipulation;
          -webkit-tap-highlight-color: transparent;
        }
        .cart-btn-secondary:active { background:#f1f5f9; color:#0f172a }

        /* ══ CLOSE BTN ════════════════════════════════════════════ */
        .cart-close-btn {
          min-width: 40px; min-height: 40px; width: 40px; height: 40px;
          border: 1.5px solid #e2e8f0; background: #f8fafc;
          border-radius: 11px; cursor: pointer; font-size: 16px; color: #475569;
          display: flex; align-items: center; justify-content: center;
          transition: all .15s; flex-shrink: 0;
          touch-action: manipulation; -webkit-tap-highlight-color: transparent;
          font-weight: 800;
        }
        .cart-close-btn:hover { background:#fee2e2; border-color:#fca5a5; color:#dc2626 }
        .cart-close-btn:active { transform:scale(.88); background:#fecaca }

        /* ══ MOBILE MISC ══════════════════════════════════════════ */
        @media (max-width: 640px) {
          .cart-city-addr { flex-direction: column !important; gap: 0 !important }
          .cart-city-addr .cart-input { margin-bottom: 7px }
          /* Потискаме mob-nav (z-index:199) — overlay-ът е z-index:999998 */
          /* Двата елемента вече са под overlay автоматично — без нужда от override */
        }
      `}</style>

      {postPurchaseOffer && (
        <PostPurchaseModal
          offer={postPurchaseOffer} products={products}
          customerData={{ name: form.name, phone: form.phone, city: econtCity, address: econtOffice, notes: form.notes, courier: 'econt' }}
          originalOrderId={orderIdRef.current} originalOrderNumber={orderNumber} currencySymbol={sym}
          onAccept={() => setPostPurchaseOffer(null)}
          onDismiss={() => {
            // Клиентът отказа — изпращаме Discord веднага (без pp)
            if (!discordPendingRef.current.sent && discordPendingRef.current.orderData) {
              if (discordPendingRef.current.timerHandle) clearTimeout(discordPendingRef.current.timerHandle)
              discordPendingRef.current.sent = true
              void sendDiscordNotification(discordPendingRef.current.orderData)
            }
            setPostPurchaseOffer(null)
          }} fmt={fmt}
          originalOrderItems={lastOrderItems}
          originalSubtotal={lastOrderSubtotal}
          originalShipping={lastOrderShipping}
          originalTotal={lastOrderTotal}
          originalSavings={lastOrderSavings}
          onClaimDiscord={() => {
            // Модалът поема отговорността за Discord — отменяме fallback таймера
            if (discordPendingRef.current.timerHandle) clearTimeout(discordPendingRef.current.timerHandle)
            discordPendingRef.current.sent = true // маркираме като изпратено
          }}
        />
      )}

      {/* Overlay/Drawer: top:0 на мобилни (цял екран), headerBottom на десктоп.
          На мобилни header-ът минава ВИЗУАЛНО отгоре чрез по-висок z-index
          (виж .site-header в CSS media query) — количката остава top:0, но
          горната ѝ част се скрива зад менюто. */}
      <div className="cart-overlay" onClick={onClose}
        style={isMobile ? undefined : { top: Math.max(48, headerBottom) } as React.CSSProperties} />

      <div className="cart-drawer" role="dialog" aria-modal="true" aria-label="Количка"
        style={
          isMobile
            ? { top: 0, maxHeight: '100dvh' } as React.CSSProperties
            : { top: Math.max(48, headerBottom), maxHeight: `calc(100vh - ${Math.max(48, headerBottom)}px)` } as React.CSSProperties
        }>

        {/* ── HEADER ── */}
        <div className="cart-header">
          <div className="cart-drag-handle" />
          <div className="cart-header-content" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
              <div style={{ width: 34, height: 34, borderRadius: 10, flexShrink: 0, background: done ? 'linear-gradient(135deg,#16a34a,#15803d)' : step === 'checkout' ? 'linear-gradient(135deg,#0369a1,#1d4ed8)' : 'linear-gradient(135deg,#0f172a,#1e293b)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16 }}>
                {done ? '✅' : step === 'cart' ? '🛒' : '📦'}
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 14.5, color: '#0f172a', letterSpacing: '-.01em', whiteSpace: 'nowrap' as const, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {done ? 'Поръчката е приета!' : step === 'cart' ? 'Количка' : 'Финализирай поръчката'}
                </div>
                {!done && step === 'cart' && items.length > 0 && (
                  <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 1 }}>
                    {items.reduce((s, i) => s + i.qty, 0)} бр.
                    {totalSavings > 0 && <span style={{ color: '#dc2626', fontWeight: 700 }}> · -{fmt(totalSavings)}</span>}
                  </div>
                )}
                {!done && step === 'checkout' && <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 1 }}>Стъпка 2 от 2</div>}
              </div>
            </div>
            <button onClick={onClose} className="cart-close-btn" aria-label="Затвори количката">✕</button>
          </div>
        </div>

        {/* ── УСПЕХ ── */}
        {done ? (
          <div className="cart-inner" style={{ textAlign: 'center', paddingTop: 52 }}>
            <div style={{ fontSize: 68, marginBottom: 14 }}>🎉</div>
            <h2 style={{ fontFamily: "var(--font-cormorant),serif", fontSize: 26, fontWeight: 800, marginBottom: 10, color: '#111' }}>Благодаря!</h2>
            {orderNumber && <div style={{ display: 'inline-block', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 10, padding: '8px 18px', marginBottom: 14, fontSize: 13, fontWeight: 700, color: '#166534' }}>Поръчка №{orderNumber}</div>}
            <p style={{ color: '#6b7280', fontSize: 14, lineHeight: 1.7, marginBottom: 20 }}>Поръчката ти е получена. Ще се свържем с теб скоро за потвърждение.</p>
            <p style={{ fontSize: 14, color: '#374151' }}>📞 При въпроси: <a href={`tel:${sitePhone}`} style={{ color: '#16a34a', fontWeight: 700 }}>{sitePhone}</a></p>
          </div>

        /* ── СТЪПКА 1: КОЛИЧКА ── */
        ) : step === 'cart' ? (
          <>
            <div className="cart-inner" ref={innerRef}>
              {items.length === 0 ? (
                <div style={{ textAlign: 'center', paddingTop: 64, paddingBottom: 32 }}>
                  <div style={{ fontSize: 54, marginBottom: 14 }}>🛒</div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: '#0f172a', marginBottom: 6 }}>Количката е празна</div>
                  <div style={{ fontSize: 13, color: '#94a3b8' }}>Разгледай продуктите и добави нещо</div>
                </div>
              ) : items.map(item => (
                <CartItemRow key={lineKey(item)} item={item} onUpdateQty={onUpdateQty} onRemove={onRemove} fmt={fmt} isActiveTrigger={activeTriggerVariantIds.has(item.variantId)} />
              ))}
              {items.length > 0 && (
                <div style={{ marginTop: 12 }}>
                {/* Upsell + Cross-sell */}
                {bundleProgressOffers.length > 0 && (
                  <div style={{ marginBottom: 6, display: 'flex', flexDirection: 'column' as const, gap: 6 }}>
                    {bundleProgressOffers.map(o => <BundleProgressCard key={o.id} offer={o} products={products} cartItems={items} />)}
                  </div>
                )}
                <OffersGroup upsellOffers={upsellOffers} crossSellOffers={dedupedCrossAndBundle} products={products} onAddToCart={onAddToCart} fmt={fmt} cartItems={items} />

                {/* Ценово резюме */}
                <div style={{ background: '#f8fafc', borderRadius: 14, padding: '13px 15px', marginBottom: 13, border: '1px solid #f1f5f9' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: 13, color: '#64748b', fontWeight: 500 }}>
                    <span>Продукти</span><span>{fmt(subtotal)}</span>
                  </div>
                  {totalSavings > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: 13, color: '#059669', fontWeight: 700 }}>
                      <span>🏷 Спестяваш</span><span>-{fmt(totalSavings)}</span>
                    </div>
                  )}
                  <div style={{ borderTop: totalSavings > 0 ? '1px solid #f1f5f9' : 'none', paddingTop: totalSavings > 0 ? 8 : 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: shipping === 0 ? 0 : 5, fontSize: 13 }}>
                      <span style={{ color: '#64748b', fontWeight: 500 }}>🚚 Доставка</span>
                      <span>{shipping === 0 ? <span style={{ color: '#16a34a', fontWeight: 800 }}>Безплатна 🎉</span> : <span style={{ fontWeight: 700, color: '#0f172a' }}>{fmt(shipping)}</span>}</span>
                    </div>
                    {shipping > 0 && (() => {
                      const goal = ms?.progress_bar_enabled ? (ms.progress_goal_amount || freeShippingAbove) : freeShippingAbove
                      const pct  = Math.min(100, (subtotal / goal) * 100)
                      const left = goal - subtotal
                      return (
                        <div>
                          <div style={{ background: 'rgba(0,0,0,.06)', borderRadius: 99, height: 5, overflow: 'hidden', marginBottom: 4 }}>
                            <div style={{ width: `${pct}%`, height: '100%', background: 'linear-gradient(90deg,#16a34a,#4ade80)', borderRadius: 99, transition: 'width .6s cubic-bezier(.4,0,.2,1)' }} />
                          </div>
                          <div style={{ fontSize: 11, color: '#94a3b8', display: 'flex', justifyContent: 'space-between' }}>
                            <span>Добави още <strong style={{ color: '#16a34a' }}>{fmt(left)}</strong> за безплатна</span>
                            <span>{fmt(goal)}</span>
                          </div>
                        </div>
                      )
                    })()}
                  </div>
                </div>

                </div>
              )}
            </div>

            {items.length > 0 && (
              <div className="cart-footer">
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 13, fontSize: 21, fontWeight: 900, color: '#0f172a', letterSpacing: '-.02em' }}>
                  <span>Общо</span>
                  <div style={{ textAlign: 'right' as const }}>
                    <div style={{ color: '#16a34a' }}>{fmt(total)}</div>
                    {totalSavings > 0 && <div style={{ fontSize: 11, color: '#dc2626', fontWeight: 700 }}>Пести {fmt(totalSavings)} спрямо редовна цена</div>}
                  </div>
                </div>
                <button className="cart-btn-primary" onClick={() => setStep('checkout')}>Продължи към поръчка →</button>
              </div>
            )}
          </>

        /* ── СТЪПКА 2: CHECKOUT ── */
        ) : (
          <>
            <div className="cart-inner">
              {/* COD banner */}
              <div style={{ background: 'linear-gradient(135deg,#f0fdf4,#dcfce7)', border: '1px solid #bbf7d0', borderRadius: 11, padding: '9px 13px', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 9 }}>
                <span style={{ fontSize: 20, flexShrink: 0 }}>💵</span>
                <div>
                  <div style={{ fontWeight: 800, fontSize: 12.5, color: '#15803d' }}>Наложен платеж</div>
                  <div style={{ fontSize: 11, color: '#166534', marginTop: 1 }}>Плащаш само при получаване — без предплащане</div>
                </div>
              </div>

              {prefilled && (
                <div style={{ marginBottom: 10, fontSize: 12, color: '#166534', background: '#f0fdf4', borderRadius: 10, padding: '8px 12px' }}>
                  Попълнихме данните от миналата поръчка. Провери ги.{' '}
                  <button type="button" onClick={forgetCustomer} style={{ background: 'none', border: 'none', color: '#166534', textDecoration: 'underline', fontWeight: 700, cursor: 'pointer', padding: 0 }}>Изчисти</button>
                </div>
              )}

              {/* Данни */}
              <div style={{ marginBottom: 13 }}>
                <div style={{ fontSize: 10.5, fontWeight: 800, color: '#94a3b8', letterSpacing: '0.08em', textTransform: 'uppercase' as const, marginBottom: 8 }}>👤 Данни за получателя</div>
                <input className="cart-input" placeholder="Три имена *" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} autoComplete="name" />
                <input className="cart-input" placeholder="Телефон *" type="tel" value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} autoComplete="tel" style={{ marginBottom: 0 }} />
              </div>

              {/* Офис Еконт */}
              <div style={{ marginBottom: 13 }}>
                <div style={{ fontSize: 10.5, fontWeight: 800, color: '#94a3b8', letterSpacing: '0.08em', textTransform: 'uppercase' as const, marginBottom: 8 }}>
                  📦 Офис на Еконт за доставка
                </div>
                {isHeavyShipment && (
                  <div style={{ background: '#fffbeb', border: '1.5px solid #fde68a', borderRadius: 10, padding: '9px 12px', marginBottom: 9, fontSize: 12, color: '#92400e', fontWeight: 600, display: 'flex', gap: 8, alignItems: 'flex-start', lineHeight: 1.5 }}>
                    <span style={{ flexShrink: 0, fontSize: 15 }}>⚠️</span>
                    <span>Поръчката съдържа <strong>{heavyItemsQty} × 20л канистри</strong>. Поради тегло (над 30 кг) доставката е само до офис на Еконт.</span>
                  </div>
                )}
                <EcontOfficePicker key={pickerKey} initial={econt} onPick={setEcont} onSelect={(city, office, code) => {
                  setEcontCity(city)
                  setEcontOffice(office)
                  setEcontOfficeCode(code)
                }} />
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10, fontSize: 12, color: '#475569', cursor: 'pointer' }}>
                  <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />
                  Запомни ме за следващата поръчка
                </label>
              </div>

              {/* Имейл — по желание; при фактура полето е вътре в нея */}
              {invoice.type === 'none' && <div style={{ marginBottom: 13 }}>{emailField(false)}</div>}

              {/* Бележки */}
              <div style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 10.5, fontWeight: 800, color: '#94a3b8', letterSpacing: '0.08em', textTransform: 'uppercase' as const, marginBottom: 8 }}>💬 Бележки (по желание)</div>
                <textarea className="cart-input" placeholder="Допълнителни инструкции..." rows={2} value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} style={{ resize: 'none' as const, marginBottom: 0 }} />
              </div>

              {/* ══ ФАКТУРА ════════════════════════════════════════════ */}
              <div style={{ marginBottom: 14 }}>

                {/* Toggle бутон */}
                <button
                  onClick={() => setInvoice(prev =>
                    prev.type !== 'none'
                      ? { ...prev, _savedType: prev.type as string, type: 'none' }
                      : { ...prev, type: (prev._savedType as InvoiceType) || 'company' }
                  )}
                  style={{
                    width: '100%', display: 'flex', alignItems: 'center', gap: 12,
                    padding: '12px 14px', border: `2px solid ${invoice.type !== 'none' ? '#7c3aed' : '#e2e8f0'}`,
                    borderRadius: invoice.type !== 'none' ? '12px 12px 0 0' : 12,
                    background: invoice.type !== 'none' ? 'linear-gradient(135deg,#faf5ff,#f3e8ff)' : '#fafafa',
                    cursor: 'pointer', fontFamily: 'inherit', transition: 'all .2s', textAlign: 'left' as const,
                    borderBottom: invoice.type !== 'none' ? 'none' : undefined,
                  }}>
                  {/* Custom checkbox */}
                  <div style={{
                    width: 20, height: 20, borderRadius: 6, flexShrink: 0,
                    background: invoice.type !== 'none' ? '#7c3aed' : '#fff',
                    border: `2px solid ${invoice.type !== 'none' ? '#7c3aed' : '#d1d5db'}`,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    transition: 'all .2s', boxShadow: invoice.type !== 'none' ? '0 2px 8px rgba(124,58,237,.35)' : 'none',
                  }}>
                    {invoice.type !== 'none' && (
                      <svg width="11" height="9" viewBox="0 0 11 9" fill="none">
                        <path d="M1 4L4 7L10 1" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                    )}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 800, color: invoice.type !== 'none' ? '#5b21b6' : '#374151', lineHeight: 1.2 }}>
                      Искам фактура
                    </div>
                    <div style={{ fontSize: 11, color: invoice.type !== 'none' ? '#8b5cf6' : '#9ca3af', marginTop: 2 }}>
                      {invoice.type !== 'none' ? 'Попълни данните за фактуриране по-долу' : 'За фирма или физическо лице'}
                    </div>
                  </div>
                  <div style={{ fontSize: 18, transition: 'transform .2s', transform: invoice.type !== 'none' ? 'rotate(180deg)' : 'none' }}>
                    🧾
                  </div>
                </button>

                {/* Разгъващо се тяло */}
                {invoice.type !== 'none' && (
                  <div style={{
                    border: '2px solid #7c3aed', borderTop: 'none',
                    borderRadius: '0 0 12px 12px', background: '#fdf8ff',
                    overflow: 'hidden',
                  }}>

                    {/* Тип — Фирма / Физ. лице */}
                    <div style={{ display: 'flex', borderBottom: '1.5px solid #ede9fe' }}>
                      {([
                        { v: 'company' as InvoiceType, icon: '🏢', label: 'Фирма' },
                        { v: 'person'  as InvoiceType, icon: '👤', label: 'Физ. лице' },
                      ] as { v: InvoiceType; icon: string; label: string }[]).map((opt, i) => (
                        <button key={opt.v}
                          onClick={() => setInvoice({ type: opt.v })}
                          style={{
                            flex: 1, padding: '11px 8px',
                            background: invoice.type === opt.v ? '#ede9fe' : '#faf5ff',
                            border: 'none', borderRight: i === 0 ? '1.5px solid #ede9fe' : 'none',
                            cursor: 'pointer', fontFamily: 'inherit', fontWeight: 800,
                            fontSize: 13, color: invoice.type === opt.v ? '#5b21b6' : '#94a3b8',
                            transition: 'all .15s', display: 'flex', alignItems: 'center',
                            justifyContent: 'center', gap: 6,
                          }}>
                          <span>{opt.icon}</span>
                          <span>{opt.label}</span>
                          {invoice.type === opt.v && (
                            <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#7c3aed', flexShrink: 0 }} />
                          )}
                        </button>
                      ))}
                    </div>

                    {/* Полета */}
                    <div style={{ padding: '14px 14px 10px' }}>

                      <div style={{ marginBottom: 10 }}>{emailField(true)}</div>

                      {invoice.type === 'company' && (
                        <>
                          {/* Ред 1: Наименование */}
                          <div style={{ marginBottom: 8 }}>
                            <div style={{ fontSize: 10, fontWeight: 700, color: '#8b5cf6', letterSpacing: '.06em', textTransform: 'uppercase' as const, marginBottom: 4 }}>Наименование на фирмата *</div>
                            <input className="cart-input" placeholder="ЕООД / АД / ЗП..." style={{ marginBottom: 0 }}
                              value={invoice.company_name || ''}
                              onChange={e => setInvoice(v => ({ ...v, company_name: e.target.value }))}
                              autoComplete="organization" />
                          </div>

                          {/* Ред 2: ЕИК + МОЛ в ред */}
                          <div style={{ display: 'flex', gap: 7, marginBottom: 8 }}>
                            <div style={{ flex: 1 }}>
                              <div style={{ fontSize: 10, fontWeight: 700, color: '#8b5cf6', letterSpacing: '.06em', textTransform: 'uppercase' as const, marginBottom: 4 }}>ЕИК / БУЛСТАТ *</div>
                              <input className="cart-input" placeholder="123456789" style={{ marginBottom: 0, fontFamily: 'monospace' }}
                                value={invoice.company_eik || ''}
                                onChange={e => setInvoice(v => ({ ...v, company_eik: e.target.value }))} />
                            </div>
                            <div style={{ flex: 1 }}>
                              <div style={{ fontSize: 10, fontWeight: 700, color: '#8b5cf6', letterSpacing: '.06em', textTransform: 'uppercase' as const, marginBottom: 4 }}>МОЛ</div>
                              <input className="cart-input" placeholder="Иван Иванов" style={{ marginBottom: 0 }}
                                value={invoice.company_mol || ''}
                                onChange={e => setInvoice(v => ({ ...v, company_mol: e.target.value }))} />
                            </div>
                          </div>

                          {/* Ред 3: Адрес */}
                          <div style={{ marginBottom: 10 }}>
                            <div style={{ fontSize: 10, fontWeight: 700, color: '#8b5cf6', letterSpacing: '.06em', textTransform: 'uppercase' as const, marginBottom: 4 }}>Адрес на регистрация *</div>
                            <input className="cart-input" placeholder="гр. София, ул. Витоша 1" style={{ marginBottom: 0 }}
                              value={invoice.company_address || ''}
                              onChange={e => setInvoice(v => ({ ...v, company_address: e.target.value }))}
                              autoComplete="street-address" />
                          </div>

                          {/* ДДС секция */}
                          <div style={{ borderTop: '1.5px dashed #ede9fe', paddingTop: 10 }}>
                            <div style={{ fontSize: 10, fontWeight: 700, color: '#8b5cf6', letterSpacing: '.06em', textTransform: 'uppercase' as const, marginBottom: 8 }}>ДДС регистрация</div>

                            {/* ДДС toggle */}
                            <div style={{ display: 'flex', gap: 7, marginBottom: invoice.company_vat_registered ? 8 : 0 }}>
                              {([
                                { val: true,  label: 'Да — регистрирана', icon: '✅' },
                                { val: false, label: 'Не',               icon: '❌' },
                              ] as { val: boolean; label: string; icon: string }[]).map(opt => (
                                <button key={String(opt.val)}
                                  onClick={() => setInvoice(v => ({ ...v, company_vat_registered: opt.val, company_vat_number: opt.val ? v.company_vat_number : '' }))}
                                  style={{
                                    flex: 1, padding: '8px 6px',
                                    border: `1.5px solid ${invoice.company_vat_registered === opt.val ? '#7c3aed' : '#e5e7eb'}`,
                                    borderRadius: 8, background: invoice.company_vat_registered === opt.val ? '#ede9fe' : '#fff',
                                    cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, fontWeight: 700,
                                    color: invoice.company_vat_registered === opt.val ? '#5b21b6' : '#6b7280',
                                    transition: 'all .15s', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5,
                                  }}>
                                  <span style={{ fontSize: 13 }}>{opt.icon}</span>
                                  <span>{opt.label}</span>
                                </button>
                              ))}
                            </div>

                            {/* ДДС номер — показва се само при Да */}
                            {invoice.company_vat_registered && (
                              <div>
                                <div style={{ fontSize: 10, fontWeight: 700, color: '#8b5cf6', letterSpacing: '.06em', textTransform: 'uppercase' as const, marginBottom: 4 }}>ДДС номер</div>
                                <div style={{ position: 'relative' }}>
                                  <span style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', fontSize: 12, fontWeight: 700, color: '#7c3aed', fontFamily: 'monospace', pointerEvents: 'none' }}>BG</span>
                                  <input
                                    className="cart-input"
                                    placeholder="123456789"
                                    style={{ marginBottom: 0, paddingLeft: 32, fontFamily: 'monospace', letterSpacing: '.04em' }}
                                    value={(invoice.company_vat_number || '').replace(/^BG/i, '')}
                                    onChange={e => setInvoice(v => ({ ...v, company_vat_number: 'BG' + e.target.value.replace(/^BG/i, '') }))}
                                  />
                                </div>
                                <div style={{ fontSize: 10.5, color: '#94a3b8', marginTop: 4 }}>
                                  Незадължително — въведи ако имаш. Земеделски производители без ДДС регистрация избери „Не".
                                </div>
                              </div>
                            )}
                          </div>
                        </>
                      )}

                      {invoice.type === 'person' && (
                        <>
                          <div style={{ marginBottom: 8 }}>
                            <div style={{ fontSize: 10, fontWeight: 700, color: '#8b5cf6', letterSpacing: '.06em', textTransform: 'uppercase' as const, marginBottom: 4 }}>Три имена *</div>
                            <input className="cart-input" placeholder="Иван Петров Иванов" style={{ marginBottom: 0 }}
                              value={invoice.person_names || ''}
                              onChange={e => setInvoice(v => ({ ...v, person_names: e.target.value }))}
                              autoComplete="name" />
                          </div>
                          <div style={{ display: 'flex', gap: 7, marginBottom: 8 }}>
                            <div style={{ flex: 1 }}>
                              <div style={{ fontSize: 10, fontWeight: 700, color: '#8b5cf6', letterSpacing: '.06em', textTransform: 'uppercase' as const, marginBottom: 4 }}>ЕГН *</div>
                              <input className="cart-input" placeholder="0000000000" style={{ marginBottom: 0, fontFamily: 'monospace' }}
                                value={invoice.person_egn || ''}
                                onChange={e => setInvoice(v => ({ ...v, person_egn: e.target.value }))} />
                            </div>
                            <div style={{ flex: 1 }}>
                              <div style={{ fontSize: 10, fontWeight: 700, color: '#8b5cf6', letterSpacing: '.06em', textTransform: 'uppercase' as const, marginBottom: 4 }}>Телефон</div>
                              <input className="cart-input" placeholder="0888..." style={{ marginBottom: 0 }}
                                value={invoice.person_phone || ''}
                                onChange={e => setInvoice(v => ({ ...v, person_phone: e.target.value }))}
                                autoComplete="tel" />
                            </div>
                          </div>
                          <div>
                            <div style={{ fontSize: 10, fontWeight: 700, color: '#8b5cf6', letterSpacing: '.06em', textTransform: 'uppercase' as const, marginBottom: 4 }}>Адрес *</div>
                            <input className="cart-input" placeholder="гр. София, ул. Витоша 1" style={{ marginBottom: 0 }}
                              value={invoice.person_address || ''}
                              onChange={e => setInvoice(v => ({ ...v, person_address: e.target.value }))}
                              autoComplete="street-address" />
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
              {/* ══ край ФАКТУРА ══════════════════════════════════════════ */}

              {error && (
                <div style={{ background: '#fee2e2', color: '#dc2626', borderRadius: 11, padding: '11px 14px', fontSize: 13, marginBottom: 14, display: 'flex', gap: 9, alignItems: 'flex-start', lineHeight: 1.5, border: '1px solid #fecaca' }}>
                  <span style={{ flexShrink: 0, fontSize: 15 }}>⚠️</span><span>{error}</span>
                </div>
              )}

              {/* Резюме */}
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 16, overflow: 'hidden', marginTop: 6, marginBottom: 4 }}>
                <div style={{ padding: '11px 15px 10px', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: 7 }}>
                  <span style={{ fontSize: 14 }}>📋</span>
                  <div style={{ fontSize: 11, fontWeight: 800, color: '#64748b', letterSpacing: '0.07em', textTransform: 'uppercase' as const }}>Резюме на поръчката</div>
                </div>
                <div style={{ padding: '9px 15px' }}>
                  {items.map((i, idx) => (
                    <div key={lineKey(i)} style={{ display: 'flex', alignItems: 'center', gap: 10, paddingBottom: idx < items.length - 1 ? 9 : 0, marginBottom: idx < items.length - 1 ? 9 : 0, borderBottom: idx < items.length - 1 ? '1px solid #edf0f4' : 'none' }}>
                      <div style={{ width: 40, height: 40, flexShrink: 0, borderRadius: 9, overflow: 'hidden', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #e2e8f0' }}>
                        {i.img ? <img src={i.img} alt={i.productName} style={{ width: '100%', height: '100%', objectFit: 'contain', padding: 2 }} /> : <span style={{ fontSize: 18 }}>{i.emoji}</span>}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' as const }}>{i.productName}</div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 2, flexWrap: 'wrap' as const }}>
                          <span style={{ fontSize: 11, color: '#94a3b8', fontWeight: 500 }}>{i.variantLabel} · ×{i.qty}</span>
                          {i.fromOffer && (
                            <span style={{ fontSize: 9, fontWeight: 800, color: '#7c3aed', background: '#f5f3ff', border: '1px solid #ede9fe', padding: '1px 6px', borderRadius: 99, whiteSpace: 'nowrap' as const }}>
                              ✨ {i.offerType === 'cross_sell' ? 'Кръстосана' : 'Оферта'}
                            </span>
                          )}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' as const, flexShrink: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 900, color: '#16a34a' }}>{fmt(i.price * i.qty)}</div>
                        {i.comparePrice > i.price && <div style={{ fontSize: 11, color: '#cbd5e1', textDecoration: 'line-through', marginTop: 1 }}>{fmt(i.comparePrice * i.qty)}</div>}
                      </div>
                    </div>
                  ))}
                </div>
                <div style={{ background: '#fff', padding: '11px 15px', borderTop: '1px solid #e2e8f0' }}>
                  {totalSavings > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, color: '#059669', fontWeight: 700, marginBottom: 6 }}><span>🏷 Спестяваш</span><span>-{fmt(totalSavings)}</span></div>}
                  {econtOffice && (
                    <div style={{ fontSize: 11.5, color: '#64748b', fontWeight: 500, marginBottom: 6, padding: '6px 9px', background: '#f0fdf4', borderRadius: 7, border: '1px solid #bbf7d0' }}>
                      📦 <strong style={{ color: '#15803d' }}>Еконт офис:</strong> {econtOffice.replace('Офис Еконт: ', '')}
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, color: '#64748b', fontWeight: 500, marginBottom: 8, alignItems: 'center' }}>
                    <span>🚚 Доставка (Еконт)</span>
                    <span>{shipping === 0 ? <span style={{ color: '#16a34a', fontWeight: 800 }}>Безплатна 🎉</span> : <span style={{ fontWeight: 700, color: '#0f172a' }}>{fmt(shipping)}</span>}</span>
                  </div>
                  {shipping > 0 && <div style={{ fontSize: 11, color: '#92400e', fontWeight: 600, marginBottom: 9, background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: '6px 11px' }}>💡 Добави {fmt(freeShippingAbove - subtotal)} още за безплатна доставка</div>}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #e2e8f0', paddingTop: 10 }}>
                    <span style={{ fontWeight: 800, fontSize: 14.5, color: '#0f172a' }}>Общо</span>
                    <div style={{ textAlign: 'right' as const }}>
                      <div style={{ fontWeight: 900, fontSize: 22, color: '#16a34a', lineHeight: 1, letterSpacing: '-.02em' }}>{fmt(total)}</div>
                      {totalSavings > 0 && <div style={{ fontSize: 10.5, color: '#dc2626', fontWeight: 700, marginTop: 2 }}>Пести {fmt(totalSavings)} спрямо редовна цена</div>}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="cart-footer">
              <button className="cart-btn-primary" onClick={handleOrder} disabled={submitting}>
                {submitting ? '⏳ Изпращане...' : `✅ Потвърди поръчката — ${fmt(total)}`}
              </button>
              <button className="cart-btn-secondary" onClick={() => { setError(''); setStep('cart') }}>← Назад към количката</button>
            </div>
          </>
        )}
      </div>
    </>,
    document.body
  )
}

// ─── MAIN CartSystem ──────────────────────────────────────────────────────────
export function CartSystem({ atlasProducts, shippingPrice, freeShippingAbove, siteEmail, sitePhone, currencySymbol, hideProductGrid, initialMarketingSettings }: Props) {
  const [cartItems, setCartItems]     = useState<CartItem[]>([])
  const [drawerOpen, setDrawerOpen]   = useState(false)
  const [rawMarketingSettings, setMarketingSettings] = useState<MarketingSettings | null>(initialMarketingSettings ?? null)
  const marketingSettings = useMemo(() => withoutSuperseded(rawMarketingSettings, cartItems), [rawMarketingSettings, cartItems])
  const [hydrated, setHydrated]       = useState(false)

  useEffect(() => {
    const saved = loadCartFromStorage()
    if (saved.length > 0) setCartItems(saved)
    setHydrated(true)
    // ✅ Защитен reset: ако body е останал заключен (position:fixed/
    // overflow:hidden) от предишна "заклещена" сесия — напр. презареждане
    // точно докато lock-ът е бил активен, или стар бъг преди фикса на
    // useLockBodyScroll по-горе — тук, при пресен mount на CartSystem
    // (drawerOpen винаги стартира false), винаги го разключваме наново.
    if (document.body.dataset.cartLockActive === '1') {
      delete document.body.dataset.cartLockActive
      document.body.style.overflow = ''
      document.body.style.position = ''
      document.body.style.top = ''
      document.body.style.width = ''
    }
  }, [])

  useEffect(() => {
    // ✅ Ако page.tsx вече ни е подал маркетинг настройките през SSR
    // (initialMarketingSettings), НЕ правим излишен клиентски fetch —
    // точно това beше причината офертите да "изникват" последни, чак след
    // JS hydration + отделен мрежов round-trip. Пада обратно на стария fetch
    // само ако prop-ът липсва (напр. по-стар caller, който още не го подава).
    if (initialMarketingSettings) return
    fetch('/api/marketing', { cache: 'no-store' })
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data) setMarketingSettings(data) })
      .catch(() => {})
  }, [initialMarketingSettings])

  const addToCart = useCallback((item: CartItem) => {
    setCartItems(prev => {
      // ✅ Само редове със СЪЩИЯ lineKey (вариант + конкретна оферта/обикновена
      // покупка) се сливат по количество. Платен ред и офертен подарък за СЪЩИЯ
      // вариант вече остават два отделни, ясно видими реда — без блендирана цена.
      const key = lineKey(item)
      const existing = prev.find(i => lineKey(i) === key)
      const next = existing
        ? prev.map(i => lineKey(i) === key ? { ...i, qty: i.qty + item.qty } : i)
        : [...prev, item]
      saveCartToStorage(next)
      return next
    })
    setDrawerOpen(true)
  }, [])

  // ⚠️ Параметърът е lineKey(item), НЕ голият variantId — иначе +/− или премахване
  // на единия ред (напр. платените бройки) би засегнало и другия ред на СЪЩИЯ
  // вариант (напр. подаръчния), щом вече могат да съществуват 2 отделни реда.
  const updateQty = useCallback((key: string, qty: number) => {
    setCartItems(prev => {
      const next = qty <= 0
        ? prev.filter(i => lineKey(i) !== key)
        // ⚠️ Защита на ниво state (не само UI): офертен/подарък ред не може да се
        // вдига ръчно над количеството, което вече е отпуснато от офертата —
        // само премахване (qty<=0) е позволено за такива редове.
        : prev.map(i => lineKey(i) === key ? (i.fromOffer ? i : { ...i, qty }) : i)
      saveCartToStorage(next)
      return next
    })
  }, [])

  const removeItem = useCallback((key: string) => {
    setCartItems(prev => {
      const next = prev.filter(i => lineKey(i) !== key)
      saveCartToStorage(next)
      return next
    })
  }, [])

  // ── Авто-връщане на нормална цена, ако тригерът/условията вече не са изпълнени ──
  // Ако клиент вземе офертата (напр. AMINO с -38%, защото Atlas Terra е в количката),
  // после махне Atlas Terra — AMINO вече не стои с офертна цена без основание.
  // Покрива и 'product_in_cart', и 'bundle_requirements' тригери (чрез offerMatches).
  useEffect(() => {
    if (!marketingSettings || cartItems.length === 0) return

    setCartItems(prev => {
      let changed = false
      // колко безплатни туби позволява всяка оферта според ПЛАТЕНИТЕ
      const left = new Map<string, number>()
      const paid = prev.filter(i => !(i.fromOffer && i.price <= 0))
      const next = prev.map(item => {
        if (!item.offerId) return item
        const gift = marketingSettings.offers.find(o => o.id === item.offerId)
        // подарък от пакет: премахва се (не става платен), ако вече не се полага, и се намалява до полагаемото
        if (gift?.type === 'bundle' && item.fromOffer && item.price <= 0) {
          if (!left.has(gift.id)) left.set(gift.id, gift.active && offerMatches(gift, paid, 0) ? selfRewardAvailableQty(gift, paid) : 0)
          const qty = Math.min(item.qty, left.get(gift.id) as number)
          left.set(gift.id, (left.get(gift.id) as number) - qty)
          if (qty === item.qty) return item
          changed = true
          return { ...item, qty }
        }

        const offer = marketingSettings.offers.find(o => o.id === item.offerId)
        // Ако офертата е изтрита/деактивирана — връщаме нормална цена
        if (!offer || !offer.active) {
          changed = true
          return revertOfferPricing(item)
        }
        // ✅ Всички "чифтосвано-управлявани" оферти (виж isPairingManagedOffer) вече се
        // управляват изцяло от количествено-ограничения ефект по-долу (той решава и
        // колко бройки да са на офертна цена, И кога да върне към нормална) — покрива
        // и cross_sell+product_in_cart, И bundle+bundle_requirements с фиксирана награда.
        // Пропускаме ги тук, за да няма двойна/конфликтна обработка на същия ред.
        if (isPairingManagedOffer(offer, marketingSettings.offers)) return item
        if (offer.trigger_type !== 'product_in_cart' && offer.trigger_type !== 'bundle_requirements') return item
        // Проверяваме тригера/условията спрямо ОСТАНАЛИТЕ артикули (без самия офертен ред).
        // ⚠️ Изключваме по lineKey, НЕ по гол variantId — иначе за self-reward bundle-и
        // (напр. "5×20л база → +1×20л база подарък"), проверката би изключила и
        // ПЛАТЕНИЯ ред на същия вариант (не само подарък-реда), условието изведнъж
        // изглежда неизпълнено → подаръкът моментално се връща обратно и се слива
        // като поредната платена бройка — точно "мигва и изчезва" бъгът.
        const otherItems    = prev.filter(i => lineKey(i) !== lineKey(item))
        const otherSubtotal = otherItems.reduce((s, i) => s + i.price * i.qty, 0)
        if (!offerMatches(offer, otherItems, otherSubtotal)) {
          changed = true
          return revertOfferPricing(item)
        }
        return item
      })
      // редове с 0 бройки (отнет подарък) се махат
      for (let i = next.length - 1; i >= 0; i--) if (next[i].qty <= 0) next.splice(i, 1)
      if (!changed) return prev
      // ✅ Ако reverted-ия ред вече съвпада по lineKey с друг съществуващ ред
      // (напр. подарък-ред се връща на нормална цена, а вече имаше отделен обикновен
      // ред за същия вариант) — сливаме ги обратно в един ред, вместо да останат
      // два дублирани реда за едно и също нещо.
      const merged = coalesceLines(next)
      saveCartToStorage(merged)
      return merged
    })
  }, [cartItems, marketingSettings])

  // ── Авто-прилагане на офертна цена, ако условията вече са изпълнени ────────
  // вече е изпълнено в количката — прилагаме офертната цена автоматично, вместо
  // клиентът да плаща пълна цена само защото не е натиснал точно бутона на банера.
  useEffect(() => {
    if (!marketingSettings || cartItems.length === 0) return
    if (!marketingSettings.cross_sell_enabled) return

    setCartItems(prev => {
      let changed = false
      const claimedOfferIds = new Set<string>() // 1 оферта → най-много 1 засегнат ред наведнъж
      const next = prev.map(item => {
        // Пипаме само "чисти" редове — вече офертни редове не се пипат повторно
        if (item.fromOffer) return item

        const product = atlasProducts.find(p => p.id === item.productId)
        const variant = product?.variants?.find(v => v.id === item.variantId)
        if (!product || !variant) return item

        // ⚠️ Изключваме по lineKey (не variantId) — за консистентност с revert ефекта:
        // ако вече има отделен подарък-ред за същия вариант, той не бива изключен тук.
        const otherItems    = prev.filter(i => lineKey(i) !== lineKey(item))
        const otherSubtotal = otherItems.reduce((s, i) => s + i.price * i.qty, 0)

        const matchingOffer = marketingSettings.offers.find(o =>
          o.active &&
          (o.type === 'cross_sell' || o.type === 'bundle') &&
          // ✅ Всички "чифтосвано-управлявани" оферти (cross_sell+product_in_cart, И
          // bundle+bundle_requirements с фиксирана награда) вече се обработват изцяло
          // от количествено-ограничения ефект по-долу — пропускаме тук, за да не се
          // конвертира ЦЕЛИЯТ ред без ограничение (старият бъг: всяка нова добавена
          // бройка веднага ставаше "оферта", независимо от bundle тип).
          !isPairingManagedOffer(o, marketingSettings.offers) &&
          o.offer_product_id === item.productId &&
          (!o.offer_variant_id || o.offer_variant_id === item.variantId) &&
          !claimedOfferIds.has(o.id) &&
          !isSelfRewardBundle(o, item.variantId) &&      // "купи 5 → +1 подарък" се дава само през банера
          !o.reward_choice_product_ids?.length &&        // "клиентът избира сам" изисква изричен избор, не тихо превключване
          !reciprocalOfferLoses(o, marketingSettings.offers) && // не позволяваме огледални А↔Б чифтове да се отстъпват взаимно
          offerMatches(o, otherItems, otherSubtotal)
        )
        if (!matchingOffer) return item

        const { discountedPrice, oldPrice, hasBundlePrice, hasPctDiscount } = computeOfferItemPricing(matchingOffer, variant, prev)
        // Ако офертната цена не излиза по-изгодна от текущата — не пипаме реда
        if (discountedPrice >= item.price && !hasBundlePrice) return item

        claimedOfferIds.add(matchingOffer.id)
        changed = true
        return {
          ...item,
          price: discountedPrice,
          comparePrice: oldPrice > discountedPrice ? oldPrice : discountedPrice,
          variantLabel: (item.originalVariantLabel ?? item.variantLabel)
            + (hasBundlePrice ? ' (🎁 пакет)' : discountedPrice <= 0 ? ' (🎁 подарък)' : hasPctDiscount ? ` (-${matchingOffer.discount_pct}%)` : ''),
          fromOffer: true,
          offerType: (matchingOffer.type === 'cross_sell' ? 'cross_sell' : 'bundle') as CartItem['offerType'],
          offerId: matchingOffer.id,
          originalPrice: item.originalPrice ?? variant.price,
          originalComparePrice: item.originalComparePrice ?? Number(variant.compare_price ?? 0),
          originalVariantLabel: item.originalVariantLabel ?? item.variantLabel,
        }
      })
      if (!changed) return prev
      // ✅ FIX: без това, всеки нов "чист" ред, който бива конвертиран в офертен
      // тук, може да получи lineKey, който вече съвпада с друг, вече конвертиран
      // ред на СЪЩИЯ вариант+оферта (напр. при повторни добавяния след изчистване
      // на количката) — оставаха 2+ дублирани реда вместо сливане на количествата,
      // а removeItem/updateQty (които филтрират по lineKey) after засягаха всички
      // дубликати наведнъж — точно бъгът "трия и се чупи количката".
      const merged = coalesceLines(next)
      saveCartToStorage(merged)
      return merged
    })
  }, [cartItems, marketingSettings, atlasProducts])

  // ── Количествено-ограничено "чифтосване" за cross-sell/bundle офертите ──────────
  // СТАРИЯТ проблем: щом тригер-условието беше изпълнено (напр. Atlas Terra в количката,
  // или bundle_requirements изпълнени), ЦЕЛИЯТ ред на офертния продукт (напр. AMINO) се
  // конвертираше на офертна цена — без ограничение в количество. Резултат: добавиш ли
  // тригер продукта още веднъж, вече съществуващия офертен ред просто растеше; а ако
  // добавиш офертния продукт без достатъчно тригер бройки, той пак ставаше "оферта" —
  // грешно. Освен това това важеше САМО за cross_sell+product_in_cart — ако същата -21%
  // оферта беше направена като bundle+bundle_requirements (единично условие), изобщо не
  // минаваше през тази защита и продължаваше да се "хваща" при всяка нова бройка.
  //
  // НОВА логика: офертна цена важи само за min(bundleFulfillmentQty(), налични бройки на
  // офертния продукт) бройки — обобщено за И двата тригер типа чрез bundleFulfillmentQty()
  // (виж isPairingManagedOffer). Останалите бройки остават на нормална цена като отделен
  // ред. Ефектът прекомпютира при ВСЯКА промяна в количката — независимо дали продуктите
  // са добавени един по един от началната страница, през банера, или в произволен ред —
  // и работи и в двете посоки (конвертира при качване на бройки, връща обратно при
  // сваляне/премахване), затова заменя изцяло старата логика за ВСИЧКИ pairing-managed
  // оферти (вж. изключенията по-горе в двата общи ефекта).
  useEffect(() => {
    if (!marketingSettings || cartItems.length === 0) return
    if (!marketingSettings.cross_sell_enabled) return

    const pairingOffers = marketingSettings.offers.filter(o => isPairingManagedOffer(o, marketingSettings.offers))
    if (pairingOffers.length === 0) return

    setCartItems(prev => {
      let working = prev
      let changed = false

      for (const offer of pairingOffers) {
        // ✅ Обобщено за 'product_in_cart' (бройки тригер × reward_qty) И
        // 'bundle_requirements' (колко пълни комплекта от условията са налични × reward_qty)
        const targetOfferedQtyRaw = bundleFulfillmentQty(offer, working)

        // "Пул" от редове, които МОГАТ да принадлежат на тази оферта: обикновени
        // редове на офертния продукт + вече офертни редове от ТАЗИ оферта. Редове,
        // офертирани от ДРУГА оферта, не се пипат (за да няма конфликт между офертите).
        const poolLines = working.filter(i =>
          i.productId === offer.offer_product_id &&
          (!offer.offer_variant_id || i.variantId === offer.offer_variant_id) &&
          (!i.fromOffer || i.offerId === offer.id)
        )
        const totalQty = poolLines.reduce((s, i) => s + i.qty, 0)
        if (totalQty === 0) continue

        const targetOfferedQty  = Math.min(targetOfferedQtyRaw, totalQty)
        const currentOfferedQty = poolLines.filter(i => i.fromOffer).reduce((s, i) => s + i.qty, 0)
        // Очакван брой редове: 1 офертен (ако targetOfferedQty>0) + 1 нормален (ако
        // остава плейн количество) — ако вече точно това имаме, няма какво да правим.
        const expectedLineCount = (targetOfferedQty > 0 ? 1 : 0) + (totalQty - targetOfferedQty > 0 ? 1 : 0)
        if (targetOfferedQty === currentOfferedQty && poolLines.length === expectedLineCount) continue

        const product = atlasProducts.find(p => p.id === offer.offer_product_id)
        const variant = product?.variants?.find(v => offer.offer_variant_id ? v.id === offer.offer_variant_id : v.active !== false)
        if (!product || !variant) continue

        const baseLine = poolLines[0]
        const cleanLabel = baseLine.originalVariantLabel ?? baseLine.variantLabel
        const { discountedPrice, oldPrice, hasBundlePrice, hasPctDiscount } = computeOfferItemPricing(offer, variant, working)

        const replacement: CartItem[] = []
        if (targetOfferedQty > 0) {
          replacement.push({
            productId: product.id, variantId: variant.id, productName: baseLine.productName,
            variantLabel: cleanLabel + (hasBundlePrice ? ' (🎁 пакет)' : discountedPrice <= 0 ? ' (🎁 подарък)' : hasPctDiscount ? ` (-${offer.discount_pct}%)` : ''),
            price: discountedPrice, comparePrice: oldPrice > discountedPrice ? oldPrice : discountedPrice,
            qty: targetOfferedQty, emoji: baseLine.emoji, img: baseLine.img, size_liters: variant.size_liters,
            fromOffer: true, offerType: 'cross_sell', offerId: offer.id,
            originalPrice: variant.price, originalComparePrice: Number(variant.compare_price ?? 0),
            originalVariantLabel: cleanLabel,
          })
        }
        const plainQty = totalQty - targetOfferedQty
        if (plainQty > 0) {
          replacement.push({
            productId: product.id, variantId: variant.id, productName: baseLine.productName,
            variantLabel: cleanLabel, price: variant.price, comparePrice: Number(variant.compare_price ?? 0),
            qty: plainQty, emoji: baseLine.emoji, img: baseLine.img, size_liters: variant.size_liters,
          })
        }

        working = replacePoolLines(working, poolLines, replacement)
        changed = true
      }

      if (!changed) return prev
      saveCartToStorage(working)
      return working
    })
  }, [cartItems, marketingSettings, atlasProducts])

  const clearCart = useCallback(() => { setCartItems([]); clearCartStorage() }, [])

  const totalItems = cartItems.reduce((s, i) => s + i.qty, 0)
  const { fmt, fmtLiter } = makeFmt(currencySymbol ?? '€')

  useEffect(() => {
    const handler = () => setDrawerOpen(prev => !prev)
    window.addEventListener('cart:open', handler)
    return () => window.removeEventListener('cart:open', handler)
  }, [])

  // ✅ cart:sync — backward compat: ре-чете localStorage при external write
  useEffect(() => {
    const handler = () => {
      const fresh = loadCartFromStorage()
      setCartItems(fresh)
    }
    window.addEventListener('cart:sync', handler)
    return () => window.removeEventListener('cart:sync', handler)
  }, [])

  // ✅ cart:add — OwnProduktClient (и всяка друга страница) изпраща CartItem
  // директно чрез CustomEvent. CartSystem е единственият owner на state.
  // Без директен достъп до localStorage от external компоненти.
  useEffect(() => {
    const handler = (e: Event) => {
      const item = (e as CustomEvent<CartItem>).detail
      if (!item?.variantId) return
      addToCart({ ...item, qty: item.qty ?? 1 })
    }
    window.addEventListener('cart:add', handler)
    return () => window.removeEventListener('cart:add', handler)
  }, [addToCart])

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('cart:count', { detail: totalItems }))
  }, [totalItems])

  // ✅ Broadcast на пълния масив от артикули — OffersShowcase (на homepage и на
  // продуктовата страница) слуша това, за да показва bundle прогрес ("имаш 3 от 5")
  // синхронно с реалната количка, без да се налага да отваря drawer-а.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('cart:items', { detail: cartItems }))
  }, [cartItems])

  if (!hydrated) return (
    hideProductGrid ? null : (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 24 }}>
        {atlasProducts.map(product => (
          <ProductCard key={product.id} product={product} onAddToCart={addToCart} fmt={fmt} fmtLiter={fmtLiter} />
        ))}
      </div>
    )
  )

  return (
    <>
      {!hideProductGrid && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 24 }}>
          {atlasProducts.map(product => (
            <ProductCard key={product.id} product={product} onAddToCart={addToCart} fmt={fmt} fmtLiter={fmtLiter} />
          ))}
        </div>
      )}
      {drawerOpen && (
        <CartDrawer
          items={cartItems} shippingPrice={shippingPrice} freeShippingAbove={freeShippingAbove}
          sitePhone={sitePhone} onClose={() => setDrawerOpen(false)}
          onUpdateQty={updateQty} onRemove={removeItem} onAddToCart={addToCart} onClearCart={clearCart}
          products={atlasProducts} marketingSettings={marketingSettings} currencySymbol={currencySymbol}
        />
      )}
    </>
  )
}
