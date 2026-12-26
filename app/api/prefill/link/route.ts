// POST { order_id }        → личен линк + кога последно си пращал оферта на клиента
// POST { order_id, sent }  → записва, че офертата е пратена
// Само за admin (middleware пази всичко под /api).
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { createToken } from '@/lib/prefillToken'

const MARK = 'Пратена оферта: '

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null)
    const id = String(body?.order_id ?? '')
    if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Невалидна поръчка' }, { status: 400 })

    const { data: o } = await supabaseAdmin.from('orders')
      .select('customer_name, customer_phone, customer_email, customer_city').eq('id', id).maybeSingle()
    if (!o) return NextResponse.json({ error: 'Няма такава поръчка' }, { status: 404 })

    if (body.sent) {
      const { data: customerId, error } = await supabaseAdmin.rpc('upsert_customer_from_order', {
        p_phone: o.customer_phone, p_name: o.customer_name, p_email: o.customer_email, p_city: o.customer_city,
      })
      if (error) throw error
      const { error: noteErr } = await supabaseAdmin.from('customer_notes')
        .insert({ customer_id: customerId, note: MARK + String(body.sent).slice(0, 200), pinned: false })
      if (noteErr) throw noteErr
      return NextResponse.json({ success: true })
    }

    const token = createToken(id)
    if (!token) return NextResponse.json({ error: 'Липсва ADMIN_SECRET' }, { status: 500 })

    let lastSent: string | null = null
    const { data: profile } = await supabaseAdmin.rpc('get_customer_profile', { p_phone: o.customer_phone })
    const customerId = profile?.[0]?.customer_id
    if (customerId) {
      const { data: notes } = await supabaseAdmin.from('customer_notes').select('created_at')
        .eq('customer_id', customerId).like('note', `${MARK}%`).order('created_at', { ascending: false }).limit(1)
      lastSent = notes?.[0]?.created_at ?? null
    }
    // след # — не влиза в сървърни логове и статистики
    return NextResponse.json({ path: `/#p=${token}`, lastSent })
  } catch (e: any) {
    console.error('POST /api/prefill/link:', e?.message || e)
    return NextResponse.json({ error: 'Грешка' }, { status: 500 })
  }
}
