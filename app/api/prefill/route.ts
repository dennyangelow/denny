// POST { token } → име, телефон и офис. Публичен, но работи само с валиден подпис.
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { rateLimit, getIP } from '@/lib/rate-limit'
import { readToken } from '@/lib/prefillToken'

export async function POST(req: NextRequest) {
  if (!rateLimit(`prefill:${getIP(req)}`, { limit: 20, window: 600 }).success) {
    return NextResponse.json({ error: 'rate_limited' }, { status: 429 })
  }
  const body = await req.json().catch(() => null)
  const id = readToken(String(body?.token ?? ''))
  if (!id) return NextResponse.json({ error: 'Линкът е невалиден или изтекъл' }, { status: 404 })

  const { data } = await supabaseAdmin.from('orders')
    .select('customer_name, customer_phone, customer_email, customer_city, customer_address, invoice_data').eq('id', id).maybeSingle()
  if (!data) return NextResponse.json({ error: 'Няма такава поръчка' }, { status: 404 })

  // само фирмена фактура: личните данни на физическо лице (ЕГН) не излизат през линк
  const inv = data.invoice_data
  return NextResponse.json(
    { name: data.customer_name, phone: data.customer_phone, city: data.customer_city, address: data.customer_address,
      email: data.customer_email, invoice: inv?.type === 'company' ? inv : null },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
