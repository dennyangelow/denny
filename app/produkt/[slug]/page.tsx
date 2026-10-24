// app/produkt/[slug]/page.tsx — v10
// ✅ v10: (1) getAllAffiliateProducts е в React cache() — преди го викаха и generateMetadata, и
//    страницата, и всеки теглеше ЦЕЛИЯ каталог с select('*'); сега е една заявка на заявка;
//    (2) на клиента отива само нужното за footer-а от settings (преди — ВСИЧКИ настройки в HTML-а);
//    (3) JSON-LD escape ('<' → \u003c).
// ✅ ПОПРАВКИ спрямо v8:
//   - НОВО: getSettings() + getHeaderCartConfig('produkt') — количката в
//     менюто на тази страница вече се управлява от админ панела
//     (SettingsTab → "🛒 Количка по страници"), вместо да е хардкодната
//     изключена. Подадено надолу като headerCart prop.

import { cache }              from 'react'
import { Metadata }           from 'next'
import { notFound }           from 'next/navigation'
import { jsonLd } from '@/lib/jsonld'
import { supabaseAdmin }      from '@/lib/supabase'
import AffiliateProduktClient from './AffiliateProduktClient'
import type { AffiliateProduct } from '@/lib/affiliate'
// ✅ ФИКС: getRating/getReviewCount/hasRealRating вече не се ползват тук —
// само новата reviews таблица (lib/reviews.ts) решава рейтинга, виж по-долу
import { parseHowToUse, getAllImages } from '@/lib/affiliate'
// ✅ НОВО — обединената reviews система (заменя product.reviews[] и
// product.rating/review_count като основен източник)
import { getReviewsWithAggregate } from '@/lib/reviews'
// ✅ НОВО
import { getSettings } from '@/lib/settings'
import { getHeaderCartConfig } from '@/lib/header-cart'

export const revalidate = 300


// ✅ v10: само полетата, които SiteFooter реално ползва — не пращаме целия settings обект на клиента.
const FOOTER_KEYS = [
  'footer_about_text', 'site_email', 'site_phone', 'whatsapp_number',
  'social_facebook_url', 'social_instagram_url', 'social_youtube_url', 'social_tiktok_url',
] as const
function pickFooterSettings(all: Record<string, string> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  if (!all) return out
  for (const k of FOOTER_KEYS) if (typeof all[k] === 'string') out[k] = all[k]
  return out
}

const BASE_URL    = 'https://dennyangelow.com'
const AUTHOR_NAME = 'Denny Angelow'
const FALLBACK_OG = `${BASE_URL}/og-image.jpg`

// ✅ НОВО — лека форма на блог статия за секцията "Прочети повече".
// Огледална на BlogArticleRef в app/products/[slug]/page.tsx.
interface BlogArticleRef {
  slug:                  string
  title:                 string
  excerpt?:              string
  cover_image_url?:      string
  cover_image_alt?:      string
  reading_time_minutes?: number
}

async function getRelatedArticles(slug: string): Promise<BlogArticleRef[]> {
  try {
    // ✅ Affiliate продукти се свързват през related_affiliate_slugs (не
    // related_product_slugs — това поле е за собствените Atlas Terra
    // продукти, виж app/products/[slug]/page.tsx).
    const { data, error } = await supabaseAdmin
      .from('blog_posts')
      .select('slug, title, excerpt, cover_image_url, cover_image_alt, reading_time_minutes')
      .eq('active', true)
      .eq('status', 'published')
      .contains('related_affiliate_slugs', [slug])
      .order('published_at', { ascending: false })
      .limit(4)
    if (error) throw error
    return data || []
  } catch (err) {
    console.error('[produkt/page] getRelatedArticles:', err)
    return []
  }
}

const getAllAffiliateProducts = cache(async (): Promise<AffiliateProduct[]> => {
  try {
    const { data, error } = await supabaseAdmin
      .from('affiliate_products')
      .select('*')
      .eq('active', true)
      .order('sort_order')
    if (error) throw error
    return data || []
  } catch (err) {
    console.error('[produkt/page] getAllAffiliateProducts:', err)
    return []
  }
})

async function getProduct(slug: string): Promise<{
  product: AffiliateProduct | null
  related: AffiliateProduct[]
}> {
  try {
    const all     = await getAllAffiliateProducts()
    const product = all.find(p => p.slug === slug) ?? null
    if (!product) return { product: null, related: [] }

    let related: AffiliateProduct[] = []
    if (product.combine_with) {
      const slugs = product.combine_with.split(',').map((s: string) => s.trim()).filter(Boolean)
      related = slugs
        .map((s: string) => all.find(p => p.slug === s))
        .filter((p: AffiliateProduct | undefined): p is AffiliateProduct => !!p)
        .slice(0, 3)
    }
    if (related.length === 0) {
      related = all.filter(p => p.slug !== slug).slice(0, 3)
    }

    return { product, related }
  } catch (err) {
    console.error('[produkt/page] getProduct:', err)
    return { product: null, related: [] }
  }
}

export async function generateStaticParams() {
  const all = await getAllAffiliateProducts()
  return all.map(p => ({ slug: p.slug }))
}

export async function generateMetadata(
  { params }: { params: Promise<{ slug: string }> }
): Promise<Metadata> {
  const { slug }    = await params
  const { product } = await getProduct(slug)
  if (!product) return { title: 'Продуктът не е намерен' }

  // ✅ ФИКС (дублиран title): product.seo_title вече завършва с "| Denny Angelow"
  //    (виж CSV/Supabase данните), а root layout.tsx има title.template: '%s | Denny Angelow'.
  //    Next.js прилага template-а върху ВСЯКА string, върната тук — резултатът беше
  //    "... | Denny Angelow | Denny Angelow" в <title> тага на всяка продуктова страница.
  //    Решение: { absolute: ... } изрично казва на Next.js да игнорира template-а на
  //    родителския layout и да ползва тази стойност точно както е, без добавки.
  const rawTitle = product.seo_title
    || `${product.name}${product.subtitle ? ` — ${product.subtitle}` : ''} | Denny Angelow`

  const description = product.seo_description
    || product.description
    || `${product.name} — ${product.subtitle || 'продукт за здрави растения'}. Препоръчан от агро консултант Denny Angelow.`

  const canonicalUrl = `${BASE_URL}/produkt/${product.slug}`
  const allImages     = getAllImages(product)
  const ogImage       = allImages[0]?.url || FALLBACK_OG

  const keywords = [
    product.name,
    product.subtitle,
    product.seo_keywords,
    product.partner,
    product.manufacturer,
    product.active_substance,
    product.category_label,
    ...(product.crops || []).slice(0, 3),
    'биостимулатор', 'торене', 'растителна защита', 'Denny Angelow',
  ].filter(Boolean) as string[]

  return {
    title: { absolute: rawTitle },
    description,
    keywords,
    alternates: {
      canonical: canonicalUrl,
      languages: { 'bg-BG': canonicalUrl },
    },
    openGraph: {
      title: rawTitle,
      description,
      url:      canonicalUrl,
      siteName: 'Denny Angelow',
      locale:   'bg_BG',
      type:     'article',
      images: allImages.length > 0
        ? allImages.map(img => ({ url: img.url, width: 1200, height: 630, alt: img.alt }))
        : [{ url: ogImage, width: 1200, height: 630, alt: product.name }],
    },
    twitter: {
      card:        'summary_large_image',
      title:       rawTitle,
      description,
      images:      [ogImage],
      creator:     '@dennyangelow',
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
}

export default async function ProduktPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug }             = await params
  // ✅ Паралелни заявки — продукт + settings (за headerCart конфигурацията)
  //    + статии от блога, споменаващи този продукт (related_affiliate_slugs)
  const [{ product, related }, settings, relatedArticles] = await Promise.all([
    getProduct(slug),
    getSettings(),
    getRelatedArticles(slug),
  ])
  if (!product) notFound()

  // ✅ НОВО: количката в менюто тук е изключена по подразбиране —
  //    управлявана от админ панела (SettingsTab → "🛒 Количка по страници")
  const headerCart = getHeaderCartConfig(settings, 'produkt')

  // ✅ НОВО — реални отзиви от обединената reviews таблица за ТОЗИ продукт
  const { reviews: newReviews, aggregate: aggregateRatingData } = await getReviewsWithAggregate('affiliate_product', product.id)

  // ✅ ФИКС (по решение): само новата reviews таблица е източник на истина
  // за рейтинг вече — БЕЗ fallback към старите product.rating/review_count
  // полета. Тези полета се оказаха ръчно въведени "правдоподобни" числа
  // (напр. 4.8/5 · 18) без нито един реален отзив зад тях — същия проблем,
  // който цялата тази система трябваше да реши. Продукт без реални
  // одобрени отзиви в новата таблица вече просто не показва рейтинг —
  // никакво изключение.
  const avgRating    = aggregateRatingData.avg
  const reviewCount  = aggregateRatingData.count
  const showRating   = aggregateRatingData.avg > 0 && aggregateRatingData.count > 0
  const canonicalUrl = `${BASE_URL}/produkt/${product.slug}`
  const allImages     = getAllImages(product)
  const ogImage       = allImages[0]?.url || FALLBACK_OG

  // ✅ Използва споделения helper от affiliate.ts — без дублиране
  const howToSteps   = parseHowToUse(product.how_to_use)
  const faqItems     = Array.isArray(product.faq) ? product.faq : []
  const productPrice = product.price ? Number(product.price) : null

  // ── Product schema ────────────────────────────────────────────────────────
  // ✅ ФИКС: `brand` вече е реалният производител (product.manufacturer),
  //    не търговецът/партньорът. Продавачът (AgroApteki) си остава в
  //    `offers.seller`, където му е мястото — Google различава двете роли
  //    и объркването им е грешка за Product rich results.
  //    Ако manufacturer липсва (все още не е попълнен за всички продукти),
  //    падаме обратно на partner, за да не оставим schema-та без brand.
  //
  // ✅ ФИКС: aggregateRating вече се добавя САМО ако имаме реален рейтинг
  //    И реален брой отзиви (showRating) — вместо винаги, с измислен
  //    fallback. Fake AggregateRating без реални данни е директно
  //    основание за manual action от Google.
  //
  // ✅ НОВО: mpn = официалният регистрационен номер на препарата, когато
  //    е наличен — конкретен, проверим идентификатор вместо липсващ.
  // ✅ ФИКС (по решение): само новата reviews таблица — без fallback към
  // старото product.reviews[] (потвърдено празно за всички продукти и не
  // е достижимо през admin панела вече, само през новия ReviewsTab).
  const realReviews = newReviews.filter(r => r.text?.trim()).map(r => ({
    author: r.author_name,
    rating: r.rating,
    text:   r.text,
    date:   r.created_at,
  }))

  const productSchema = productPrice ? {
    '@context': 'https://schema.org',
    '@type':    'Product',
    name:        product.name,
    description: product.description || product.subtitle,
    // ✅ Google Merchant/Product rich results предпочитат масив от снимки —
    //    подобрява шанса точно твоята снимка (не конкурентска) да излезе
    image:       allImages.length > 0 ? allImages.map(img => img.url) : ogImage,
    url:         canonicalUrl,
    sku:         product.slug,
    ...(product.registration_number ? { mpn: product.registration_number } : {}),
    brand: {
      '@type': 'Brand',
      name:     product.manufacturer || product.partner || 'AgroApteki',
    },
    dateModified: product.updated_at
      ? new Date(product.updated_at).toISOString().split('T')[0]
      : new Date().toISOString().split('T')[0],
    ...(showRating ? {
      aggregateRating: {
        '@type':      'AggregateRating',
        ratingValue:   avgRating,
        reviewCount:   reviewCount,
        bestRating:    5,
        worstRating:   1,
      },
    } : {}),
    ...(realReviews.length > 0 ? {
      review: realReviews.slice(0, 10).map(r => ({
        '@type': 'Review',
        reviewRating: { '@type': 'Rating', ratingValue: r.rating, bestRating: 5, worstRating: 1 },
        author:  { '@type': 'Person', name: r.author },
        ...(r.date ? { datePublished: r.date } : {}),
        reviewBody: r.text,
      })),
    } : {}),
    offers: {
      '@type':         'Offer',
      price:            productPrice.toFixed(2),
      priceCurrency:   product.price_currency || 'EUR',
      availability:    'https://schema.org/InStock',
      priceValidUntil: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      url:             canonicalUrl,
      // ✅ ФИКС: преди беше твърдо закачено за "AgroApteki" за ВСЕКИ
      //    продукт, независимо кой реален партньор/търговец продава
      //    продукта (product.partner) — същата грешка, която коментарът
      //    над 'brand' изрично предупреждава да не се прави за brand vs
      //    seller. Ако някога добавиш продукт с друг partner, schema-та
      //    щеше грешно да твърди, че AgroApteki го продава. url остава
      //    hardcoded към agroapteki.com, докато няма реална партньор→URL
      //    таблица в базата — засега безопасно, само ако AgroApteki е
      //    единственият активен партньор.
      seller: { '@type': 'Organization', name: product.partner || 'AgroApteki', url: 'https://agroapteki.com' },
    },
  } : null

  // ── Article schema (E-E-A-T) ──────────────────────────────────────────────
  const articleSchema = {
    '@context':   'https://schema.org',
    '@type':      'Article',
    headline:      product.seo_title || product.name,
    description:   product.seo_description || product.description,
    image:         allImages.length > 0 ? allImages.map(img => img.url) : ogImage,
    url:           canonicalUrl,
    datePublished: product.date_published || product.created_at?.split('T')[0] || new Date().toISOString().split('T')[0],
    dateModified:  product.updated_at?.split('T')[0] || new Date().toISOString().split('T')[0],
    speakable: {
      '@type':     'SpeakableSpecification',
      cssSelector: ['h1', '.produkt-subtitle', '.produkt-desc'],
    },
    author: {
      '@type':  'Person',
      name:      AUTHOR_NAME,
      url:       BASE_URL,
      jobTitle: 'Агро Консултант',
    },
    publisher: {
      '@type': 'Organization',
      name:     AUTHOR_NAME,
      url:      BASE_URL,
      logo: {
        '@type': 'ImageObject',
        url:     `${BASE_URL}/og-image.jpg`,
        width:   1200,
        height:  630,
      },
    },
    mainEntityOfPage: { '@type': 'WebPage', '@id': canonicalUrl },
    about:      product.category_label || product.subtitle,
    inLanguage: 'bg-BG',
  }

  // ── FAQ schema ────────────────────────────────────────────────────────────
  // ✅ ПОПРАВКИ: @id за canonical entity + filter за празни q/a + дедупликация
  const faqSeen  = new Set<string>()
  const faqClean = faqItems
    .filter(({ q, a }: { q: string; a: string }) =>
      typeof q === 'string' && q.trim().length > 0 &&
      typeof a === 'string' && a.trim().length > 0
    )
    .filter(({ q }: { q: string }) => {
      if (faqSeen.has(q)) return false
      faqSeen.add(q)
      return true
    })
  const faqSchema = faqClean.length > 0 ? {
    '@context': 'https://schema.org',
    '@type':    'FAQPage',
    '@id':       canonicalUrl,
    url:          canonicalUrl,
    mainEntity: faqClean.map(({ q, a }: { q: string; a: string }) => ({
      '@type': 'Question',
      name:     q.trim(),
      acceptedAnswer: { '@type': 'Answer', text: a.trim() },
    })),
  } : null

  // ── HowTo schema ──────────────────────────────────────────────────────────
  const howToSchema = howToSteps.length > 0 ? {
    '@context': 'https://schema.org',
    '@type':    'HowTo',
    name:        `Как да използваш ${product.name}`,
    description: product.description || product.subtitle,
    image:       ogImage,
    step:        howToSteps.map((text: string, i: number) => ({
      '@type':  'HowToStep',
      position:  i + 1,
      name:      text.length > 60 ? text.slice(0, 57) + '…' : text,
      text,
    })),
  } : null

  // ── Breadcrumb schema ─────────────────────────────────────────────────────
  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type':    'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Начало',   item: BASE_URL },
      { '@type': 'ListItem', position: 2, name: 'Продукти', item: `${BASE_URL}/produkti` },
      { '@type': 'ListItem', position: 3, name: product.name, item: canonicalUrl },
    ],
  }

  return (
    <>
      {productSchema && (
        <script type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLd(productSchema) }} />
      )}
      <script type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd(articleSchema) }} />
      {faqSchema && (
        <script type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLd(faqSchema) }} />
      )}
      {howToSchema && (
        <script type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLd(howToSchema) }} />
      )}
      <script type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumbSchema) }} />

      <AffiliateProduktClient
        product={product}
        related={related}
        avgRating={avgRating}
        reviewCount={reviewCount}
        showRating={showRating}
        images={allImages}
        headerCart={headerCart}
        settings={pickFooterSettings(settings as unknown as Record<string, string>)}
        relatedArticles={relatedArticles}
        reviews={newReviews}
      />
    </>
  )
}
