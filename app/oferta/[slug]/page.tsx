// app/oferta/[slug]/page.tsx — лендинг страница от таблица landing_pages (редактира се в админа)
import { notFound } from 'next/navigation'
import { cookies } from 'next/headers'
import { supabaseAdmin } from '@/lib/supabase'
import { ADMIN_COOKIE, verifySessionToken } from '@/lib/admin-session'
import { LargePackages } from '@/components/marketing/LargePackages'
import { LeadForm, AffLink } from '@/components/landing/Client'
import type { Block, LandingPage } from '@/lib/landing'

export const dynamic = 'force-dynamic'
export const metadata = { robots: { index: false } }

const CSS = `.l{max-width:920px;margin:0 auto;padding:20px 14px 60px;text-align:center;color:#111827}
.l h1{font-size:clamp(28px,6vw,46px);line-height:1.15;margin:28px 0 10px;color:#16382a}.l section{margin-top:28px}
.l-grid{display:flex;flex-wrap:wrap;gap:14px;justify-content:center}.l-card{flex:1 1 240px;max-width:290px;border:1px solid #e5e7eb;border-radius:14px;padding:14px;background:#fff}
.l-card img,.l-img{max-width:100%;height:auto;max-height:320px;object-fit:contain;border-radius:12px}
.l-btn{display:inline-block;background:#ea580c;color:#fff;border:0;border-radius:10px;padding:13px 20px;font-weight:800;font-size:15px;cursor:pointer;text-decoration:none}
.l-box{background:#fff7ed;border:1px solid #fed7aa;border-radius:16px;padding:22px 14px}.l p{white-space:pre-line;line-height:1.6}.l details{text-align:left;border-bottom:1px solid #e5e7eb;padding:12px 0}`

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
  const offers = ((mk.data?.config as any)?.offers || []).filter((o: any) => o.active && o.type === 'bundle' && Number(o.bundle_requirements?.[0]?.size_liters) === 20 && o.bundle_requirements[0].qty >= 5)

  const card = (p: any, action: React.ReactNode) => (
    <div key={p.slug} className="l-card">
      {p.image_url && <img src={p.image_url} alt={p.name} loading="lazy" />}
      <h3>{p.name}</h3>{p.subtitle && <p>{p.subtitle}</p>}{action}
    </div>
  )
  const render = (b: Block, i: number) => {
    switch (b.type) {
      case 'hero': return <header key={i}><h1>{b.title}</h1><p>{b.body}</p>{b.image && <img className="l-img" src={b.image} alt="" />}</header>
      case 'text': return <section key={i}><h2>{b.title}</h2>{b.image && <img className="l-img" src={b.image} alt="" />}<p>{b.body}</p></section>
      case 'packages': return <LargePackages key={i} offers={offers} products={(all.data || []) as any} />
      case 'products': return <section key={i} className="l-grid">{(own.data || []).filter(p => b.slugs?.includes(p.slug)).map(p => card(p, <a className="l-btn" href={`/products/${p.slug}`}>Виж и поръчай</a>))}</section>
      case 'affiliate': return <section key={i} className="l-grid">{(aff.data || []).filter(p => b.slugs?.includes(p.slug)).map(p => card(p, <AffLink href={p.affiliate_url} partner={p.partner} slug={p.slug} />))}</section>
      case 'faq': return <section key={i}><h2>{b.title}</h2>{(b.body || '').split('\n').filter(l => l.includes('|')).map((l, j) => { const [q, ...a] = l.split('|'); return <details key={j}><summary><b>{q}</b></summary><p>{a.join('|')}</p></details> })}</section>
      case 'form': return <LeadForm key={i} page={page.slug} title={b.title} button={b.button} />
    }
  }
  return <main className="l"><style dangerouslySetInnerHTML={{ __html: CSS }} />{page.blocks.map(render)}</main>
}
