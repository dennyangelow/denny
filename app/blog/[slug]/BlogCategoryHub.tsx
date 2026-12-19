// app/blog/[slug]/BlogCategoryHub.tsx — v3
// ✅ v3: показва category.long_text (pillar текст с вътрешни линкове — досега се пазеше в базата,
//    но никъде не се рендваше). Абзаци = празен ред; поддържа [текст](/линк) и **удебелен**.
// ✅ v2: next/link (prefetch=false), дата през formatBlogDate (Europe/Sofia, без hydration mismatch).
// ✅ НОВ файл. Pillar/hub страница за категория (/blog/domati,
//    /blog/krastavici и т.н.) — рендва се от app/blog/[slug]/page.tsx
//    когато slug-ът съвпада с категориен slug, вместо с post slug.
//    Reuse-ва .blog-card/.blog-grid стиловете от blog.css (същите като
//    BlogListClient.tsx), за да изглежда визуално еднакво с /blog листата.

import Link from 'next/link'
import { SafeImg } from '@/components/client/SafeImg'
import type { BlogListPost, BlogCategory } from '@/lib/blog'
import { deriveExcerpt, formatBlogDate } from '@/lib/blog'
import { renderRichText } from '@/lib/blogRichText'

interface Props {
  category: BlogCategory
  posts:    BlogListPost[]
}

export default function BlogCategoryHub({ category, posts }: Props) {
  const longParagraphs = String(category.long_text || '')
    .replace(/\r\n/g, '\n').split(/\n{2,}/).map(t => t.trim()).filter(Boolean)
  return (
    <>
      <div className="blog-hero">
        <div className="blog-hero-inner">
          <nav className="blog-breadcrumb" aria-label="Breadcrumb">
            <Link href="/" prefetch={false}>Начало</Link><span>/</span><Link href="/blog" prefetch={false}>Блог</Link><span>/</span><span>{category.label}</span>
          </nav>
          <h1 className="blog-hero-title">{category.emoji} {category.label}</h1>
          {category.intro_text && (
            <p className="blog-hero-sub">{category.intro_text}</p>
          )}
        </div>
      </div>

      <div className="blog-list-wrap">
        {longParagraphs.length > 0 && (
          <section className="blog-cat-intro" style={{ maxWidth: 760, margin: '0 auto 36px' }}>
            {longParagraphs.map((para, i) => (
              <p key={i} style={{ fontSize: 16.5, lineHeight: 1.75, margin: '0 0 14px' }}>{renderRichText(para)}</p>
            ))}
          </section>
        )}
        {posts.length === 0 ? (
          <div className="blog-empty">
            <div style={{ fontSize: 40, marginBottom: 10 }}>🌱</div>
            Скоро тук ще има статии за „{category.label}". Провери отново скоро.
          </div>
        ) : (
          <div className="blog-grid">
            {posts.map((post, i) => (
              <Link key={post.id} href={`/blog/${post.slug}`} prefetch={false} className="blog-card">
                <div className="blog-card-img-wrap">
                  {post.cover_image_url && (
                    <SafeImg
                      src={post.cover_image_url}
                      alt={post.cover_image_alt || post.title}
                      priority={i === 0}
                      width={640}
                      height={360}
                      quality={70}
                      sizes="(max-width: 600px) 100vw, (max-width: 900px) 50vw, 33vw"
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  )}
                </div>
                <div className="blog-card-body">
                  <h2 className="blog-card-title">{post.title}</h2>
                  <p className="blog-card-excerpt">{deriveExcerpt(post)}</p>
                  <div className="blog-card-meta">
                    {post.published_at && (
                      <span>{formatBlogDate(post.published_at)}</span>
                    )}
                    {post.reading_time_minutes && <span>· {post.reading_time_minutes} мин четене</span>}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}

        <p style={{ marginTop: 32, textAlign: 'center' }}>
          <Link href="/blog" prefetch={false}>← Всички статии в блога</Link>
        </p>
      </div>
    </>
  )
}
