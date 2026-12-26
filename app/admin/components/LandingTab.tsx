'use client'
// app/admin/components/LandingTab.tsx — v1: лендинг страниците и заявките от тях
import { useState } from 'react'
import { OffersTab } from './OffersTab'

const PAGES = [
  { path: '/oferta', title: 'Atlas Terra: плащаш 300 л, получаваш 420 л' },
]

const btn: React.CSSProperties = {
  border: '1.5px solid #e5e7eb', background: '#fff', borderRadius: 8, padding: '7px 12px',
  fontSize: 13, fontWeight: 700, cursor: 'pointer', color: '#374151', textDecoration: 'none', fontFamily: 'inherit',
}

export function LandingTab() {
  const [copied, setCopied] = useState('')

  const copy = async (path: string) => {
    try {
      await navigator.clipboard.writeText(`https://dennyangelow.com${path}`)
      setCopied(path); setTimeout(() => setCopied(''), 1500)
    } catch {}
  }

  return (
    <div>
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
      </div>
      <OffersTab />
    </div>
  )
}
