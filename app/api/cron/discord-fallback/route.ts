// app/api/cron/discord-fallback/route.ts — v5
// ✅ v5: пак ползва lib/currency.ts (общ с email-templates.ts) — единен източник за символа.
// ✅ Vercel Cron — пуска се на всеки 5 минути
// Търси поръчки създадени преди >10 мин където discord_sent = false
// и ги изпраща директно от DB данните
//
// ✅ v2 → v3:
//   Валутният символ беше hardcoded '€', независимо от settings.currency_symbol
//   (виж 💶 Валута секцията в Настройки / lib/currency.ts). Сега се чете
//   веднъж преди цикъла (една заявка на цикъл) и се подава на fmt() вместо фиксирания низ.
//
// ✅ v1 → v2 (сигурност):
//   1. Ако CRON_SECRET не е зададен, v1 сравняваше с "Bearer undefined" —
//      т.е. всеки, който изпрати точно този header, минаваше. Сега без
//      зададен CRON_SECRET заявката се отхвърля (fail-closed).
//   2. Ако Discord върне грешка, поръчката се връща в discord_sent=false,
//      за да я опита следващият цикъл (преди оставаше маркирана като
//      изпратена, без да е излязло съобщение).

import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { getCurrencySymbol } from '@/lib/currency'

export async function GET(req: NextRequest) {
  // Защита — само Vercel Cron може да вика това
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret || req.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const discordWebhook = process.env.DISCORD_WEBHOOK_URL
  if (!discordWebhook) {
    return NextResponse.json({ skipped: true, reason: 'no webhook' })
  }

  // Намираме поръчки с discord_sent = false, създадени преди >10 минути
  const cutoff = new Date(Date.now() - 10 * 60 * 1000).toISOString()

  const { data: orders, error } = await supabaseAdmin
    .from('orders')
    .select('*, order_items(*)')
    .eq('discord_sent', false)
    .lt('created_at', cutoff)
    .limit(10) // max 10 на един път

  if (error) {
    console.error('Cron DB error:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  if (!orders || orders.length === 0) {
    return NextResponse.json({ processed: 0 })
  }

  // ✅ v3 — веднъж за целия batch, не per-order (кешира се 1 мин. вътрешно и така)
  const sym = await getCurrencySymbol()
  const fmt = (n: number) => `${Number(n).toFixed(2)} ${sym}`

  let processed = 0

  for (const order of orders) {
    try {
      // Маркираме веднага за да не се изпрати два пъти
      await supabaseAdmin
        .from('orders')
        .update({ discord_sent: true })
        .eq('id', order.id)

      const courierLabel = order.courier === 'speedy' ? 'Спиди 🚀' : 'Еконт 📦'

      const itemsText = (order.order_items || [])
        .map((i: any) => `> 📦 **${i.product_name}** — ${i.quantity} бр.\n> 💰 ${fmt(i.unit_price)} × ${i.quantity} = **${fmt(i.total_price)}**`)
        .join('\n')
        .slice(0, 1024) || '—'

      const embed = {
        title: `🛒 Поръчка #${order.order_number} ⚠️ fallback`,
        color: 0x6b7280,
        fields: [
          { name: '👤 Клиент',   value: `**${order.customer_name}**\n📞 ${order.customer_phone}`, inline: true },
          { name: '📍 Доставка', value: `${order.customer_city}\n${order.customer_address}\n${courierLabel}`, inline: true },
          { name: '💳 Плащане',  value: 'Наложен платеж 💵', inline: true },
          { name: '🛒 Артикули', value: itemsText, inline: false },
          { name: '💰 Общо',     value: `✅ **ОБЩО: ${fmt(order.total)}**`, inline: false },
        ],
        footer: { text: `⚠️ Изпратено от cron fallback (страницата е затворена преди изпращане)  •  dennyangelow.com` },
        timestamp: new Date().toISOString(),
      }

      const res = await fetch(discordWebhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ embeds: [embed] }),
      })

      if (!res.ok) {
        // ✅ v2: не оставяме поръчката като "изпратена" при неуспех
        console.error(`Cron Discord HTTP ${res.status} за поръчка #${order.order_number}`)
        await supabaseAdmin.from('orders').update({ discord_sent: false }).eq('id', order.id)
        continue
      }

      processed++
      console.log(`✅ Cron Discord fallback: поръчка #${order.order_number}`)

    } catch (e) {
      console.error(`Cron fallback грешка за поръчка ${order.id}:`, e)
      await supabaseAdmin.from('orders').update({ discord_sent: false }).eq('id', order.id)
    }
  }

  return NextResponse.json({ processed })
}
