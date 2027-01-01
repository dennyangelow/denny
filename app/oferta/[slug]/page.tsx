// app/oferta/[slug]/page.tsx — лендинг страница от таблица landing_pages (редактира се в админа)
import { notFound } from 'next/navigation'
import { cookies } from 'next/headers'
import { supabaseAdmin } from '@/lib/supabase'
import { ADMIN_COOKIE, verifySessionToken } from '@/lib/admin-session'
import { LargePackages } from '@/components/marketing/LargePackages'
import { LeadForm, AffLink } from '@/components/landing/Client'
import type { Block, LandingPage } from '@/lib/landing'

export const dynamic = 'force-dynamic'
export const fetchCache = 'force-no-store'   // Next кешира заявките към Supabase — без това се виждат стари данни
export const metadata = { robots: { index: false } }

const CSS = `.l{font-family:var(--font-dm-sans),system-ui,sans-serif;color:#111827;text-align:center;padding-bottom:90px}
.l h1,.l h2,.l h3{font-family:var(--font-cormorant),Georgia,serif;color:#14532d;line-height:1.15;margin:0 0 10px}
.l h1{font-size:clamp(32px,7vw,56px)}.l h2{font-size:clamp(26px,5vw,36px)}.l h3{font-size:21px}
.l section,.l-hero{padding:44px 16px}.l section:nth-of-type(even){background:#f7faf8}.l-in{max-width:960px;margin:0 auto}
.l-hero{background:linear-gradient(160deg,#ecfdf5,#fff7ed)}.l-hero p{font-size:18px;max-width:640px;margin:0 auto 22px}
.l-grid{display:flex;flex-wrap:wrap;gap:16px;justify-content:center;margin-top:20px}
.l-card{flex:1 1 250px;max-width:300px;border:1px solid #e5e7eb;border-radius:18px;padding:20px 16px;background:#fff;box-shadow:0 8px 24px rgba(20,83,45,.07);display:flex;flex-direction:column;gap:8px;align-items:center}
.l-card img{width:100%;height:220px;object-fit:contain}.l-img{max-width:100%;max-height:420px;border-radius:18px;margin:18px auto 0;display:block}
.l-num{width:44px;height:44px;border-radius:50%;background:#14532d;color:#fff;display:grid;place-items:center;font-weight:800;font-size:18px}
.l-btn{display:inline-block;background:#ea580c;color:#fff;border:0;border-radius:12px;padding:15px 28px;font-weight:800;font-size:16px;cursor:pointer;text-decoration:none;box-shadow:0 8px 20px rgba(234,88,12,.25)}
.l-box{background:#fff7ed!important;scroll-margin-top:10px}.l-box input{width:100%;box-sizing:border-box}
.l p{white-space:pre-line;line-height:1.65;color:#374151}.l details{max-width:720px;margin:10px auto 0;text-align:left;background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:14px 16px}.l summary{cursor:pointer;font-weight:700}
.l-sticky{position:fixed;left:12px;right:12px;bottom:12px;z-index:20;text-align:center}@media(min-width:700px){.l-sticky{display:none}}`

const pairs = (body?: string) => (body || '').split('\n').map(l => { const [a, ...r] = l.split('|'); return [a.trim(), r.join('|').trim()] }).filter(p => p[0])

export default async function Landing({ params }: { params: { slug: string } }) {
  const { data } = await supabaseAdmin.from('landing_pages').select('*').eq('slug', params.slug).maybeSingle()
  const page = data as LandingPage | null
  const secret = process.env.ADMIN_SECRET
  const admin = secret ? await verifySessionToken(cookies().get(ADMIN_COOKIE)?.value, secret) : process.env.NODE_ENV !== 'production'
  if (!page || (page.status !== 'published' && !admin)) notFound()

  const want = (t: string) => page.blocks.filter(b => b.type === t).flatMap(b => b.slugs || [])
  const [own, aff, mk, all] = await Promise.all([
    supabaseAdmin.from('products').select('slug, name, image_url, subtitle').in('slug', want('products')).eq('active', true),
    supabaseAdmin.from('affiliate_products').select('slug, name, image_url, subtitle, affiliate_url, partner').in('slug', want('affiliate')).eq('active', true),
    supabaseAdmin.from('marketing_settings').select('config').eq('id', 1).maybeSingle(),
    supabaseAdmin.from('products').select('id, variants:product_variants(size_liters, price)'),
  ])
  const offers = ((mk.data?.config as any)?.offers || []).filter((o: any) => o.active && o.in_large_card !== false && o.type === 'bundle' && Number(o.bundle_requirements?.[0]?.size_liters) === 20 && o.bundle_requirements[0].qty >= 5)

  const hasForm = page.blocks.some(b => b.type === 'form')
  const reviews = page.blocks.some(b => b.type === 'reviews')
    ? (await supabaseAdmin.from('reviews').select('author_name, author_location, rating, text').eq('status', 'approved')
        .order('featured_home', { ascending: false }).order('created_at', { ascending: false }).limit(6)).data || []
    : []

  const card = (p: any, action: React.ReactNode) => (
    <div key={p.slug} className="l-card">
      {p.image_url && <img src={p.image_url} alt={p.name} loading="lazy" />}
      <h3>{p.name}</h3>{p.subtitle && <p>{p.subtitle}</p>}<div style={{ marginTop: 'auto' }}>{action}</div>
    </div>
  )
  const wrap = (i: number, b: Block, children: React.ReactNode) => (
    <section key={i}><div className="l-in">{b.title && <h2>{b.title}</h2>}{children}</div></section>
  )
  const cta = (text?: string) => hasForm && text ? <a className="l-btn" href="#forma">{text}</a> : null
  const render = (b: Block, i: number) => {
    switch (b.type) {
      case 'hero': return <header key={i} className="l-hero"><h1>{b.title}</h1><p>{b.body}</p>{cta(b.button)}{b.image && <img className="l-img" src={b.image} alt="" />}</header>
      case 'text': return wrap(i, b, <>{b.image && <img className="l-img" src={b.image} alt="" />}<p>{b.body}</p></>)
      case 'benefits': return wrap(i, b, <div className="l-grid">{pairs(b.body).map(([a, c], j) => <div key={j} className="l-card"><h3>✅ {a}</h3><p>{c}</p></div>)}</div>)
      case 'steps': return wrap(i, b, <div className="l-grid">{pairs(b.body).map(([a, c], j) => <div key={j} className="l-card"><span className="l-num">{j + 1}</span><h3>{a}</h3><p>{c}</p></div>)}</div>)
      case 'faq': return wrap(i, b, pairs(b.body).map(([q, a], j) => <details key={j}><summary>{q}</summary><p>{a}</p></details>))
      case 'cta': return wrap(i, b, <><p>{b.body}</p>{cta(b.button)}</>)
      case 'reviews': return reviews.length ? wrap(i, b, <div className="l-grid">{reviews.map((r, j) => <div key={j} className="l-card"><span aria-label={`Оценка ${r.rating} от 5`}>{'★'.repeat(r.rating)}</span><p>{r.text}</p><b>{r.author_name}</b><small>{r.author_location}</small></div>)}</div>) : null
      case 'packages': return <section key={i}><div className="l-in"><LargePackages offers={offers} products={(all.data || []) as any} settings={(mk.data?.config as any)?.large_card} /></div></section>
      case 'products': return wrap(i, b, <div className="l-grid">{(own.data || []).filter(p => b.slugs?.includes(p.slug)).map(p => card(p, <a className="l-btn" href={`/products/${p.slug}`}>Виж и поръчай</a>))}</div>)
      case 'affiliate': return wrap(i, b, <div className="l-grid">{(aff.data || []).filter(p => b.slugs?.includes(p.slug)).map(p => card(p, <AffLink href={p.affiliate_url} partner={p.partner} slug={p.slug} />))}</div>)
      case 'form': return <LeadForm key={i} page={page.slug} title={b.title} button={b.button} />
    }
  }
  // празен блок: клиентът не вижда нищо, ти виждаш какво липсва
  const missing = (b: Block) =>
    b.type === 'packages' && !offers.length ? 'Пакети: няма активна оферта за 20 л туби в „Маркетинг“' :
    b.type === 'products' && !(own.data || []).some(p => b.slugs?.includes(p.slug)) ? 'Мои продукти: не си избрал продукт' :
    b.type === 'affiliate' && !(aff.data || []).some(p => b.slugs?.includes(p.slug)) ? 'Афилиейт: не си избрал продукт' :
    b.type === 'reviews' && !reviews.length ? 'Отзиви: няма одобрени отзиви' : ''

  return (
    <main className="l">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      {page.blocks.map((b, i) => {
        const note = missing(b)
        if (!note) return render(b, i)
        return admin ? <div key={i} style={{ margin: 12, padding: 18, border: '2px dashed #f59e0b', borderRadius: 12, color: '#92400e' }}>⚠️ {note}</div> : null
      })}
      {hasForm && <div className="l-sticky"><a className="l-btn" style={{ display: 'block' }} href="#forma">📞 Искам обаждане</a></div>}
    </main>
  )
}
