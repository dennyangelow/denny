// app/api/orders/[id]/remind/route.ts — v1
// Ръчно напомняне за непотърсена пратка: имейл (ако има) или готов текст за SMS/Viber.
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { isAdminRequest } from '@/lib/admin-guard'
import { sendEmail } from '@/lib/mailer'
import { renderOrderEmail, renderPickupSms } from '@/lib/system-emails'

export const dynamic = 'force-dynamic'

const KINDS = ['pickup_reminder', 'pickup_reminder_manual']

async function load(id: string) {
  const { data } = await supabaseAdmin.from('orders').select('*, order_items(*)').eq('id', id).maybeSingle()
  return data
}

async function history(id: string) {
  const { data } = await supabaseAdmin.from('transactional_email_logs')
    .select('kind, success, sent_at').eq('order_id', id).in('kind', KINDS)
    .order('sent_at', { ascending: false }).limit(10)
  return data || []
}

async function log(row: Record<string, unknown>): Promise<boolean> {
  const { error } = await supabaseAdmin.from('transactional_email_logs')
    .insert({ sent_at: new Date().toISOString(), ...row })
  if (error) console.error('[remind] log:', error.message)
  return !error
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const order = await load(params.id)
  if (!order) return NextResponse.json({ error: 'Поръчката не е намерена' }, { status: 404 })
  return NextResponse.json({
    email: order.customer_email || null,
    sms: await renderPickupSms(order),
    history: await history(params.id),
  })
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await req.json().catch(() => ({}))
  const order = await load(params.id)
  if (!order) return NextResponse.json({ error: 'Поръчката не е намерена' }, { status: 404 })
  if (['delivered', 'cancelled'].includes(order.status)) {
    return NextResponse.json({ error: 'Поръчката вече е доставена или отказана' }, { status: 400 })
  }

  // копирано за SMS/Viber → само отбелязваме
  if (body.channel === 'copy') {
    const logged = await log({
      order_id: order.id, to_email: 'SMS/Viber (ръчно)', kind: 'pickup_reminder_manual',
      subject: 'Напомняне за пратка (копиран текст)', success: true,
    })
    return NextResponse.json({ ok: true, logged })
  }

  if (!order.customer_email) return NextResponse.json({ error: 'Поръчката няма имейл' }, { status: 400 })

  const recent = (await history(order.id)).find(h =>
    h.kind === 'pickup_reminder' && h.success && Date.now() - new Date(h.sent_at).getTime() < 10 * 60000)
  if (recent) return NextResponse.json({ error: 'Вече е пратено преди малко' }, { status: 409 })

  let subject = 'Напомняне за пратка'
  try {
    const out = await renderOrderEmail('pickup_reminder', order, order.order_items || [])
    subject = out.subject
    const result = await sendEmail({ to: order.customer_email, subject, html: out.html, tag: 'pickup' })
    const logged = await log({
      order_id: order.id, to_email: order.customer_email, kind: 'pickup_reminder',
      subject, success: true, ses_message_id: result.messageId || null,
    })
    return NextResponse.json({ ok: true, logged })
  } catch (e: any) {
    console.error('[remind] send:', e?.message || e)
    await log({
      order_id: order.id, to_email: order.customer_email, kind: 'pickup_reminder',
      subject, success: false, error: String(e?.message || e).slice(0, 500),
    })
    return NextResponse.json({ error: 'Писмото не тръгна' }, { status: 502 })
  }
}
