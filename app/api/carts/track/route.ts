// app/api/carts/track/route.ts — v4
//
// v4: количка се пази и само с ТЕЛЕФОН (повечето клиенти не пишат имейл).
//     Иска: supabase-carts-phone.sql (email вече не е задължителен).
//
// ✅ v3 (ендпойнтът е публичен, а напомнянията вече се пращат автоматично):
//   • Ако напомняне е пратено през последните 7 дни, редакция на количката НЕ пуска ново.
//   • Линкове се махат от име и имена на продукти (да не се праща спам от твое име).
//   • От артикулите се пазят само име, брой и цена.
//
// POST — upsert на "чернова" количка веднага щом клиентът въведе валиден
//        имейл в checkout формата, докато все още пише (преди submit).
// DELETE — маркира draft-а като converted, викано веднага след успешна
//          поръчка, за да не получи клиентът излишен reminder имейл.
//
// ✅ v2 (сигурност/устойчивост — ендпойнтът е публичен, без вход):
//   • Rate limit по IP (в паметта на инстанцията — забавяне, не гаранция).
//   • Имейлът се валидира с регулярен израз и дължина ≤ 254 (v1: само includes('@')).
//   • name/phone/items/total се ограничават (v1: приемаше всякакъв размер на JSON).
//   • Остава "best effort": грешка тук никога не чупи checkout-а (отговор 200).
//
// ⚠️ Напомнянията се пращат от lib/automations.ts (тригер "Количка, изоставена >2ч").
//    Пълната защита срещу въвеждане на чужд имейл е отметка за съгласие в checkout-а (етап 3).

import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { rateLimit, getIP } from '@/lib/rate-limit'
import { mobilePhone } from '@/lib/phone'

const EMAIL_RE   = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const MAX_ITEMS  = 50
const REMINDER_COOLDOWN_MS = 7 * 86400000

const stripLinks = (v: unknown, max: number) =>
  String(v ?? '')
    .replace(/(https?:\/\/|www\.)\S*/gi, '')
    .replace(/\b[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|net|org|info|bg|eu|ru|xyz|top|io|ly|me|cc|co|click|link|shop|online|site|biz)\b\S*/gi, '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)

function cleanEmail(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const e = v.toLowerCase().trim()
  return e.length <= 254 && EMAIL_RE.test(e) ? e : null
}

export async function POST(req: NextRequest) {
  try {
    const rl = rateLimit(`cart-track:${getIP(req)}`, { limit: 20, window: 600 })
    if (!rl.success) {
      return NextResponse.json({ success: false, error: 'rate_limited' }, { status: 429 })
    }

    const body = await req.json().catch(() => ({}))
    const email = cleanEmail(body?.email)
    const phone = mobilePhone(body?.phone)
    if (!email && !phone) {
      return NextResponse.json({ error: 'Няма валиден имейл или телефон' }, { status: 400 })
    }

    const name  = typeof body.name  === 'string' ? stripLinks(body.name, 80)         : null

    const items = (Array.isArray(body.items) ? body.items.slice(0, MAX_ITEMS) : []).map((i: any) => ({
      product_name: stripLinks(i?.product_name, 160) || 'Продукт',
      quantity:     Math.min(1000, Math.max(1, Math.round(Number(i?.quantity)) || 1)),
      unit_price:   Number(i?.unit_price) >= 0 && Number(i.unit_price) <= 100000 ? Number(i.unit_price) : 0,
    }))

    const totalNum = Number(body.total)
    const total = Number.isFinite(totalNum) && totalNum >= 0 && totalNum <= 1_000_000 ? totalNum : 0

    // Същият човек = същият имейл, а ако няма такъв ред — същият телефон (без да вземем чужд имейл)
    const find = async (column: 'email' | 'phone', value: string) => {
      const { data } = await supabaseAdmin.from('abandoned_carts')
        .select('id, email, reminded_at').eq(column, value)
        .order('updated_at', { ascending: false }).limit(1)
      return data?.[0] || null
    }
    let existing = email ? await find('email', email) : null
    if (!existing && phone) {
      const byPhone = await find('phone', phone)
      if (byPhone && (!email || !byPhone.email)) existing = byPhone
    }
    const remindedRecently = !!existing?.reminded_at
      && Date.now() - new Date(existing.reminded_at).getTime() < REMINDER_COOLDOWN_MS

    const row = {
      ...(email ? { email } : {}),
      ...(name  ? { name }  : {}),
      ...(phone ? { phone } : {}),
      items,
      total,
      updated_at: new Date().toISOString(),
      converted:  false,
      // нов шанс за напомняне — само ако последното е отпреди повече от 7 дни
      ...(remindedRecently ? {} : { reminded_at: null }),
    }
    const { error } = existing
      ? await supabaseAdmin.from('abandoned_carts').update(row).eq('id', existing.id)
      : await supabaseAdmin.from('abandoned_carts').insert({ email: null, ...row })

    if (error) throw error
    return NextResponse.json({ success: true })
  } catch (error: any) {
    // Best-effort endpoint — грешка тук никога не бива да чупи checkout-а
    console.error('[carts/track] POST error:', error?.message || error)
    return NextResponse.json({ success: false }, { status: 200 })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const rl = rateLimit(`cart-track-del:${getIP(req)}`, { limit: 20, window: 600 })
    if (!rl.success) {
      return NextResponse.json({ success: false, error: 'rate_limited' }, { status: 429 })
    }

    const body = await req.json().catch(() => ({}))
    const email = cleanEmail(body?.email)
    if (!email) return NextResponse.json({ success: false }, { status: 200 })

    await supabaseAdmin
      .from('abandoned_carts')
      .update({ converted: true, updated_at: new Date().toISOString() })
      .eq('email', email)

    return NextResponse.json({ success: true })
  } catch (error: any) {
    console.error('[carts/track] DELETE error:', error?.message || error)
    return NextResponse.json({ success: false }, { status: 200 })
  }
}
