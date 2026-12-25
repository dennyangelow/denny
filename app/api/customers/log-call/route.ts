// POST → записва обаждане: профил (ако няма) + бележка + следваща дата
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'

const LABELS: Record<string, string> = {
  answered: 'Вдигна', no_answer: 'Не вдигна',
  callback: 'Обратно обаждане', not_interested: 'Не се интересува',
}

export async function POST(req: NextRequest) {
  try {
    const b = await req.json().catch(() => null)
    const phone = String(b?.phone ?? '').trim()
    const outcome = String(b?.outcome ?? '')
    const date = b?.next_contact_date
    if (!phone || !Object.keys(LABELS).includes(outcome) || (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))) {
      return NextResponse.json({ error: 'Невалидна заявка' }, { status: 400 })
    }
    // създава профила, ако липсва; съществуващите данни не се презаписват
    const { data: id, error } = await supabaseAdmin.rpc('upsert_customer_from_order', {
      p_phone: phone, p_name: b.name || null, p_email: b.email || null, p_city: b.city || null,
    })
    if (error) throw error

    const { error: noteErr } = await supabaseAdmin.from('customer_notes').insert({
      customer_id: id, note: String(b.note || '').trim() || LABELS[outcome], call_outcome: outcome, pinned: false,
    })
    if (noteErr) throw noteErr

    const { error: dateErr } = await supabaseAdmin.from('customers')
      .update({ next_contact_date: outcome === 'not_interested' ? null : date || null })
      .eq('id', id)
    if (dateErr) throw dateErr
    return NextResponse.json({ success: true })
  } catch (e: any) {
    console.error('POST /api/customers/log-call:', e?.message || e)
    return NextResponse.json({ error: 'Обаждането не се записа' }, { status: 500 })
  }
}
