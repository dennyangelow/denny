// app/api/own-products/[id]/route.ts — v3
// ✅ v3: PATCH чисти данните през cleanProductPayload (price/compare_price/testimonial
//    не са колони в `products` → записът гърмеше, ако в полето "Цена" има число).
//    Ако slug-ът е сменен, се ревалидира и старата страница. Добавена ревалидация
//    на /produkti (каталогът). Невалиден JSON → 400.
// ✅ v2: DELETE също ревалидира (изтрит продукт изчезваше от '/' и /products/slug чак след 60 сек.).
// ✅ PATCH ревалидира кеша на страницата на продукта.
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { revalidatePath } from 'next/cache'
import { cleanProductPayload } from '@/lib/product-payload'

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Невалидна заявка' }, { status: 400 })
  }

  const { clean, ignored } = cleanProductPayload(body)

  // старият slug — ако е сменен, трябва да ревалидираме и старата страница
  const { data: before } = await supabaseAdmin
    .from('products').select('slug').eq('id', params.id).maybeSingle()

  const { data, error } = await supabaseAdmin
    .from('products').update({ ...clean, updated_at: new Date().toISOString() })
    .eq('id', params.id).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  revalidatePath('/')
  revalidatePath('/produkti')
  if (data?.slug) revalidatePath(`/products/${data.slug}`)
  if (before?.slug && before.slug !== data?.slug) revalidatePath(`/products/${before.slug}`)
  return NextResponse.json({ product: data, ...(ignored.length ? { ignored_fields: ignored } : {}) })
}

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  const { data: existing } = await supabaseAdmin.from('products').select('slug').eq('id', params.id).maybeSingle()
  const { error } = await supabaseAdmin.from('products').delete().eq('id', params.id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  revalidatePath('/')
  revalidatePath('/produkti')
  if (existing?.slug) revalidatePath(`/products/${existing.slug}`)
  return NextResponse.json({ success: true })
}
