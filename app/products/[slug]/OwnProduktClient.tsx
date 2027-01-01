'use client'
// app/products/[slug]/OwnProduktClient.tsx — v18
// ✅ v18 (спрямо v17):
//   - md(): "<" и ">" се escape-ват преди **удебеляване** — urgency_bar_products идва от админ
//     настройките и отиваше в dangerouslySetInnerHTML суров.
//   - atlasProducts е в useMemo — преди нов масив на всеки рендер (ред при избор на вариант,
//     клик "добави"…) → DeferredCartSystem/CartSystem получаваха нови props всеки път.
//   - "✓ Добавено" таймерът се чисти (ref) — бързи кликове не го нулират по-рано; чисти се и при unmount.
//   - Изчерпаният вариант е истински disabled (достъпен за клавиатура/екранен четец).
//   - Lightbox: фокусът отива на бутона "Затвори" при отваряне и се връща към снимката при затваряне.
//   - "1 отзив" в ед. число; вярна българска кавичка „…“ при отзивите.
// ✅ v17: CartSystem (2800 реда) вече се зарежда през DeferredCartSystem — отложено до idle/първо
//    кликване, с буфериране на cart:add/open/sync. Преди се теглеше и монтираше веднага след
//    hydration, в същия критичен прозорец като LCP снимката.
// ✅ ПОПРАВКИ спрямо v15:
//   - ГЛАВНА ПОПРАВКА: atlasProducts вече получава реални продукти (product + related)
//     нормализирани от OwnProduct → AtlasProduct формата на CartSystem.
//     Преди: atlasProducts={[]} → ъпселите и post-purchase НИКОГА не се зареждаха.
//   - normalizeToAtlasProduct() хелпър: превежда OwnProduct (image_url, description…)
//     към AtlasProduct (img, desc…) без промяна на CartSystem.
//   - Текущият продукт се подава ПЪРВИ → ъпселите могат да предложат по-голям вариант.
//   - CartSystem рендира ProductCard grid САМО ако atlasProducts са подадени и страницата
//     е homepage. На продуктовата страница картите не се искат — CartSystem получава
//     продуктите само за нуждите на drawer-а (ъпсели, cross-sell, post-purchase).
//   - Всички v15 подобрения запазени.

import { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { trackProductEvent } from '@/lib/trackProductEvent'
import { HeaderClient } from '@/components/client/HeaderClient'
import { DeferredCartSystem } from '@/components/client/DeferredCartSystem'
import SiteFooter       from '@/components/layout/SiteFooter'
import OffersShowcase   from '@/components/marketing/OffersShowcase'
import type { MarketingSettings } from '@/lib/offers'
import { buildImageList } from '@/lib/images'
// ✅ НОВО — публична форма "Остави отзив" (винаги pending, минава през
// /api/reviews/submit, не admin-only /api/reviews)
import { ReviewSubmitForm } from '@/components/client/ReviewSubmitForm'
import './own-produkt.css'

// ─── Types ──────────────────────────────────────────────────────────────────────
interface SiteSettings {
  shipping_econt:       number
  shipping_speedy:      number
  free_shipping_above:  number
  currency_symbol:      string
  site_phone:           string
  site_email:           string
  urgency_bar_text:     string
  urgency_bar_products: string
}
const SETTINGS_DEFAULTS: SiteSettings = {
  shipping_econt: 5, shipping_speedy: 5.5, free_shipping_above: 60,
  currency_symbol: '€', site_phone: '+359 876 238 623',
  site_email: 'info@dennyangelow.com', urgency_bar_text: '',
  urgency_bar_products: '🌱 **Atlas Terra** — Органичен биостимулант · 📦 **Безплатна доставка** при 10л+ · 💵 Само наложен платеж',
}

interface ProductVariant {
  id: string; product_id: string; label: string; size_liters: number
  price: number; compare_price: number; price_per_liter: number
  stock: number; active: boolean; sort_order: number
}
interface FaqItem      { q: string; a: string }
interface HowItem      { icon: string; title: string; text: string }
interface CropRow      { name: string; leaf: string; soil: string; seed?: string }
interface WhyItem      { icon: string; title: string; text: string }
interface EcoBadge     { label: string; color: 'green'|'blue'|'brown'|'gold' }
// ✅ ФИКС: interface Testimonial премахнат — products.testimonial колоната
// е DROP-ната. Реалните отзиви идват от reviews таблицата (виж Props.reviews).
interface StatItem     { label: string; value: string; sub?: string }
interface CompItem     { name: string; value: string; pct?: number; note?: string }

interface OwnProduct {
  id: string; slug: string; name: string; subtitle?: string; description?: string
  badge?: string; emoji?: string; image_url?: string; image_alt?: string
  // ✅ Допълнителни снимки (галерия) — image_url остава главна/hero снимка
  gallery_urls?: (string | { url: string; alt?: string })[]
  features?: string[]; usage_notes?: string; category?: string
  seo_title?: string; seo_description?: string; seo_keywords?: string
  stock: number; active: boolean; variants?: ProductVariant[]
  faq?: FaqItem[]; how_it_works?: HowItem[]; crops?: CropRow[]
  why_items?: WhyItem[]
  eco_badges?: EcoBadge[]; certifications?: string[]
  stats?: StatItem[]
  composition?: CompItem[]
  composition_ph?: string
  // ✅ НОВО — от физическия етикет на продукта, продукт-специфични (виж админ панела)
  storage_instructions?: string
  mixing_warning?: string
  // ✅ ФИКС: testimonial/review_count/avg_rating премахнати — колоните са
  // DROP-нати (products.testimonial, .review_count, .avg_rating). Реалните
  // данни идват от Props.reviews/aggregateRatingData (reviews таблицата).
  created_at?: string
  updated_at?: string
}
// ✅ НОВО — лека форма на блог статия за секцията "Прочети повече".
interface BlogArticleRef {
  slug:                  string
  title:                 string
  excerpt?:              string
  cover_image_url?:      string
  cover_image_alt?:      string
  reading_time_minutes?: number
}
interface Props {
  product: OwnProduct; related: OwnProduct[]
  outOfStock: boolean; initialSettings: SiteSettings
  /** ✅ SSR-нати маркетинг настройки от page.tsx — премахва клиентския
   * fetch('/api/marketing') round-trip при mount (виж homepage фикса). */
  initialMarketingSettings?: MarketingSettings | null
  /** ✅ НОВО — статии от блога, споменаващи този продукт (related_product_slugs). */
  relatedArticles?: BlogArticleRef[]
  /** ✅ НОВО — реални отзиви от обединената reviews таблица (заменя
   * единичния product.testimonial цитат като основен източник) */
  reviews?: ReviewItem[]
  aggregateRatingData?: { avg: number; count: number }
}

// ✅ НОВО — форма на реален отзив от reviews таблицата (виж lib/reviews.ts)
interface ReviewItem {
  id:              string
  author_name:     string
  author_location?: string | null
  rating:          number
  text:            string
  verified:        boolean
}

// ─── Cart item type (съвпада с CartSystem CartItem) ──────────────────────────
interface CartItemPayload {
  productId:    string
  variantId:    string
  productName:  string
  variantLabel: string
  price:        number
  comparePrice: number
  qty:          number
  emoji:        string
  img:          string
  size_liters:  number
}

// ─── Helpers ────────────────────────────────────────────────────────────────────
function dispatchAddToCart(payload: CartItemPayload) {
  window.dispatchEvent(new CustomEvent<CartItemPayload>('cart:add', { detail: payload }))
}

const fmt = (n: number, sym = '€') => `${Number(n).toFixed(2)} ${sym}`
const md  = (t: string) => t.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
const reviewsWord = (n: number) => (n === 1 ? 'отзив' : 'отзива')
const pct = (p: number, c: number) => !c || c <= p ? 0 : Math.round((1 - p / c) * 100)

// ─── AtlasProduct (формат на CartSystem) ─────────────────────────────────────
// CartSystem очаква: img, desc, features: string[] (не image_url, description)
// normalizeToAtlasProduct() превежда OwnProduct → AtlasProduct без промяна на CartSystem
interface AtlasProduct {
  id: string; slug: string; name: string; subtitle: string; desc: string
  badge: string; emoji: string; img: string; price: number; comparePrice: number
  priceLabel: string; features: string[]; variants?: ProductVariant[]
  outOfStock?: boolean; stock?: number
  image_alt?: string; seo_title?: string; seo_description?: string; seo_keywords?: string
}

function normalizeToAtlasProduct(p: OwnProduct): AtlasProduct {
  const activeVariants = (p.variants || []).filter(v => v.active)
  const cheapestVariant = activeVariants
    .filter(v => v.stock > 0)
    .sort((a, b) => a.price - b.price)[0] || activeVariants[0]
  const isOOS = p.stock === 0 ||
    (activeVariants.length > 0 && activeVariants.every(v => v.stock === 0))
  return {
    id:           p.id,
    slug:         p.slug,
    name:         p.name,
    subtitle:     p.subtitle   || p.category || 'Биостимулант',
    desc:         p.description || p.subtitle || '',
    badge:        p.badge      || '',
    emoji:        p.emoji      || '🌱',
    img:          p.image_url  || '',
    image_alt:    p.image_alt,
    seo_title:    p.seo_title,
    seo_description: p.seo_description,
    seo_keywords: p.seo_keywords,
    price:        cheapestVariant?.price ?? 0,
    comparePrice: cheapestVariant?.compare_price ?? 0,
    priceLabel:   cheapestVariant?.label ?? '',
    features:     Array.isArray(p.features) ? p.features : [],
    variants:     activeVariants,
    outOfStock:   isOOS,
    stock:        p.stock,
  }
}

// ─── Schema.org (Product САМО) ────────────────────────────────────────────────
// ✅ FAQPage schema е ПРЕМАХНАТА от тук — живее само в page.tsx (server component)
// ✅ BreadcrumbList е ПРЕМАХНАТА от тук — живее само в page.tsx (server component)
// ✅ ФИКС: Product schema (ProductSchema-компонентът) е ПРЕМАХНАТ оттук по
// СЪЩАТА причина — page.tsx вече рендва пълен, по-точен Product schema
// сървърно (с реални варианти/AggregateOffer и вече реални Review обекти
// от новата reviews таблица). Двата заедно = duplicate structured data,
// класически проблем в Google Search Console. Останалите schema types
// (FAQPage/BreadcrumbList) вече бяха консолидирани по-рано — това довършва
// същото почистване за Product.

// ─── Sub-components ──────────────────────────────────────────────────────────────
// ✅ ФИКС: премахнат фалшив default rating=4.9 — Stars вече винаги се вика
// с изрична реална стойност (виж hasRealRating guard-овете по-горе);
// default тук би маскирал бъдещ бъг, показвайки измислена оценка.
function Stars({ rating }: { rating: number }) {
  return (
    <span className="op-stars" aria-label={`${rating} от 5 звезди`}>
      {[1,2,3,4,5].map(i => (
        <span key={i} className={i <= Math.round(rating) ? 'op-star op-star--on' : 'op-star'}>★</span>
      ))}
    </span>
  )
}

function RelatedCard({ r, fmtFn }: { r: OwnProduct; fmtFn: (n: number) => string }) {
  const v = (r.variants || []).find(v => v.active && v.stock > 0) || (r.variants || [])[0]
  const oos = !v || v.stock === 0
  return (
    <Link href={`/products/${r.slug}`} className="op-related-card">
      {r.image_url && <img src={r.image_url} alt={r.image_alt || r.name} className="op-related-img" width={54} height={54} loading="lazy" />}
      <div className="op-related-info">
        <div className="op-related-name">{r.emoji} {r.name.split(' — ')[0]}</div>
        <div className="op-related-sub">{r.subtitle}</div>
        {v && <div className="op-related-price">{oos ? '⚠️ Изчерпан' : fmtFn(v.price)}</div>}
      </div>
      <span className="op-related-arrow" aria-hidden>→</span>
    </Link>
  )
}

// ✅ НОВО — карта за секцията "Прочети повече", огледална на RelatedCard
// визуално (същия .op-related-card look), но сочи към /blog/[slug] и
// показва четивно време вместо цена.
function ArticleCard({ a }: { a: BlogArticleRef }) {
  return (
    <Link href={`/blog/${a.slug}`} className="op-related-card op-article-card">
      {a.cover_image_url && (
        <img src={a.cover_image_url} alt={a.cover_image_alt || a.title} className="op-related-img" width={54} height={54} loading="lazy" />
      )}
      <div className="op-related-info">
        <div className="op-related-name">{a.title}</div>
        {a.excerpt && <div className="op-related-sub">{a.excerpt}</div>}
        {a.reading_time_minutes && <div className="op-article-time">📖 {a.reading_time_minutes} мин четене</div>}
      </div>
      <span className="op-related-arrow" aria-hidden>→</span>
    </Link>
  )
}

// ✅ FaqAccordion: itemScope/itemProp атрибутите ПРЕМАХНАТИ
// Inline microdata се дублираше с JSON-LD от page.tsx → грешки в Search Console
function FaqAccordion({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="op-faq-item">
      <button className="op-faq-q" onClick={() => setOpen(v => !v)} type="button" aria-expanded={open}>
        <span>{q}</span>
        <span className={`op-faq-icon${open ? ' open' : ''}`} aria-hidden>+</span>
      </button>
      {open && (
        <div>
          <p className="op-faq-a">{a}</p>
        </div>
      )}
    </div>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────────
export default function OwnProduktClient({
  product, related, outOfStock, initialSettings, initialMarketingSettings,
  relatedArticles = [],
  reviews = [],
  aggregateRatingData,
}: Props) {
  const activeVariants = (product.variants || []).filter(v => v.active)
  const [selVariant, setSelVariant] = useState<ProductVariant | null>(
    activeVariants.find(v => v.stock > 0) || activeVariants[0] || null
  )
  const [added,     setAdded]     = useState(false)
  const addedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (addedTimer.current) clearTimeout(addedTimer.current) }, [])
  const lightboxCloseRef = useRef<HTMLButtonElement>(null)
  const lightboxOpener   = useRef<HTMLButtonElement>(null)

  // ── Галерия ────────────────────────────────────────────────────────────
  const allImages = buildImageList(product.image_url, product.image_alt, product.gallery_urls, product.name)
  const [activeImgIdx, setActiveImgIdx] = useState(0)
  const currentImg = allImages[Math.min(activeImgIdx, Math.max(allImages.length - 1, 0))]
  // ✅ НОВО: lightbox (уголемен преглед) — кликаш главната снимка, отваря се
  // на цял екран със стрелки за следваща/предишна и Esc/клик навън за затваряне.
  const [lightboxOpen, setLightboxOpen] = useState(false)

  // ✅ Маркетинг офертите (cross-sell/bundle) за секцията "Още по-изгодно" —
  // SSR-нати от page.tsx (initialMarketingSettings), паралелно с продуктовите
  // заявки — нула допълнителен мрежов round-trip. Fallback fetch само ако
  // родителят не ги е подал (обратна съвместимост).
  const [marketingSettings, setMarketingSettings] = useState<MarketingSettings | null>(initialMarketingSettings ?? null)
  useEffect(() => {
    if (initialMarketingSettings) return
    let cancelled = false
    fetch('/api/marketing', { cache: 'no-store' })
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (!cancelled && data) setMarketingSettings(data) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [initialMarketingSettings])

  const settings     = initialSettings
  const sym          = settings.currency_symbol
  const fmtFn        = (n: number) => fmt(n, sym)
  const freeAbove    = settings.free_shipping_above
  const freeAboveFmt = `${freeAbove} ${sym}`
  const shippingMin  = Math.min(settings.shipping_econt, settings.shipping_speedy)

  const variant      = selVariant
  const price        = variant?.price ?? 0
  const comparePrice = variant?.compare_price ?? 0
  const discount     = pct(price, comparePrice)
  const isOOS        = outOfStock || (variant ? variant.stock === 0 : true)

  const urgencyRaw = settings.urgency_bar_products?.trim() || SETTINGS_DEFAULTS.urgency_bar_products

  const handleAddToCart = useCallback(() => {
    if (!variant || isOOS) return
    const payload: CartItemPayload = {
      productId:    product.id,
      variantId:    variant.id,
      productName:  product.name,
      variantLabel: variant.label,
      price:        variant.price,
      comparePrice: variant.compare_price ?? 0,
      qty:          1,
      emoji:        product.emoji || '🌱',
      img:          product.image_url || '',
      size_liters:  variant.size_liters ?? 0,
    }
    dispatchAddToCart(payload)
    trackProductEvent('add_to_cart', product.slug)
    setAdded(true)
    if (addedTimer.current) clearTimeout(addedTimer.current)
    addedTimer.current = setTimeout(() => setAdded(false), 2500)
  }, [variant, isOOS, product])

  const atlasProducts = useMemo(
    () => [normalizeToAtlasProduct(product), ...related.map(normalizeToAtlasProduct)],
    [product, related],
  )

  const usageLines = (product.usage_notes || '')
    .split(/\.\s*/).map(s => s.replace(/^[^:]+:\s*/, '').trim()).filter(Boolean)

  const faq         = product.faq          || []
  const howItems    = product.how_it_works || []
  const crops       = product.crops        || []
  const whyItems    = product.why_items    || []
  const ecoBadges   = product.eco_badges   || []
  const stats       = product.stats        || []
  const composition = product.composition  || []

  // ✅ ФИКС (по решение): само новата reviews таблица е източник на истина за
  // рейтинг вече — БЕЗ fallback към старите product.avg_rating/review_count
  // полета (DROP-нати). Продукт без реални одобрени отзиви просто не
  // показва рейтинг — никакво изключение.
  const hasRealRating = aggregateRatingData
    ? aggregateRatingData.avg > 0 && aggregateRatingData.count > 0
    : false
  const displayAvgRating   = aggregateRatingData?.avg
  const displayReviewCount = aggregateRatingData?.count

  // ✅ Esc затваря lightbox-а; докато е отворен, страницата зад него не се скролва
  useEffect(() => {
    if (!lightboxOpen) return
    lightboxCloseRef.current?.focus()
    const opener = lightboxOpener.current
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false)
      if (e.key === 'ArrowRight') setActiveImgIdx(i => (i + 1) % allImages.length)
      if (e.key === 'ArrowLeft')  setActiveImgIdx(i => (i - 1 + allImages.length) % allImages.length)
    }
    window.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prevOverflow; opener?.focus() }
  }, [lightboxOpen, allImages.length])

  const badgeClass: Record<string, string> = {
    green: 'op-eco-badge--green', blue: 'op-eco-badge--blue',
    brown: 'op-eco-badge--brown', gold: 'op-eco-badge--gold',
  }

  return (
    <div className="op-page">
      {/* ✅ ФИКС: ProductSchema премахнат оттук — дублираше сървърния Product
          schema от page.tsx (виж бележката горе) */}

      {/* Urgency bar */}
      {urgencyRaw && (
        <div className="op-urgency-bar" role="banner"
          dangerouslySetInnerHTML={{ __html: md(urgencyRaw) }} />
      )}

      <HeaderClient
        shippingPrice={shippingMin}
        freeShippingAbove={freeAbove}
      />

      <DeferredCartSystem
        atlasProducts={atlasProducts}
        shippingPrice={shippingMin}
        freeShippingAbove={freeAbove}
        siteEmail={settings.site_email}
        sitePhone={settings.site_phone}
        currencySymbol={sym}
        hideProductGrid
        initialMarketingSettings={marketingSettings}
      />

      <main className="op-main">
        <div className="op-container">

          {/* Breadcrumb */}
          <nav className="op-breadcrumb" aria-label="Навигационна пътека">
            <Link href="/">Начало</Link>
            <span aria-hidden>›</span>
            <Link href="/produkti">Продукти</Link>
            <span aria-hidden>›</span>
            <strong aria-current="page">{product.name.split(' — ')[0]}</strong>
          </nav>

          {/* ══ MAIN GRID ══ */}
          <div className="op-grid">

            {/* LEFT: снимка */}
            <div className="op-left">
              <div className="op-img-card">
                {product.badge && (
                  <div className="op-img-badge">{product.emoji} {product.badge}</div>
                )}
                {/* ✅ Кликваема — отваря lightbox с преглед на цял екран */}
                <button
                  ref={lightboxOpener}
                  type="button"
                  className="op-img-wrap op-img-wrap--loaded op-img-wrap--clickable"
                  onClick={() => currentImg && setLightboxOpen(true)}
                  aria-label="Увеличи снимката"
                  style={{ border: 'none', padding: 0, width: '100%', cursor: currentImg ? 'zoom-in' : 'default' }}
                >
                  {currentImg ? (
                    <Image
                      key={currentImg.url}
                      src={currentImg.url}
                      alt={currentImg.alt}
                      className="op-img"
                      width={500}
                      height={500}
                      priority={activeImgIdx === 0}
                      quality={85}
                      sizes="(max-width: 860px) calc(100vw - 40px), 360px"
                      style={{ objectFit: 'contain', width: '100%', height: 'auto' }}
                    />
                  ) : (
                    <div className="op-img-placeholder">{product.emoji || '🌱'}</div>
                  )}
                </button>

                {/* Лента с миниатюри — само ако има повече от 1 снимка */}
                {allImages.length > 1 && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 10, overflowX: 'auto', paddingBottom: 2 }} role="tablist" aria-label="Снимки на продукта">
                    {allImages.map((img, i) => (
                      <button
                        key={img.url}
                        type="button"
                        role="tab"
                        aria-selected={i === activeImgIdx}
                        aria-label={img.alt}
                        onClick={() => setActiveImgIdx(i)}
                        style={{
                          flexShrink: 0, width: 52, height: 52, borderRadius: 9, padding: 0,
                          overflow: 'hidden', background: '#fff', cursor: 'pointer',
                          border: i === activeImgIdx ? '2px solid #16a34a' : '2px solid #e5e7eb',
                          transition: 'border-color .15s',
                        }}
                      >
                        {/* ✅ alt вече е реален (не ""), а next/image сервира ~64-128px версия
                            вместо цялата 1600px снимка за 52px миниатюра */}
                        <Image src={img.url} alt={img.alt} width={52} height={52} sizes="52px"
                          style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
                      </button>
                    ))}
                  </div>
                )}

                {ecoBadges.length > 0 && (
                  <div className="op-eco-badges">
                    {ecoBadges.map((b, i) => (
                      <span key={i} className={`op-eco-badge ${badgeClass[b.color] || 'op-eco-badge--green'}`}>
                        {b.label}
                      </span>
                    ))}
                  </div>
                )}

                {product.certifications && product.certifications.length > 0 && (
                  <div className="op-certifications">
                    {product.certifications.map((c, i) => (
                      <span key={i} className="op-cert-item">🏅 {c}</span>
                    ))}
                  </div>
                )}
              </div>

              {/* Related — desktop */}
              {related.length > 0 && (
                <aside className="op-related op-related--desktop">
                  <h3 className="op-related-title">От същата гама</h3>
                  <div className="op-related-list">
                    {related.map(r => <RelatedCard key={r.slug} r={r} fmtFn={fmtFn} />)}
                  </div>
                </aside>
              )}
            </div>

            {/* RIGHT: sticky buy panel */}
            <div className="op-right">
              <div className="op-sticky">

                {/* Info card */}
                <div className="op-info-card">
                  <div className="op-category">
                    {product.emoji} Atlas Terra · {product.category || 'Биостимулант'}
                  </div>
                  <h1 className="op-title">{product.name}</h1>
                  {product.subtitle && <p className="op-subtitle">{product.subtitle}</p>}
                  <div className="op-rating-row">
                    {hasRealRating ? (
                      <>
                        <Stars rating={displayAvgRating!} />
                        <span className="op-rating-text">
                          {displayAvgRating!.toFixed(1)}
                          {' · '}
                          {displayReviewCount} {reviewsWord(displayReviewCount ?? 0)}
                        </span>
                        <span className="op-separator">·</span>
                      </>
                    ) : null}
                    <span className={`op-instock-text${isOOS ? ' op-instock-text--oos' : ''}`}>
                      {isOOS ? '⚠️ Изчерпан' : '✓ В наличност'}
                    </span>
                  </div>
                </div>

                {/* Key stats */}
                {stats.length > 0 && (
                  <div className="op-stats-row">
                    {stats.slice(0, 3).map((s, i) => (
                      <div key={i} className="op-stat">
                        <div className="op-stat-value">{s.value}</div>
                        <div className="op-stat-label">{s.label}</div>
                        {s.sub && <div className="op-stat-sub">{s.sub}</div>}
                      </div>
                    ))}
                  </div>
                )}

                {/* Variant selector + cart */}
                {activeVariants.length > 0 && (
                  <div className="op-buy-card">
                    <div className="op-section-label">Изберете размер</div>

                    <div className="op-variants">
                      {activeVariants.map(v => {
                        const vDis = pct(v.price, v.compare_price)
                        return (
                          <button
                            key={v.id} type="button"
                            className={[
                              'op-variant-btn',
                              selVariant?.id === v.id ? 'op-variant-btn--selected' : '',
                              v.stock === 0            ? 'op-variant-btn--oos'      : '',
                            ].filter(Boolean).join(' ')}
                            disabled={v.stock === 0}
                            onClick={() => v.stock > 0 && setSelVariant(v)}
                            aria-pressed={selVariant?.id === v.id}
                            aria-label={`${v.label} — ${fmtFn(v.price)}${v.stock === 0 ? ' (изчерпан)' : ''}`}
                          >
                            <span className="op-variant-label">{v.label}</span>
                            <span className="op-variant-price">{fmtFn(v.price)}</span>
                            {v.price_per_liter > 0 && (
                              <span className="op-variant-ppl">{fmtFn(v.price_per_liter)}/л</span>
                            )}
                            {vDis > 0 && <span className="op-variant-discount">-{vDis}%</span>}
                            {v.stock === 0 && <span className="op-variant-oos-label">Изчерпан</span>}
                          </button>
                        )
                      })}
                    </div>

                    {variant && (
                      <div className="op-price-row">
                        <span className="op-price">{fmtFn(price)}</span>
                        {discount > 0 && <>
                          <span className="op-compare-price">{fmtFn(comparePrice)}</span>
                          <span className="op-discount-badge">-{discount}%</span>
                        </>}
                      </div>
                    )}

                    <button
                      type="button"
                      className={['op-add-btn', isOOS ? 'op-add-btn--oos' : '', added ? 'op-add-btn--added' : ''].filter(Boolean).join(' ')}
                      onClick={handleAddToCart}
                      disabled={isOOS}
                      aria-label={isOOS ? 'Изчерпан' : `Добави ${variant?.label} в количката`}
                    >
                      {isOOS ? '⚠️ Изчерпан' : added ? '✓ Добавено в количката!' : `🛒 Добави — ${variant ? fmtFn(price) : ''}`}
                    </button>

                    <a href="#s-about" className="op-learn-link" aria-label="Прочети повече за продукта">
                      <span className="op-learn-icon" aria-hidden>📖</span>
                      <span className="op-learn-text">
                        Как се прилага и за какво е {product.name.split(' — ')[0]}?
                      </span>
                      <span className="op-learn-arrow" aria-hidden>↓</span>
                    </a>

                    <div className="op-trust">
                      <div className="op-trust-item">🚚 Безплатна доставка над {freeAboveFmt}</div>
                      <div className="op-trust-item">💵 Само наложен платеж</div>
                      <div className="op-trust-item">📞 Консултация при поръчка</div>
                    </div>
                  </div>
                )}

                {/* Author card */}
                <div className="op-author-card">
                  <div className="op-author-avatar">🧑‍🌾</div>
                  <div className="op-author-info">
                    <div className="op-author-name">Denny Angelow</div>
                    <div className="op-author-role">Агро Консултант · 8+ години опит</div>
                    <div className="op-author-text">
                      Лично тествах и препоръчвам Atlas Terra — видими резултати от първото приложение.
                    </div>
                  </div>
                </div>

              </div>
            </div>
          </div>{/* /op-grid */}

          {/* 🎁 Активни оферти/пакети за ТОЗИ продукт — на цяла ширина, под грида */}
          {marketingSettings && (
            <div style={{ marginBottom: 32 }}>
              <OffersShowcase
                offers={marketingSettings.offers}
                largeCard={marketingSettings.large_card}
                products={atlasProducts}
                context="product"
                currentProductId={product.id}
                currentVariantId={selVariant?.id}
                currencySymbol={sym}
              />
            </div>
          )}

          {/* ══ SEO CONTENT СЕКЦИИ ══ */}
          <div className="op-content">

            {/* 1. Описание + Features */}
            {product.description && (
              <section className="op-content-card" aria-labelledby="s-about">
                <h2 id="s-about" className="op-section-title">За продукта</h2>
                <p className="op-desc">{product.description}</p>
                {product.features && product.features.length > 0 && (
                  <ul className="op-features">
                    {product.features.map((f, i) => (
                      <li key={i} className="op-feature">
                        <span className="op-feature-check" aria-hidden>✓</span>{f}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {/* 2. Химичен състав */}
            {composition.length > 0 && (
              <section className="op-content-card op-content-card--composition" aria-labelledby="s-comp">
                <h2 id="s-comp" className="op-section-title">Химичен състав</h2>
                <div className="op-composition-grid">
                  {composition.map((c, i) => (
                    <div key={i} className="op-comp-item">
                      <div className="op-comp-name">{c.name}</div>
                      <div className="op-comp-value">{c.value}</div>
                      {c.note && <div className="op-comp-note">{c.note}</div>}
                      {c.pct !== undefined && (
                        <div className="op-comp-bar-wrap">
                          <div className="op-comp-bar" style={{ width: `${Math.min(c.pct, 100)}%` }} />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                {product.composition_ph && (
                  <div className="op-comp-ph">
                    ⚗️ <strong>pH:</strong> {product.composition_ph} — неутрален, съвместим с всички системи
                  </div>
                )}
              </section>
            )}

            {/* 3. Как работи */}
            {howItems.length > 0 && (
              <section className="op-content-card op-content-card--how" aria-labelledby="s-how">
                <h2 id="s-how" className="op-section-title">Как работи</h2>
                <div className="op-how-grid">
                  {howItems.map((item, i) => (
                    <div key={i} className="op-how-item">
                      <div className="op-how-num" aria-hidden>{i + 1}</div>
                      <div className="op-how-icon" aria-hidden>{item.icon}</div>
                      <div className="op-how-title">{item.title}</div>
                      <div className="op-how-text">{item.text}</div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 4. Начин на употреба */}
            {usageLines.length > 0 && (
              <section className="op-content-card op-content-card--usage" aria-labelledby="s-usage">
                <h2 id="s-usage" className="op-section-title">Начин на употреба и дози</h2>
                <div className="op-usage-grid">
                  {[
                    { icon: '🌿', label: 'Листно приложение',   idx: 0 },
                    { icon: '🪣', label: 'Почвено приложение',  idx: 1 },
                    { icon: '🌱', label: 'Третиране на семена', idx: 2 },
                  ].filter(x => usageLines[x.idx]).map(x => (
                    <div key={x.idx} className="op-usage-item">
                      <div className="op-usage-icon" aria-hidden>{x.icon}</div>
                      <div className="op-usage-label">{x.label}</div>
                      <div className="op-usage-dose">{usageLines[x.idx]}</div>
                    </div>
                  ))}
                </div>
                <div className="op-usage-note">
                  💡 <strong>Забележка:</strong> Приложим през цялата година. Не запушва дюзи при фертигация. Преди смесване с други продукти виж съвместимостта по-долу.
                </div>
              </section>
            )}

            {/* 4b. Съхранение и съвместимост — от физическия етикет, продукт-специфично.
                ⚠️ НЕ пиши тук общо "съвместим с всичко" — etikетите на Atlas Terra/AMINO/NITRO
                имат различни конкретни изключения (хлор / минерални масла / силни к-ни). */}
            {(product.storage_instructions || product.mixing_warning) && (
              <section className="op-content-card op-content-card--storage" aria-labelledby="s-storage">
                <h2 id="s-storage" className="op-section-title">Съхранение и съвместимост</h2>
                <div className="op-usage-note" style={{ marginTop: 0 }}>
                  {product.storage_instructions && (
                    <div>🌡️ <strong>Съхранение:</strong> {product.storage_instructions}</div>
                  )}
                  {product.mixing_warning && (
                    <div style={{ marginTop: product.storage_instructions ? 8 : 0 }}>
                      ⚠️ <strong>Смесимост:</strong> {product.mixing_warning}
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* 4c. Реални отзиви — от обединената reviews таблица + форма за
                нов отзив. ✅ Секцията вече е ВИНАГИ видима (не само при
                reviews.length > 0) — дори без нито един отзив, каним
                посетителя да остави първия, вместо да крием секцията. */}
            <section className="op-content-card op-content-card--reviews" aria-labelledby="s-reviews">
              <h2 id="s-reviews" className="op-section-title">
                Какво казват клиентите
                {hasRealRating && (
                  <span style={{ fontWeight: 400, fontSize: 13, color: '#6b7280', marginLeft: 8 }}>
                    ({displayAvgRating!.toFixed(1)}/5 · {displayReviewCount} {reviewsWord(displayReviewCount ?? 0)})
                  </span>
                )}
              </h2>
              {reviews.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 16 }}>
                  {reviews.slice(0, 5).map(r => (
                    <div key={r.id} style={{ borderBottom: '1px solid #f1f5f9', paddingBottom: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                        <Stars rating={r.rating} />
                        <strong style={{ fontSize: 13.5 }}>{r.author_name}</strong>
                        {r.author_location && (
                          <span style={{ fontSize: 12, color: '#9ca3af' }}>· 📍 {r.author_location}</span>
                        )}
                        {/* ✅ "Верифициран" се показва само ако е реално маркиран такъв в admin панела */}
                        {r.verified && (
                          <span style={{ fontSize: 11, color: '#16a34a', fontWeight: 700 }}>✓ Потвърден</span>
                        )}
                      </div>
                      <p style={{ fontSize: 13.5, color: '#4b5563', margin: 0, lineHeight: 1.6 }}>„{r.text}“</p>
                    </div>
                  ))}
                </div>
              )}

              {/* ✅ НОВО — публична форма "Остави отзив", затворена по подразбиране */}
              <ReviewSubmitForm
                entityType="own_product"
                entityId={product.id}
                productName={product.name}
                hasExistingReviews={reviews.length > 0}
              />
            </section>

            {/* 5. Дози по култура */}
            {crops.length > 0 && (
              <section className="op-content-card op-content-card--crops" aria-labelledby="s-crops">
                <h2 id="s-crops" className="op-section-title">Дози по култура</h2>
                <p className="op-crops-intro">
                  Препоръчителни норми при стандартни условия. При по-тежки почви, стресови условия или нарушен pH — използвайте горната граница.
                </p>
                <div className="op-crops-table-wrap">
                  <table className="op-crops-table">
                    <thead>
                      <tr>
                        <th scope="col">Култура</th>
                        <th scope="col">🌿 Листно (мл/дка)</th>
                        <th scope="col">🪣 Почвено (мл/дка)</th>
                        <th scope="col">🌱 Семена</th>
                      </tr>
                    </thead>
                    <tbody>
                      {crops.map((c, i) => (
                        <tr key={i}>
                          <td><strong>{c.name}</strong></td>
                          <td>{c.leaf}</td>
                          <td>{c.soil}</td>
                          <td>{c.seed || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="op-crops-note">
                  💡 Съвместим с фертигационни системи (капково напояване). Не запушва дюзи.
                </p>
              </section>
            )}

            {/* ✅ ФИКС: секция "6. Testimonial" (единичен product.testimonial цитат)
                премахната изцяло — дублираше новата "Какво казват клиентите"
                секция по-горе (реални отзиви от reviews таблицата), а
                products.testimonial колоната вече не съществува (DROP-ната). */}

            {/* 7. Защо */}
            {whyItems.length > 0 && (
              <section className="op-content-card op-content-card--why" aria-labelledby="s-why">
                <h2 id="s-why" className="op-section-title">Защо {product.name.split(' — ')[0]}?</h2>
                <div className="op-why-grid">
                  {whyItems.map((item, i) => (
                    <div key={i} className="op-why-item">
                      <div className="op-why-icon" aria-hidden>{item.icon}</div>
                      <div className="op-why-title">{item.title}</div>
                      <div className="op-why-text">{item.text}</div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 7.5 Прочети повече — статии от блога, споменаващи продукта */}
            {/* ✅ НОВО — related_product_slugs вече не е декоративно поле:
                тегли се в page.tsx (contains-заявка към blog_posts) и
                свързва продуктовата страница обратно към образователното
                съдържание в блога. Тих fallback: ако няма статии, секцията
                просто не се рендира — не чупи нищо. */}
            {relatedArticles.length > 0 && (
              <section className="op-content-card op-content-card--articles" aria-labelledby="s-articles">
                <h2 id="s-articles" className="op-section-title">Прочети повече</h2>
                <div className="op-related-list op-article-list">
                  {relatedArticles.map(a => <ArticleCard key={a.slug} a={a} />)}
                </div>
              </section>
            )}

            {/* 8. FAQ */}
            {/* ✅ itemScope/itemType="FAQPage" ПРЕМАХНАТИ — дублираха JSON-LD от page.tsx */}
            {faq.length > 0 && (
              <section
                className="op-content-card op-content-card--faq"
                aria-labelledby="s-faq"
              >
                <h2 id="s-faq" className="op-section-title">Въпроси и отговори</h2>
                <div className="op-faq-list">
                  {faq.map((item, i) => <FaqAccordion key={i} q={item.q} a={item.a} />)}
                </div>
              </section>
            )}

            {/* 9. Related — mobile */}
            {related.length > 0 && (
              <aside className="op-related op-related--mobile" aria-label="Свързани продукти">
                <h3 className="op-related-title">От същата гама</h3>
                <div className="op-related-list">
                  {related.map(r => <RelatedCard key={r.slug} r={r} fmtFn={fmtFn} />)}
                </div>
              </aside>
            )}

          </div>
        </div>
      </main>

      {/* Mobile sticky bar */}
      <div className="op-mobile-bar" role="complementary" aria-label="Бърза покупка">
        <div className="op-mobile-bar-info">
          <div className="op-mobile-bar-name">{product.name.split(' — ')[0]}</div>
          {variant && <div className="op-mobile-bar-price">{fmtFn(price)}</div>}
        </div>
        <button
          type="button"
          className={`op-mobile-bar-btn${isOOS ? ' op-mobile-bar-btn--oos' : ''}`}
          onClick={handleAddToCart}
          disabled={isOOS}
        >
          {isOOS ? 'Изчерпан' : added ? '✓ Добавено!' : '🛒 Купи сега'}
        </button>
      </div>

      <SiteFooter settings={settings} />
      {/* ✅ Lightbox — преглед на цял екран. Рендира се само когато е отворен. */}
      {lightboxOpen && currentImg && (
        <div
          className="op-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={currentImg.alt}
          onClick={() => setLightboxOpen(false)}
        >
          <button
            ref={lightboxCloseRef}
            type="button"
            className="op-lightbox-close"
            aria-label="Затвори"
            onClick={() => setLightboxOpen(false)}
          >
            ✕
          </button>

          {allImages.length > 1 && (
            <button
              type="button"
              className="op-lightbox-nav op-lightbox-nav--prev"
              aria-label="Предишна снимка"
              onClick={(e) => { e.stopPropagation(); setActiveImgIdx(i => (i - 1 + allImages.length) % allImages.length) }}
            >
              ‹
            </button>
          )}

          <img
            key={currentImg.url}
            src={currentImg.url}
            alt={currentImg.alt}
            className="op-lightbox-img"
            onClick={(e) => e.stopPropagation()}
          />

          {allImages.length > 1 && (
            <button
              type="button"
              className="op-lightbox-nav op-lightbox-nav--next"
              aria-label="Следваща снимка"
              onClick={(e) => { e.stopPropagation(); setActiveImgIdx(i => (i + 1) % allImages.length) }}
            >
              ›
            </button>
          )}

          {allImages.length > 1 && (
            <div className="op-lightbox-counter">{activeImgIdx + 1} / {allImages.length}</div>
          )}
        </div>
      )}
    </div>
  )
}
