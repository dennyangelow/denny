// lib/brevo-sync.ts — v1
// Резервен път за статистиката: вместо само да чакаме webhook-а, питаме Brevo какво е станало
// с писмата. Така пропуснато събитие (спрян сайт, грешна тайна) се наваксва само.
// Пише само липсващите стойности, за да не товари базата.

import { supabaseAdmin } from '@/lib/supabase'
import { trackEmail, bareId } from '@/lib/email-log'

// име от API-то на Brevo → [наше събитие, колона]. Приемат се и двата начина на изписване.
const EVENTS: Record<string, [string, string]> = {
  delivered: ['delivered', 'delivered_at'],
  loadedByProxy: ['delivered', 'delivered_at'],   // пощата сама зарежда писмото — не е отваряне
  opened: ['opened', 'opened_at'],
  clicks: ['click', 'clicked_at'], click: ['click', 'clicked_at'],
  hardBounces: ['hard_bounce', 'bounced_at'], hard_bounce: ['hard_bounce', 'bounced_at'],
  invalid: ['invalid_email', 'bounced_at'], invalid_email: ['invalid_email', 'bounced_at'],
  softBounces: ['soft_bounce', 'soft_bounced_at'], soft_bounce: ['soft_bounce', 'soft_bounced_at'],
  blocked: ['blocked', 'blocked_at'], error: ['error', 'blocked_at'],
  spam: ['spam', 'spam_at'],
  unsubscribed: ['unsubscribed', 'unsubscribed_at'],
}
const STOP: Record<string, string> = {
  hard_bounce: 'hard_bounce', invalid_email: 'hard_bounce',
  spam: 'spam_complaint', unsubscribed: 'brevo_unsubscribed',
}

export interface SyncState { at: string; updated: number; error: string | null }
const KEY = 'brevo_sync'
const PAGE = 2500

export async function syncBrevoEvents({ days = 7, force = false } = {}): Promise<SyncState | null> {
  const apiKey = process.env.BREVO_API_KEY
  if (!apiKey) return null

  const { data: saved } = await supabaseAdmin.from('settings').select('value').eq('key', KEY).maybeSingle()
  let last: SyncState | null = null
  try { last = saved?.value ? JSON.parse(saved.value) : null } catch { /* повреден запис */ }
  const age = last ? Date.now() - new Date(last.at).getTime() : Infinity
  if (age < (force ? 20_000 : 5 * 60_000)) return last

  const state: SyncState = { at: new Date().toISOString(), updated: 0, error: null }
  try {
    const span = Math.min(90, Math.max(1, days))
    const since = new Date(Date.now() - (span + 1) * 86_400_000).toISOString()
    const { data: rows, error } = await supabaseAdmin.from('email_messages')
      .select('*')
      .gte('created_at', since).not('message_id', 'is', null)
      .order('created_at', { ascending: false }).limit(1000)
    if (error) throw new Error(error.message)
    const byId = new Map<string, any>((rows || []).map((r: any) => [r.message_id, r]))

    for (let page = 0; page < 4 && byId.size; page++) {
      const res = await fetch(`https://api.brevo.com/v3/smtp/statistics/events?days=${span}&limit=${PAGE}&offset=${page * PAGE}&sort=desc`, {
        headers: { 'api-key': apiKey, accept: 'application/json' },
        cache: 'no-store', signal: AbortSignal.timeout(8_000),
      })
      const json: any = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(`Brevo ${res.status}: ${json?.message || 'грешка'}`)
      const events: any[] = json.events || []
      // най-старите първи, за да се запише часът на първото отваряне/клик
      for (const ev of [...events].reverse()) {
        const row = byId.get(bareId(ev.messageId))
        const map = EVENTS[String(ev.event)]
        if (!row || !map) continue
        const [event, column] = map
        const at = ev.date ? new Date(ev.date).toISOString() : state.at
        // при клик ни трябва и по-нов клик, не само първият
        const newerClick = event === 'click' && 'last_clicked_at' in row
          && (!row.last_clicked_at || Date.parse(at) > Date.parse(row.last_clicked_at))
        if (row[column] && !newerClick) continue
        await trackEmail(row.message_id, event, ev.reason, at)
        row[column] ||= at
        if (event === 'click' && 'last_clicked_at' in row) row.last_clicked_at = at
        state.updated++
        const email = String(ev.email || '').toLowerCase().trim()
        if (STOP[event] && email) {
          await supabaseAdmin.from('leads')
            .update({ subscribed: false, unsubscribe_reason: STOP[event], unsubscribed_at: at, updated_at: state.at })
            .eq('email', email)
        }
      }
      if (events.length < PAGE) break
    }
  } catch (e: any) {
    state.error = String(e?.message || e).slice(0, 300)
    console.error('[brevo-sync]', state.error)
  }
  await supabaseAdmin.from('settings').upsert({ key: KEY, value: JSON.stringify(state) }, { onConflict: 'key' })
  return state
}
