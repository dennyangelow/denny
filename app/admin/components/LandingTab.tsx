'use client'
// app/admin/components/LandingTab.tsx — v1: лендинг страниците и заявките от тях
import { useState, useEffect } from 'react'
import { OffersTab } from './OffersTab'
import { LandingEditor } from './LandingEditor'

const PAGES = [
  { path: '/oferta', title: 'Atlas Terra: 100+20, 200+40, 300+120, 600+240 л' },
]

const btn: React.CSSProperties = {
  border: '1.5px solid #e5e7eb', background: '#fff', borderRadius: 8, padding: '7px 12px',
  fontSize: 13, fontWeight: 700, cursor: 'pointer', color: '#374151', textDecoration: 'none', fontFamily: 'inherit',
}

export function LandingTab() {
  const [copied, setCopied] = useState('')
  const [stats, setStats] = useState<{ source: string; visitors: number; requests: number; won: number; value: number }[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [view, setView] = useState<'pages' | 'leads'>('pages')

  useEffect(() => {
    fetch('/api/offers?stats=1', { cache: 'no-store' })
      .then(r => { if (!r.ok) throw new Error(); return r.json() })
      .then(d => setStats(d.stats)).catch(() => setFailed(true))
  }, [])

  const copy = async (path: string) => {
    try {
      await navigator.clipboard.writeText(`https://dennyangelow.com${path}`)
      setCopied(path); setTimeout(() => setCopied(''), 1500)
    } catch {}
  }

  const tabs = (
    <div style={{ display: 'flex', gap: 8, padding: '14px 14px 0' }}>
      {([['pages', '📄 Страници'], ['leads', '📞 Заявки и статистика']] as const).map(([k, l]) => (
        <button key={k} onClick={() => setView(k)} style={{ ...btn, ...(view === k ? { background: '#1b4332', color: '#fff' } : {}) }}>{l}</button>
      ))}
    </div>
  )

  if (view === 'pages') return <div>{tabs}<LandingEditor /></div>

  return (
    <div>
      {tabs}
      <div style={{ padding: '16px 14px 0' }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 10 }}>🎯 Лендинг страници</h1>
        {PAGES.map(p => (
          <div key={p.path} style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: 14, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ flex: '1 1 260px' }}>
              <b>{p.title}</b>
              <div style={{ fontSize: 12.5, color: '#6b7280' }}>{p.path}</div>
            </div>
            <a href={p.path} target="_blank" rel="noreferrer" style={btn}>Отвори</a>
            <a href={`${p.path}?da_internal=1`} target="_blank" rel="noreferrer" style={btn}>Тествай</a>
            <button onClick={() => copy(p.path)} style={btn}>{copied === p.path ? '✓ Копиран' : 'Копирай линка'}</button>
          </div>
        ))}
        <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: 14, marginTop: 10, overflowX: 'auto' }}>
          <b>📊 Последните 30 дни по източник</b>
          {failed ? <p style={{ color: '#b91c1c', fontSize: 13 }}>Статистиката не се зареди.</p>
            : !stats ? <p style={{ fontSize: 13 }}>Зарежда…</p>
            : !stats.length ? <p style={{ fontSize: 13, color: '#6b7280' }}>Още няма истински посещения.</p>
            : <table style={{ width: '100%', fontSize: 13, textAlign: 'left', marginTop: 8 }}>
                <thead><tr><th>Източник</th><th>Посетители</th><th>Заявки</th><th>Заявки %</th><th>Спечелени</th><th>Сума</th></tr></thead>
                <tbody>{stats.map(s => (
                  <tr key={s.source}><td>{s.source}</td><td>{s.visitors}</td><td>{s.requests}</td>
                    <td>{s.visitors ? `${Math.round(100 * s.requests / s.visitors)}%` : '—'}</td><td>{s.won}</td><td>{s.value.toFixed(2)} €</td></tr>
                ))}</tbody>
              </table>}
        </div>
      </div>
      <OffersTab />
    </div>
  )
}
