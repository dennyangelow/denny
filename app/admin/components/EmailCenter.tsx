'use client'
// app/admin/components/EmailCenter.tsx — v3
// Табло (една статистика) и Дневник (всяко писмо: какво стана и защо).

import { useCallback, useEffect, useState } from 'react'

const card: React.CSSProperties = { border: '1px solid var(--border)', borderRadius: 12, background: '#fff' }
const chip = (on: boolean): React.CSSProperties => ({ padding: '7px 13px', borderRadius: 99, border: '1px solid', borderColor: on ? '#1b4332' : '#e5e7eb', background: on ? '#1b4332' : '#fff', color: on ? '#fff' : '#374151', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' })
const th: React.CSSProperties = { padding: '9px 12px', fontSize: 11, color: '#9ca3af', textTransform: 'uppercase', textAlign: 'left', whiteSpace: 'nowrap' }
const td: React.CSSProperties = { padding: '10px 12px', fontSize: 13, borderTop: '1px solid #f3f4f6', verticalAlign: 'top' }

const COLORS: Record<string, [string, string]> = {
  clicked: ['#ede9fe', '#5b21b6'], opened: ['#e0f2fe', '#0369a1'], delivered: ['#dcfce7', '#166534'],
  sent: ['#f3f4f6', '#374151'], waiting: ['#fef3c7', '#92400e'], skipped: ['#f3f4f6', '#6b7280'], failed: ['#fee2e2', '#b91c1c'],
}

const pct = (part: number, of: number) => (of > 0 ? `${Math.round((part / of) * 100)}%` : '—')

function useData<T>(url: string) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    setError('')
    try {
      const res = await fetch(url, { cache: 'no-store', credentials: 'include' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'Грешка при зареждане')
      setData(json)
    } catch (e: any) { setError(e.message) }
  }, [url])
  useEffect(() => { load() }, [load])
  return { data, error, load }
}

function Periods({ days, set }: { days: number; set: (d: number) => void }) {
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {[1, 7, 30, 90, 365].map(d => (
        <button key={d} type="button" style={chip(days === d)} onClick={() => set(d)}>{d === 1 ? '24 ч' : d === 365 ? '1 год.' : `${d} дни`}</button>
      ))}
    </div>
  )
}

export function EmailDashboard({ onProblems }: { onProblems: (days: number) => void }) {
  const [days, setDays] = useState(30)
  const [forced, setForced] = useState(0)
  const { data, error, load } = useData<any>(`/api/email-center?days=${days}${forced ? `&sync=1&n=${forced}` : ''}`)
  if (error) return <div style={{ padding: 20, color: '#b91c1c' }}>{error} <button type="button" style={chip(false)} onClick={load}>Опитай пак</button></div>
  if (!data) return <div style={{ padding: 20, color: '#9ca3af' }}>Зареждане…</div>
  const t = data.total
  const badBounce = t.tracked >= 50 && t.bounced / t.tracked > 0.04
  const badSpam = t.tracked >= 50 && t.spam / t.tracked > 0.001
  const tiles: [string, string | number, string][] = [
    ['Пратени', t.sent, ''],
    ['Доставени', pct(t.delivered, t.tracked), t.tracked ? `${t.delivered} от ${t.tracked}` : 'още няма проследени'],
    ['Отворени', pct(t.opened, t.tracked), t.tracked ? `${t.opened} от ${t.tracked}` : ''],
    ['Кликнали', pct(t.clicked, t.tracked), t.tracked ? `${t.clicked} от ${t.tracked}` : ''],
    ['Проблеми', data.problems.total, `${data.problems.failed} грешки · ${data.problems.other} спрени/отложени`],
    ['Отписали се', t.unsubscribed, ''],
  ]
  return (
    <div style={{ padding: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        <Periods days={days} set={setDays} />
        <button type="button" style={chip(false)} onClick={() => setForced(Date.now())}>↻ Обнови</button>
      </div>
      {(badBounce || badSpam) && (
        <div style={{ ...card, background: '#fef2f2', borderColor: '#fecaca', color: '#b91c1c', padding: 12, marginBottom: 12, fontSize: 13.5, fontWeight: 700 }}>
          ⚠️ {badSpam ? 'Има твърде много спам оплаквания.' : 'Има твърде много невалидни адреси.'} Спри кампаниите, докато не се оправи.
        </div>
      )}
      {data.sync?.error && (
        <div style={{ ...card, background: '#fef2f2', borderColor: '#fecaca', color: '#b91c1c', padding: 12, marginBottom: 12, fontSize: 13 }}>
          Статистиката не можа да се вземе от Brevo: {data.sync.error}
        </div>
      )}
      {data.noEvents && (
        <div style={{ ...card, background: '#fffbeb', borderColor: '#fde68a', color: '#92400e', padding: 12, marginBottom: 12, fontSize: 13 }}>
          Още няма потвърждение от Brevo за тези писма. Натисни „Обнови“ след минута.
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 }}>
        {tiles.map(([name, value, sub]) => (
          <button key={name} type="button" onClick={name === 'Проблеми' ? () => onProblems(days) : undefined}
            style={{ ...card, padding: 14, textAlign: 'left', fontFamily: 'inherit', cursor: name === 'Проблеми' ? 'pointer' : 'default' }}>
            <div style={{ fontSize: 11, color: '#9ca3af', textTransform: 'uppercase', fontWeight: 700 }}>{name}</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: '#111' }}>{value}</div>
            <div style={{ fontSize: 11.5, color: '#9ca3af', minHeight: 15 }}>{sub}</div>
          </button>
        ))}
      </div>
      {t.untracked > 0 && (
        <div style={{ fontSize: 12, color: '#6b7280', marginTop: 8 }}>
          {t.untracked} по-стари писма нямат данни за доставка и отваряне и не влизат в процентите.
        </div>
      )}
      {data.money && <Money m={data.money} />}
      {data.carts && <Carts c={data.carts} />}
      <div style={{ fontWeight: 800, fontSize: 15, margin: '20px 0 8px' }}>По писма и кампании</div>
      <div style={{ ...card, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['Писмо', 'Пратени', 'Отворени', 'Кликнали', 'Поръчки', '€', 'Грешки', 'Не са пратени'].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {data.emails.length === 0 && <tr><td style={{ ...td, color: '#9ca3af' }} colSpan={8}>Още няма писма за този период.</td></tr>}
            {data.emails.map((e: any) => (
              <tr key={e.name}>
                <td style={{ ...td, fontWeight: 700 }}>{e.name}</td>
                <td style={td}>{e.sent}</td>
                <td style={td}>{pct(e.opened, e.tracked)}</td>
                <td style={td}>{pct(e.clicked, e.tracked)}</td>
                <td style={{ ...td, color: e.orders ? '#166534' : '#9ca3af' }}>{e.orders}</td>
                <td style={{ ...td, fontWeight: 700, color: e.money ? '#166534' : '#9ca3af' }}>{e.money ? e.money.toFixed(2) : '0'}</td>
                <td style={{ ...td, color: e.failed + e.bounced ? '#b91c1c' : '#9ca3af' }}>{e.failed + e.bounced}</td>
                <td style={{ ...td, color: '#9ca3af' }}>{e.skipped}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 11.5, color: '#9ca3af', marginTop: 8 }}>Без писмата до теб и тестовете. „Отворени“ е приблизително — някои пощи отварят писмата сами.{data.sync?.at ? ` Последна проверка в Brevo: ${new Date(data.sync.at).toLocaleString('bg-BG', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}.` : ''}</div>
    </div>
  )
}

function Money({ m }: { m: any }) {
  const [open, setOpen] = useState(false)
  const tiles: [string, string | number, string][] = [
    ['Директни', m.direct, 'поръчали веднага от писмото'],
    ['Повлияни', m.influenced, 'до 5 дни след клик'],
    ['Очаквани', `${m.expected.toFixed(2)} €`, 'всички без отказаните'],
    ['Получени', `${m.received.toFixed(2)} €`, 'с отбелязана доставка'],
  ]
  return (
    <>
      <div style={{ fontWeight: 800, fontSize: 15, margin: '20px 0 8px' }}>💶 Пари от писмата</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 }}>
        {tiles.map(([name, value, sub]) => (
          <button key={name} type="button" onClick={() => setOpen(o => !o)} style={{ ...card, padding: 12, textAlign: 'left', fontFamily: 'inherit', cursor: 'pointer' }}>
            <div style={{ fontSize: 11, color: '#9ca3af', textTransform: 'uppercase', fontWeight: 700 }}>{name}</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: '#111' }}>{value}</div>
            <div style={{ fontSize: 11.5, color: '#9ca3af' }}>{sub}</div>
          </button>
        ))}
      </div>
      {open && (
        <div style={{ ...card, marginTop: 10 }}>
          {m.list.length === 0 && <div style={{ padding: 14, color: '#9ca3af', fontSize: 13 }}>Още няма поръчки от писма за този период.</div>}
          {m.list.map((o: any) => (
            <div key={o.order_number} style={{ display: 'flex', gap: 12, flexWrap: 'wrap', padding: '11px 14px', borderTop: '1px solid #f3f4f6' }}>
              <div style={{ width: 92, fontSize: 12, color: '#9ca3af' }}>{new Date(o.at).toLocaleString('bg-BG', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</div>
              <div style={{ flex: 1, minWidth: 200, overflowWrap: 'anywhere' }}>
                <div style={{ fontSize: 13.5, fontWeight: 700 }}>{o.order_number} · {o.name} · {o.total.toFixed(2)} €</div>
                <div style={{ fontSize: 12.5, color: '#6b7280' }}>{o.type === 'direct' ? 'Директно' : 'Повлияно'} от: {o.letter}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

function Carts({ c }: { c: any }) {
  const tiles: [string, string | number][] = [
    ['Недовършени', c.unfinished], ['На стойност', `${c.lost.toFixed(2)} €`], ['Довършени', c.completed],
    ['С напомняне', c.reminded], ['Върнали се след него', c.recovered],
  ]
  return (
    <>
      <div style={{ fontWeight: 800, fontSize: 15, margin: '20px 0 8px' }}>🛒 Колички</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10 }}>
        {tiles.map(([name, value]) => (
          <div key={name} style={{ ...card, padding: 12 }}>
            <div style={{ fontSize: 11, color: '#9ca3af', textTransform: 'uppercase', fontWeight: 700 }}>{name}</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: '#111' }}>{value}</div>
          </div>
        ))}
      </div>
      <div style={{ ...card, marginTop: 10 }}>
        {c.list.length === 0 && <div style={{ padding: 14, color: '#9ca3af', fontSize: 13 }}>Няма недовършени колички за този период.</div>}
        {c.list.map((x: any) => (
          <div key={x.id} style={{ display: 'flex', gap: 12, flexWrap: 'wrap', padding: '11px 14px', borderTop: '1px solid #f3f4f6', alignItems: 'center' }}>
            <div style={{ width: 92, fontSize: 12, color: '#9ca3af' }}>{new Date(x.at).toLocaleString('bg-BG', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</div>
            <div style={{ flex: 1, minWidth: 200, overflowWrap: 'anywhere' }}>
              <div style={{ fontSize: 13.5, fontWeight: 700 }}>{x.name || 'Без име'} · {x.total.toFixed(2)} €</div>
              <div style={{ fontSize: 12.5, color: '#6b7280' }}>{x.items}</div>
              {x.email && <div style={{ fontSize: 12, color: '#9ca3af' }}>{x.email}{x.reminded ? ' · напомнен' : ''}</div>}
            </div>
            {x.phone && <a href={`tel:${x.phone}`} style={{ ...chip(false), textDecoration: 'none' }}>📞 {x.phone}</a>}
          </div>
        ))}
      </div>
    </>
  )
}

export function EmailLog({ startFilter = 'all', startDays = 30 }: { startFilter?: string; startDays?: number }) {
  const [days, setDays] = useState(startDays)
  const [filter, setFilter] = useState(startFilter)
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [limit, setLimit] = useState(50)
  useEffect(() => { const t = setTimeout(() => setQ(text), 400); return () => clearTimeout(t) }, [text])
  const { data, error, load } = useData<any>(`/api/email-center?view=log&days=${days}&filter=${filter}&limit=${limit}&q=${encodeURIComponent(q)}`)
  return (
    <div style={{ padding: 14 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10, alignItems: 'center' }}>
        <input value={text} onChange={e => setText(e.target.value)} placeholder="Търси по имейл, писмо или тема"
          style={{ flex: 1, minWidth: 200, padding: '9px 12px', borderRadius: 99, border: '1px solid #e5e7eb', fontFamily: 'inherit', fontSize: 13 }} />
        <Periods days={days} set={setDays} />
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        {[['all', 'Всички'], ['problems', 'Проблеми и непратени'], ['opened', 'Отворени'], ['clicked', 'Кликнати']].map(([id, name]) => (
          <button key={id} type="button" style={chip(filter === id)} onClick={() => setFilter(id)}>{name}</button>
        ))}
        <button type="button" style={chip(false)} onClick={load}>↻</button>
      </div>
      {error && <div style={{ color: '#b91c1c', marginBottom: 10 }}>{error}</div>}
      {!data && !error && <div style={{ color: '#9ca3af' }}>Зареждане…</div>}
      {data && (
        <div style={card}>
          {data.items.length === 0 && <div style={{ padding: 16, color: '#9ca3af', fontSize: 13 }}>Нищо не е намерено.</div>}
          {data.items.map((m: any) => (
            <div key={m.id} style={{ display: 'flex', gap: 12, padding: '11px 14px', borderTop: '1px solid #f3f4f6', flexWrap: 'wrap', alignItems: 'flex-start' }}>
              <div style={{ width: 92, fontSize: 12, color: '#9ca3af' }}>{new Date(m.at).toLocaleString('bg-BG', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</div>
              <div style={{ flex: 1, minWidth: 200, overflowWrap: 'anywhere' }}>
                <div style={{ fontSize: 13.5, fontWeight: 700 }}>{m.name}</div>
                <div style={{ fontSize: 12.5, color: '#6b7280' }}>{m.to}{m.subject ? ` · ${m.subject}` : ''}</div>
                {m.reason && <div style={{ fontSize: 12, color: m.state === 'failed' ? '#b91c1c' : '#92400e', marginTop: 3 }}>Причина: {m.reason}</div>}
              </div>
              <span style={{ fontSize: 11.5, fontWeight: 800, padding: '3px 10px', borderRadius: 99, background: COLORS[m.state]?.[0], color: COLORS[m.state]?.[1] }}>{m.stateText}</span>
            </div>
          ))}
        </div>
      )}
      {data && data.total > data.items.length && limit < 500 && (
        <button type="button" style={{ ...chip(false), marginTop: 10 }} onClick={() => setLimit(limit + 50)}>Покажи още ({data.total - data.items.length})</button>
      )}
    </div>
  )
}
