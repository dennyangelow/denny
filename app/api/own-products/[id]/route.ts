// app/api/own-products/[id]/route.ts — v2
// ✅ v2: DELETE също ревалидира (изтрит продукт изчезваше от '/' и /products/slug чак след 60 сек.).
// ✅ ПОПРАВКА: PATCH вече ревалидира кеша на страницата на продукта.
//    Преди: след запис в admin панела /products/[slug] (revalidate = 60) показваше
//    старата версия до 60 сек. — новите снимки/alt текстове не се виждаха веднага.
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { revalidatePath } from 'next/cache'

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const body = await req.json()
  const { data, error } = await supabaseAdmin
    .from('products').update({ ...body, updated_at: new Date().toISOString() })
    .eq('id', params.id).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  revalidatePath('/')
  if (data?.slug) revalidatePath(`/products/${data.slug}`)
  return NextResponse.json({ product: data })
}

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  const { data: existing } = await supabaseAdmin.from('products').select('slug').eq('id', params.id).maybeSingle()
  const { error } = await supabaseAdmin.from('products').delete().eq('id', params.id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  revalidatePath('/')
  if (existing?.slug) revalidatePath(`/products/${existing.slug}`)
  return NextResponse.json({ success: true })
}
