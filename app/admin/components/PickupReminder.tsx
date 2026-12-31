'use client'
// app/admin/components/PickupReminder.tsx — v1
// Бутон „📮 Напомни“ в поръчката: имейл (ако има) или копиране на текста за SMS/Viber.

import { useState } from 'react'
import { toast } from '@/components/ui/Toast'

interface Info { email: string | null; sms: string; history: { kind: string; success: boolean; sent_at: string }[] }

const btn: React.CSSProperties = { padding: '8px 12px', borderRadius: 8, border: '1px solid #e5e7eb', background: '#fff', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 700 }

export function PickupReminder({ orderId }: { orderId: string }) {
  const [open, setOpen] = useState(false)
  const [info, setInfo] = useState<Info | null>(null)
  const [busy, setBusy] = useState(false)

  const load = async () => {
    const res = await fetch(`/api/orders/${orderId}/remind`, { cache: 'no-store' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || 'Грешка')
    setInfo(data)
  }

  const show = async () => {
    setOpen(true); setInfo(null)
    try { await load() } catch (e: any) { toast.error(e.message); setOpen(false) }
  }

  const post = async (channel: 'email' | 'copy') => {
    const res = await fetch(`/api/orders/${orderId}/remind`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ channel }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || 'Грешка')
    if (data.logged === false) toast.error('Не се записа в историята (пусни SQL файла)')
  }

  const sendMail = async () => {
    setBusy(true)
    try { await post('email'); toast.success('Напомнянето е пратено'); await load() }
    catch (e: any) { toast.error(e.message) }
    finally { setBusy(false) }
  }

  const copy = async () => {
    if (!info) return
    try { await navigator.clipboard.writeText(info.sms) }
    catch { window.prompt('Копирай текста:', info.sms); return }
    toast.success('Текстът е копиран')
    try { await post('copy'); await load() } catch (e: any) { toast.error(e.message) }
  }

  const sent = info?.history.filter(h => h.success) || []

  return (
    <>
      <button className="act" onClick={show} style={{ background: '#fff7ed', color: '#c2410c', borderColor: '#fed7aa' }} title="Напомни за непотърсена пратка">📮 Напомни</button>
      {open && (
        <div onClick={e => { e.stopPropagation(); if (e.target === e.currentTarget) setOpen(false) }}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.35)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ background: '#fff', borderRadius: 14, padding: 18, width: '100%', maxWidth: 420 }}>
            <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 10 }}>📮 Напомняне за пратка</div>
            {!info ? <div style={{ color: '#9ca3af', fontSize: 13 }}>Зареждане…</div> : (
              <>
                <div style={{ fontSize: 13, background: '#f9fafb', borderRadius: 8, padding: 10, marginBottom: 10 }}>{info.sms}</div>
                <div style={{ fontSize: 12, color: sent.length ? '#c2410c' : '#9ca3af', marginBottom: 12 }}>
                  {sent.length
                    ? `Вече напомнено ${sent.length} път(и), последно ${new Date(sent[0].sent_at).toLocaleString('bg-BG')} (${sent[0].kind === 'pickup_reminder' ? 'имейл' : 'копиран текст'})`
                    : 'Още не е напомняно.'}
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {info.email && <button style={{ ...btn, background: '#1b4332', color: '#fff' }} disabled={busy} onClick={sendMail}>✉️ Прати имейл до {info.email}</button>}
                  <button style={btn} onClick={copy}>📋 Копирай за SMS/Viber</button>
                  <button style={btn} onClick={() => setOpen(false)}>Затвори</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  )
}
