'use client'
// app/admin/components/CustomerInsights.tsx — v1
// Секция "Клиенти" в Analytics: нови спрямо повтарящи се, % повтарящи, време до втора поръчка, LTV.
// Данните идват от computeCustomerStats() (./customerStats) — тук е само визуализация.
// Нарочно самостоятелен (не импортира от AnalyticsTab), за да няма кръгова зависимост.

import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts'
import type { CustomerStats } from './customerStats'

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

export function CustomerInsights({ stats: s, rangeLabel, formatPrice }: Props) {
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

      <div className="ci-tiles">
        <Tile icon="🔁" label="Повтарящи се клиенти (общо)" value={fmtPct(s.repeatRate)}
          sub={`${s.repeatCustomers.toLocaleString()} от ${s.totalCustomers.toLocaleString()} клиенти са купували 2+ пъти`}
          color="#16a34a" bg="#f0fdf4" border="#bbf7d0" />
        <Tile icon="📅" label={`Повтарящи в периода (${rangeLabel})`} value={s.customersInRange ? fmtPct(s.rangeRate) : '—'}
          sub={s.customersInRange
            ? `${s.returningInRange} повтарящи · ${s.newInRange} нови${s.lowRangeData ? ' · малко данни' : ''}`
            : 'Няма поръчки в периода'}
          color="#0ea5e9" bg="#eff6ff" border="#bfdbfe" />
        <Tile icon="⏱️" label="До втора поръчка (медиана)" value={fmtDays(s.medianDaysToSecond)}
          sub={hasSecond ? `средно ${fmtDays(s.avgDaysToSecond)} · ${s.avgOrdersPerCustomer.toFixed(2)} поръчки/клиент` : 'Още няма повтарящи се клиенти'}
          color="#f59e0b" bg="#fffbeb" border="#fde68a" />
        <Tile icon="💎" label="Средна стойност на клиент (LTV)" value={formatPrice(s.avgLtv)}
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
