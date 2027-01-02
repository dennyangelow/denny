'use client'
import { useState } from 'react'
import { toast } from '@/components/ui/Toast'

export const OUTCOMES: Record<string, string> = {
  answered: 'Вдигна', no_answer: 'Не вдигна', callback: 'Обратно обаждане', not_interested: 'Не се интересува',
}
export const CHANGED = 'customers:changed'
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' })
export const bgDay = (plus = 0) => dayFmt.format(new Date(Date.now() + plus * 86_400_000))

export const btn: React.CSSProperties = {
  fontSize: 12, fontWeight: 600, background: '#fff', border: '1px solid #e5e7eb', borderRadius: 8,
  padding: '6px 10px', cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'none', color: '#111827',
}

/** 📞 → резултат → кога пак. Всичко се записва наведнъж. */
export function CallButtons({ phone, name, email, city }: { phone: string; name?: string | null; email?: string | null; city?: string | null }) {
  const [step, setStep] = useState<string | null>(null)   // null | 'outcome' | избран резултат
  const [busy, setBusy] = useState(false)

  const save = async (outcome: string, next: string | null) => {
    setBusy(true)
    try {
      const res = await fetch('/api/customers/log-call', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, name, email, city, outcome, next_contact_date: next }),
      })
      if (!res.ok) throw new Error()
      toast.success('Обаждането е записано')
      setStep(null)
      window.dispatchEvent(new Event(CHANGED))
    } catch { toast.error('Обаждането не се записа') }
    finally { setBusy(false) }
  }

  return (
    <div onClick={e => e.stopPropagation()} style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
      {!step && <a href={`tel:${phone}`} onClick={() => setStep('outcome')} style={btn} aria-label="Обади се">📞</a>}
      {!step && <button style={btn} onClick={() => setStep('outcome')}>Запиши</button>}
      {step === 'outcome' && Object.entries(OUTCOMES).map(([k, label]) => (
        <button key={k} disabled={busy} style={btn}
          onClick={() => k === 'not_interested' ? save(k, null) : setStep(k)}>{label}</button>
      ))}
      {step && step !== 'outcome' && <>
        <span style={{ fontSize: 12, alignSelf: 'center' }}>Кога пак?</span>
        {([['Утре', 1], ['3 дни', 3], ['7 дни', 7], ['30 дни', 30]] as const).map(([label, d]) => (
          <button key={d} disabled={busy} style={btn} onClick={() => save(step, bgDay(d))}>{label}</button>
        ))}
        <button disabled={busy} style={btn} onClick={() => save(step, null)}>Без дата</button>
      </>}
      {step && <button style={btn} onClick={() => setStep(null)} aria-label="Отказ">✕</button>}
    </div>
  )
}
