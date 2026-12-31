'use client'
import { useState } from 'react'

export function LeadForm({ page, title, button }: { page: string; title?: string; button?: string }) {
  const [name, setName] = useState(''), [phone, setPhone] = useState('')
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle'), [error, setError] = useState('')
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setState('busy'); setError('')
    const q = new URLSearchParams(location.search)
    let internal = false
    try { internal = localStorage.getItem('da_internal') === '1' } catch {}
    try {
      const r = await fetch('/api/offers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        step: 1, name, phone, internal, source: `lp-${page}`.slice(0, 40), landing: location.pathname,
        attr: { utm_source: q.get('utm_source'), utm_medium: q.get('utm_medium'), utm_campaign: q.get('utm_campaign'), fbclid: q.get('fbclid'), referrer: document.referrer },
      }) })
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Грешка')
      setState('done')
    } catch (err) { setError(err instanceof Error ? err.message : 'Грешка'); setState('idle') }
  }
  const field = { padding: 13, borderRadius: 10, border: '1.5px solid #d1d5db', fontSize: 16 }
  return (
    <section className="l-box" id="forma">
      {title && <h2>{title}</h2>}
      {state === 'done' ? <p role="status"><b>✅ Получих заявката. Ще ти се обадя в рамките на работния ден.</b></p> : (
        <form onSubmit={send} style={{ display: 'grid', gap: 10, maxWidth: 420, margin: '0 auto' }}>
          <input style={field} required minLength={2} placeholder="Име" aria-label="Име" autoComplete="name" value={name} onChange={e => setName(e.target.value)} />
          <input style={field} required type="tel" placeholder="Телефон" aria-label="Телефон" autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} />
          <button className="l-btn" disabled={state === 'busy'}>{button || 'Обади ми се'}</button>
          {error && <p role="alert" style={{ color: '#b91c1c' }}>{error}</p>}
          <small>Телефонът се ползва за обаждане по заявката.</small>
        </form>
      )}
    </section>
  )
}

export function AffLink({ href, partner, slug }: { href: string; partner: string; slug: string }) {
  const track = () => {
    let internal = false
    try { internal = localStorage.getItem('da_internal') === '1' } catch {}
    fetch('/api/analytics/affiliate-click', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ partner, product_slug: slug, source: 'landing', internal }) }).catch(() => {})
  }
  return <a className="l-btn" href={href} target="_blank" rel="noopener sponsored" onClick={track}>Виж продукта</a>
}
