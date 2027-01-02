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
.lp{display:grid;grid-template-columns:1.6fr 1fr;gap:16px;margin-top:18px;padding:18px;border:1px solid #d1fae5;border-radius:20px;background:linear-gradient(135deg,#f0fdf4,#fff 60%);box-shadow:0 8px 28px rgba(20,83,45,.07);text-align:left}
.lp-offer{display:flex;flex-direction:column;container-type:inline-size;padding:8px 4px 0}
.lp h3{margin:0 0 8px;font-family:var(--font-cormorant),Georgia,serif;font-size:clamp(22px,5cqw,32px);line-height:1.15;color:#14532d}
.lp h3 .lp-line{display:flex;flex-wrap:wrap;align-items:baseline;column-gap:12px}
.lp h3 strong{font-size:1.5em}
.lp h3 .lp-line>span{color:#c2410c}
.lp h3 em{font-style:normal;font-size:1.5em}
.lp h3,.lp-gift,.lp-sum,.lp-save b{font-feature-settings:"locl" 0}
.lp-for{margin:0 0 10px;font-size:15px;line-height:1.5;color:#4b5563}
.lp-tag{margin:0;padding:4px 12px;border-radius:6px;background:#14532d;color:#fff;font-size:13px;font-weight:800}
.lp-panel{flex:1;display:flex;flex-direction:column;margin-top:16px;overflow:hidden;background:#fff;border:1px solid #e5e7eb;border-radius:16px}
.lp-seg{position:relative;display:flex;margin:0;padding:0;border:0;border-bottom:1px solid #e5e7eb;background:#f3f4f6;min-width:0}
.lp-pill{position:absolute;top:0;bottom:0;left:0;box-sizing:border-box;background:#fff;border-top:3px solid #16a34a;transition:transform .3s ease}
.lp-opt{position:relative;flex:1;padding:10px 0 8px;text-align:center;font-size:18px;font-weight:800;line-height:1.3;color:#6b7280;cursor:pointer;transition:color .2s,background-color .2s}
.lp-opt input{position:absolute;opacity:0;pointer-events:none}
.lp-opt small{display:block;font-size:13px;font-weight:700}
.lp-opt.on{color:#14532d}
.lp-opt.on small{color:#c2410c}
.lp-opt:has(:focus-visible){outline:2px solid #ea580c;outline-offset:-3px}
.lp-body{flex:1;display:flex;align-items:center;gap:14px;padding:14px 20px 16px}
.lp-info{flex:1 1 290px;min-width:0}
.lp-gift{margin:0 0 6px;font-family:var(--font-cormorant),Georgia,serif;font-size:clamp(34px,7cqw,50px);font-weight:700;line-height:1;white-space:nowrap;color:#c2410c;font-variant-numeric:lining-nums tabular-nums}
.lp-what{margin:0;font-size:15px;color:#374151}
.lp-what b{color:#14532d}
.lp-bar{display:flex;gap:3px;margin-top:12px;border-radius:8px;overflow:hidden}
.lp-bar span{flex-basis:0;display:flex;align-items:center;justify-content:center;height:30px;padding:0 10px;white-space:nowrap;font-size:13px;font-weight:800;color:#fff;transition:flex-grow .45s ease}
.lp-rule{margin:8px 0 0;font-size:13px;font-weight:700;color:#14532d}
.lp-img{display:block;flex:0 1 200px;width:200px;min-width:0;max-height:190px;object-fit:contain}
.lp-side{display:flex;flex-direction:column;justify-content:center;padding:20px 24px;background:#fff;border:1px solid #e5e7eb;border-radius:16px}
.lp-price p{margin:0;font-size:14px;color:#4b5563}
.lp-price .lp-sum{margin:2px 0;font-family:var(--font-cormorant),Georgia,serif;font-variant-numeric:lining-nums tabular-nums}
.lp-sum b{font-size:clamp(30px,3vw,40px);line-height:1.1;color:#111827}
.lp-price strong{display:inline-block;padding:6px 10px;border-radius:8px;background:#fff7ed;border:1px solid #fed7aa;color:#c2410c;font-size:13.5px}
.lp-save{margin:0;font-size:15px;color:#4b5563}
.lp-save b{display:block;font-family:var(--font-cormorant),Georgia,serif;font-size:36px;color:#15803d}
.lp-perks{list-style:none;margin:12px 0 0;padding:10px 0;border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb;font-size:13.5px;line-height:1.7;color:#374151}
.lp-perks li::before{content:'✓';margin-right:8px;font-weight:800;color:#16a34a}
.lp-form{display:grid;gap:8px;margin-top:12px}
.lp-ask{margin:0;font-size:15px;font-weight:800;color:#111827}
.lp-form input{width:100%;box-sizing:border-box;padding:12px 14px;border:1.5px solid #d1d5db;border-radius:10px;font-size:16px;font-family:inherit;transition:border-color .2s}
.lp-form input:focus{outline:2px solid #15803d;border-color:transparent}
.lp-btn{padding:14px;border:0;border-radius:10px;background:#ea580c;color:#fff;font-family:inherit;font-size:16px;font-weight:800;cursor:pointer;transition:background-color .2s,transform .15s}
.lp-btn:active{transform:scale(.98)}
.lp-btn:focus-visible{outline:2px solid #14532d;outline-offset:3px}
.lp-btn:disabled{opacity:.7;cursor:wait}
.lp-note{margin:0;font-size:12.5px;line-height:1.5;color:#6b7280}
.lp-badges{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px}
.lp-badges span{font-size:13px;font-weight:700;color:#15803d}
.lp-max{padding:12px 20px;border-top:1px solid #e5e7eb;background:#f0fdf4;font-size:13.5px;line-height:1.5;color:#14532d}
.lp-max summary{cursor:pointer;font-weight:800}
.lp-max summary u{font-weight:700;color:#c2410c;white-space:nowrap}
.lp-max ul{columns:2;column-gap:24px;margin:10px 0 0;padding-left:18px;color:#374151}
@media(hover:hover){
  .lp-opt:not(.on):hover{background:#e5e7eb;color:#14532d}
  .lp-form input:hover{border-color:#16a34a}
  .lp-btn:enabled:hover{background:#c2410c}
}
@media(max-width:960px){
  .lp{grid-template-columns:1fr;padding:12px;gap:12px}
  .lp-offer{text-align:center}
  .lp h3 .lp-line{justify-content:center}
  .lp-tag{align-self:center}
  .lp-body{flex-direction:column;gap:10px;padding:14px 10px}
  .lp-info{flex:none;width:100%}
  .lp-img{flex:none;width:100%;max-width:280px;max-height:160px}
  .lp-side{padding:16px 14px;text-align:center}
  .lp-badges{justify-content:center}
  .lp-max{text-align:left;padding:12px}
  .lp-max ul{columns:1}
}
@media(prefers-reduced-motion:reduce){.lp-pill,.lp-bar span,.lp-btn{transition:none}}
`

// откроява „Atlas Terra“ и процента; „туби по 20 л“ слиза като етикет под заглавието
const TAG = /(?:\s+в)?\s*туби по 20\s?л/
const styled = (text: string) => text.split(/(Atlas Terra|\d+\s?%)/).map((t, i) =>
  !t ? null : t === 'Atlas Terra' ? <strong key={i}>{t}</strong> : /%$/.test(t) ? <em key={i}>{t}</em> : t)

// агрономически пакет според ПЛАТЕНИТЕ литри
const SERVICES = [
  { over: (l: number) => l > 300, name: 'Atlas Terra MAX', short: 'анализи и мониторинг през целия сезон', next: '',
    items: ['Почвен и воден анализ', 'Листна диагностика в ключови фази', 'Интерпретация на резултатите', 'Адаптиране на технологията и продуктите', 'Агрономическа консултация', 'Мониторинг през сезона', 'Анализ на качеството на добива', 'Финален отчет и оценка на ефективността'] },
  { over: (l: number) => l >= 160, name: 'Atlas Terra Grow', short: 'анализ на почва и вода и консултация', next: 'Над 300 л: пакет „Atlas Terra MAX“ с мониторинг през целия сезон.',
    items: ['Лабораторен анализ на почвата', 'Анализ на напоителната вода', 'Интерпретация на резултатите', 'Оптимизиране на хранителната схема', 'Персонална стратегия за приложение', 'Адаптиране на продуктите', 'Консултация със специалист'] },
  { over: (l: number) => l >= 60, name: 'Atlas Terra Start', short: 'анализ на почвата с препоръка', next: 'От 160 л: пакет „Atlas Terra Grow“ с воден анализ и консултация.',
    items: ['Лабораторно изследване на почвата', 'Анализ на хранителния статус', 'Професионална интерпретация', 'Препоръка за приложение на продукта'] },
]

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
  const service = SERVICES.find(t => t.over(paket))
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
      </h3>
      <p className="lp-for">{settings.subtitle || 'Течен биостимулант за фермери и големи площи. Комбинирай тубите Terra, AMINO и NITRO според културите си.'}</p>
      <div className="lp-badges">
        {tag && <mark className="lp-tag">{tag}</mark>}
        <span>✓ Регистриран в БАБХ за екологично земеделие</span>
      </div>

      <div className="lp-panel">
      <fieldset className="lp-seg" disabled={state === 'sending'} aria-label="Платени литри">
        <span className="lp-pill" aria-hidden="true" style={{ width: `${100 / packs.length}%`, transform: `translateX(${index * 100}%)` }} />
        {packs.map((p, i) => (
          <label key={p.paid} className={`lp-opt${i === index ? ' on' : ''}`}>
            <input type="radio" name="lp-pack" checked={i === index} onChange={() => { setPicked(i); setState('idle'); setError('') }} />
            {p.paid} л<small>+{p.gift} л 🎁</small>
          </label>
        ))}
      </fieldset>

      <div className="lp-body">
      <div className="lp-info">
      <div aria-live="polite">
        <p className="lp-gift" aria-hidden="true">+{gift} л подарък</p>
        <p className="lp-what">Плащаш {pack.paid} л, получаваш <b>{total} л</b> ({total / 20} туби)</p>
      </div>

      <div className="lp-bar">
        <span style={{ flexGrow: pack.paid, background: '#16a34a' }}>{pack.paid / 20} туби платени</span>
        <span style={{ flexGrow: pack.gift, background: '#ea580c' }}>+{pack.gift / 20} {pack.gift === 20 ? 'туба' : 'туби'} 🎁</span>
      </div>
      <p className="lp-rule">🎁 {pack.proportional ? 'Подаръкът е в същото съотношение, в което купуваш.' : 'Тубата подарък избираш сам.'}</p>
      </div>
      {image && <img className="lp-img" src={image} alt="Туби по 20 л Atlas Terra, Atlas Terra AMINO и Atlas Terra NITRO" loading="lazy" />}
      </div>
      {service && (
        <details className="lp-max" key={service.name}>
          <summary>🔬 Включен пакет „{service.name}“: {service.short}. <u>Виж какво включва</u></summary>
          <ul>{service.items.map(t => <li key={t}>{t}</li>)}</ul>
          {service.next && <p style={{ margin: '8px 0 0' }}>{service.next}</p>}
        </details>
      )}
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
      <ul className="lp-perks">
        {((paket >= 300
          ? settings.perks_big || 'Безплатна лична доставка от нас, не с Еконт · Плащане при доставка или разсрочено · Лична консултация за култури, дози и срокове'
          : settings.perks || 'Безплатна доставка · Плащане при доставка или разсрочено · Лична консултация')).split('·').map(t => <li key={t}>{t.trim()}</li>)}
      </ul>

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
