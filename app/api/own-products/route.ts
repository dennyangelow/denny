// app/api/own-products/route.ts — v2
// ✅ v2: POST чисти данните през cleanProductPayload (виж lib/product-payload.ts) —
//    формата за нов продукт праща price/compare_price/testimonial, които не са
//    колони в `products` → insert-ът гърмеше. Невалиден JSON → 400 (не 500).
//    Добавена ревалидация на /produkti (каталогът), не само на '/'.
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { revalidatePath } from 'next/cache'
import { cleanProductPayload } from '@/lib/product-payload'

export async function GET(req: NextRequest) {
  try {
    const includeVariants = req.nextUrl.searchParams.get('include_variants') === 'true'

    // Ако е поискано — правим join с product_variants
    // ✅ commission_rate добавен — нужен на CommissionPanel за % по вариант
    const selectQuery = includeVariants
      ? '*, product_variants(id, label, size_liters, price, compare_price, price_per_liter, stock, sort_order, active, commission_rate)'
      : '*'

    const { data, error } = await supabaseAdmin
      .from('products')
      .select(selectQuery)
      .order('sort_order', { ascending: true })

    if (error) throw error
    return NextResponse.json({ products: data || [] })
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Невалидна заявка' }, { status: 400 })
    }

    // Без id (Supabase го генерира) и без полета, които не са колони в products
    const { clean, ignored } = cleanProductPayload(body)

    const { data, error } = await supabaseAdmin
      .from('products')
      .insert(clean)
      .select()
      .single()

    if (error) throw error

    revalidatePath('/')
    revalidatePath('/produkti')
    return NextResponse.json(
      { product: data, ...(ignored.length ? { ignored_fields: ignored } : {}) },
      { status: 201 }
    )
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}
