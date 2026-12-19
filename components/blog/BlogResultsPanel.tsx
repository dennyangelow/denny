'use client'
// components/blog/BlogResultsPanel.tsx — v1
// Таб „📊 Резултати“ в админ панела на блога: коя статия колко прегледа, кликове по продуктови карти
// (партньорски / собствени) и leads от наръчници носи. Данните идват от GET /api/blog/stats.
// Клик върху статия я отваря в редактора (същото като в „SEO и здраве“).

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { BlogPost } from '@/lib/blog'

interface Props {
  posts:      Partial<BlogPost>[]
  onOpenPost: (post: Partial<BlogPost>) => void
}

interface Row {
  slug: string; title: string; category?: string | null; status?: string
  views: number; unique: number; affiliateClicks: number; ownClicks: number; leads: number; ctr: number
}
interface Stats {
  days: number; clicksReady: boolean; clicksError?: string
  totals: { views: number; affiliateClicks: number; ownClicks: number; leads: number; leadsOther: number }
  posts: Row[]
  topTargets: { type: string; slug: string; count: number }[]
}

type SortKey = 'views' | 'unique' | 'affiliateClicks' | 'ownClicks' | 'leads' | 'ctr'

const card: React.CSSProperties = { background: '#fff', border: '1px solid var(--border)', borderRadius: 12, padding: '14px 16px', minWidth: 0 }

function Stat({ label, value, sub, color }: { label: string; value: number | string; sub?: string; color?: string }) {
  return (
    <div style={{ ...card, flex: '1 1 140px' }}>
      <div style={{ fontSize: 22, fontWeight: 800, color: color || 'var(--text)' }}>{value}</div>
      <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>{label}</div>
      {sub && <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 2 }}>{sub}</div>}
    </div>
  )
}

export function BlogResultsPanel({ posts, onOpenPost }: Props) {
  const [days, setDays]       = useState<7 | 30 | 90>(30)
  const [data, setData]       = useState<Stats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState('')
  const [sortBy, setSortBy]   = useState<SortKey>('views')

  const load = useCallback(() => {
    setLoading(true); setError('')
    fetch(`/api/blog/stats?days=${days}`, { cache: 'no-store' })
      .then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok || d.error) throw new Error(d.error || `HTTP ${r.status}`); return d })
      .then(setData)
      .catch(e => setError(e.message))
      .finally(() => setLoading(false))
  }, [days])

  useEffect(() => { load() }, [load])

  const rows = useMemo(() => {
    const r = [...(data?.posts || [])].filter(p => p.status === 'published' || p.views > 0)
    return r.sort((a, b) => (b[sortBy] as number) - (a[sortBy] as number))
  }, [data, sortBy])

  const th = (key: SortKey, label: string) => (
    <th onClick={() => setSortBy(key)} style={{ padding: '8px 8px', textAlign: 'right', fontSize: 11.5, fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap', color: sortBy === key ? '#1b4332' : '#6b7280' }}>
      {label}{sortBy === key ? ' ↓' : ''}
    </th>
  )

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 14, flexWrap: 'wrap' }}>
        {([7, 30, 90] as const).map(d => (
          <button key={d} onClick={() => setDays(d)} style={{
            padding: '6px 14px', borderRadius: 99, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 700,
            border: '1.5px solid ' + (days === d ? '#1b4332' : '#e5e7eb'),
            background: days === d ? '#1b4332' : '#fff', color: days === d ? '#fff' : '#374151',
          }}>{d} дни</button>
        ))}
        <button onClick={load} style={{ marginLeft: 'auto', padding: '6px 12px', borderRadius: 8, border: '1px solid #e5e7eb', background: '#fff', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 600 }}>🔄 Обнови</button>
      </div>

      {loading && <div style={{ padding: 30, color: '#6b7280', textAlign: 'center' }}>Зарежда...</div>}
      {error && <div style={{ padding: 16, color: '#b91c1c', background: '#fef2f2', borderRadius: 10 }}>Грешка: {error}</div>}

      {data && !loading && (
        <>
          {!data.clicksReady && (
            <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 10, padding: '10px 14px', marginBottom: 14, fontSize: 13, color: '#92400e' }}>
              ⚠️ Кликовете по карти още не се записват — пусни файла <b>sql/02_blog_stats.sql</b> в Supabase (SQL Editor → Run). Прегледите и leads работят и без това.
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
            <Stat label="Прегледи на статии" value={data.totals.views} sub={`последните ${data.days} дни, без твоите`} color="#0ea5e9" />
            <Stat label="Кликове — партньорски" value={data.totals.affiliateClicks} color="#16a34a" />
            <Stat label="Кликове — собствени (Atlas Terra)" value={data.totals.ownClicks} color="#7c3aed" />
            <Stat label="Leads от наръчници в статии" value={data.totals.leads}
                  sub={data.totals.leadsOther ? `+ ${data.totals.leadsOther} без конкретна статия` : undefined} color="#f59e0b" />
          </div>

          <div style={{ ...card, padding: 0, overflowX: 'auto', marginBottom: 16 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid #e5e7eb', background: '#f9fafb' }}>
                  <th style={{ padding: '8px 12px', textAlign: 'left', fontSize: 11.5, fontWeight: 800, color: '#6b7280' }}>Статия</th>
                  {th('views', 'Прегледи')}{th('unique', 'Уникални')}{th('affiliateClicks', 'Партньорски')}
                  {th('ownClicks', 'Собствени')}{th('leads', 'Leads')}{th('ctr', 'Клик/преглед')}
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr><td colSpan={7} style={{ padding: 20, textAlign: 'center', color: '#9ca3af' }}>Още няма данни за периода.</td></tr>
                )}
                {rows.map(r => {
                  const noAction = r.views >= 30 && r.affiliateClicks + r.ownClicks + r.leads === 0
                  const full = posts.find(p => p.slug === r.slug)
                  return (
                    <tr key={r.slug} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '9px 12px', maxWidth: 360 }}>
                        <button
                          onClick={() => full && onOpenPost(full)} disabled={!full}
                          style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left', cursor: full ? 'pointer' : 'default', fontFamily: 'inherit', fontSize: 13, fontWeight: 600, color: '#1f2937' }}>
                          {r.title}
                        </button>
                        {noAction && <div style={{ fontSize: 11, color: '#b45309', marginTop: 2 }}>💡 Чете се, но няма клик и lead — добави продукт или наръчник</div>}
                      </td>
                      <td style={{ padding: '9px 8px', textAlign: 'right', fontWeight: 700 }}>{r.views}</td>
                      <td style={{ padding: '9px 8px', textAlign: 'right', color: '#6b7280' }}>{r.unique}</td>
                      <td style={{ padding: '9px 8px', textAlign: 'right', color: '#16a34a', fontWeight: 700 }}>{r.affiliateClicks}</td>
                      <td style={{ padding: '9px 8px', textAlign: 'right', color: '#7c3aed', fontWeight: 700 }}>{r.ownClicks}</td>
                      <td style={{ padding: '9px 8px', textAlign: 'right', color: '#d97706', fontWeight: 700 }}>{r.leads}</td>
                      <td style={{ padding: '9px 12px 9px 8px', textAlign: 'right', color: '#6b7280' }}>{r.ctr}%</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {data.topTargets.length > 0 && (
            <div style={card}>
              <div style={{ fontSize: 12, fontWeight: 800, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: 8 }}>Най-кликвани продукти от статии</div>
              {data.topTargets.map(t => (
                <div key={`${t.type}:${t.slug}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 13, padding: '4px 0' }}>
                  <span>{t.type === 'own' ? '🌱' : '🔗'} {t.slug}</span><b>{t.count}</b>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}
