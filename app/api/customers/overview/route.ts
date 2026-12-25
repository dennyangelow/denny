// GET → CRM данните за всички клиенти + последното обаждане на всеки
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

async function all(query: (from: number, to: number) => any) {
  const rows: any[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await query(from, from + 999)
    if (error) throw error
    rows.push(...data)
    if (data.length < 1000) return rows
  }
}

export async function GET() {
  try {
    const [customers, calls] = await Promise.all([
      all((a, b) => supabaseAdmin.from('customers')
        .select('id, phone_normalized, is_vip, tags, crop, next_contact_date').order('id').range(a, b)),
      all((a, b) => supabaseAdmin.from('customer_notes')
        .select('customer_id, call_outcome, created_at').not('call_outcome', 'is', null)
        .order('created_at', { ascending: false }).order('id').range(a, b)),
    ])
    const last = new Map<string, any>()
    for (const n of calls) if (!last.has(n.customer_id)) last.set(n.customer_id, n)
    return NextResponse.json({
      customers: customers.map(c => ({
        ...c, last_call: last.get(c.id)?.created_at ?? null, outcome: last.get(c.id)?.call_outcome ?? null,
      })),
    })
  } catch (e: any) {
    console.error('GET /api/customers/overview:', e?.message || e)
    return NextResponse.json({ error: 'Грешка при зареждане' }, { status: 500 })
  }
}
