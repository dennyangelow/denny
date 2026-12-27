// app/api/offers/[id]/route.ts — v1
// PATCH/DELETE на заявка от /oferta — САМО админ (таб „📞 Оферти“): статус, бележка, стойност на поръчката.
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { isAdminRequest } from '@/lib/admin-guard'
import { setFollowUp } from '@/lib/offer-queue'

const STATUSES = ['new', 'calling', 'no_answer', 'offer_sent', 'won', 'lost']
const unauthorized = () => NextResponse.json({ error: 'Неоторизиран достъп' }, { status: 401 })

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdminRequest(req))) return unauthorized()
  const { id } = await params
  const body = await req.json().catch(() => null)
  if (!id || !body || typeof body !== 'object') return NextResponse.json({ error: 'Невалидна заявка' }, { status: 400 })

  const upd: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if ('status' in body) {
    if (!STATUSES.includes(body.status)) return NextResponse.json({ error: 'Невалиден статус' }, { status: 400 })
    upd.status = body.status
    if (body.status !== 'new') {
      const { data: cur } = await supabaseAdmin.from('offer_requests').select('called_at').eq('id', id).maybeSingle()
      if (cur && !cur.called_at) upd.called_at = new Date().toISOString()
    }
  }
  if ('internal_note' in body) upd.internal_note = typeof body.internal_note === 'string' ? body.internal_note.slice(0, 2000) : null
  if ('order_value' in body) {
    const n = body.order_value === null || body.order_value === '' ? null : Number(body.order_value)
    if (n !== null && (!Number.isFinite(n) || n < 0 || n > 10_000_000)) return NextResponse.json({ error: 'Невалидна сума' }, { status: 400 })
    upd.order_value = n
  }
  const { data, error } = await supabaseAdmin.from('offer_requests').update(upd).eq('id', id).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if ('status' in body && !data.is_internal) await setFollowUp(data.phone, data.status)
  return NextResponse.json({ offer: data })
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdminRequest(req))) return unauthorized()
  const { id } = await params
  if (!id) return NextResponse.json({ error: 'ID е задължителен' }, { status: 400 })
  const { error } = await supabaseAdmin.from('offer_requests').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
