// app/produkti/page.tsx — v9
// ✅ v9 (спрямо v8):
//   - КЛИЕНТСКИЯТ PAYLOAD е ~в пъти по-малък. Преди към ProduktCatalogClient отиваха ЦЕЛИТЕ редове
//     на всички продукти (how_to_use, faq, reviews, пълни описания…) — и то ДВА пъти
//     (products + sortedByClicks). Сега: само полетата, които картата/търсачката реално ползват
//     (CATALOG_FIELDS), описанието е до 300 знака, а "Популярни" се подрежда на клиента от
//     clickCounts. (Заявката остава select('*') нарочно — ако някоя колона липсва в базата,
//     изрично избраните колони биха счупили цялата страница.)
//   - title.absolute — root layout има template '%s | Denny Angelow', а заглавието вече завършва с
//     него → "… | Denny Angelow | Denny Angelow" в <title>.
//   - JSON-LD през jsonLd() — преди JSON.stringify без escape на "<" (описание със "</script>"
//     затваряше тага → stored XSS).
//   - Махнати 12-те отделни Product схеми: Google не позволява Product markup на списък/категория
//     (само ItemList), а aggregateRating върху листинг страница е риск за ръчно наказание.
//     ItemList със същите линкове остава; Product schema си стои на всяка /produkt/[slug].
//   - към клиента отиват само 8-те footer ключа (pickFooterSettings), не всички настройки.
// ✅ ПОПРАВКИ спрямо v7 (запазени): рейтингите идват САМО от reviews таблицата (batch заявка).

import { Metadata }              from 'next'
import { supabaseAdmin }         from '@/lib/supabase'
import type { AffiliateProduct } from '@/lib/affiliate'
import { ProduktCatalogClient }  from './ProduktCatalogClient'
import '../homepage.css'
import './produkti.css'
import { getSettings } from '@/lib/settings'
import { getHeaderCartConfig } from '@/lib/header-cart'
import { getAggregateRatingsBatch } from '@/lib/reviews'
import { jsonLd } from '@/lib/jsonld'
import { pickFooterSettings } from '@/lib/footer-settings'

export const revalidate = 300

const BASE_URL   = 'https://dennyangelow.com'
// ВРЕМЕННО: общата снимка, докато не качиш public/og/produkti.jpg (1200×630). После върни на /og/produkti.jpg
const OG_IMAGE   = `${BASE_URL}/og/produkti.jpg`
const PAGE_TITLE = 'Всички Продукти — Проверени от Практиката | Denny Angelow'
const PAGE_DESC  =
  'Пълен каталог с биостимулатори, торове, фунгициди и инсектициди — лично тествани от ' +
  'агро консултант Denny Angelow. Точни дози, карантини и препоръки за домати, лозя, ' +
  'краставици и всички основни земеделски култури.'

export const metadata: Metadata = {
  // ✅ absolute: иначе root template-ът добавя " | Denny Angelow" втори път
  title:       { absolute: PAGE_TITLE },
  description: PAGE_DESC,
  keywords: [
    'биостимулатори', 'торове за домати', 'фунгицид за домати', 'инсектицид',
    'Амалгерол', 'Калитех', 'Ридомил Голд', 'Синейс', 'Кристалон', 'Прев-Голд',
    'органично торене', 'растителна защита', 'Denny Angelow', 'агро консултант',
    'защита от мана', 'биологичен инсектицид', 'NPK тор',
  ],
  alternates: {
    canonical: `${BASE_URL}/produkti`,
    languages: { 'bg-BG': `${BASE_URL}/produkti` },
  },
  openGraph: {
    title:       PAGE_TITLE,
    description: PAGE_DESC,
    url:         `${BASE_URL}/produkti`,
    siteName:    'Denny Angelow',
    locale:      'bg_BG',
    type:        'website',
    images: [{ url: OG_IMAGE, width: 1200, height: 630, alt: 'Препоръчани агро продукти — Denny Angelow' }],
  },
  twitter: {
    card:        'summary_large_image',
    title:       PAGE_TITLE,
    description: PAGE_DESC,
    images:      [OG_IMAGE],
  },
  robots: {
    index:  true,
    follow: true,
    googleBot: {
      index:               true,
      follow:              true,
      'max-snippet':       -1,
      'max-image-preview': 'large',
      'max-video-preview': -1,
    },
  },
}

// ── Тип за RPC резултата ─────────────────────────────────────────────────────
// ✅ ВАЖНО: колоната се казва "click_count" (не "count") в новата RPC функция
interface ClickCountRow {
  product_slug: string
  click_count:  number
}

// ── Взима брой кликове чрез RPC (идентично с homepage) ──────────────────────
async function getClickCounts(): Promise<Record<string, number>> {
  try {
    const { data, error } = await supabaseAdmin
      .rpc('get_top_affiliate_clicks', {
        limit_count: 999,  // всички продукти
        days_back:   90,   // последните 90 дни
      })

    if (error) {
      console.error('[produkti/page] getClickCounts RPC грешка:', error)
      return {}
    }

    const counts: Record<string, number> = {}
    for (const row of (data as ClickCountRow[]) || []) {
      if (row.product_slug) {
        counts[row.product_slug] = Number(row.click_count) || 0
      }
    }
    return counts
  } catch (err) {
    console.error('[produkti/page] getClickCounts:', err)
    return {}
  }
}

async function getAllProducts(): Promise<AffiliateProduct[]> {
  try {
    const { data, error } = await supabaseAdmin
      .from('affiliate_products')
      .select('*')
      .eq('active', true)
      .order('sort_order')
    if (error) throw error
    return data || []
  } catch (err) {
    console.error('[produkti/page] getAllProducts:', err)
    return []
  }
}

// ── Само полетата, нужни на ProduktCatalogClient (карта + търсене + филтри) ──
// Ако добавиш ново поле на картата в ProduktCatalogClient.tsx — добави го и тук.
const CATALOG_FIELDS = [
  'id', 'slug', 'name', 'subtitle', 'description', 'emoji', 'color',
  'category_label', 'filter_groups', 'active_substance', 'crops',
  'image_url', 'image_alt',
  'badge_text', 'badge_color', 'tag_text',
  'bullets', 'features',
  'quarantine_days', 'volume', 'season',
  'price', 'price_currency',
] as const

const DESC_LIMIT = 300 // описанието се ползва само за търсене

function toCatalogProduct(
  p: AffiliateProduct,
  rating?: { avg: number; count: number },
): AffiliateProduct {
  const src = p as unknown as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const k of CATALOG_FIELDS) {
    const v = src[k]
    if (v !== null && v !== undefined) out[k] = v
  }
  if (typeof out.description === 'string' && out.description.length > DESC_LIMIT) {
    out.description = out.description.slice(0, DESC_LIMIT)
  }
  if (rating && rating.avg > 0 && rating.count > 0) {
    out.rating       = rating.avg
    out.review_count = rating.count
  }
  return out as unknown as AffiliateProduct
}

function buildBreadcrumb() {
  return {
    '@context': 'https://schema.org',
    '@type':    'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Начало',   item: BASE_URL },
      { '@type': 'ListItem', position: 2, name: 'Продукти', item: `${BASE_URL}/produkti` },
    ],
  }
}

function buildItemList(products: AffiliateProduct[]) {
  return {
    '@context':    'https://schema.org',
    '@type':       'ItemList',
    name:          'Препоръчани агро продукти — Denny Angelow',
    description:   PAGE_DESC,
    url:           `${BASE_URL}/produkti`,
    numberOfItems: products.length,
    itemListElement: products.map((p, i) => ({
      '@type':     'ListItem',
      position:    i + 1,
      name:        p.name,
      url:         `${BASE_URL}/produkt/${p.slug}`,
      image:       p.image_url ?? undefined,
      description: p.description || p.subtitle,
    })),
  }
}

export default async function ProduktiPage() {
  // ✅ Паралелни заявки — по-бързо.
  const [products, clickCounts, settings] = await Promise.all([
    getAllProducts(),
    getClickCounts(),
    getSettings(),
  ])

  // ✅ Една batch заявка за реални рейтинги на ВСИЧКИ продукти (не p.rating/p.review_count от
  // affiliate_products — те бяха ръчно въведени числа без реални отзиви зад тях)
  const ratingsMap = await getAggregateRatingsBatch('affiliate_product', products.map(p => p.id))

  // Слаби обекти за клиента — в оригиналния sort_order
  const catalog = products.map(p => toCatalogProduct(p, ratingsMap.get(p.id)))

  const headerCart = getHeaderCartConfig(settings, 'produkti')

  const categories = Array.from(
    new Set(catalog.map(p => p.category_label).filter(Boolean))
  ) as string[]

  // Подредба по кликове — ползва се САМО за ItemList схемата (клиентът я смята сам от clickCounts)
  const sortedByClicks = [...catalog].sort(
    (a, b) => (clickCounts[b.slug] || 0) - (clickCounts[a.slug] || 0),
  )

  return (
    <>
      <script type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd(buildBreadcrumb()) }} />
      <script type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd(buildItemList(sortedByClicks)) }} />

      <ProduktCatalogClient
        products={catalog}               // оригинален ред (sort_order)
        clickCounts={clickCounts}        // "Популярни" се подрежда на клиента + badge с кликове
        categories={categories}
        initialVisible={12}
        initialSort="popular"
        headerCart={headerCart}
        settings={pickFooterSettings(settings)}
      />
    </>
  )
}
