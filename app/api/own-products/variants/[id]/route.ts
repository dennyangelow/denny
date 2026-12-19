// app/api/own-products/variants/[id]/route.ts — v2
// ✅ v2: price_per_liter се смята и когато се променя САМО цената (или САМО литрите):
//    липсващата стойност се взима от записа в базата. Преди се смяташе само ако
//    и двете дойдат в една заявка → "бърза" промяна на цената оставяше стара цена
//    на литър. Ревалидира и каталога /produkti. Невалиден JSON → 400.
// ✅ ПОПРАВКА: PATCH/DELETE вече ревалидират и продуктовата страница
//    (/products/[slug]), не само '/'. Преди: промяна на цена/наличност/статус
//    на вариант (без промяна на самия продукт) не пробиваше 60-секундния
//    ISR кеш на продуктовата страница — клиентите виждаха стара цена до 60с.
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { revalidatePath } from 'next/cache'

// ✅ Помощна ф-я — намира slug-а на продукта, който притежава варианта.
async function revalidateOwningProduct(productId: string | undefined | null) {
  if (!productId) return
  const { data } = await supabaseAdmin
    .from('products')
    .select('slug')
    .eq('id', productId)
    .single()
  if (data?.slug) revalidatePath(`/products/${data.slug}`)
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Невалидна заявка' }, { status: 400 })
  }

  // Авто-изчисляваме price_per_liter
  if (body.price !== undefined || body.size_liters !== undefined) {
    let price = body.price
    let size  = body.size_liters
    if (price === undefined || size === undefined) {
      const { data: cur } = await supabaseAdmin
        .from('product_variants').select('price, size_liters').eq('id', params.id).maybeSingle()
      if (price === undefined) price = cur?.price
      if (size  === undefined) size  = cur?.size_liters
    }
    const p = Number(price)
    const s = Number(size)
    if (p > 0 && s > 0) {
      body.price_per_liter = parseFloat((p / s).toFixed(4))
    }
  }

  const { data, error } = await supabaseAdmin
    .from('product_variants')
    .update(body)
    .eq('id', params.id)
    .select()
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  revalidatePath('/')
  revalidatePath('/produkti')
  await revalidateOwningProduct(data?.product_id)
  return NextResponse.json({ variant: data })
}

export async function DELETE(_: NextRequest, { params }: { params: { id: string } }) {
  // ✅ Взимаме product_id ПРЕДИ изтриване, иначе го губим завинаги
  const { data: existing } = await supabaseAdmin
    .from('product_variants')
    .select('product_id')
    .eq('id', params.id)
    .single()

  const { error } = await supabaseAdmin
    .from('product_variants')
    .delete()
    .eq('id', params.id)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  revalidatePath('/')
  revalidatePath('/produkti')
  await revalidateOwningProduct(existing?.product_id)
  return NextResponse.json({ success: true })
}
