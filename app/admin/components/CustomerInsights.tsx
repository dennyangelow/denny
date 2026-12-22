'use client'
// app/admin/components/CustomerInsights.tsx — v4
// ✅ v4: панел "Връщащи се клиенти по канал" (канал = utm_source на първата поръчка): клиенти, върнали се, %, LTV.
//    Стари поръчки без източник се показват отделно и не се сравняват; под 30 клиента с известен източник —
//    предупреждение, а процентите се затъмняват. CSV с всички клиенти има колона "Източник".
// ✅ v3: панел "Кохорти" (месец на първата поръчка → % върнали се), експорт на ВСИЧКИ клиенти (CSV за кампания),
//    предупреждение колко клиента имат имейл.
// ✅ v2: етикети "общо" / "следва периода", лента "Последните 30 дни", списък "Кандидати за втора покупка" + CSV.
// Секция "Клиенти" в Analytics: нови спрямо повтарящи се, % повтарящи, време до втора поръчка, LTV.
// Данните идват от computeCustomerStats() (./customerStats) — тук е само визуализация.
// Нарочно самостоятелен (не импортира от AnalyticsTab), за да няма кръгова зависимост.

import { useState } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts'
import { type CustomerStats, CANDIDATE_MIN_DAYS, CANDIDATE_MAX_DAYS } from './customerStats'

interface Props {
  stats:       CustomerStats
  rangeLabel:  string
  formatPrice: (n: number) => string
}

function Tile({ icon, label, value, sub, color, bg, border }: {
  icon: string; label: string; value: string; sub?: string; color: string; bg: string; border: string
}) {
  return (
    <div style={{ background: bg, border: `1px solid ${border}`, borderRadius: 13, padding: '14px 16px', minWidth: 0 }}>
      <div style={{ fontSize: 16, marginBottom: 6 }}>{icon}</div>
      <div style={{ fontSize: 22, fontWeight: 900, color, letterSpacing: '-.02em', lineHeight: 1.15 }}>{value}</div>
      <div style={{ fontSize: 11, color: '#6b7280', marginTop: 3, fontWeight: 600 }}>{label}</div>
      {sub && <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4, paddingTop: 4, borderTop: `1px solid ${border}`, lineHeight: 1.4 }}>{sub}</div>}
    </div>
  )
}

function Panel({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div style={{ background: '#fff', border: '1px solid #e8eaed', borderRadius: 14, overflow: 'hidden', minWidth: 0 }}>
      <div style={{ padding: '13px 18px', borderBottom: '1px solid #f3f4f6', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <h3 style={{ fontSize: 13, fontWeight: 700, margin: 0, color: '#111' }}>{title}</h3>
        {subtitle && <span style={{ fontSize: 11, color: '#94a3b8' }}>{subtitle}</span>}
      </div>
      <div style={{ padding: '14px 18px' }}>{children}</div>
    </div>
  )
}

const fmtPct = (n: number) => `${n.toFixed(1).replace('.0', '')}%`
const fmtDays = (n: number | null) => (n == null ? '—' : `${Math.round(n)} дни`)

function csvCell(v: string | number) {
  const t = String(v ?? '')
  return /[",\n;]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
}

function downloadCsv(name: string, lines: (string | number)[][]) {
  const csv = '\uFEFF' + lines.map(r => r.map(csvCell).join(';')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function exportAllCustomersCsv(rows: CustomerStats['customerList']) {
  downloadCsv('vsichki-klienti', [
    ['Име', 'Телефон', 'Имейл', 'Град', 'Източник', 'Поръчки', 'Първа поръчка', 'Последна поръчка', 'Дни от последната', 'Общо похарчено'],
    ...rows.map(c => [c.name, c.phone, c.email, c.city, c.source || '—', c.orders, c.firstDate, c.lastDate, c.daysSinceLast, c.total.toFixed(2)]),
  ])
}

function exportCandidatesCsv(rows: CustomerStats['candidates']) {
  const head = ['Име', 'Телефон', 'Имейл', 'Град', 'Дни от доставката', 'Дата на поръчката', 'Сума']
  const lines = [head, ...rows.map(c => [c.name, c.phone, c.email, c.city, c.daysSince, c.date, c.total.toFixed(2)])]
  const csv = '\uFEFF' + lines.map(r => r.map(csvCell).join(';')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `kandidati-vtora-pokupka-${new Date().toISOString().slice(0, 10)}.csv`
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function CustomerInsights({ stats: s, rangeLabel, formatPrice }: Props) {
  const [showAll, setShowAll] = useState(false)
  if (s.totalCustomers === 0) {
    return (
      <div style={{ padding: 24, background: '#f9fafb', borderRadius: 12, border: '1px dashed #e5e7eb', textAlign: 'center', fontSize: 13, color: '#9ca3af' }}>
        Още няма завършени поръчки, от които да се изчислят клиентски метрики.
      </div>
    )
  }

  const maxDist = Math.max(...s.distribution.map(d => d.count), 1)
  const hasSecond = s.medianDaysToSecond != null

  return (
    <div>
      <style>{`
        .ci-tiles { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; margin-bottom:14px }
        .ci-grid  { display:grid; grid-template-columns:1fr 1fr; gap:14px; margin-bottom:14px; min-width:0 }
        @media(max-width:900px){ .ci-tiles{ grid-template-columns:1fr 1fr } }
        @media(max-width:700px){ .ci-grid{ grid-template-columns:1fr } }
        @media(max-width:360px){ .ci-tiles{ grid-template-columns:1fr } }
      `}</style>

      {s.lowData && (
        <div style={{ marginBottom: 12, padding: '8px 12px', background: '#fff7ed', borderRadius: 8, border: '1px solid #fed7aa', fontSize: 12, color: '#92400e' }}>
          ⚠️ Малко данни (под 30 клиента) — процентите още не са надеждни.
        </div>
      )}

      <div style={{ marginBottom: 10, padding: '8px 14px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, fontSize: 12, color: '#475569', lineHeight: 1.6 }}>
        🗓️ <strong>Последните 30 дни:</strong>{' '}
        {s.last30.customers
          ? <>{s.last30.customers} клиенти, от които {s.last30.returning} повтарящи ({fmtPct(s.last30.rate)}) · оборот {formatPrice(s.last30.revenue)}</>
          : 'няма поръчки'}
        <span style={{ color: '#94a3b8' }}> · плочките по-долу с „цялата история“ не зависят от избрания период</span>
      </div>

      <div className="ci-tiles">
        <Tile icon="🔁" label="Повтарящи се клиенти · цялата история" value={fmtPct(s.repeatRate)}
          sub={`${s.repeatCustomers.toLocaleString()} от ${s.totalCustomers.toLocaleString()} клиенти са купували 2+ пъти`}
          color="#16a34a" bg="#f0fdf4" border="#bbf7d0" />
        <Tile icon="📅" label={`Повтарящи · избран период: ${rangeLabel}`} value={s.customersInRange ? fmtPct(s.rangeRate) : '—'}
          sub={s.customersInRange
            ? `${s.returningInRange} повтарящи · ${s.newInRange} нови${s.lowRangeData ? ' · малко данни' : ''}`
            : 'Няма поръчки в периода'}
          color="#0ea5e9" bg="#eff6ff" border="#bfdbfe" />
        <Tile icon="⏱️" label="До втора поръчка (медиана) · цялата история" value={fmtDays(s.medianDaysToSecond)}
          sub={hasSecond ? `средно ${fmtDays(s.avgDaysToSecond)} · ${s.avgOrdersPerCustomer.toFixed(2)} поръчки/клиент` : 'Още няма повтарящи се клиенти'}
          color="#f59e0b" bg="#fffbeb" border="#fde68a" />
        <Tile icon="💎" label="Средна стойност на клиент (LTV) · цялата история" value={formatPrice(s.avgLtv)}
          sub={`повтарящи ${formatPrice(s.repeatLtv)} · еднократни ${formatPrice(s.singleLtv)}`}
          color="#8b5cf6" bg="#faf5ff" border="#e9d5ff" />
      </div>

      <div className="ci-grid">
        <Panel title="📊 Поръчки по месеци" subtitle="нови vs повтарящи се клиенти">
          {s.monthly.length === 0 ? (
            <div style={{ fontSize: 13, color: '#9ca3af', textAlign: 'center', padding: 24 }}>Няма данни</div>
          ) : (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={s.monthly}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#94a3b8' }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} tickLine={false} axisLine={false} width={32} allowDecimals={false} />
                <Tooltip contentStyle={{ border: '1px solid #e5e7eb', borderRadius: 8, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="newOrders" name="Нови клиенти" stackId="a" fill="#0ea5e9" />
                <Bar dataKey="returningOrders" name="Повтарящи" stackId="a" fill="#16a34a" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </Panel>

        <Panel title="🧮 Колко пъти купуват" subtitle={`${fmtPct(s.repeatRevenueShare)} от прихода е от повтарящи`}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
            {s.distribution.map((d, i) => (
              <div key={d.label}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                  <span style={{ color: '#374151', fontWeight: 600 }}>{d.label}</span>
                  <span style={{ color: '#6b7280' }}>
                    <strong style={{ color: '#111' }}>{d.count.toLocaleString()}</strong> · {fmtPct(s.totalCustomers ? (d.count / s.totalCustomers) * 100 : 0)}
                  </span>
                </div>
                <div style={{ height: 8, background: '#f3f4f6', borderRadius: 99, overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${(d.count / maxDist) * 100}%`, borderRadius: 99, background: i === 0 ? '#94a3b8' : '#16a34a', transition: 'width .5s ease' }} />
                </div>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      <div style={{ marginBottom: 14 }}>
        <Panel title="📞 Кандидати за втора покупка"
          subtitle={`${s.candidates.length} клиента · 1 доставена поръчка отпреди ${CANDIDATE_MIN_DAYS}–${CANDIDATE_MAX_DAYS} дни`}>
          {s.candidates.length === 0 ? (
            <div style={{ fontSize: 13, color: '#9ca3af', textAlign: 'center', padding: 16 }}>
              Няма клиенти в този прозорец (поръчка отпреди {CANDIDATE_MIN_DAYS}–{CANDIDATE_MAX_DAYS} дни, още без втора).
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, color: '#6b7280' }}>Най-скорошните първо — те са най-близо до типичния момент за втора покупка.</span>
                <button type="button" onClick={() => exportCandidatesCsv(s.candidates)}
                  style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #bbf7d0', background: '#f0fdf4', color: '#166534', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  ⬇️ Експорт CSV
                </button>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', color: '#94a3b8', fontSize: 11 }}>
                      <th style={{ padding: '4px 8px' }}>Клиент</th>
                      <th style={{ padding: '4px 8px' }}>Телефон</th>
                      <th style={{ padding: '4px 8px' }}>Град</th>
                      <th style={{ padding: '4px 8px', textAlign: 'right' }}>Преди</th>
                      <th style={{ padding: '4px 8px', textAlign: 'right' }}>Сума</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(showAll ? s.candidates : s.candidates.slice(0, 10)).map((c, i) => (
                      <tr key={`${c.phone}-${i}`} style={{ borderTop: '1px solid #f3f4f6' }}>
                        <td style={{ padding: '6px 8px', fontWeight: 600, color: '#111' }}>{c.name || '—'}</td>
                        <td style={{ padding: '6px 8px' }}>{c.phone ? <a href={`tel:${c.phone}`} style={{ color: '#0ea5e9', textDecoration: 'none' }}>{c.phone}</a> : '—'}</td>
                        <td style={{ padding: '6px 8px', color: '#6b7280' }}>{c.city || '—'}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right', color: '#6b7280' }}>{c.daysSince} дни</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 700 }}>{formatPrice(c.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {s.candidates.length > 10 && (
                <button type="button" onClick={() => setShowAll(v => !v)}
                  style={{ marginTop: 8, background: 'none', border: 'none', color: '#0ea5e9', fontSize: 12, fontWeight: 700, cursor: 'pointer', padding: 0 }}>
                  {showAll ? 'Покажи по-малко' : `Покажи всички ${s.candidates.length}`}
                </button>
              )}
            </>
          )}
        </Panel>
      </div>

      <div className="ci-grid">
        <Panel title="🧪 Кохорти по месец на първата поръчка" subtitle="колко от тях са купили повторно">
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ textAlign: 'left', color: '#94a3b8', fontSize: 11 }}>
                  <th style={{ padding: '4px 8px' }}>Месец</th>
                  <th style={{ padding: '4px 8px', textAlign: 'right' }}>Клиенти</th>
                  <th style={{ padding: '4px 8px', textAlign: 'right' }}>Върнали се</th>
                  <th style={{ padding: '4px 8px', width: '38%' }}>%</th>
                </tr>
              </thead>
              <tbody>
                {s.cohorts.map(c => (
                  <tr key={c.label} style={{ borderTop: '1px solid #f3f4f6' }}>
                    <td style={{ padding: '6px 8px', fontWeight: 600 }}>{c.label}</td>
                    <td style={{ padding: '6px 8px', textAlign: 'right' }}>{c.customers}</td>
                    <td style={{ padding: '6px 8px', textAlign: 'right' }}>{c.returned}</td>
                    <td style={{ padding: '6px 8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <div style={{ flex: 1, height: 7, background: '#f3f4f6', borderRadius: 99, overflow: 'hidden' }}>
                          <div style={{ height: '100%', width: `${Math.min(100, c.rate * 2.5)}%`, background: '#16a34a', borderRadius: 99 }} />
                        </div>
                        <span style={{ fontSize: 11, color: '#374151', minWidth: 38, textAlign: 'right' }}>{fmtPct(c.rate)}</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 8, fontSize: 11, color: '#94a3b8', lineHeight: 1.5 }}>
            Внимание: по-новите месеци имат по-малко време да се върнат (типично ~38 дни), затова ниският процент там не значи, че са по-лоши.
          </div>
        </Panel>

        <Panel title="📣 Всички клиенти (за кампания)" subtitle={`${s.totalCustomers.toLocaleString()} клиента`}>
          <div style={{ fontSize: 12.5, color: '#374151', lineHeight: 1.65 }}>
            Само <strong>{s.withEmail.toLocaleString()}</strong> от {s.totalCustomers.toLocaleString()} клиента ({fmtPct(s.totalCustomers ? (s.withEmail / s.totalCustomers) * 100 : 0)}) са оставили имейл —
            останалите се достигат само по <strong>телефон / SMS / Viber</strong>. Затова автоматизациите по имейл ще стигнат до малка част от тях.
          </div>
          <button type="button" onClick={() => exportAllCustomersCsv(s.customerList)}
            style={{ marginTop: 12, padding: '8px 14px', borderRadius: 8, border: '1px solid #bbf7d0', background: '#f0fdf4', color: '#166534', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
            ⬇️ Експорт на всички клиенти (CSV)
          </button>
          <div style={{ marginTop: 8, fontSize: 11, color: '#94a3b8' }}>Име, телефон, имейл, град, брой поръчки, последна поръчка, общо похарчено — подходящо за SMS/Viber кампания преди сезона.</div>
        </Panel>
      </div>

      {/* ── По канал ── */}
      <div style={{ marginBottom: 14 }}>
        <Panel title="🧭 Връщащи се клиенти по канал" subtitle="канал = откъде е дошла ПЪРВАТА им поръчка">
          {s.channels.length === 0 ? (
            <div style={{ fontSize: 12.5, color: '#6b7280', lineHeight: 1.65 }}>
              Още няма поръчки с известен източник. Проследяването е ново — данни ще се трупат с всяка нова поръчка
              ({s.channelUnknown.toLocaleString()} клиента са от преди това и остават „без данни“).
            </div>
          ) : (
            <>
              {s.lowChannelData && (
                <div style={{ marginBottom: 10, padding: '8px 12px', background: '#fff7ed', borderRadius: 8, border: '1px solid #fed7aa', fontSize: 12, color: '#92400e' }}>
                  ⚠️ Само {s.channelKnown} клиента с известен източник (трябват поне 30) — процентите са ориентировъчни, не правете изводи.
                </div>
              )}
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', color: '#94a3b8', fontSize: 11 }}>
                      <th style={{ padding: '4px 8px' }}>Канал</th>
                      <th style={{ padding: '4px 8px', textAlign: 'right' }}>Клиенти</th>
                      <th style={{ padding: '4px 8px', textAlign: 'right' }}>Върнали се</th>
                      <th style={{ padding: '4px 8px', textAlign: 'right' }}>%</th>
                      <th style={{ padding: '4px 8px', textAlign: 'right' }}>LTV</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.channels.map(c => (
                      <tr key={c.source} style={{ borderTop: '1px solid #f3f4f6', opacity: s.lowChannelData || c.customers < 5 ? 0.6 : 1 }}>
                        <td style={{ padding: '6px 8px', fontWeight: 600 }}>{c.source}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right' }}>{c.customers}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right' }}>{c.returned}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right' }}>{c.customers < 5 ? '—' : fmtPct(c.rate)}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right' }}>{formatPrice(c.ltv)}</td>
                      </tr>
                    ))}
                    {s.channelUnknown > 0 && (
                      <tr style={{ borderTop: '1px solid #f3f4f6', color: '#9ca3af' }}>
                        <td style={{ padding: '6px 8px' }}>без данни (стари поръчки)</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right' }}>{s.channelUnknown}</td>
                        <td colSpan={3} style={{ padding: '6px 8px', textAlign: 'right', fontSize: 11 }}>не се сравнява</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div style={{ marginTop: 8, fontSize: 11, color: '#94a3b8', lineHeight: 1.5 }}>
                Новите клиенти още нямат време да се върнат (типично ~38 дни), затова в началото „върнали се“ ще е ниско за всички канали.
                Канали с под 5 клиента не показват процент.
              </div>
            </>
          )}
        </Panel>
      </div>

      {hasSecond && (
        <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 12, padding: '12px 16px', fontSize: 12.5, color: '#166534', lineHeight: 1.65 }}>
          💡 <strong>Кога купуват втори път:</strong> {fmtPct(s.secondWithin.d30)} от повтарящите — до 30 дни,{' '}
          {fmtPct(s.secondWithin.d60)} — до 60 дни, {fmtPct(s.secondWithin.d90)} — до 90 дни (медиана {fmtDays(s.medianDaysToSecond)}).
          Това е най-добрият прозорец за автоматично писмо „повторна покупка“.
        </div>
      )}
    </div>
  )
}
