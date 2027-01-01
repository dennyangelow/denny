'use client'
// components/marketing/LargePackages.tsx — v2: една карта, избор на обем, туби (платени + подарък), един бутон
import { useState, useRef, useEffect } from 'react'
import type { UpsellOffer, LargeCardSettings } from '@/lib/offers'

export const isLargePackage = (o: UpsellOffer) =>
  o.in_large_card !== false && o.type === 'bundle' && Number(o.bundle_requirements?.[0]?.size_liters) === 20 && (o.bundle_requirements?.[0]?.qty || 0) >= 5

type PriceProduct = { id: string; variants?: { size_liters?: number | string | null; price: number | string }[] }

// най-ниска и най-висока цена на 20л туба сред продуктите в офертата (само най-евтиният ↔ само най-скъпият)
function tubeRange(o: UpsellOffer, products: PriceProduct[]) {
  const ids = o.bundle_requirements?.[0]?.product_ids || []
  const prices = products.filter(p => ids.includes(p.id))
    .map(p => Number(p.variants?.find(v => Number(v.size_liters) === 20)?.price || 0)).filter(Boolean)
  return prices.length ? [Math.min(...prices), Math.max(...prices)] : [0, 0]
}

const eur = (a: number, b: number) => a === b ? `${a.toLocaleString('bg-BG')} €` : `${a.toLocaleString('bg-BG')} – ${b.toLocaleString('bg-BG')} €`

// плавно преброяване от старата към новата стойност
function useCountUp(target: number) {
  const [value, setValue] = useState(target)
  const from = useRef(target)
  useEffect(() => {
    const start = from.current
    if (start === target || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      from.current = target; setValue(target); return
    }
    let raf = 0
    const t0 = performance.now()
    const tick = (t: number) => {
      const k = Math.min(1, Math.max(0, (t - t0) / 550))
      const v = Math.round(start + (target - start) * (1 - Math.pow(1 - k, 3)))
      from.current = v; setValue(v)
      if (k < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target])
  return value
}

const CSS = `
.lp{display:grid;grid-template-columns:1.6fr 1fr;margin-top:18px;border:1px solid #d1fae5;border-radius:20px;overflow:hidden;background:linear-gradient(135deg,#f0fdf4,#fff 60%);box-shadow:0 8px 28px rgba(20,83,45,.07);text-align:left}
.lp-offer{display:flex;container-type:inline-size;flex-direction:column;justify-content:center;padding:30px 36px}
.lp h3 strong{font-size:1.5em;font-weight:700;margin-right:6px}
.lp h3 .lp-line{display:flex;flex-wrap:wrap;align-items:baseline;column-gap:12px}
.lp h3 mark{display:inline-block;margin-top:8px;padding:5px 14px;border-radius:99px;background:#14532d;color:#fff;font-family:var(--font-dm-sans),sans-serif;font-size:14px;font-weight:800;white-space:nowrap}
.lp h3 .lp-line>span{color:#c2410c}
.lp h3 em{font-style:normal;font-size:1.6em;line-height:1}
.lp-rule{margin:-10px 0 18px;font-size:14px;font-weight:700;color:#14532d}
.lp h3,.lp-gift,.lp-sum,.lp-save b{font-feature-settings:"locl" 0}
.lp-for{margin:-12px 0 18px;font-size:15px;color:#4b5563}
.lp h3{margin:0 0 14px;font-family:var(--font-cormorant),Georgia,serif;font-size:clamp(20px,5cqw,30px);line-height:1.15;color:#14532d}
.lp-seg{position:relative;display:flex;width:100%;box-sizing:border-box;margin:0;padding:4px;border:1px solid #d1fae5;border-radius:99px;background:#fff}
.lp-pill{position:absolute;top:4px;bottom:4px;left:4px;border-radius:99px;background:#16a34a;transition:transform .35s cubic-bezier(.3,.8,.3,1)}
.lp-opt{position:relative;flex:1;padding:10px 0;text-align:center;font-size:19px;font-weight:800;color:#14532d;cursor:pointer;border-radius:99px}
.lp-opt input{position:absolute;opacity:0;pointer-events:none}
.lp-opt.on{color:#fff}
.lp-opt:has(:focus-visible){outline:2px solid #ea580c;outline-offset:2px}
.lp-gift{margin:22px 0 4px;font-family:var(--font-cormorant),Georgia,serif;font-size:clamp(34px,8cqw,56px);white-space:nowrap;font-weight:700;line-height:1;color:#c2410c;font-variant-numeric:lining-nums tabular-nums}
.lp-what{margin:0;font-size:16px;color:#374151}
.lp-what b{color:#14532d}
.lp-bar{display:flex;gap:3px;height:12px;max-width:460px;margin:20px 0 0}
.lp-bar span{border-radius:99px;transition:flex-grow .45s ease}
.lp-legend{display:flex;justify-content:space-between;max-width:460px;margin:0;font-size:13px;color:#15803d}
.lp-legend b{color:#c2410c}
.lp-body{display:flex;align-items:center;gap:20px}
.lp-info{flex:1 1 290px;min-width:0}
.lp-img{display:block;flex:0 1 220px;min-width:0;width:220px;max-height:210px;object-fit:contain;margin-top:18px}
.lp-opt{line-height:1.3}
.lp-opt small{display:block;font-size:13px;font-weight:700}
.lp-opt small i{font-style:normal}
@media(max-width:560px){.lp-opt small i{display:none}}
.lp-price p{margin:0;font-size:14px;color:#4b5563}
.lp-price .lp-sum{margin:2px 0;font-family:var(--font-cormorant),Georgia,serif;font-variant-numeric:lining-nums tabular-nums}
.lp-sum b{font-size:clamp(30px,3vw,38px);line-height:1.1;color:#14532d}
.lp-sum s{font-size:22px;color:#9ca3af}
.lp-price strong{color:#15803d}
.lp-perks{margin:12px 0 0;font-size:13.5px;font-weight:700;color:#15803d}
.lp-ask{margin:0;font-size:15px;font-weight:800;color:#111827}
.lp-side{display:flex;flex-direction:column;justify-content:center;margin:16px;padding:24px 26px;background:#fff;border:1px solid #e5e7eb;border-radius:16px}
.lp-save{margin:0;font-size:15px;color:#4b5563}
.lp-save b{display:block;font-family:var(--font-cormorant),Georgia,serif;font-size:44px;line-height:1.1;color:#15803d;font-variant-numeric:lining-nums tabular-nums}
.lp-form{display:grid;gap:10px;margin-top:18px}
.lp-form input{width:100%;box-sizing:border-box;padding:13px 14px;border:1.5px solid #d1d5db;border-radius:12px;font-size:16px;font-family:inherit}
.lp-form input:focus{outline:2px solid #15803d;border-color:transparent}
.lp-btn{padding:15px;border:0;border-radius:12px;background:#ea580c;color:#fff;font-family:inherit;font-size:16px;font-weight:800;cursor:pointer}
.lp-note{margin:0;font-size:12.5px;line-height:1.5;color:#6b7280}
.lp-opt{transition:background-color .2s,color .2s}
.lp-form input{transition:border-color .2s}
.lp-btn{transition:background-color .2s,transform .15s,box-shadow .2s}
.lp-btn:active{transform:scale(.98)}
.lp-btn:focus-visible{outline:2px solid #14532d;outline-offset:3px}
.lp-btn:disabled{opacity:.7;cursor:wait}
@media(hover:hover){
  .lp-opt:not(.on):hover{background:#dcfce7}
  .lp-form input:hover{border-color:#16a34a}
  .lp-btn:enabled:hover{background:#c2410c;transform:translateY(-2px);box-shadow:0 8px 18px rgba(234,88,12,.28)}
  .lp-btn:enabled:active{transform:scale(.98)}
}
@media(max-width:960px){
  .lp{grid-template-columns:1fr}
  .lp-offer{padding:22px 16px 8px;text-align:center}
  .lp h3 .lp-line{justify-content:center}
  .lp-seg,.lp-bar,.lp-legend{margin-left:auto;margin-right:auto}
  .lp-body{flex-direction:column;gap:0}
  .lp-info{flex:none;width:100%}
  .lp-img{flex:none;width:100%;max-width:300px;max-height:170px;margin-top:14px}
  .lp-side{margin:12px;padding:18px 14px;text-align:center}
}
@media(prefers-reduced-motion:reduce){.lp-pill,.lp-bar span,.lp-btn{transition:none}}
`

// откроява „Atlas Terra“ и процента; „туби по 20 л“ слиза като етикет под заглавието
const TAG = /(?:\s+в)?\s*туби по 20\s?л/
const styled = (text: string) => text.split(/(Atlas Terra|\d+\s?%)/).map((t, i) =>
  !t ? null : t === 'Atlas Terra' ? <strong key={i}>{t}</strong> : /%$/.test(t) ? <em key={i}>{t}</em> : t)

export function LargePackages({ offers, products = [], settings = {} }: { offers: UpsellOffer[]; products?: PriceProduct[]; settings?: LargeCardSettings }) {
  const packs = offers.flatMap(o => {
    const paid = (o.bundle_requirements?.[0]?.qty || 0) * 20
    const gift = (o.reward_qty || 1) * 20
    const [low, high] = tubeRange(o, products)
    const money = (tubes: number, price: number) => Math.round(tubes * price / 10) * 10
    return (o.reward_mode === 'proportional' ? [1, 2] : [1]).map(n => ({
      paid: paid * n, gift: gift * n, proportional: o.reward_mode === 'proportional',
      costLo: money(paid * n / 20, low), costHi: money(paid * n / 20, high),
      saveLo: money(gift * n / 20, low), saveHi: money(gift * n / 20, high),
    }))
  }).sort((a, b) => a.paid - b.paid)

  const maxPct = packs.length ? Math.max(...packs.map(p => Math.round(100 * p.gift / p.paid))) : 0
  // по подразбиране: избраният в „Маркетинг“, иначе най-малкият пакет с най-висок процент
  const chosen = packs.findIndex(p => p.paid === settings.default_paid)
  const best = chosen >= 0 ? chosen : Math.max(0, packs.findIndex(p => Math.round(100 * p.gift / p.paid) === maxPct))

  const [picked, setPicked] = useState<number | null>(null)
  const [name, setName]   = useState('')
  const [phone, setPhone] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'done'>('idle')
  const [error, setError] = useState('')

  const index = picked !== null && picked < packs.length ? picked : best
  const pack = packs[index]
  const image = settings.image_url || offers.find(o => o.image_url)?.image_url
  const gift = useCountUp(pack?.gift || 0)
  const costLo = useCountUp(pack?.costLo || 0)
  const costHi = useCountUp(pack?.costHi || 0)

  if (!pack || settings.enabled === false) return null
  const paket = pack.paid
  // в „Маркетинг“ частта след | отива на втори ред, откроена
  const [headline, accent] = (settings.title || `Atlas Terra в туби по 20 л | до ${maxPct}% подарък`).split('|').map(t => t.trim())
  const tag = headline.match(TAG)?.[0].replace(/^\s*в?\s*/, '')
  const total = pack.paid + pack.gift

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

  return (
    <div className="lp">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="lp-offer">
      <h3>
        <span className="lp-line">{styled(headline.replace(TAG, ' ').trim())} {accent && <span>{styled(accent)}</span>}</span>
        {tag && <mark>{tag}</mark>}
      </h3>
      <p className="lp-for">{settings.subtitle || 'Течен биостимулант за фермери и големи площи. Комбинирай тубите Terra, AMINO и NITRO според културите си.'}</p>

      <p className="lp-rule">🎁 {pack.proportional ? 'Подаръкът е в същото съотношение, в което купуваш.' : 'Тубата подарък избираш сам.'}</p>

      <fieldset className="lp-seg" disabled={state === 'sending'} aria-label="Платени литри">
        <span className="lp-pill" aria-hidden="true" style={{ width: `calc((100% - 8px) / ${packs.length})`, transform: `translateX(${index * 100}%)` }} />
        {packs.map((p, i) => (
          <label key={p.paid} className={`lp-opt${i === index ? ' on' : ''}`}>
            <input type="radio" name="lp-pack" checked={i === index} onChange={() => { setPicked(i); setState('idle'); setError('') }} />
            {p.paid} л<small>+{p.gift} л <i>подарък </i>🎁</small>
          </label>
        ))}
      </fieldset>

      <div className="lp-body">
      <div className="lp-info">
      <div aria-live="polite">
        <p className="lp-gift" aria-hidden="true">+{gift} л подарък</p>
        <p className="lp-what">Плащаш {pack.paid} л, получаваш <b>{total} л</b> ({total / 20} туби)</p>
      </div>

      <div className="lp-bar" aria-hidden="true">
        <span style={{ flexGrow: pack.paid, background: '#16a34a' }} />
        <span style={{ flexGrow: pack.gift, background: '#ea580c' }} />
      </div>
      </div>
      {image && <img className="lp-img" src={image} alt="Туби по 20 л Atlas Terra, Atlas Terra AMINO и Atlas Terra NITRO" loading="lazy" />}
      </div>

      </div>

      <div className="lp-side">
      {pack.costLo > 0 && settings.show_price !== false ? (
        <div className="lp-price">
          <p>Цена за {total} л {pack.costLo !== pack.costHi && 'според комбинацията'}</p>
          <p className="lp-sum"><b>{eur(costLo, costHi)}</b></p>
          <p><strong>Подаръкът ти спестява {eur(pack.saveLo, pack.saveHi)}</strong></p>
        </div>
      ) : pack.saveLo > 0 && <p className="lp-save">Подаръкът е на стойност<b>{eur(pack.saveLo, pack.saveHi)}</b></p>}
      <p className="lp-perks">✓ {paket >= 300
        ? settings.perks_big || 'Безплатна лична доставка от нас, не с Еконт · Плащане при доставка'
        : settings.perks || 'Безплатна доставка · Плащане при доставка'}</p>

      {state === 'done' ? (
        <p role="status" style={{ margin: '16px 0 0', fontWeight: 700, color: '#15803d' }}>Получих заявката за {total} л. Ще ти се обадя в рамките на работния ден.</p>
      ) : (
        <form className="lp-form" onSubmit={send}>
          <p className="lp-ask">{settings.form_title || 'Остави телефон и ще ти се обадя'}</p>
          <input required minLength={2} placeholder="Име" aria-label="Име" autoComplete="name" value={name} onChange={e => setName(e.target.value)} />
          <input required type="tel" placeholder="Телефон" aria-label="Телефон" autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} />
          <button type="submit" className="lp-btn" disabled={state === 'sending'}>
            {state === 'sending' ? 'Изпращам…' : settings.cta_label ? `${settings.cta_label} за ${total} л` : `Искам +${pack.gift} л подарък`}
          </button>
          {error && <p role="alert" className="lp-note" style={{ color: '#b91c1c', fontSize: 14 }}>{error}</p>}
          <p className="lp-note">
            Без ангажимент. Уточняваме тубите по телефона. <a href={`/oferta?paket=${paket}`} style={{ color: '#c2410c' }}>Виж подробности за офертата</a>
          </p>
        </form>
      )}
      </div>
    </div>
  )
}
