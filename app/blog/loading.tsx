// app/blog/loading.tsx — скелет за /blog (списъка) и /blog/<категория>.
// ✅ Само за списъка! Страницата на отделна статия има СОБСТВЕН app/blog/[slug]/loading.tsx
//    (Next.js взима най-близкия loading.tsx — по-специфичният печели за /blog/<slug>).
// Ползва същите класове като BlogListClient (.blog-hero, .blog-grid, .blog-card, .blog-skel-*),
// затова няма скок в оформлението, когато реалното съдържание дойде.

export default function BlogListLoading() {
  return (
    <div aria-busy="true" aria-label="Зареждане на статиите">
      <div className="blog-hero">
        <div className="blog-hero-inner">
          <div className="blog-skel-line" style={{ width: 140, height: 12, marginBottom: 14 }} />
          <div className="blog-skel-line" style={{ width: '70%', maxWidth: 460, height: 34, marginBottom: 12 }} />
          <div className="blog-skel-line" style={{ width: '90%', maxWidth: 560, height: 14 }} />
        </div>
      </div>
      <div className="blog-list-wrap">
        <div className="blog-grid">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="blog-card blog-skeleton" role="presentation" aria-hidden="true">
              <div className="blog-skel-img" />
              <div className="blog-card-body" style={{ gap: 8 }}>
                <div className="blog-skel-line" style={{ width: '40%', height: 10 }} />
                <div className="blog-skel-line" style={{ width: '85%', height: 18 }} />
                <div className="blog-skel-line" style={{ width: '95%', height: 12 }} />
                <div className="blog-skel-line" style={{ width: '60%', height: 12 }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
