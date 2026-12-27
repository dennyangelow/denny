// lib/offer-queue.ts — слага новата заявка в опашката за обаждане на дашборда
import { supabaseAdmin } from '@/lib/supabase'
import { normalizeBgPhone } from '@/app/admin/components/customerUtils'

export async function addToCallQueue(phone: string, name: string) {
  try {
    const { data: id, error } = await supabaseAdmin.rpc('upsert_customer_from_order', { p_phone: phone, p_name: name })
    if (error || !id) throw new Error(error?.message || 'няма id')
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Sofia' })
    const upd = await supabaseAdmin.from('customers').update({ next_contact_date: today })
      .eq('id', id).or(`next_contact_date.is.null,next_contact_date.gt.${today}`)
    if (upd.error) throw new Error(upd.error.message)
    const note = await supabaseAdmin.from('customer_notes').insert({ customer_id: id, note: '📞 Нова заявка от /oferta' })
    if (note.error) throw new Error(note.error.message)
  } catch (e) {
    console.error('[offers] call queue:', e)
  }
}

// резултат от разговора → кога е следващото обаждане (null = махни от опашката)
const FOLLOW_UP: Record<string, number | null> = { new: 0, calling: 0, no_answer: 1, offer_sent: 3, won: null, lost: null }

export async function setFollowUp(phone: string, status: string) {
  const days = FOLLOW_UP[status]
  const key = normalizeBgPhone(phone)
  if (days === undefined || !key) return
  const next = days === null ? null
    : new Date(Date.now() + days * 86400000).toLocaleDateString('en-CA', { timeZone: 'Europe/Sofia' })
  const { error } = await supabaseAdmin.from('customers').update({ next_contact_date: next }).eq('phone_normalized', key)
  if (error) console.error('[offers] follow-up:', error.message)
}
