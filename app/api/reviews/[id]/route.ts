// app/api/reviews/[id]/route.ts — v2
// ✅ v2: PATCH/DELETE ревалидират страницата на продукта/наръчника — одобрен или
//    изтрит отзив се вижда веднага, не след изтичане на кеша.
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { revalidateReviewEntity } from '@/lib/revalidate-review'

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const body = await req.json()

  // approved_at се попълва автоматично при първо одобрение
  if (body.status === 'approved' && !body.approved_at) {
    body.approved_at = new Date().toISOString()
  }

  const { data, error } = await supabaseAdmin
    .from('reviews')
    .update(body)
    .eq('id', params.id)
    .select()
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await revalidateReviewEntity(data?.entity_type, data?.entity_id)
  return NextResponse.json({ review: data })
}

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  // първо взимаме към какво принадлежи отзивът, после го трием
  const { data: existing } = await supabaseAdmin
    .from('reviews').select('entity_type, entity_id').eq('id', params.id).maybeSingle()
  const { error } = await supabaseAdmin.from('reviews').delete().eq('id', params.id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await revalidateReviewEntity(existing?.entity_type, existing?.entity_id)
  return NextResponse.json({ success: true })
}
