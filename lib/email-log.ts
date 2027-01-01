// lib/email-log.ts — v1
// Един дневник за ВСИЧКИ писма (таблица email_messages). Пише се от lib/mailer.ts, обновява се от
// webhook-а на доставчика. Грешка тук никога не спира изпращането.

import { supabaseAdmin } from '@/lib/supabase'

export interface EmailLogRow {
  to_email:    string
  subject:     string
  category?:   string            // order, admin, guide, cart, campaign, test …
  ref?:        string | null     // кое точно писмо: workflow:<id>:<стъпка>, campaign:<тема>
  status:      'sent' | 'failed' | 'skipped'
  error?:      string | null
  message_id?: string | null
}

export const bareId = (id: unknown) => String(id || '').replace(/^<|>$/g, '')

export async function logEmail(row: EmailLogRow): Promise<void> {
  try {
    const { error } = await supabaseAdmin.from('email_messages').insert({
      to_email:   row.to_email.toLowerCase().trim(),
      subject:    row.subject.slice(0, 200),
      category:   row.category || 'other',
      ref:        row.ref ? row.ref.slice(0, 200) : null,
      status:     row.status,
      error:      row.error ? row.error.slice(0, 400) : null,
      message_id: row.message_id ? bareId(row.message_id) : null,
      tracked:    true,
      created_at: new Date().toISOString(),
    })
    if (error) console.error('[email-log]', error.message)
  } catch (e: any) {
    console.error('[email-log]', e?.message || e)
  }
}

// събитие от доставчика → колона
const COLUMN: Record<string, string> = {
  delivered: 'delivered_at', opened: 'opened_at', unique_opened: 'opened_at', click: 'clicked_at',
  hard_bounce: 'bounced_at', invalid_email: 'bounced_at', soft_bounce: 'soft_bounced_at',
  blocked: 'blocked_at', spam: 'spam_at', unsubscribed: 'unsubscribed_at', error: 'blocked_at',
}

export async function trackEmail(messageId: unknown, event: string, reason?: string, at?: string): Promise<void> {
  const id = bareId(messageId)
  const column = COLUMN[event]
  if (!id || !column) return
  try {
    const patch: Record<string, unknown> = { [column]: at || new Date().toISOString() }
    if (reason) patch.error = String(reason).slice(0, 400)
    const { error } = await supabaseAdmin.from('email_messages').update(patch).eq('message_id', id).is(column, null)
    if (error) console.error('[email-log] track:', error.message)
    // последният клик се пази отделно: всеки нов клик започва 5-те дни отначало
    if (column === 'clicked_at') {
      const last = () => supabaseAdmin.from('email_messages').update({ last_clicked_at: patch.clicked_at }).eq('message_id', id)
      await last().is('last_clicked_at', null)
      await last().lt('last_clicked_at', patch.clicked_at as string)
    }
  } catch (e: any) {
    console.error('[email-log] track:', e?.message || e)
  }
}
