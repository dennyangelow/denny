// app/api/settings/route.ts — v2
// ✅ v2: POST проверява входа. Преди липсващ/невалиден `updates` даваше
//    необработена грешка (TypeError → 500 без смисъл), а null се записваше
//    като текста "null" (truthy → заобикаляше фолбека `value || default`).
//    Сега: невалидна заявка → 400; null/undefined → празен низ.
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { revalidatePath } from 'next/cache'

export async function GET() {
  const { data, error } = await supabaseAdmin.from('settings').select('*')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const map: Record<string, string> = {}
  data?.forEach(r => { map[r.key] = r.value })
  return NextResponse.json({ settings: map })
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null)
    const updates = body?.updates
    if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
      return NextResponse.json({ error: 'Невалидна заявка' }, { status: 400 })
    }

    const now = new Date().toISOString()
    const rows = Object.entries(updates as Record<string, unknown>)
      .filter(([key]) => key.length > 0 && key.length <= 100)
      .map(([key, value]) => ({
        key,
        value: value === null || value === undefined ? '' : String(value),
        updated_at: now,
      }))

    if (rows.length === 0) {
      return NextResponse.json({ success: true })
    }

    const { error } = await supabaseAdmin
      .from('settings').upsert(rows, { onConflict: 'key' })

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    // ИЗЧИСТВАНЕ НА КЕША:
    // Това казва на Next.js да обнови засегнатите страници веднага.
    // ✅ ФИКС: /products/[slug] (Atlas Terra продуктите) липсваше тук, въпреки че
    //    urgency_bar_products (SettingsTab.tsx) е документирана изрично като
    //    "Показва се САМО на /products/* страниците". Без този ред, продуктовите
    //    страници разчитаха единствено на 60-секундния ISR revalidate таймер
    //    (виж page.tsx `export const revalidate = 60`) — което означава, че
    //    различни продукти можеха да "хванат" новата стойност в различни моменти
    //    и временно да показват различен urgency текст едновременно (точно това
    //    се наблюдаваше на живо между Atlas Terra/NITRO и AMINO).
    //
    // ✅ revalidatePath('/blog', 'layout') чисти и '/blog/[slug]' (всяка статия +
    //    категориен hub), не само списъка — футърът (соц. линкове, телефон, био
    //    текст — всичко от settings) се обновява навсякъде веднага.
    revalidatePath('/')
    revalidatePath('/produkti')
    revalidatePath('/blog', 'layout')
    revalidatePath('/produkt', 'layout')
    revalidatePath('/naruchnik', 'layout')
    revalidatePath('/products', 'layout')

    return NextResponse.json({ success: true })
  } catch (error: any) {
    console.error('POST /api/settings error:', error?.message || error)
    return NextResponse.json({ error: 'Грешка при запис на настройките' }, { status: 500 })
  }
}
