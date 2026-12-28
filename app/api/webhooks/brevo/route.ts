// app/api/webhooks/brevo/route.ts — v1
// Приема събитията от Brevo (transactional webhook).
// Защита: Brevo не подписва заявките, затова изискваме тайна:
//   URL-ът в Brevo е  https://dennyangelow.com/api/webhooks/brevo?key=<BREVO_WEBHOOK_SECRET>
//   (приема се и хедър Authorization: Bearer <тайната>).

import { NextRequest, NextResponse } from 'next/server'
import { createHash, timingSafeEqual } from 'crypto'
import { supabaseAdmin } from '@/lib/supabase'

export const runtime = 'nodejs'

const hash = (s: string) => createHash('sha256').update(s).digest()

function authorized(req: NextRequest): boolean {
  const secret = process.env.BREVO_WEBHOOK_SECRET
  if (!secret) return false
  const given = req.nextUrl.searchParams.get('key')
    || (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  return timingSafeEqual(hash(given), hash(secret))
}

// събитие от Brevo → причина за отписване
const STOP: Record<string, string> = {
  hard_bounce:   'hard_bounce',
  invalid_email: 'hard_bounce',
  spam:          'spam_complaint',
  unsubscribed:  'brevo_unsubscribed',
}
const TRACK: Record<string, 'opened_at' | 'clicked_at'> = {
  opened:        'opened_at',
  unique_opened: 'opened_at',
  click:         'clicked_at',
}

async function handle(ev: any) {
  const name  = String(ev?.event || '')
  const email = String(ev?.email || '').toLowerCase().trim()
  const now   = new Date().toISOString()

  if (STOP[name] && email) {
    const { error } = await supabaseAdmin.from('leads')
      .update({ subscribed: false, unsubscribe_reason: STOP[name], unsubscribed_at: now, updated_at: now })
      .eq('email', email)
    if (error) throw error
    return
  }

  const field = TRACK[name]
  const id = String(ev?.['message-id'] || '')
  if (field && id) {
    const bare = id.replace(/^<|>$/g, '')
    const { error } = await supabaseAdmin.from('email_logs')
      .update({ [field]: now })
      .in('ses_message_id', [bare, `<${bare}>`])   // колоната пази ID-то и от двата доставчика
      .is(field, null)
    if (error) throw error
  }
}

export async function POST(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: 'Неоторизиран достъп' }, { status: 401 })

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Невалиден JSON' }, { status: 400 })

  try {
    for (const ev of Array.isArray(body) ? body : [body]) await handle(ev)
  } catch (e: any) {
    console.error('[brevo-webhook]', e?.message || e)
    return NextResponse.json({ error: 'Грешка при обработка' }, { status: 500 })  // Brevo опитва пак
  }
  return NextResponse.json({ success: true })
}
