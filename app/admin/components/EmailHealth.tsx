'use client'
// app/admin/components/EmailHealth.tsx — v1
// „Здраве на изпращането“: доставяне, bounce, спам, по вид писмо, по пощенска услуга, кликове, проблеми.

import { useState, useEffect, useCallback } from 'react'

interface Counts { sent: number; delivered: number; opened: number; clicked: number; bounced: number; soft: number; blocked: number; spam: number; unsubscribed: number }
interface Health {
  days: number; total: Counts
  byCategory: (Counts & { key: string })[]
  byDomain: (Counts & { key: string })[]
  topLinks: { url: string; clicks: number }[]
  problems: { email: string; event: string; reason: string; at: string }[]
}

const CATEGORY: Record<string, string> = {
  order: 'Поръчка — детайли', tracking: 'Поръчка — изпратена', guide: 'Наръчник', guide_series: 'Серия след наръчник',
  cart: 'Изоставена количка', pickup: 'Напомняне за пратка', post_order: 'Серия след поръчка', campaign: 'Кампании', other: 'Друго',
}
const EVENT: Record<string, string> = {
  hard_bounce: 'Несъществуващ адрес', invalid_email: 'Невалиден адрес', soft_bounce: 'Временна грешка',
  blocked: 'Блокирано', spam: 'Маркирано като спам', error: 'Грешка', unsubscribed: 'Отписал се',
}
const pct = (a: number, b: number) => b > 0 ? +((a / b) * 100).toFixed(b >= 200 ? 2 : 1) : 0
const card: React.CSSProperties = { background: '#fff', border: '1px solid var(--border)', borderRadius: 14, padding: 18, marginBottom: 16 }
const cell: React.CSSProperties = { padding: '7px 8px', borderBottom: '1px solid #f3f4f6', textAlign: 'right', whiteSpace: 'nowrap' }

function verdict(t: Counts): { color: string; bg: string; title: string; tips: string[] } {
  const bounce = pct(t.bounced, t.sent), spam = pct(t.spam, t.delivered)
  const tips: string[] = []
  if (t.sent < 50) return { color: '#374151', bg: '#f3f4f6', title: 'Още малко данни за оценка', tips: ['Оценката се появява след около 50 изпратени писма.'] }
  if (bounce > 2) tips.push('Много несъществуващи адреси. Не качвай стари или чужди списъци; сгрешените адреси се отписват сами.')
  if (spam > 0.1) tips.push('Има оплаквания за спам. Пращай по-рядко, само на хора със съгласие, и с ясна тема.')
  if (pct(t.blocked, t.sent) > 1) tips.push('Има блокирани писма. Провери причините в списъка долу.')
  if (bounce > 5 || spam >= 0.3) return { color: '#991b1b', bg: '#fee2e2', title: '🔴 Спри кампаниите и виж проблемите', tips }
  if (tips.length) return { color: '#92400e', bg: '#fef3c7', title: '🟡 Внимание', tips }
  return { color: '#166534', bg: '#dcfce7', title: '🟢 Всичко е наред', tips: ['Bounce под 2% и спам под 0,1%.'] }
}

function Table({ title, rows, name }: { title: string; rows: (Counts & { key: string })[]; name: (k: string) => string }) {
  if (!rows.length) return null
  return (
    <div style={card}>
      <h2 style={{ fontSize: 14, fontWeight: 700, margin: '0 0 10px' }}>{title}</h2>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
          <thead>
            <tr style={{ color: '#9ca3af', fontSize: 11 }}>
              <th style={{ ...cell, textAlign: 'left' }}></th>
              <th style={cell}>Пратени</th><th style={cell}>Доставени</th><th style={cell}>Отворени</th>
              <th style={cell}>Клик</th><th style={cell}>Bounce</th><th style={cell}>Спам</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.key}>
                <td style={{ ...cell, textAlign: 'left', fontWeight: 700 }}>{name(r.key)}</td>
                <td style={cell}>{r.sent}</td>
                <td style={cell}>{pct(r.delivered, r.sent)}%</td>
                <td style={cell}>{pct(r.opened, r.delivered)}%</td>
                <td style={cell}>{pct(r.clicked, r.delivered)}%</td>
                <td style={{ ...cell, color: r.bounced ? '#b91c1c' : undefined }}>{r.bounced}</td>
                <td style={{ ...cell, color: r.spam ? '#b91c1c' : undefined }}>{r.spam}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function EmailHealth() {
  const [days, setDays]   = useState(30)
  const [data, setData]   = useState<Health | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    setError(''); setData(null)
    fetch(`/api/email-health?days=${days}`, { cache: 'no-store' })
      .then(r => r.json())
      .then(d => { if (d.error) throw new Error(d.error); setData(d) })
      .catch(e => setError(e.message))
  }, [days])

  useEffect(() => { load() }, [load])

  const v = data ? verdict(data.total) : null

  return (
    <div style={{ marginBottom: 24 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' }}>
        <h2 style={{ fontSize: 17, fontWeight: 800, margin: 0, marginRight: 'auto' }}>🩺 Здраве на изпращането</h2>
        {[1, 7, 30, 90].map(d => (
          <button key={d} type="button" onClick={() => setDays(d)}
            style={{ padding: '5px 12px', borderRadius: 8, border: '1px solid var(--border)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, fontWeight: 700, background: days === d ? '#1b4332' : '#fff', color: days === d ? '#fff' : '#374151' }}>
            {d === 1 ? '24 ч' : `${d} дни`}
          </button>
        ))}
      </div>

      {error && <div style={{ ...card, color: '#991b1b', fontSize: 13 }}>{error}</div>}
      {!error && !data && <div style={{ ...card, color: '#9ca3af', fontSize: 13 }}>Зарежда…</div>}

      {data && v && (
        <>
          <div style={{ ...card, background: v.bg, color: v.color }}>
            <div style={{ fontWeight: 800, fontSize: 15 }}>{v.title}</div>
            {v.tips.map(t => <div key={t} style={{ fontSize: 12.5, marginTop: 4 }}>{t}</div>)}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 10, marginBottom: 16 }}>
            {[
              ['Пратени', String(data.total.sent)],
              ['Доставени', `${pct(data.total.delivered, data.total.sent)}%`],
              ['Отворени', `${pct(data.total.opened, data.total.delivered)}%`],
              ['Кликнали', `${pct(data.total.clicked, data.total.delivered)}%`],
              ['Bounce', `${pct(data.total.bounced, data.total.sent)}%`],
              ['Спам', `${pct(data.total.spam, data.total.delivered)}%`],
              ['Временни грешки', String(data.total.soft)],
              ['Отписали се', String(data.total.unsubscribed)],
            ].map(([label, value]) => (
              <div key={label} style={{ ...card, marginBottom: 0, padding: '12px 14px' }}>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: '#9ca3af', textTransform: 'uppercase' }}>{label}</div>
                <div style={{ fontSize: 22, fontWeight: 900, marginTop: 4 }}>{value}</div>
              </div>
            ))}
          </div>

          <Table title="По вид писмо" rows={data.byCategory} name={k => CATEGORY[k] || k} />
          <Table title="По пощенска услуга" rows={data.byDomain} name={k => k} />

          {data.topLinks.length > 0 && (
            <div style={card}>
              <h2 style={{ fontSize: 14, fontWeight: 700, margin: '0 0 10px' }}>🔗 Най-кликани линкове</h2>
              {data.topLinks.map(l => (
                <div key={l.url} style={{ display: 'flex', gap: 10, justifyContent: 'space-between', fontSize: 12.5, padding: '4px 0' }}>
                  <span style={{ wordBreak: 'break-all' }}>{l.url}</span><strong>{l.clicks}</strong>
                </div>
              ))}
            </div>
          )}

          {data.problems.length > 0 && (
            <div style={card}>
              <h2 style={{ fontSize: 14, fontWeight: 700, margin: '0 0 10px' }}>⚠️ Последни проблеми</h2>
              {data.problems.map((p, i) => (
                <div key={i} style={{ fontSize: 12.5, padding: '6px 0', borderBottom: '1px solid #f3f4f6' }}>
                  <strong>{EVENT[p.event] || p.event}</strong> · {p.email} · {new Date(p.at).toLocaleString('bg-BG')}
                  {p.reason && <div style={{ color: '#9ca3af', fontSize: 11.5, wordBreak: 'break-word' }}>{p.reason}</div>}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
