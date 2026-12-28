'use client'
// components/marketing/LargePackages.tsx — големите пакети (20л туби): оставяне на телефон вместо степъри
import { useState, useRef, useEffect } from 'react'
import type { UpsellOffer } from '@/lib/offers'

export const isLargePackage = (o: UpsellOffer) =>
  o.type === 'bundle' && Number(o.bundle_requirements?.[0]?.size_liters) === 20 && (o.bundle_requirements?.[0]?.qty || 0) >= 5

type PriceProduct = { id: string; variants?: { size_liters?: number | string | null; price: number | string }[] }

// средна цена на 20л туба за продуктите в офертата (за „спестяваш около“)
function tubePrice(o: UpsellOffer, products: PriceProduct[]) {
  const ids = o.bundle_requirements?.[0]?.product_ids || []
  const prices = products.filter(p => ids.includes(p.id))
    .map(p => Number(p.variants?.find(v => Number(v.size_liters) === 20)?.price || 0)).filter(Boolean)
  return prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : 0
}

const CSS = `
.lp{background:linear-gradient(180deg,#fff7ed,#fff 55%);border:1px solid #fed7aa;border-radius:16px;padding:26px 16px;margin-top:14px;text-align:center}
.lp h3{margin:0 0 6px;font-size:22px;color:#111827}
.lp-sub{margin:0 auto 16px;max-width:560px;font-size:14.5px;color:#4b5563}
.lp-grid{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}
.lp-card{position:relative;flex:1 1 200px;max-width:260px;display:flex;flex-direction:column;gap:8px;cursor:pointer;font-family:inherit;border-radius:14px;padding:18px 14px 14px;background:#fff;border:2px solid #fed7aa}
.lp-card.hot,.lp-card.on{border-color:#ea580c;background:#fff7ed}
.lp-card.hot{box-shadow:0 8px 22px rgba(234,88,12,.18)}
.lp-badge{position:absolute;top:-11px;left:50%;transform:translateX(-50%);background:#c2410c;color:#fff;font-size:11px;font-weight:800;border-radius:99px;padding:3px 10px;white-space:nowrap}
.lp-pct{font-size:34px;line-height:1;color:#c2410c}
.lp-what{font-size:14px;color:#374151}
.lp-what b{display:block;font-size:22px;color:#111827}
.lp-save{font-size:13px;font-weight:700;color:#15803d}
.lp-btn{background:#ea580c;color:#fff;border-radius:9px;padding:11px 0;font-weight:800;font-size:14px}
.lp-card.on .lp-btn{background:#16a34a}
@media(max-width:640px){
  .lp{padding:22px 10px}
  .lp h3{font-size:19px}
  .lp-grid{flex-direction:column;align-items:stretch;gap:14px}
  .lp-card{flex:none;max-width:none;display:grid;grid-template-columns:88px 1fr;align-items:center;column-gap:10px;text-align:left;padding:14px 12px}
  .lp-pct{grid-row:span 2;font-size:28px;text-align:center}
  .lp-btn{grid-column:1/-1;text-align:center}
}
`

export function LargePackages({ offers, products = [] }: { offers: UpsellOffer[]; products?: PriceProduct[] }) {
  const packs = offers.flatMap(o => {
    const paid = (o.bundle_requirements?.[0]?.qty || 0) * 20
    const gift = (o.reward_qty || 1) * 20
    const price = tubePrice(o, products)
    return (o.reward_mode === 'proportional' ? [1, 2] : [1]).map(n => ({ paid: paid * n, gift: gift * n, save: Math.floor((gift * n / 20) * price / 10) * 10 }))
  }).sort((a, b) => a.paid - b.paid)
  const [paket, setPaket] = useState(0)
  const [name, setName]   = useState('')
  const [phone, setPhone] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'done'>('idle')
  const [error, setError] = useState('')

  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => { if (paket) formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }) }, [paket])

  if (!packs.length) return null
  const maxPct = Math.max(...packs.map(p => Math.round(100 * p.gift / p.paid)))

  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    setState('sending'); setError('')
    const q = new URLSearchParams(window.location.search)
    let internal = false
    try { internal = localStorage.getItem('da_internal') === '1' } catch {}
    const post = async (body: Record<string, unknown>) => {
      const r = await fetch('/api/offers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Грешка')
      return d
    }
    try {
      const d = await post({
        step: 1, name, phone, internal, source: `home-${paket}`, landing: window.location.pathname,
        attr: { utm_source: q.get('utm_source'), utm_medium: q.get('utm_medium'), utm_campaign: q.get('utm_campaign'), fbclid: q.get('fbclid'), referrer: document.referrer },
      })
      await post({ step: 2, id: d.id, token: d.token, volume: `${paket} л` }).catch(() => {})
      setState('done')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Грешка')
      setState('idle')
    }
  }

  const field: React.CSSProperties = { flex: '1 1 180px', padding: '12px 14px', borderRadius: 10, border: '1.5px solid #e5e7eb', fontSize: 16, fontFamily: 'inherit' }

  return (
    <div className="lp">
      <style>{CSS}</style>
      <h3>🎁 Вземи до {maxPct}% повече Atlas Terra безплатно</h3>
      <p className="lp-sub">Избери пакет и остави телефон. Ще ти се обадя и заедно ще уточним кои туби са най-подходящи за твоите култури.</p>
      <div className="lp-grid">
        {packs.map(p => {
          const on = paket === p.paid
          const hot = p.paid === 300
          return (
            <button key={p.paid} type="button" aria-pressed={on} className={`lp-card${hot ? ' hot' : ''}${on ? ' on' : ''}`}
              onClick={() => { setPaket(p.paid); setState('idle'); setError('') }}>
              {hot && <span className="lp-badge">ОТТУК ВЕЧЕ Е 40%</span>}
              <b className="lp-pct">+{Math.round(100 * p.gift / p.paid)}%</b>
              <span className="lp-what">плащаш {p.paid} л<b>получаваш {p.paid + p.gift} л</b></span>
              {p.save > 0 && <span className="lp-save">Спестяваш около {p.save.toLocaleString('bg-BG')} €</span>}
              <span className="lp-btn">{on ? '✓ Избран – попълни долу' : 'Искам този пакет'}</span>
            </button>
          )
        })}
      </div>

      {!paket ? null : state === 'done' ? (
        <p role="status" style={{ margin: '16px 0 0', fontWeight: 700, color: '#15803d' }}>✅ Получих заявката. Ще ти се обадя в рамките на работния ден.</p>
      ) : (
        <form ref={formRef} onSubmit={send} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, maxWidth: 640, margin: '16px auto 0' }}>
          <input style={field} required minLength={2} placeholder="Име" aria-label="Име" autoComplete="name" value={name} onChange={e => setName(e.target.value)} />
          <input style={field} required type="tel" placeholder="Телефон" aria-label="Телефон" autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} />
          <button type="submit" disabled={state === 'sending'} style={{ flex: '1 1 200px', padding: '12px 16px', borderRadius: 10, border: 'none', background: '#ea580c', color: '#fff', fontWeight: 800, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit' }}>
            {state === 'sending' ? 'Изпращам…' : '📞 Обади ми се'}
          </button>
          {error && <p role="alert" style={{ flexBasis: '100%', margin: 0, color: '#b91c1c', fontSize: 14 }}>{error}</p>}
          <p style={{ flexBasis: '100%', margin: 0, fontSize: 12, color: '#9ca3af' }}>
            Телефонът се ползва за обаждане по заявката. <a href={`/oferta?paket=${paket}`} style={{ color: '#c2410c' }}>Виж цените и подробностите</a>
          </p>
        </form>
      )}
    </div>
  )
}
