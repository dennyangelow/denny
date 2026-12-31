'use client'
// app/admin/components/SystemEmails.tsx — v1
// Всички писма на един екран: системните (ключ, редакция, преглед, тест) и сериите (спри/пусни).

import { useEffect, useRef, useState } from 'react'
import { toast } from '@/components/ui/Toast'

interface SysEmail {
  key: string; label: string; when: string; to: string; manual: boolean
  vars: [string, string][]; enabled: boolean; custom: boolean
  subject: string; body: string; sms: string | null
}
interface Flow { id: string; name: string; trigger_type: string; active: boolean; steps: { active: boolean }[] }

const TRIGGERS: Record<string, string> = {
  naruchnik_download: 'След изтеглен наръчник',
  order_placed: 'Изпратена, но недоставена поръчка (24ч+)',
  cart_abandoned: 'Изоставена количка (2ч+)',
  order_delivered: 'След доставена поръчка',
}

const card: React.CSSProperties = { border: '1px solid var(--border)', borderRadius: 12, padding: 14, background: '#fff', marginBottom: 10 }
const btn: React.CSSProperties = { padding: '7px 12px', borderRadius: 8, border: '1px solid #e5e7eb', background: '#fff', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 700, color: '#374151' }
const primary: React.CSSProperties = { ...btn, background: '#1b4332', borderColor: '#1b4332', color: '#fff' }
const input: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '9px 11px', borderRadius: 8, border: '1px solid #e5e7eb', fontFamily: 'inherit', fontSize: 13.5 }
const h3: React.CSSProperties = { fontSize: 13, fontWeight: 800, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '.04em', margin: '18px 0 10px' }

function Switch({ on, onClick, disabled }: { on: boolean; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={onClick} disabled={disabled}
      style={{ ...btn, minWidth: 96, flexShrink: 0, background: on ? '#dcfce7' : '#f3f4f6', color: on ? '#166534' : '#6b7280', borderColor: on ? '#bbf7d0' : '#e5e7eb' }}>
      {on ? '● Включено' : '○ Спряно'}
    </button>
  )
}

async function api(method: 'GET' | 'POST', payload?: object) {
  const res = await fetch('/api/system-emails', {
    method, cache: 'no-store', credentials: 'include',
    ...(payload ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : {}),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Грешка')
  return data
}

function Editor({ email, onClose, onSaved }: { email: SysEmail; onClose: () => void; onSaved: () => void }) {
  const [subject, setSubject] = useState(email.subject)
  const [body, setBody] = useState(email.body)
  const [sms, setSms] = useState(email.sms || '')
  const [dirty, setDirty] = useState(false)
  const [preview, setPreview] = useState<{ subject: string; html: string; sms: string | null } | null>(null)
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  const bodyRef = useRef<HTMLTextAreaElement>(null)

  // custom=false → показва се досегашният дизайн; custom=true → твоят текст
  const draft = { key: email.key, subject, body, sms, custom: email.custom || dirty }

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    try { await fn() } catch (e: any) { toast.error(e.message) } finally { setBusy(false) }
  }
  const showPreview = () => run(async () => setPreview(await api('POST', { ...draft, action: 'preview' })))
  useEffect(() => { showPreview() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const insert = (v: string) => {
    const el = bodyRef.current
    const at = el?.selectionStart ?? body.length
    setBody(body.slice(0, at) + `{{${v}}}` + body.slice(el?.selectionEnd ?? at))
    setDirty(true)
  }

  return (
    <div style={{ borderTop: '1px solid #f0f0f0', marginTop: 12, paddingTop: 12 }}>
      {!email.custom && !dirty && (
        <div style={{ fontSize: 12.5, color: '#92400e', background: '#fffbeb', borderRadius: 8, padding: '8px 11px', marginBottom: 10 }}>
          Сега се праща стандартният дизайн (виж прегледа). Ако промениш и запазиш, писмото става по твоя текст.
        </div>
      )}
      <input style={{ ...input, marginBottom: 8 }} value={subject} placeholder="Тема"
        onChange={e => { setSubject(e.target.value); setDirty(true) }} />
      <textarea ref={bodyRef} rows={10} style={{ ...input, resize: 'vertical' }} value={body}
        onChange={e => { setBody(e.target.value); setDirty(true) }} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, margin: '6px 0 10px' }}>
        {email.vars.map(([v, label]) => (
          <button key={v} type="button" style={{ ...btn, padding: '3px 8px', fontSize: 11.5 }} onClick={() => insert(v)}>+ {label}</button>
        ))}
      </div>
      {email.sms !== null && (
        <>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#6b7280', marginBottom: 4 }}>Текст за SMS / Viber (когато клиентът няма имейл)</div>
          <textarea rows={3} style={{ ...input, resize: 'vertical', marginBottom: 10 }} value={sms}
            onChange={e => { setSms(e.target.value); setDirty(true) }} />
        </>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        <button type="button" style={{ ...primary, opacity: busy || !dirty ? 0.45 : 1 }} disabled={busy || !dirty}
          onClick={() => run(async () => { await api('POST', { ...draft, action: 'save' }); toast.success('Запазено'); setDirty(false); onSaved() })}>Запази</button>
        <button type="button" style={btn} disabled={busy} onClick={showPreview}>👁 Преглед</button>
        <input style={{ ...input, width: 220, padding: '7px 10px' }} type="email" placeholder="твоят имейл за тест" value={to} onChange={e => setTo(e.target.value)} />
        <button type="button" style={btn} disabled={busy || !to}
          onClick={() => run(async () => { await api('POST', { ...draft, action: 'test', to }); toast.success('Тестът е пратен') })}>Прати тест</button>
        {email.custom && email.key !== 'guide_delivery' && (
          <button type="button" style={btn} disabled={busy}
            onClick={() => { if (confirm('Да върна стандартното писмо? Твоят текст ще се изтрие.')) run(async () => { await api('POST', { key: email.key, action: 'reset' }); toast.success('Върнато'); onSaved(); onClose() }) }}>↺ Стандартно</button>
        )}
        <button type="button" style={btn} onClick={onClose}>Затвори</button>
      </div>
      {preview && (
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 12.5, marginBottom: 6 }}><strong>Тема:</strong> {preview.subject}</div>
          <iframe title="Преглед" sandbox="" srcDoc={preview.html} style={{ width: '100%', height: 420, border: '1px solid #e5e7eb', borderRadius: 8, background: '#fff' }} />
          {preview.sms && <div style={{ fontSize: 12.5, marginTop: 8, background: '#f5f3ff', borderRadius: 8, padding: 10 }}>{preview.sms}</div>}
        </div>
      )}
    </div>
  )
}

export function SystemEmails({ onOpenAutomations }: { onOpenAutomations: () => void }) {
  const [emails, setEmails] = useState<SysEmail[] | null>(null)
  const [flows, setFlows] = useState<Flow[]>([])
  const [error, setError] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState('')

  const load = async () => {
    try {
      setError('')
      const [sys, wf] = await Promise.all([
        api('GET'),
        fetch('/api/automations/workflows', { cache: 'no-store' }).then(r => (r.ok ? r.json() : { workflows: [] })),
      ])
      setEmails(sys.emails)
      setFlows(wf.workflows || [])
    } catch (e: any) { setError(e.message) }
  }
  useEffect(() => { load() }, [])

  const toggle = async (e: SysEmail) => {
    setBusy(e.key)
    try { await api('POST', { key: e.key, action: 'toggle', enabled: !e.enabled }); await load() }
    catch (err: any) { toast.error(err.message) }
    finally { setBusy('') }
  }

  const toggleFlow = async (f: Flow) => {
    setBusy(f.id)
    try {
      const res = await fetch(`/api/automations/workflows/${f.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active: !f.active }),
      })
      if (!res.ok) throw new Error()
      await load()
    } catch { toast.error('Не се промени') }
    finally { setBusy('') }
  }

  if (error) return <div style={{ padding: 20, color: '#dc2626' }}>{error} <button style={btn} onClick={load}>Опитай пак</button></div>
  if (!emails) return <div style={{ padding: 20, color: '#9ca3af' }}>Зареждане…</div>

  return (
    <div style={{ padding: 14, maxWidth: 860 }}>
      <div style={h3}>Писма за поръчки и наръчници</div>
      {emails.map(e => (
        <div key={e.key} style={card}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 200 }}>
              <div style={{ fontWeight: 800, fontSize: 14.5 }}>{e.label}{e.custom && <span style={{ fontSize: 11, color: '#7c3aed', marginLeft: 6 }}>твой текст</span>}</div>
              <div style={{ fontSize: 12.5, color: '#6b7280', marginTop: 2 }}>{e.when} · до: {e.to}</div>
            </div>
            {e.manual
              ? <span style={{ fontSize: 12, fontWeight: 700, color: '#5b21b6' }}>ръчно с бутон</span>
              : <Switch on={e.enabled} disabled={busy === e.key} onClick={() => toggle(e)} />}
            <button type="button" style={btn} onClick={() => setOpen(open === e.key ? null : e.key)}>✏️ Виж / редактирай</button>
          </div>
          {open === e.key && <Editor email={e} onClose={() => setOpen(null)} onSaved={load} />}
        </div>
      ))}

      <div style={h3}>Автоматични серии</div>
      {flows.length === 0 && <div style={{ fontSize: 13, color: '#9ca3af', marginBottom: 10 }}>Няма серии.</div>}
      {flows.map(f => (
        <div key={f.id} style={{ ...card, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ fontWeight: 800, fontSize: 14.5 }}>{f.name}</div>
            <div style={{ fontSize: 12.5, color: '#6b7280', marginTop: 2 }}>
              {TRIGGERS[f.trigger_type] || f.trigger_type} · {f.steps.filter(s => s.active).length} {f.steps.filter(s => s.active).length === 1 ? 'писмо' : 'писма'}
            </div>
          </div>
          <Switch on={f.active} disabled={busy === f.id} onClick={() => toggleFlow(f)} />
          <button type="button" style={btn} onClick={onOpenAutomations}>Стъпки →</button>
        </div>
      ))}
      <button type="button" style={primary} onClick={onOpenAutomations}>+ Нова серия</button>
    </div>
  )
}
