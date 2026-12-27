'use client'
// app/admin/components/OffersTab.tsx — v1
// 📞 Оферти — заявките от страницата /oferta (Atlas Terra: 300 л → +120 л подарък).
// Тук обаждаш, сменяш статус (Нова → Звъня → Пратена оферта → Спечелена/Загубена), пишеш бележки и
// записваш стойността на поръчката. Има готов скрипт за разговор, който се копира с един клик.
// Данни: GET/PATCH /api/offers (таблица offer_requests — sql/03_offer_requests.sql).

import { useCallback, useEffect, useMemo, useState } from 'react'

interface Offer {
  history?: { orders: number; spent: number; last: string | null; products: string[]; lead: boolean }
  id: string; created_at: string; name: string; phone: string; email: string | null
  area_dka: number | null; crops: string[]; products: string[]; volume: string | null; best_time: string | null
  group_order: boolean; note: string | null; calc: any; stage: number
  status: Status; order_value: number | null; internal_note: string | null; called_at: string | null
  source: string | null; utm_source: string | null; utm_campaign: string | null; referrer: string | null
}
type Status = 'new' | 'calling' | 'no_answer' | 'offer_sent' | 'won' | 'lost'

const STATUS_LABEL: Record<Status, string> = {
  new: '🆕 Нова', calling: '📞 Звъня', no_answer: '📵 Не вдигна', offer_sent: '📨 Пратена оферта', won: '✅ Спечелена', lost: '❌ Загубена',
}
const STATUS_COLOR: Record<Status, { bg: string; fg: string }> = {
  new: { bg: '#fef3c7', fg: '#92400e' }, calling: { bg: '#dbeafe', fg: '#1e40af' }, no_answer: { bg: '#f3f4f6', fg: '#4b5563' },
  offer_sent: { bg: '#ede9fe', fg: '#5b21b6' }, won: { bg: '#dcfce7', fg: '#166534' }, lost: { bg: '#fee2e2', fg: '#991b1b' },
}
const FILTERS: { id: 'all' | Status; label: string }[] = [
  { id: 'all', label: 'Всички' }, { id: 'new', label: 'Нови' }, { id: 'calling', label: 'Звъня' }, { id: 'no_answer', label: 'Не вдигна' },
  { id: 'offer_sent', label: 'Пратена оферта' }, { id: 'won', label: 'Спечелени' }, { id: 'lost', label: 'Загубени' },
]

const card: React.CSSProperties = { background: '#fff', border: '1px solid var(--border)', borderRadius: 12, padding: 14 }
const btn: React.CSSProperties = { border: '1px solid #e5e7eb', background: '#fff', borderRadius: 8, padding: '7px 11px', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 700 }

function ago(iso: string): string {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  if (m < 1) return 'току-що'; if (m < 60) return `преди ${m} мин`
  const h = Math.round(m / 60); if (h < 24) return `преди ${h} ч`
  return `преди ${Math.round(h / 24)} дни`
}
const eur = (n: number) => n.toLocaleString('bg-BG', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'

function script(o: Offer): string {
  const first = o.name.split(' ')[0]
  const c = o.calc
  const calcLine = c ? `Калкулатор на клиента: ${c.area} дка, ${c.crop}, ${c.apps} третирания, ${c.variant} → нужда ≈ ${Math.round(c.liters_lo)}–${Math.round(c.liters_hi)} л.` : 'Калкулатор: не е ползван.'
  return [
    `📞 СКРИПТ — ${o.name} (${o.phone})`,
    '',
    `1) ОТКРИВАНЕ`,
    `«Здравейте, ${first}, обажда се Дени Ангелов от dennyangelow.com. Оставихте заявка за офертата Atlas Terra — 300 литра плащате, 420 получавате. Удобно ли е да говорим 3–4 минути?»`,
    '',
    `2) РАЗБИРАНЕ (слушай повече, отколкото говориш)`,
    `Данни от формата: ${o.area_dka ? o.area_dka + ' дка' : 'площ — попитай'} · култури: ${o.crops.join(', ') || 'попитай'} · интерес: ${o.products.join(', ') || 'попитай'} · литри: ${o.volume || 'попитай'}${o.group_order ? ' · ОБЩА ПОРЪЧКА с колеги' : ''}`,
    `${calcLine}`,
    `Въпроси: Какви култури и колко декара? Капково/фертигация или пръскачка? Какви са проблемите (стрес, азот, почва)? Какво ползвате сега? Кога е следващото третиране?`,
    '',
    `3) ПРЕПОРЪКА`,
    `Предложи комбинация (Terra — основа, AMINO — стрес/цъфтеж, NITRO — азот) и норма от етикета. Спомени безплатния почвен/листен/воден анализ (над 60 л).`,
    '',
    `4) ОФЕРТА`,
    `Всеки пълни 300 л → +120 л подарък. 300 л = 4 417,20 € (равна смес) → получава 420 л (10,52 €/л). Ако нуждата е под 300 л — обща поръчка с колеги или по-малък пакет (без да му продаваш повече от нужното).`,
    '',
    `5) ЗАТВАРЯНЕ`,
    `«Да ви изпратя писмена оферта още днес? Кога ви е удобно да я потвърдим?» Плащане при доставка, Еконт 1–2 дни. Определи конкретна следваща стъпка (дата/час).`,
    '',
    `След разговора: смени статус и запиши бележка + стойност на поръчката.`,
  ].join('\n')
}

function OfferRow({ o, onChanged }: { o: Offer; onChanged: (n: Offer) => void }) {
  const [open, setOpen]   = useState(o.status === 'new')
  const [note, setNote]   = useState(o.internal_note || '')
  const [value, setValue] = useState(o.order_value != null ? String(o.order_value) : '')
  const [busy, setBusy]   = useState(false)
  const [copied, setCopied] = useState(false)
  const waiting = o.status === 'new' && Date.now() - new Date(o.created_at).getTime() > 15 * 60000
  const tel = o.phone.replace(/\s/g, '')

  const patch = async (body: Record<string, unknown>) => {
    setBusy(true)
    try {
      const r = await fetch(`/api/offers/${o.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`)
      onChanged({ ...d.offer, history: o.history })
    } catch (e: any) { alert(e.message) } finally { setBusy(false) }
  }
  const copy = async () => { try { await navigator.clipboard.writeText(script(o)); setCopied(true); setTimeout(() => setCopied(false), 1800) } catch { /* няма clipboard */ } }
  const sc = STATUS_COLOR[o.status]

  return (
    <div style={{ ...card, borderColor: waiting ? '#f59e0b' : 'var(--border)' }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button onClick={() => setOpen(v => !v)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left', flex: '1 1 220px', minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: 15, color: '#111' }}>{o.name}{o.group_order ? ' 👥' : ''}</div>
          <div style={{ fontSize: 12.5, color: '#6b7280' }}>{ago(o.created_at)}{o.area_dka ? ` · ${o.area_dka} дка` : ''}{o.crops.length ? ` · ${o.crops.join(', ')}` : ''}</div>
        </button>
        {waiting && <span style={{ fontSize: 12, fontWeight: 800, color: '#b45309' }}>⏰ чака</span>}
        <span style={{ fontSize: 12, fontWeight: 800, padding: '4px 10px', borderRadius: 99, background: sc.bg, color: sc.fg }}>{STATUS_LABEL[o.status]}</span>
        <a href={`tel:${tel}`} style={{ ...btn, background: '#1b4332', color: '#fff', borderColor: '#1b4332', textDecoration: 'none' }}>📞 {o.phone}</a>
        <a href={`https://wa.me/${tel.replace('+', '')}`} target="_blank" rel="noopener noreferrer" style={{ ...btn, textDecoration: 'none', color: '#15803d' }}>💬 WhatsApp</a>
      </div>

      {o.history && (
        <div style={{ marginTop: 8, fontSize: 13, padding: '8px 10px', borderRadius: 8, background: o.history.orders ? '#ecfdf5' : '#f3f4f6', color: '#374151' }}>
          {o.history.orders
            ? <><b>✅ Купувал: {o.history.orders} {o.history.orders === 1 ? 'поръчка' : 'поръчки'} · {eur(o.history.spent)} доставени</b> · последна {new Date(o.history.last as string).toLocaleDateString('bg-BG')}<div>{o.history.products.join(', ')}</div></>
            : <b>🆕 Няма поръчки с този телефон{o.history.lead ? ' · свалял е наръчник' : ''}</b>}
        </div>
      )}

      {open && (
        <div style={{ marginTop: 12, display: 'grid', gap: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 8, fontSize: 13, color: '#374151' }}>
            <div><b>Продукти:</b> {o.products.join(', ') || '—'}</div>
            <div><b>Литри:</b> {o.volume || '—'}</div>
            <div><b>Удобен час:</b> {o.best_time || '—'}</div>
            <div><b>Имейл:</b> {o.email || '—'}</div>
            <div><b>Източник:</b> {[o.utm_source, o.utm_campaign].filter(Boolean).join(' / ') || o.source || '—'}</div>
            <div><b>Стъпка:</b> {o.stage === 2 ? 'с подробности' : 'само телефон'}</div>
          </div>
          {o.calc && <div style={{ fontSize: 12.5, color: '#6b7280' }}>🧮 Калкулатор: {o.calc.area} дка · {o.calc.crop} · {o.calc.apps} третирания · {o.calc.variant} → ≈ {Math.round(o.calc.liters_lo)}–{Math.round(o.calc.liters_hi)} л</div>}
          {o.note && <div style={{ fontSize: 13, background: '#f9fafb', borderRadius: 8, padding: '8px 10px' }}>💬 „{o.note}“</div>}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {(Object.keys(STATUS_LABEL) as Status[]).map(s => (
              <button key={s} disabled={busy} onClick={() => patch({ status: s })}
                style={{ ...btn, background: o.status === s ? STATUS_COLOR[s].bg : '#fff', color: o.status === s ? STATUS_COLOR[s].fg : '#374151', borderColor: o.status === s ? STATUS_COLOR[s].fg : '#e5e7eb' }}>
                {STATUS_LABEL[s]}
              </button>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 150px', gap: 8, alignItems: 'start' }}>
            <textarea value={note} onChange={e => setNote(e.target.value)} onBlur={() => note !== (o.internal_note || '') && patch({ internal_note: note })}
              placeholder="Бележка след разговора (какво са казали, следваща стъпка…)" rows={3}
              style={{ border: '1.5px solid #e5e7eb', borderRadius: 8, padding: 9, fontFamily: 'inherit', fontSize: 13, resize: 'vertical' }} />
            <input value={value} onChange={e => setValue(e.target.value)} onBlur={() => patch({ order_value: value === '' ? null : Number(value) })}
              placeholder="Сума на поръчка €" inputMode="decimal" style={{ border: '1.5px solid #e5e7eb', borderRadius: 8, padding: 9, fontFamily: 'inherit', fontSize: 13 }} />
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button onClick={copy} style={btn}>{copied ? '✓ Копирано' : '📋 Копирай скрипта за разговор'}</button>
            <button disabled={busy} style={{ ...btn, color: '#991b1b' }}
              onClick={async () => { if (!confirm('Да изтрия ли тази заявка?')) return; const r = await fetch(`/api/offers/${o.id}`, { method: 'DELETE' }); if (r.ok) onChanged({ ...o, status: '__deleted' as Status }) }}>🗑 Изтрий</button>
          </div>
        </div>
      )}
    </div>
  )
}

export function OffersTab() {
  const [offers, setOffers] = useState<Offer[]>([])
  const [counts, setCounts] = useState<Record<string, number>>({ all: 0 })
  const [wonValue, setWonValue] = useState(0)
  const [filter, setFilter] = useState<'all' | Status>('all')
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showTest, setShowTest] = useState(false)

  const load = useCallback(() => {
    setLoading(true); setError('')
    fetch(showTest ? '/api/offers?includeInternal=1' : '/api/offers', { cache: 'no-store' })
      .then(async r => { const d = await r.json().catch(() => ({})); if (!r.ok || d.error) throw new Error(d.error || `HTTP ${r.status}`); return d })
      .then(d => { setOffers(d.offers || []); setCounts(d.counts || { all: 0 }); setWonValue(d.wonValue || 0) })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false))
  }, [showTest])
  useEffect(() => { load() }, [load])

  const onChanged = (n: Offer) => {
    if ((n.status as string) === '__deleted') { setOffers(p => p.filter(x => x.id !== n.id)); load(); return }
    setOffers(p => p.map(x => (x.id === n.id ? n : x))); load()
  }

  // приоритет: чакащите нови → купували преди → повече декари → по-скорошни
  const shown = useMemo(() => offers.filter(o =>
    (filter === 'all' || o.status === filter) &&
    (!q.trim() || (o.name + ' ' + o.phone + ' ' + (o.crops || []).join(' ')).toLowerCase().includes(q.trim().toLowerCase()))
  ).sort((a, b) =>
    Number(b.status === 'new') - Number(a.status === 'new') ||
    Number(!!b.history?.orders) - Number(!!a.history?.orders) ||
    Number(b.area_dka || 0) - Number(a.area_dka || 0) ||
    b.created_at.localeCompare(a.created_at)), [offers, filter, q])

  const today = offers.filter(o => new Date(o.created_at).toDateString() === new Date().toDateString()).length
  const called = (counts.all || 0) - (counts.new || 0)
  const rate = counts.all ? Math.round((called / counts.all) * 100) : 0

  return (
    <div style={{ padding: '16px 14px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>📞 Оферти — Atlas Terra</h1>
          <p style={{ fontSize: 13, color: 'var(--muted)', marginTop: 2 }}>Заявки от страницата /oferta · звънни бързо — първите 5 минути са най-важни</p>
        </div>
        <label style={{ fontSize: 13, display: 'flex', gap: 6, alignItems: 'center', marginLeft: 'auto', cursor: 'pointer' }}>
          <input type="checkbox" checked={showTest} onChange={e => setShowTest(e.target.checked)} />
          Покажи и тестовите
        </label>
        <button onClick={load} style={btn}>🔄 Обнови</button>
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
        {[
          { l: 'Нови (чакат)', v: counts.new || 0, c: '#b45309' }, { l: 'Днес', v: today, c: '#0ea5e9' },
          { l: 'Обработени', v: `${rate}%`, c: '#7c3aed' }, { l: 'Спечелени', v: counts.won || 0, c: '#16a34a' },
          { l: 'Сума спечелени', v: eur(wonValue), c: '#16a34a' },
        ].map(s => (
          <div key={s.l} style={{ ...card, flex: '1 1 130px' }}>
            <div style={{ fontSize: 22, fontWeight: 800, color: s.c }}>{s.v}</div>
            <div style={{ fontSize: 12, color: '#6b7280' }}>{s.l}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12, alignItems: 'center' }}>
        {FILTERS.map(f => (
          <button key={f.id} onClick={() => setFilter(f.id)}
            style={{ ...btn, borderRadius: 99, background: filter === f.id ? '#1b4332' : '#fff', color: filter === f.id ? '#fff' : '#374151', borderColor: filter === f.id ? '#1b4332' : '#e5e7eb' }}>
            {f.label}{f.id === 'all' ? ` (${counts.all || 0})` : counts[f.id] ? ` (${counts[f.id]})` : ''}
          </button>
        ))}
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Търси име, телефон, култура…"
          style={{ marginLeft: 'auto', border: '1.5px solid #e5e7eb', borderRadius: 8, padding: '7px 10px', fontFamily: 'inherit', fontSize: 13, minWidth: 200 }} />
      </div>

      {loading && <div style={{ padding: 30, textAlign: 'center', color: '#6b7280' }}>Зарежда...</div>}
      {error && (
        <div style={{ padding: 14, background: '#fef2f2', color: '#b91c1c', borderRadius: 10, fontSize: 13.5 }}>
          Грешка: {error}{/offer_requests|relation|schema cache/i.test(error) ? ' — пусни sql/03_offer_requests.sql в Supabase.' : ''}
        </div>
      )}
      {!loading && !error && shown.length === 0 && <div style={{ padding: 30, textAlign: 'center', color: '#9ca3af' }}>Още няма заявки.</div>}
      <div style={{ display: 'grid', gap: 10 }}>{shown.map(o => <OfferRow key={o.id + o.status} o={o} onChanged={onChanged} />)}</div>
    </div>
  )
}
