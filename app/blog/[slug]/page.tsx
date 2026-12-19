// app/blog/[slug]/page.tsx — v8
// ✅ v8 (спрямо v7):
//   1) <title> БЕЗ марка „| Denny Angelow“ (решение на собственика) — и за статии, и за хъбове;
//      fallback-ът на заглавието е чистото post.title (преди добавяше марката).
//   2) Категория и пост се търсят ПАРАЛЕЛНО (преди: категорията първо, после постът — 2 последователни
//      заявки при всяко отваряне на статия). И двете са в React cache().
//   3) Празна категория → noindex (преди: 200 + index с „Скоро тук ще има статии“ — thin content).
//   4) Хъбът получава long_text (pillar текстът с вътрешните линкове, който досега не се показваше).
//   5) Свързани статии: общи тагове + същата категория, допълнени от най-новите — вече не е празно
//      за единствената статия в категория (shema-torene-domati-po-fazi).
//   6) Fallback наръчник: НЕПРОМЕНЕН — само наръчник, вързан за категорията на статията (naruchnici.category).
//      Статия без ръчен блок и без наръчник за категорията си НЯМА наръчник (решение на собственика).
//   7) JSON-LD: headline=title; dateModified=updated_at; wordCount; citation (външните
//      източници от текста); лого 512×512 (android-chrome); без speakable; FAQ @id=#faq; OG само
//      с корицата и без измислени размери.
//   8) Смяна на slug → 301 към новия адрес през таблицата blog_redirects (ако съществува).
// ✅ v7 (спрямо v6):
//   1) React cache() върху getCategoryBySlug/getPost — generateMetadata и страницата споделят
//      ЕДНА заявка към Supabase (преди всяка се изпълняваше по 2 пъти).
//   2) <title>: title.absolute — root layout има template '%s | Denny Angelow', а заглавията тук
//      вече съдържаха "| Denny Angelow" → в раздела на браузъра излизаше двойно.
//   3) JSON-LD се escape-ва ('<' → \u003c) — заглавие/текст с "</script>" не чупи страницата.
//   4) Свързаните статии се теглят с лек select (без цялото съдържание).
//   5) post.content се нормализира до масив (NULL в базата не гърми .filter()).
//   6) Грешка при заявката за пост ≠ 404: реална грешка се логва, липсващ ред → notFound().
// ✅ ПРОМЯНА спрямо v5:
//   1) НОВО resolveHandbookEmbeds() — огледало на resolveProductEmbeds(),
//      тегли редовете от naruchnici таблицата за всеки 'handbook_embed'
//      block, срещнат в post.content (виж lib/blog.ts v5).
//   2) НОВО resolveFallbackHandbook() — ако постът НЯМА нито един ръчно
//      вграден handbook_embed, но категорията му има активен наръчник
//      (naruchnici.category === post.category), BlogPostBody показва
//      автоматична карта в края на статията вместо статията да остане
//      без нито един lead capture CTA. Приоритет: sort_order, после
//      created_at — ако в бъдеще има повече от 1 наръчник за категория.
//   (останалата част от v5 — категорийната pillar логика и т.н. — непроменена)

import { cache } from 'react'
import { Metadata } from 'next'
import { notFound, permanentRedirect } from 'next/navigation'
import { supabaseAdmin } from '@/lib/supabase'
import { jsonLd } from '@/lib/jsonld'
import BlogPostBody from './BlogPostBody'
import BlogCategoryHub from './BlogCategoryHub'
import type { BlogPost, BlogProductEmbedBlock, BlogHandbookEmbedBlock, BlogCategory, BlogListPost } from '@/lib/blog'
import { deriveExcerpt, getAllPostImages, DEFAULT_BLOG_CATEGORIES, postModifiedAt, plainFromRichText, countWords } from '@/lib/blog'
import { richTextToPlain } from '@/lib/blogRichText'
import { extractLinks, isExternalHref } from '@/lib/blogChecks'

// ✅ v7: безопасен JSON-LD — '<' се escape-ва, за да не може низ да затвори <script>.
import type { ResolvedHandbook } from '@/components/blog/BlogHandbookEmbed'

export const revalidate = 300

const BASE_URL    = 'https://dennyangelow.com'
const AUTHOR_NAME = 'Denny Angelow'
const FALLBACK_OG = `${BASE_URL}/og-image.jpg`
// ✅ v8: квадратно лого (Google иска ≥112×112, не 1200×630 банер). Файлът е в /public.
const LOGO_URL    = `${BASE_URL}/android-chrome-512x512.png`
// ✅ v8: профили на автора (E-E-A-T). ПОПЪЛНИ с реалните линкове (TikTok, Facebook, YouTube...),
//    напр. ['https://www.tiktok.com/@...', 'https://www.facebook.com/...'] — празен масив = не се добавя.
const AUTHOR_SAME_AS: string[] = [
  'https://www.facebook.com/profile.php?id=61569233611193',
  'https://www.instagram.com/iammyoungmoney/',
  'https://www.youtube.com/@dennyangelow',
  'https://www.tiktok.com/@dennyangelow',
]   // ✅ взети от футъра на сайта

// ✅ v8.1: картинка за споделяне (Facebook/Messenger/Viber/WhatsApp). Корицата е .webp на r2.dev —
//    някои приложения не показват webp или режат r2.dev домейна. Минаваме я през оптимизатора на
//    СОБСТВЕНИЯ сайт (/_next/image): crawler-ите, които не искат webp, получават JPEG от dennyangelow.com.
//    Ако нещо се обърка, смени на false → връща се директният адрес на корицата.
const OG_VIA_OPTIMIZER = false
function ogImageUrl(src?: string | null): string | null {
  if (!src) return null
  if (src.startsWith('/')) return `${BASE_URL}${src}`
  if (!/^https:\/\//.test(src)) return null
  if (!OG_VIA_OPTIMIZER || src.startsWith(BASE_URL)) return src
  return `${BASE_URL}/_next/image?url=${encodeURIComponent(src)}&w=1200&q=75`
}

function metaDesc(text: string, max = 160): string {
  const t = plainFromRichText(text).replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max - 1)
  const sp = cut.lastIndexOf(' ')
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).trimEnd() + '…'
}

export interface ResolvedEmbedProduct {
  key:         string
  name:        string
  description?: string
  image_url?:  string
  price?:      number
  price_currency?: string
  url:         string
  affiliate:   boolean
  partner?:    string
}

const getCategoryBySlug = cache(async (slug: string): Promise<BlogCategory | null> => {
  try {
    const { data, error } = await supabaseAdmin
      .from('blog_categories')
      .select('*')
      .eq('slug', slug)
      .eq('active', true)
      .maybeSingle()
    if (error) throw error
    return data
  } catch (err) {
    console.error('[blog/[slug]/page] getCategoryBySlug:', err)
    return null
  }
})

const getCategoryPosts = cache(async (categorySlug: string): Promise<BlogListPost[]> => {
  try {
    const { data, error } = await supabaseAdmin
      .from('blog_posts')
      .select('id, slug, title, excerpt, cover_image_url, cover_image_alt, category, published_at, updated_at, reading_time_minutes')
      .eq('active', true)
      .eq('status', 'published')
      .eq('category', categorySlug)
      .order('published_at', { ascending: false })
    if (error) throw error
    return data || []
  } catch (err) {
    console.error('[blog/[slug]/page] getCategoryPosts:', err)
    return []
  }
})

const getPost = cache(async (slug: string): Promise<BlogPost | null> => {
  try {
    const { data, error } = await supabaseAdmin
      .from('blog_posts')
      .select('*')
      .eq('slug', slug)
      .eq('active', true)
      .eq('status', 'published')
      .single()
    if (error) {
      if (error.code !== 'PGRST116') console.error('[blog/[slug]/page] getPost:', error)
      return null
    }
    if (!data) return null
    return { ...data, content: Array.isArray(data.content) ? data.content : [] } as BlogPost
  } catch (err) {
    console.error('[blog/[slug]/page] getPost:', err)
    return null
  }
})

// ✅ v8: тагове + категория, допълнени от най-новите. Лека заявка (без content), до 60 реда.
async function getRelatedPosts(post: BlogPost): Promise<BlogListPost[]> {
  try {
    const { data } = await supabaseAdmin
      .from('blog_posts')
      .select('id, slug, title, excerpt, cover_image_url, cover_image_alt, category, published_at, updated_at, reading_time_minutes, tags')
      .eq('active', true)
      .eq('status', 'published')
      .neq('slug', post.slug)
      .order('published_at', { ascending: false })
      .limit(60)
    const myTags = new Set((post.tags || []).map(t => String(t).toLowerCase()))
    const scored = (data || []).map((p: any, idx: number) => {
      const shared = (Array.isArray(p.tags) ? p.tags : []).filter((t: string) => myTags.has(String(t).toLowerCase())).length
      const score = shared * 3 + (p.category && p.category === post.category ? 2 : 0)
      return { p, score, idx }          // idx пази реда „най-нови първо“ при равен резултат
    })
    scored.sort((a, b) => b.score - a.score || a.idx - b.idx)
    return scored.slice(0, 3).map(({ p }) => {
      const { tags: _t, ...rest } = p
      return rest as BlogListPost
    })
  } catch {
    return []
  }
}

// ✅ v8: 301 при сменен slug (таблица blog_redirects; ако я няма — тихо се прескача).
async function getRedirectTarget(slug: string): Promise<string | null> {
  try {
    const { data, error } = await supabaseAdmin
      .from('blog_redirects').select('new_slug').eq('old_slug', slug).maybeSingle()
    if (error) return null
    return data?.new_slug && data.new_slug !== slug ? String(data.new_slug) : null
  } catch {
    return null
  }
}

async function resolveProductEmbeds(post: BlogPost): Promise<Record<string, ResolvedEmbedProduct>> {
  const embeds = post.content.filter((b): b is BlogProductEmbedBlock => b.type === 'product_embed')
  if (embeds.length === 0) return {}

  const affiliateSlugs = Array.from(new Set(embeds.filter(e => e.product_type === 'affiliate').map(e => e.slug)))
  const ownSlugs        = Array.from(new Set(embeds.filter(e => e.product_type === 'own').map(e => e.slug)))

  const result: Record<string, ResolvedEmbedProduct> = {}

  if (affiliateSlugs.length > 0) {
    const { data } = await supabaseAdmin.from('affiliate_products').select('*').in('slug', affiliateSlugs).eq('active', true)
    ;(data || []).forEach((p: any) => {
      result[`affiliate:${p.slug}`] = {
        key: `affiliate:${p.slug}`, name: p.name, description: p.subtitle || p.description,
        image_url: p.image_url, price: p.price, price_currency: p.price_currency,
        partner: p.partner,
        url: `/produkt/${p.slug}`, affiliate: true,
      }
    })
  }

  if (ownSlugs.length > 0) {
    const { data } = await supabaseAdmin.from('products').select('*').in('slug', ownSlugs).eq('active', true)
    ;(data || []).forEach((p: any) => {
      result[`own:${p.slug}`] = {
        key: `own:${p.slug}`, name: p.name, description: p.subtitle || p.description,
        image_url: p.image_url, price: p.price,
        url: `/products/${p.slug}`, affiliate: false,
      }
    })
  }

  return result
}

// ✅ НОВО — резолва всеки 'handbook_embed' block, срещнат в статията,
//    срещу naruchnici таблицата. Ключът е директно slug-ът (за разлика
//    от resolveProductEmbeds, тук няма affiliate/own разделение).
async function resolveHandbookEmbeds(post: BlogPost): Promise<Record<string, ResolvedHandbook>> {
  const embeds = post.content.filter((b): b is BlogHandbookEmbedBlock => b.type === 'handbook_embed')
  if (embeds.length === 0) return {}

  const slugs = Array.from(new Set(embeds.map(e => e.slug)))
  // ✅ ФИКС: select('*') вместо изрично изброени колони — ако реалната
  //    naruchnici схема няма точно 'subtitle'/'emoji'/'color' под тези
  //    имена, изричният select гърми с Postgres грешка ("column does not
  //    exist"), хваща се тихо по-долу и връща {} → нищо не се рендва, без
  //    видима грешка на страницата (точно симптомът, който докладва).
  //    select('*') е същият pattern, който вече работи доказано в
  //    /api/naruchnici (GET) и в BlogTab picker-а — няма начин да гръмне
  //    заради име на колона. mapRow() по-долу е "отбранителен" точно
  //    защото различни места в кода досега са предполагали различни имена
  //    (виж бележката в mapRow).
  const { data, error } = await supabaseAdmin
    .from('naruchnici')
    .select('*')
    .in('slug', slugs)
    .eq('active', true)

  if (error) {
    console.error('[blog/[slug]/page] resolveHandbookEmbeds:', error)
    return {}
  }

  const result: Record<string, ResolvedHandbook> = {}
  ;(data || []).forEach((h: any) => { result[h.slug] = mapRow(h) })
  return result
}

// ✅ НОВО — "отбранително" мапване на суров naruchnici ред към
//    ResolvedHandbook. Различни места в кодовата база исторически са
//    предполагали различни имена за коричната снимка (sitemap.ts очаква
//    cover_image_url, HandbooksPanel.tsx Handbook интерфейсът очаква
//    image_url) — вместо да гадаем кое е вярно, поддържаме и двете.
function mapRow(h: any): ResolvedHandbook {
  return {
    slug:             h.slug,
    title:            h.title,
    subtitle:         h.subtitle ?? h.description ?? undefined,
    cover_image_url:  h.cover_image_url ?? h.image_url ?? undefined,
    emoji:            h.emoji ?? undefined,
    color:            h.color ?? undefined,
  }
}

// ✅ НОВО — ако постът няма НИТО ЕДИН ръчно вграден handbook_embed,
//    проверяваме дали категорията му има свързан активен наръчник
//    (naruchnici.category === post.category, вече използвано поле — виж
//    app/page.tsx handbooks мапинга). Ако да, BlogPostBody показва
//    компактна fallback карта в края на статията — така никоя статия не
//    остава без нито един lead capture CTA, дори авторът да забрави да
//    вгради ръчно.
async function resolveFallbackHandbook(post: BlogPost): Promise<ResolvedHandbook | null> {
  const hasManualEmbed = post.content.some(b => b.type === 'handbook_embed')
  if (hasManualEmbed) return null

  try {
    // 1) наръчник, свързан с категорията на статията
    if (post.category) {
      const { data, error } = await supabaseAdmin
        .from('naruchnici').select('*')
        .eq('category', post.category).eq('active', true)
        .order('sort_order', { ascending: true }).limit(1).maybeSingle()
      if (error) throw error
      if (data) return mapRow(data)
    }

    // Няма наръчник за тази категория → не показваме нищо (наръчник се слага само там, където е ръчно добавен)
    return null
  } catch (err) {
    console.error('[blog/[slug]/page] resolveFallbackHandbook:', err)
    return null
  }
}

async function getCategories(): Promise<BlogCategory[]> {
  try {
    const { data, error } = await supabaseAdmin
      .from('blog_categories').select('*').eq('active', true).order('sort_order', { ascending: true })
    if (error) throw error
    return data && data.length > 0 ? data : DEFAULT_BLOG_CATEGORIES
  } catch {
    return DEFAULT_BLOG_CATEGORIES
  }
}

export async function generateStaticParams() {
  try {
    const [postsResult, categoriesResult] = await Promise.all([
      supabaseAdmin.from('blog_posts').select('slug').eq('active', true).eq('status', 'published'),
      supabaseAdmin.from('blog_categories').select('slug').eq('active', true),
    ])
    const postParams     = (postsResult.data || []).map(p => ({ slug: p.slug }))
    const categoryParams = (categoriesResult.data || []).map(c => ({ slug: c.slug }))
    return [...postParams, ...categoryParams]
  } catch {
    return []
  }
}

export async function generateMetadata(
  { params }: { params: Promise<{ slug: string }> }
): Promise<Metadata> {
  const { slug } = await params

  // ✅ v8: паралелно (и двете са в cache() → страницата не ги повтаря)
  const [category, post] = await Promise.all([getCategoryBySlug(slug), getPost(slug)])

  if (category) {
    const catPosts    = await getCategoryPosts(category.slug)
    const title       = `${category.label} — Блог`            // ✅ без марка
    const description = metaDesc(category.intro_text || `Статии за ${category.label} от Denny Angelow.`, 160)
    const canonicalUrl = `${BASE_URL}/blog/${category.slug}`
    const indexable = catPosts.length > 0                       // ✅ празна категория → noindex
    // ✅ v8.1: картинка = корицата на най-новата статия в категорията (вместо липсващия /og-image.jpg)
    const hubImg = ogImageUrl(catPosts[0]?.cover_image_url) || FALLBACK_OG
    return {
      title: { absolute: title },
      description,
      alternates: { canonical: canonicalUrl },
      openGraph: {
        title, description, url: canonicalUrl, siteName: 'Denny Angelow', locale: 'bg_BG', type: 'website',
        images: [{ url: hubImg, alt: title }],
      },
      twitter: { card: 'summary_large_image', title, description, images: [hubImg] },
      robots: { index: indexable, follow: true },
    }
  }

  if (!post) return { title: { absolute: 'Статията не е намерена' }, robots: { index: false, follow: false } }

  const title       = (post.seo_title || post.title).trim()      // ✅ без марка
  const description = metaDesc(post.seo_description || deriveExcerpt(post, 160), 165)
  const canonicalUrl = post.canonical_url || `${BASE_URL}/blog/${post.slug}`
  const images       = getAllPostImages(post)
  const ogImage       = ogImageUrl(images[0]?.url) || FALLBACK_OG

  return {
    title: { absolute: title },
    description,
    keywords: [post.title, ...(post.tags || [])].filter(Boolean) as string[],
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title, description, url: canonicalUrl, siteName: 'Denny Angelow', locale: 'bg_BG', type: 'article',
      // ✅ v8: само корицата, без измислени 1200×630 за всяка снимка от галерията
      images: [{ url: ogImage, alt: images[0]?.alt || post.title }],
      publishedTime: post.published_at,
      modifiedTime: postModifiedAt(post),
      authors: [post.author_name || AUTHOR_NAME],
      section: post.category || undefined,
      tags: post.tags || undefined,
    },
    twitter: { card: 'summary_large_image', title, description, images: [ogImage], creator: '@dennyangelow' },
    robots: { index: true, follow: true, googleBot: { index: true, follow: true, 'max-snippet': -1, 'max-image-preview': 'large', 'max-video-preview': -1 } },
  }
}

export default async function BlogSlugPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params

  const [category, post] = await Promise.all([getCategoryBySlug(slug), getPost(slug)])

  if (category) {
    const posts = await getCategoryPosts(category.slug)
    const canonicalUrl = `${BASE_URL}/blog/${category.slug}`

    const collectionSchema = {
      '@context': 'https://schema.org',
      '@type':    'CollectionPage',
      name:        `${category.label} — Блог`,
      description: plainFromRichText(category.intro_text || `Статии за ${category.label}`),
      url:          canonicalUrl,
      inLanguage:  'bg-BG',
      hasPart: posts.map(p => ({
        '@type':      'BlogPosting',
        headline:      p.title,
        url:           `${BASE_URL}/blog/${p.slug}`,
      })),
    }

    const breadcrumbSchema = {
      '@context': 'https://schema.org',
      '@type':    'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Начало', item: BASE_URL },
        { '@type': 'ListItem', position: 2, name: 'Блог',    item: `${BASE_URL}/blog` },
        { '@type': 'ListItem', position: 3, name: category.label, item: canonicalUrl },
      ],
    }

    return (
      <>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(collectionSchema) }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumbSchema) }} />
        <BlogCategoryHub category={category} posts={posts} />
      </>
    )
  }

  if (!post) {
    // ✅ v8: стар адрес след смяна на slug → 301 към новия
    const target = await getRedirectTarget(slug)
    if (target) permanentRedirect(`/blog/${target}`)
    notFound()
  }

  const [related, resolvedProducts, resolvedHandbooks, fallbackHandbook, categories] = await Promise.all([
    getRelatedPosts(post),
    resolveProductEmbeds(post),
    resolveHandbookEmbeds(post),
    resolveFallbackHandbook(post),
    getCategories(),
  ])

  const canonicalUrl = post.canonical_url || `${BASE_URL}/blog/${post.slug}`
  const images        = getAllPostImages(post)
  const ogImage        = images[0]?.url || FALLBACK_OG
  const modifiedAt     = postModifiedAt(post)

  // ✅ v8: брой думи + външните източници от текста (Google вижда, че статията се позовава на справки)
  const wordCount = countWords(post.content)
  const citations = Array.from(new Set(extractLinks(post.content).filter(isExternalHref))).slice(0, 12)

  const authorNode: Record<string, unknown> = {
    '@type': 'Person', name: post.author_name || AUTHOR_NAME, url: BASE_URL, jobTitle: 'Агро Консултант',
  }
  if (AUTHOR_SAME_AS.length > 0) authorNode.sameAs = AUTHOR_SAME_AS

  const articleSchema = {
    '@context':   'https://schema.org',
    '@type':      'BlogPosting',
    headline:      post.title.slice(0, 110),
    description:   metaDesc(post.seo_description || deriveExcerpt(post, 160), 165),
    image:         images.length > 0 ? images.map(img => img.url) : ogImage,
    url:           canonicalUrl,
    datePublished: post.published_at || post.created_at,
    dateModified:  modifiedAt,
    wordCount,
    author: authorNode,
    publisher: {
      '@type': 'Organization', name: AUTHOR_NAME, url: BASE_URL,
      logo: { '@type': 'ImageObject', url: LOGO_URL, width: 512, height: 512 },
    },
    mainEntityOfPage: { '@type': 'WebPage', '@id': canonicalUrl },
    articleSection: post.category,
    keywords: (post.tags || []).join(', '),
    inLanguage: 'bg-BG',
    ...(citations.length > 0 ? { citation: citations.map(url => ({ '@type': 'CreativeWork', url })) } : {}),
  }

  const faqBlocks = post.content.filter(b => b.type === 'faq') as { type: 'faq'; items: { q: string; a: string }[] }[]
  const allFaqItems = faqBlocks.flatMap(b => b.items).filter(i => i.q?.trim() && i.a?.trim())
  const faqSchema = allFaqItems.length > 0 ? {
    '@context': 'https://schema.org', '@type': 'FAQPage', '@id': `${canonicalUrl}#faq`, url: canonicalUrl,
    mainEntity: allFaqItems.map(i => ({ '@type': 'Question', name: richTextToPlain(i.q.trim()), acceptedAnswer: { '@type': 'Answer', text: richTextToPlain(i.a.trim()) } })),
  } : null

  const breadcrumbSchema = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Начало', item: BASE_URL },
      { '@type': 'ListItem', position: 2, name: 'Блог',    item: `${BASE_URL}/blog` },
      { '@type': 'ListItem', position: 3, name: post.title, item: canonicalUrl },
    ],
  }

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(articleSchema) }} />
      {faqSchema && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(faqSchema) }} />}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumbSchema) }} />

      <BlogPostBody
        post={post}
        related={related}
        resolvedProducts={resolvedProducts}
        resolvedHandbooks={resolvedHandbooks}
        fallbackHandbook={fallbackHandbook}
        canonicalUrl={canonicalUrl}
        categories={categories}
      />
    </>
  )
}
