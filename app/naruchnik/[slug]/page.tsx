// app/naruchnik/[slug]/page.tsx — v18
// ✅ v18: (1) getAllNaruchnici е в React cache() — generateMetadata и страницата теглеха всички
//    наръчници по два пъти на заявка; (2) title.absolute — root layout има template
//    '%s | Denny Angelow', а fallback-ът вече завършва с него → двойно в <title>;
//    (3) към клиента отиват само 8-те footer ключа + готов followersLabel (преди — ВСИЧКИ
//    настройки в HTML-а); (4) отзиви + рейтинг с една заявка (getReviewsWithAggregate);
//    (5) offers.priceCurrency 'EUR' (цената е 0, но BGN вече не е валутата на сайта).
// ✅ ПОПРАВКИ спрямо v16:
//   - downloadsCount (показания на екрана в NaruchnikClient) вече идва от
//     getHandbookDownloadCounts() — реално преброяване от `leads`, същата
//     функция, която вече ползва началната страница (app/page.tsx). Преди
//     идваше от nar.downloads_count — потвърдено ръчно/фиктивно число,
//     различно от homepage числото за СЪЩИЯ наръчник (виж чат бележката).
//   - Схема данните (interactionStatistic) вече също ползват това реално
//     число, не nar.downloads — `nar.downloads` се оказа счупен брояч,
//     заседнал на 2-4 въпреки хиляди реални лийда, значи schema почти
//     никога не носеше interactionStatistic. nar.downloads/downloads_count
//     остават в типа само за обратна съвместимост на админ панела.
//
// ✅ ПОПРАВКИ спрямо v15 (запазени):
//   - ПРЕМАХНАТИ фалшивите fallback-и `|| 4.9` / `|| 847` / `|| 6000` —
//     отиваха БЕЗ проверка направо в Book schema (aggregateRating/
//     interactionStatistic), т.е. Google получаваше измислени 4.9★/847
//     отзива/6000 сваляния за всеки наръчник без реални попълнени данни.
//   - Рейтингът/отзивите вече идват от новата обединена `reviews` таблица
//     (lib/reviews.ts), не от nar.avg_rating/nar.reviews_count (които бяха
//     ръчно въведени, силно завишени числа спрямо реалните тестимониали).
//   - aggregateRating/interactionStatistic вече се включват в schema-та
//     САМО ако има реални данни (hasRealRating / downloads > 0) — никога
//     повече фабрикувани стойности.

import { cache }         from 'react'
import { Metadata }      from 'next'
import { notFound }      from 'next/navigation'
import { supabaseAdmin } from '@/lib/supabase'
// ✅ НОВО: jsonLd() escape-ва "<" в JSON-LD изхода — JSON.stringify() само не го прави, и текст като "</script><script>evil</script>" в meta_description/
// author_bio/FAQ отговор би затворил тага и изпълнил произволен JS за всеки посетител (stored XSS).
import { jsonLd } from '@/lib/jsonld'
import NaruchnikClient   from './NaruchnikClient'
import type { Testimonial } from './NaruchnikClient'
import { buildImageList } from '@/lib/images'
import { getSettings } from '@/lib/settings'
import { getHeaderCartConfig } from '@/lib/header-cart'
// ✅ НОВО — обединената reviews система
import { getReviewsWithAggregate, hasRealRating } from '@/lib/reviews'
import { pickFooterSettings } from '@/lib/footer-settings'
// ✅ НОВО — реалният брой изтегляния, преброен от leads (идентично на
// homepage HomePage() — виж бележката при downloadsCount по-долу). Преди
// тази страница показваше nar.downloads_count (ръчно, фиктивно число) на
// екрана, докато началната страница вече показва реалното от leads —
// двете страници показваха различни числа за един и същ наръчник.
import { getHandbookDownloadCounts } from '@/lib/social-proof'

export const revalidate = 3600

export interface Naruchnik {
  id:            string
  slug:          string
  title:         string
  subtitle?:     string
  description?:  string
  cover_image_url?: string
  image_alt?:    string
  // ✅ Допълнителни снимки (галерия) — cover_image_url остава главна/hero снимка
  gallery_urls?: (string | { url: string; alt?: string })[]
  pdf_url?:      string
  category?:     string
  active:        boolean
  meta_title?:   string
  meta_description?: string
  faq_q1?: string; faq_a1?: string
  faq_q2?: string; faq_a2?: string
  faq_q3?: string; faq_a3?: string
  // ✅ Неограничен FAQ списък — приоритетен пред старите faq_q1-3 полета
  faq?: { q: string; a: string }[]
  content_body?: string
  author_bio?:   string
  // ⚠️ reviews_count/avg_rating остават в схемата за обратна съвместимост
  // (стари данни/UI), но вече НЕ се ползват за schema.org markup — виж
  // getAggregateRating() по-долу вместо тях.
  reviews_count?: number
  avg_rating?:   number
  downloads?:      number  // ✅ реален tracked брояч
  downloads_count?: number // ⚠️ маркетингово число, показвано на екрана — виж бележка при NaruchnikClient извикването
  created_at?:   string
  updated_at?:   string
  testimonials?: Testimonial[]
}

const BASE_URL    = 'https://dennyangelow.com'
const AUTHOR_NAME = 'Denny Angelow'
const FALLBACK_OG = `${BASE_URL}/og-image.jpg`

const getAllNaruchnici = cache(async (): Promise<Naruchnik[]> => {
  try {
    const { data, error } = await supabaseAdmin
      .from('naruchnici')
      .select('*')
      .eq('active', true)
      .order('sort_order')
    if (error) console.error('[naruchnik/page] getAllNaruchnici:', error)
    return (data as Naruchnik[]) || []
  } catch (err) {
    console.error('[naruchnik/page] getAllNaruchnici:', err)
    return []
  }
})

// Колко последователи да се покажат — взема се от същото settings поле като началната страница
// (social_proof_items). Ако няма такова — връща '' и клиентът просто НЕ показва числото
// (преди падаше на твърдо "85K", което не се проверява от нищо).
function getFollowersLabel(settings: Record<string, unknown> | null | undefined): string {
  try {
    const raw = settings?.social_proof_items
    if (typeof raw !== 'string' || !raw) return ''
    const items = JSON.parse(raw) as { number?: string; label?: string }[]
    return items.find(i => i?.label === 'последователи')?.number?.trim() || ''
  } catch { return '' }
}

async function getNaruchnik(slug: string): Promise<{ nar: Naruchnik | null; others: Naruchnik[] }> {
  const all    = await getAllNaruchnici()
  const nar    = all.find(n => n.slug === slug) || null
  const others = all.filter(n => n.slug !== slug).slice(0, 3)
  return { nar, others }
}

export async function generateStaticParams() {
  const all = await getAllNaruchnici()
  return all.map(n => ({ slug: n.slug }))
}

// ✅ ПОПРАВКА: params е Promise в Next.js 15
export async function generateMetadata(
  { params }: { params: Promise<{ slug: string }> }
): Promise<Metadata> {
  const { slug } = await params
  const { nar }  = await getNaruchnik(slug)
  if (!nar) return { title: 'Наръчник не е намерен' }

  // ✅ ФИКС: старият fallback ("{title} — Безплатен PDF Наръчник | Denny
  // Angelow") лесно минаваше 70 символа за по-дълги заглавия като
  // "Наръчник за Краставици ( Високи Добиви )" — Google режеше опашката в
  // резултатите. По-кратък fallback; за пълен контрол попълни meta_title
  // в admin панела за всеки наръчник (виж чат препоръката за точен текст).
  const title       = nar.meta_title || `${nar.title} — Безплатен PDF | Denny Angelow`
  const description = nar.meta_description || nar.description
    || `Изтегли безплатно "${nar.title}" — практично ръководство за по-здрави растения и рекордна реколта.`
  const canonicalUrl = `${BASE_URL}/naruchnik/${nar.slug}`
  const allImages = buildImageList(nar.cover_image_url, nar.image_alt, nar.gallery_urls, `${nar.title} — PDF наръчник`)
  // ✅ Fallback OG image — никога нямаме празен images[]
  const ogImage = allImages[0]?.url || FALLBACK_OG

  const keywords = [
    nar.title,
    nar.category && `наръчник за ${nar.category}`,
    nar.category && `отглеждане на ${nar.category}`,
    nar.category && `торене на ${nar.category}`,
    nar.category && `болести по ${nar.category}`,
    nar.category,
    'наръчник', 'безплатен PDF', 'безплатен наръчник',
    'градина', 'земеделие', 'органично', 'реколта',
    AUTHOR_NAME, 'агро консултант',
  ].filter(Boolean) as string[]

  const publishedTime = nar.created_at
    ? new Date(nar.created_at).toISOString()
    : '2024-01-01T00:00:00Z'

  return {
    // ✅ absolute: root layout template би добавил " | Denny Angelow" втори път
    title: { absolute: title },
    description,
    keywords,
    alternates: {
      canonical:  canonicalUrl,
      languages:  { 'bg-BG': canonicalUrl }, // ✅ hreflang на всяка страница
    },
    openGraph: {
      title, description,
      url:           canonicalUrl,
      siteName:      'Denny Angelow',
      locale:        'bg_BG',
      type:          'article',
      images: allImages.length > 0
        ? allImages.map(img => ({ url: img.url, width: 1200, height: 630, alt: img.alt }))
        : [{ url: ogImage, width: 1200, height: 630, alt: `${nar.title} — PDF наръчник` }],
      publishedTime,
      authors: [BASE_URL],
    },
    twitter: {
      card:        'summary_large_image',
      title,
      description,
      images:      [ogImage], // ✅ винаги има image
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

// ✅ ПОПРАВКА: params е Promise в Next.js 15
export default async function NaruchnikPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug }        = await params
  // ✅ Паралелни заявки — наръчник + settings + реални отзиви/рейтинг
  const [{ nar, others }, settings] = await Promise.all([
    getNaruchnik(slug),
    getSettings(),
  ])
  if (!nar) notFound()

  const [{ reviews: realReviews, aggregate: aggregateRatingData }, realDownloadCounts] = await Promise.all([
    getReviewsWithAggregate('handbook', nar.id),
    getHandbookDownloadCounts(),
  ])

  const headerCart = getHeaderCartConfig(settings, 'naruchnik')

  const canonicalUrl   = `${BASE_URL}/naruchnik/${nar.slug}`
  // ✅ ФИКС: едно и също реално число навсякъде — на екрана (NaruchnikClient),
  // в schema-та (interactionStatistic) и на началната страница за същия
  // наръчник. nar.downloads_count/nar.downloads остават в типа само за
  // обратна съвместимост на стария админ панел, никъде повече не се четат.
  const downloadsCount = realDownloadCounts[nar.slug] || 0
  const realDownloads  = downloadsCount

  const allImages       = buildImageList(nar.cover_image_url, nar.image_alt, nar.gallery_urls, `${nar.title} — PDF наръчник`)
  const ogImage         = allImages[0]?.url || `${BASE_URL}/og-image.jpg`

  const datePublished = nar.created_at
    ? new Date(nar.created_at).toISOString().split('T')[0]
    : '2024-01-01'
  const dateModified = nar.updated_at
    ? new Date(nar.updated_at).toISOString().split('T')[0]
    : datePublished

  const legacyFaq = [
    ...(nar.faq_q1 && nar.faq_a1 ? [{ q: nar.faq_q1, a: nar.faq_a1 }] : []),
    ...(nar.faq_q2 && nar.faq_a2 ? [{ q: nar.faq_q2, a: nar.faq_a2 }] : []),
    ...(nar.faq_q3 && nar.faq_a3 ? [{ q: nar.faq_q3, a: nar.faq_a3 }] : []),
  ]
  const newFaq = Array.isArray(nar.faq) ? nar.faq.filter(f => f.q?.trim() && f.a?.trim()) : []
  // ✅ Новият списък е приоритетен; старите въпроси се добавят само ако не са дублирани
  const seenQ = new Set(newFaq.map(f => f.q.trim()))
  const faqEntries = [...newFaq, ...legacyFaq.filter(f => !seenQ.has(f.q.trim()))]

  // ✅ Реалните отзиви от новата таблица заместват nar.testimonials/
  // FALLBACK_TESTIMONIALS (виж NaruchnikClient.tsx фикса) — ако няма нито
  // един реален одобрен отзив, подаваме празен масив, НЕ измислени хора.
  const testimonials: Testimonial[] = realReviews.map(r => ({
    name:     r.author_name,
    location: r.author_location || '',
    text:     r.text,
    stars:    r.rating,
  }))

  // ── Book schema ───────────────────────────────────────────────────────────
  const bookSchema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type':    'Book',
    name:        nar.title,
    description: nar.description || nar.subtitle,
    url:         canonicalUrl,
    image:       allImages.length > 0 ? allImages.map(img => img.url) : ogImage,
    inLanguage:  'bg',
    isAccessibleForFree: true,
    genre:       'Agriculture / Gardening',
    datePublished,
    dateModified,
    author: {
      '@type':    'Person',
      name:        AUTHOR_NAME,
      url:         BASE_URL,
      jobTitle:   'Агро Консултант',
      description: nar.author_bio || 'Агро консултант с дългогодишен опит в отглеждането на зеленчуци.',
    },
    publisher: {
      '@type': 'Organization',
      name:     AUTHOR_NAME,
      url:      BASE_URL,
    },
    offers: {
      '@type':       'Offer',
      price:          '0',
      priceCurrency: 'EUR',
      availability:  'https://schema.org/InStock',
    },
  }

  // ✅ aggregateRating — САМО ако има реални одобрени отзиви (не фалшив fallback)
  if (hasRealRating(aggregateRatingData)) {
    bookSchema.aggregateRating = {
      '@type':      'AggregateRating',
      ratingValue:   aggregateRatingData.avg,
      reviewCount:   aggregateRatingData.count,
      bestRating:    5,
      worstRating:   1,
    }
  }

  // ✅ interactionStatistic — САМО ако имаме реален брой сваляния (от leads,
  // не маркетинговото downloads_count и не счупения nar.downloads брояч)
  if (realDownloads > 0) {
    bookSchema.interactionStatistic = {
      '@type':              'InteractionCounter',
      interactionType:      'https://schema.org/DownloadAction',
      userInteractionCount: realDownloads,
    }
  }

  // ── Article schema (E-E-A-T) ──────────────────────────────────────────────
  const articleSchema = {
    '@context':   'https://schema.org',
    '@type':      'Article',
    headline:      nar.meta_title || nar.title,
    description:   nar.meta_description || nar.description,
    image:         allImages.length > 0 ? allImages.map(img => img.url) : ogImage,
    url:           canonicalUrl,
    inLanguage:   'bg-BG',
    datePublished,
    dateModified,
    // ✅ speakable — AI четат тези части за отговори
    speakable: {
      '@type':    'SpeakableSpecification',
      cssSelector: ['h1', 'h2', '.nar-subtitle', '.nar-desc'],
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
    about: nar.category
      ? { '@type': 'Thing', name: nar.category }
      : { '@type': 'Thing', name: 'Земеделие' },
  }

  // ── FAQ schema ────────────────────────────────────────────────────────────
  const faqSchema = faqEntries.length > 0 ? {
    '@context': 'https://schema.org',
    '@type':    'FAQPage',
    '@id':       canonicalUrl,   // ✅ canonical entity ID → решава "Дублиращо се поле FAQPage"
    url:          canonicalUrl,
    mainEntity: faqEntries.map(({ q, a }) => ({
      '@type': 'Question',
      name:     q.trim(),
      acceptedAnswer: { '@type': 'Answer', text: a.trim() },
    })),
  } : null

  // ── Breadcrumb schema ─────────────────────────────────────────────────────
  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type':    'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Начало',  item: BASE_URL },
      { '@type': 'ListItem', position: 2, name: nar.title, item: canonicalUrl },
    ],
  }

  return (
    <>
      <script type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd(bookSchema) }} />
      <script type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd(articleSchema) }} />
      {faqSchema && (
        <script type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLd(faqSchema) }} />
      )}
      <script type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumbSchema) }} />

      <NaruchnikClient
        nar={nar}
        others={others}
        faqEntries={faqEntries}
        testimonials={testimonials}
        downloadsCount={downloadsCount}
        avgRating={aggregateRatingData.avg}
        reviewsCount={aggregateRatingData.count}
        images={allImages}
        headerCart={headerCart}
        settings={pickFooterSettings(settings)}
        followersLabel={getFollowersLabel(settings as unknown as Record<string, unknown>)}
      />
    </>
  )
}
