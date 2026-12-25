'use client'
// app/admin/components/CallQueueCard.tsx — v2: записва обажданията, обновява се, показва грешки
import { useState, useEffect, useCallback } from 'react'
import { CallButtons, CHANGED, btn } from './CallButtons'

export interface CallQueueEntry {
  customer_id: string; name: string | null; phone_raw: string
  next_contact_date: string; days_overdue: number; last_note: string | null
}

export function CallQueueCard({ onOpenCustomer, maxVisible = 5 }: {
  onOpenCustomer?: (phone: string) => void
  maxVisible?: number
}) {
  const [queue, setQueue] = useState<CallQueueEntry[]>([])
  const [failed, setFailed] = useState(false)

  const load = useCallback(() => {
    fetch('/api/customers/call-queue', { cache: 'no-store' })
      .then(r => { if (!r.ok) throw new Error(); return r.json() })
      .then(d => { setQueue(d.queue || []); setFailed(false) })
      .catch(() => setFailed(true))
  }, [])

  useEffect(() => {
    load()
    window.addEventListener(CHANGED, load)
    return () => window.removeEventListener(CHANGED, load)
  }, [load])

  if (failed) return (
    <div style={{ marginBottom: 14, fontSize: 13, color: '#991b1b' }}>
      Списъкът за звънене не се зареди. <button style={btn} onClick={load}>Опитай пак</button>
    </div>
  )
  if (!queue.length) return null

  return (
    <div style={{ marginBottom: 14, background: '#fff', border: '1px solid #fde68a', borderRadius: 12, padding: 12 }}>
      <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 6 }}>За звънене днес ({queue.length})</div>
      {queue.slice(0, maxVisible).map(c => (
        <div key={c.customer_id} style={{ display: 'flex', gap: 8, padding: '6px 0', borderTop: '1px solid #f3f4f6', flexWrap: 'wrap' }}>
          <div onClick={() => onOpenCustomer?.(c.phone_raw)} style={{ flex: 1, minWidth: 160, cursor: 'pointer', fontSize: 13 }}>
            <strong>{c.name || 'Клиент'}</strong> {c.phone_raw}
            {c.days_overdue > 0 && <span style={{ color: '#991b1b' }}> (просрочено {c.days_overdue} д)</span>}
            {c.last_note && <div style={{ fontSize: 11, color: '#6b7280' }}>{c.last_note}</div>}
          </div>
          <CallButtons phone={c.phone_raw} name={c.name} />
        </div>
      ))}
      {queue.length > maxVisible && <div style={{ fontSize: 12, color: '#6b7280' }}>Още {queue.length - maxVisible} в „За звънене“</div>}
    </div>
  )
}
