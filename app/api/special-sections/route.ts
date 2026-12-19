// app/api/special-sections/route.ts — v2
// ✅ v2: POST вече записва РЕАЛНИТЕ полета на секцията. Преди пишеше само
//    title/subtitle/content/image_url/bg_color/text_color/sort_order/bullets —
//    а таблицата (и началната страница) ползват slug, description, badge_text,
//    button_text, button_url, partner, active, logo_url, image_alt, logo_alt.
//    Нова секция излизаше без бутон/описание/slug (или insert-ът гърмеше заради
//    колони, които не съществуват). Сега POST приема същите полета като PATCH
//    ([id]/route.ts) — формата в ContentTab праща един и същ обект и за двете.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { revalidatePath } from 'next/cache'

/**
 * Инициализация на Supabase Admin клиент.
 * Използва се Service Role Key, за да се заобиколят RLS политиките при административни действия.
 */
function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!url || !key) {
    throw new Error('Missing Supabase environment variables')
  }

  return createClient(url, key)
}

export async function GET() {
  try {
    const supabase = getSupabaseAdmin()

    const { data, error } = await supabase
      .from('special_sections')
      .select('*')
      .order('sort_order', { ascending: true })

    if (error) throw error

    return NextResponse.json({ sections: data || [] })
  } catch (error: any) {
    console.error('[SPECIAL_SECTIONS_GET]:', error.message)
    return NextResponse.json(
      { error: 'Грешка при извличане на секциите' },
      { status: 500 }
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: 'Невалидна заявка' }, { status: 400 })
    }
    const supabase = getSupabaseAdmin()

    // 1. Без id/created_at (ги генерира базата) и без помощните _полета на формата
    const { id, created_at, ...rest } = body as Record<string, any>
    const fields = Object.fromEntries(Object.entries(rest).filter(([k]) => !k.startsWith('_')))

    // 2. Нормализиране на булетите (превръщане на текст в масив)
    let bullets = fields.bullets
    if (typeof bullets === 'string') {
      bullets = bullets
        .split('\n')
        .map((s: string) => s.trim())
        .filter(Boolean)
    }

    const insertData = {
      ...fields,
      bullets:    Array.isArray(bullets) ? bullets : [],
      sort_order: Number(fields.sort_order) || 0,
    }

    const { data, error } = await supabase
      .from('special_sections')
      .insert([insertData])
      .select()
      .single()

    if (error) throw error

    /**
     * 3. ИНВАЛИДИРАНЕ НА КЕША
     * Специалните секции са на началната страница — опресняваме '/', за да се види веднага.
     */
    revalidatePath('/')

    return NextResponse.json({
      success: true,
      section: data
    })

  } catch (error: any) {
    console.error('[SPECIAL_SECTIONS_POST]:', error.message)
    return NextResponse.json(
      { error: error.message || 'Грешка при създаване на секция' },
      { status: 500 }
    )
  }
}
