// app/api/leads/unsubscribe/route.ts — v4
// ✅ v4: отписване с един клик (List-Unsubscribe) — email и token идват от URL-а.
//    Записва и unsubscribed_at.
// ✅ v2 → v3: 500 отговорът не връща вътрешното съобщение на грешката (ендпойнтът е публичен).
//
//
// ПОПРАВКИ v2 (спрямо v1):
//   ✅ Изисква валиден `token` (lib/unsubscribe-token.ts) — преди всеки,
//      който знаеше/познаеше чужд email, можеше да го отпише с прост POST.
//      Токенът се проверява constant-time, идва подписан в самия линк
//      (виж buildUnsubscribeUrl, вече ползван в broadcast/route.ts).
//   ✅ Заявка без token все още работи, но само след явно потвърждение —
//      НЕ, всъщност вече не work-ва без token изобщо (виж бележката долу
//      защо не оставихме "мек" fallback).
//
// ⚠️ Стари unsubscribe линкове, изпратени ПРЕДИ този deploy (в стари
// welcome/imейли, вече доставени в inbox-и), нямат &token= — ще получат
// грешка при клик. Няма как да го избегнем без да пазим token-а без
// значение (което връща същата дупка) — приемливо: потребител с грешка
// тук вижда ясно съобщение и може да пише директно, или следващия
// broadcast/имейл вече ще носи валиден линк.

import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { verifyUnsubscribeToken } from '@/lib/unsubscribe-token'

export async function POST(req: NextRequest) {
  try {
    const q    = req.nextUrl.searchParams
    const body = await req.json().catch(() => ({}))   // one-click праща форма, не JSON
    const email  = body?.email  || q.get('email')
    const token  = body?.token  || q.get('token')
    const reason = body?.reason || (q.get('token') ? 'one_click' : null)
    if (!email) return NextResponse.json({ error: 'Email required' }, { status: 400 })

    const cleanEmail = String(email).toLowerCase().trim()

    if (!(await verifyUnsubscribeToken(cleanEmail, token))) {
      return NextResponse.json(
        { error: 'Невалиден или изтекъл линк за отписване. Провери линка от имейла или пиши ни директно.' },
        { status: 401 },
      )
    }

    const { error } = await supabaseAdmin
      .from('leads')
      .update({
        subscribed: false,
        unsubscribe_reason: reason ? String(reason).slice(0, 300) : null,
        unsubscribed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('email', cleanEmail)

    if (error) throw error
    return NextResponse.json({ success: true })
  } catch (error: any) {
    console.error('[leads/unsubscribe] error:', error?.message || error)
    return NextResponse.json({ error: 'Грешка при отписването. Опитай отново.' }, { status: 500 })
  }
}
