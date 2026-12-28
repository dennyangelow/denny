'use client'
// app/admin/components/EmailProviderCard.tsx — v1
// Избор на доставчик (Brevo / Amazon SES) и тестово писмо.

import { useEffect, useState } from 'react'
import { toast } from '@/components/ui/Toast'

type Provider = 'brevo' | 'ses'
interface Info { provider: Provider; configured: { brevo: boolean; ses: boolean; brevoWebhook: boolean } }

const NAMES: Record<Provider, string> = { brevo: 'Brevo', ses: 'Amazon SES' }

export function EmailProviderCard({ onProvider }: { onProvider?: (name: string) => void }) {
  const [info, setInfo] = useState<Info | null>(null)
  const [to,   setTo]   = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    fetch('/api/admin/email-provider', { cache: 'no-store' })
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d) { setInfo(d); onProvider?.(NAMES[d.provider as Provider]) } })
      .catch(() => toast.error('Не мога да прочета доставчика на имейли'))
  }, [])

  const post = async (body: object) => {
    setBusy(true)
    try {
      const res = await fetch('/api/admin/email-provider', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { toast.error(d.error || 'Грешка'); return false }
      return true
    } catch { toast.error('Грешка при връзката'); return false }
    finally { setBusy(false) }
  }

  const switchTo = async (p: Provider) => {
    if (!info || p === info.provider) return
    if (!window.confirm(`Всички имейли ще тръгват през ${NAMES[p]}. Продължаваме?`)) return
    if (await post({ action: 'set', provider: p })) {
      setInfo({ ...info, provider: p })
      onProvider?.(NAMES[p])
      toast.success(`Активен доставчик: ${NAMES[p]}`)
    }
  }

  const test = async (p: Provider) => {
    if (await post({ action: 'test', provider: p, to })) toast.success(`Тестът през ${NAMES[p]} е приет — провери пощата`)
  }

  return (
    <div style={{ background: '#fff', border: '1px solid var(--border)', borderRadius: 14, padding: 20 }}>
      <h2 style={{ fontSize: 14, fontWeight: 700, margin: '0 0 4px' }}>📮 Доставчик на имейли</h2>
      <p style={{ fontSize: 11.5, color: '#9ca3af', margin: '0 0 12px', lineHeight: 1.5 }}>
        Важи за всички писма: поръчки, автоматизации, кампании.
      </p>
      {!info ? <p style={{ fontSize: 12, color: '#6b7280' }}>Зарежда…</p> : (
        <>
          <input type="email" value={to} onChange={e => setTo(e.target.value)} placeholder="Имейл за тест"
            style={{ width: '100%', padding: '9px 12px', border: '1.5px solid #e5e7eb', borderRadius: 9, fontSize: 16, marginBottom: 10 }} />
          {(['brevo', 'ses'] as Provider[]).map(p => {
            const ready = info.configured[p]
            const active = info.provider === p
            return (
              <div key={p} style={{ display: 'flex', alignItems: 'center', gap: 8, border: `1.5px solid ${active ? '#16a34a' : '#e5e7eb'}`, background: active ? '#f0fdf4' : '#fff', borderRadius: 10, padding: '8px 10px', marginBottom: 8 }}>
                <label style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, cursor: ready ? 'pointer' : 'default' }}>
                  <input type="radio" name="email-provider" checked={active} disabled={busy || !ready} onChange={() => switchTo(p)} />
                  <span>{NAMES[p]}{!ready && <span style={{ color: '#b91c1c', fontWeight: 500 }}> · няма ключ</span>}</span>
                </label>
                <button type="button" onClick={() => test(p)} disabled={busy || !ready || !to}
                  style={{ border: '1px solid #e5e7eb', background: '#fff', borderRadius: 8, padding: '6px 10px', fontSize: 12, cursor: 'pointer', opacity: busy || !ready || !to ? .5 : 1 }}>
                  Тест
                </button>
              </div>
            )
          })}
          {info.configured.brevo && !info.configured.brevoWebhook && (
            <p style={{ fontSize: 11.5, color: '#92400e', margin: 0, lineHeight: 1.5 }}>
              ⚠️ Липсва BREVO_WEBHOOK_SECRET — отварянията, върнатите писма и оплакванията не се отчитат.
            </p>
          )}
        </>
      )}
    </div>
  )
}
