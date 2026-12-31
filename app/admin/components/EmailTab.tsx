'use client'
// app/admin/components/EmailTab.tsx — v5
// ✅ v5: три раздела — Табло (една статистика), Писма (системни, серии, библиотека), Дневник.
//    EmailStatsTab/EmailHealth вече не се ползват тук.

import { useState } from 'react'
import { AutomationsTab } from './AutomationsTab'
import { EmailTemplatesTab } from './EmailTemplatesTab'
import { SystemEmails } from './SystemEmails'
import { EmailDashboard, EmailLog } from './EmailCenter'
import type { Lead } from '@/lib/supabase'

interface Props {
  leads?: Lead[]   // не се ползва (листата е в таб Контакти) — оставен, за да не чупи стария повик
}

const SECTIONS = [
  { id: 'dashboard', label: '📊 Табло' },
  { id: 'emails',    label: '✉️ Писма' },
  { id: 'log',       label: '🧾 Дневник' },
] as const
const PARTS = [
  { id: 'all',     label: 'Всички писма' },
  { id: 'series',  label: 'Стъпки на сериите' },
  { id: 'library', label: 'Текстове за сериите' },
] as const
type Section = typeof SECTIONS[number]['id']
type Part = typeof PARTS[number]['id']

export function EmailTab(_props: Props) {
  const [section, setSection] = useState<Section>('dashboard')
  const [part, setPart] = useState<Part>('all')
  const [logFilter, setLogFilter] = useState('all')
  const [logDays, setLogDays] = useState(30)

  return (
    <div>
      <div style={{ display: 'flex', gap: 6, padding: '16px 14px 0', borderBottom: '1px solid var(--border)' }}>
        {SECTIONS.map(s => (
          <button key={s.id} type="button" onClick={() => { setSection(s.id); setLogFilter('all'); setLogDays(30) }}
            style={{
              padding: '10px 16px', border: 'none', background: 'none', cursor: 'pointer', marginBottom: -1,
              borderBottom: section === s.id ? '2px solid #1b4332' : '2px solid transparent',
              fontSize: 14, fontWeight: 700, fontFamily: 'inherit', color: section === s.id ? '#1b4332' : '#9ca3af',
            }}>
            {s.label}
          </button>
        ))}
      </div>

      {section === 'dashboard' && <EmailDashboard onProblems={days => { setLogFilter('problems'); setLogDays(days); setSection('log') }} />}
      {section === 'log' && <EmailLog startFilter={logFilter} startDays={logDays} />}
      {section === 'emails' && (
        <>
          <div style={{ display: 'flex', gap: 6, padding: '12px 14px 0', flexWrap: 'wrap' }}>
            {PARTS.map(p => (
              <button key={p.id} type="button" onClick={() => setPart(p.id)}
                style={{ padding: '7px 13px', borderRadius: 99, border: '1px solid #e5e7eb', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 700, background: part === p.id ? '#1b4332' : '#fff', color: part === p.id ? '#fff' : '#374151' }}>
                {p.label}
              </button>
            ))}
          </div>
          {part === 'all' && <SystemEmails onOpenAutomations={() => setPart('series')} />}
          {part === 'series' && <AutomationsTab />}
          {part === 'library' && <EmailTemplatesTab />}
        </>
      )}
    </div>
  )
}
