// app/api/orders/route.ts — v19
// ✅ v19: количка, записана само с телефон, също се затваря (номерът се уеднаквява).
// ✅ v17 → v18: двете писма могат да се изключват и редактират от Имейли → Всички писма.
// ✅ v16 → v17: клиент с имейл се абонира за подобни продукти („мек opt-in“, чл. 261, ал. 2 ЗЕС),
//    освен ако не е отметнал „Не искам такива имейли“. Отказът се помни.
// ✅ v15 → v16: имейлът от поръчката се записва в leads със съгласие (consent_at). Отписан не се записва наново.
//    Грешка тук никога не спира поръчката.
// ✅ v14 → v15: след поръчка сървърът сам маркира изоставената количка като завършена.
// ✅ v13 → v14: GET приема ?lean=1 — връща поръчките БЕЗ order_items (в пъти по-малък отговор и
//    без JOIN). Ползва го таблото (hooks/useAdminData.ts v21) за бързо първо отваряне; пълният
//    списък с артикулите идва с втора заявка (без lean). POST е непроменен.
//    Допълнително: ?since_days=N връща само последните N дни (по желание).
//
// ✅ v12 → v13: след като поръчката е записана, нищо около писмата вече не може да я
//    превърне в грешка към клиента. Преди orderConfirmationEmail()/adminNotifyEmail()
//    и четенето на admin_email стояха ИЗВЪН try/catch — ако шаблонът или настройките
//    гръмнеха, клиентът получаваше 500 при вече записана поръчка, пробваше пак и се
//    получаваха дублирани поръчки (а Discord известието не тръгваше). Двете писма
//    тръгват едновременно (по-бърз отговор към клиента). Логването в
//    transactional_email_logs също е изцяло в try/catch.
// ✅ v11 → v12: ако записът на артикулите се провали, поръчката се изтрива
//    (rollback) и клиентът получава грешка, вместо "успех" за поръчка без
//    артикули (после нито админът, нито клиентът виждат какво е поръчано).
// ✅ v10 → v11: audit log за транзакционните писма (потвърждение на
//    поръчка + известие до админа). Всеки sendEmail() опит (успех ИЛИ
//    грешка) вече записва ред в `transactional_email_logs` — отделна
//    таблица от email_logs (която пази само automation писмата), за да
//    не разваля статистиките в "Автоматизации"/"Email Stats". Изисква
//    SQL миграцията, дадена отделно в чата, ПРЕДИ да качиш този файл.
//    Целта: ако клиент каже "не получих потвърждение", проверяваш в тази
//    таблица по order_id дали изобщо е опитано изпращане и какво е станало.
//
// v9 → v10 (запазено непроменено): orderConfirmationEmail()/
//    adminNotifyEmail() вече са async (четат currency_symbol от Настройки)
//    → добавен await на двата повика.
//
// v9 (запазено непроменено): "1 имейл който мога да променям" — подателят
//    на ВСИЧКИ изходящи писма (автоматизации И поръчки) вече е ЕДИН
//    източник: lib/email-settings.ts. `from` вече не се подава изобщо →
//    lib/mailer.ts сам хваща buildFromHeader() от Settings. Админ
//    известието ходи до `admin_email` от Настройки (ADMIN_EMAIL env var е
//    fallback само ако настройката липсва), от същия подател като всичко
//    останало.
//
// v8 (запазено непроменено):
//   1. БЕЗ console.log на тялото на поръчката и на фактурата (само номерът
//      на поръчката в логовете).
//   2. Входът се чисти и ограничава: дължини на текстовете, брой артикули
//      (макс. 50), количество 1–100, цена 0–100 000, формат на имейла.
//   3. Вътрешните DB грешки не се връщат към клиента.
//   4. Разминаване артикули+доставка ≠ подадена обща сума → warning в
//      логовете (без лични данни).
//
// ⚠️ ЦЕНИТЕ все още идват от клиента (unit_price / total). Истинска защита е
//    сървърът да вземе цената от таблица `products` по id/slug на артикула —
//    за това ми трябва CartSystem.tsx (какви полета носи всеки артикул).

import { mobilePhone } from '@/lib/phone'
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { rateLimit, getIP } from '@/lib/rate-limit'
import { sendEmail } from '@/lib/mailer'
import { renderOrderEmail, isEnabled } from '@/lib/system-emails'
import { logEmail } from '@/lib/email-log'
import { COURIER_LABELS } from '@/lib/constants'

const MAX_ITEMS = 50
const EMAIL_RE  = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

const str = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.trim().slice(0, max) : ''

const num = (v: unknown): number => {
  const n = parseFloat(String(v ?? ''))
  return Number.isFinite(n) ? n : NaN
}

const round2 = (n: number) => Math.round(n * 100) / 100

// ✅ v11 — единна помощна функция за записване в transactional_email_logs,
// ползвана за двете писма по-долу (и за tracking писмото в [id]/route.ts).
// Грешка при самото логване НИКОГА не чупи заявката — това е само одит.
async function logTransactionalEmail(params: {
  order_id: string
  to_email: string
  kind: 'order_confirmation' | 'admin_notify' | 'tracking'
  subject: string
  success: boolean
  ses_message_id?: string | null
  error?: string | null
}) {
  try {
    const { error } = await supabaseAdmin.from('transactional_email_logs').insert({
      order_id:       params.order_id,
      to_email:       params.to_email,
      kind:           params.kind,
      subject:        params.subject,
      success:        params.success,
      ses_message_id: params.ses_message_id || null,
      error:          params.error ? String(params.error).slice(0, 500) : null,
      sent_at:        new Date().toISOString(),
    })
    if (error) console.error('[transactional_email_logs] insert error:', error.message)
  } catch (e: any) {
    console.error('[transactional_email_logs] insert failed:', e?.message || e)
  }
}

export async function POST(req: NextRequest) {
  const ip = getIP(req)
  const rl = rateLimit(`orders:${ip}`, { limit: 5, window: 600 })
  if (!rl.success) {
    return NextResponse.json(
      { error: `Твърде много заявки. Изчакай ${rl.resetIn} секунди.` },
      { status: 429, headers: { 'Retry-After': String(rl.resetIn) } }
    )
  }

  try {
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Невалидна заявка' }, { status: 400 })
    }

    const customer_name    = str(body.customer_name, 120)
    const customer_phone   = str(body.customer_phone, 40)
    const customer_email   = str(body.customer_email, 254)
    const customer_address = str(body.customer_address, 300)
    const customer_city    = str(body.customer_city, 100)
    const customer_notes   = str(body.customer_notes, 1000)
    const payment_method   = str(body.payment_method, 30) || 'cod'
    const utm_source       = str(body.utm_source, 100)
    const utm_campaign     = str(body.utm_campaign, 100)
    const { courier, items, invoice } = body

    // ── Валидация ──────────────────────────────────────────────────────────
    const errors: string[] = []

    if (!customer_name)    errors.push('Липсва три имена')
    if (!customer_phone)   errors.push('Липсва телефон')
    if (!customer_address) errors.push('Липсва адрес')
    if (!customer_city)    errors.push('Липсва град')
    if (customer_email && !EMAIL_RE.test(customer_email)) errors.push('Невалиден имейл')

    if (!Array.isArray(items) || items.length === 0) {
      errors.push('Количката е празна')
    } else if (items.length > MAX_ITEMS) {
      errors.push('Твърде много артикули в поръчката')
    }

    const parsedTotal    = num(body.total)
    const parsedSubtotal = num(body.subtotal ?? 0)
    const parsedShipping = num(body.shipping ?? 0)

    if (!Number.isFinite(parsedTotal) || parsedTotal <= 0 || parsedTotal > 100000) errors.push('Невалидна обща сума')
    if (!Number.isFinite(parsedSubtotal) || parsedSubtotal < 0 || parsedSubtotal > 100000) errors.push('Невалидна сума на артикулите')
    if (!Number.isFinite(parsedShipping) || parsedShipping < 0 || parsedShipping > 1000) errors.push('Невалидна цена на доставката')

    if (errors.length > 0) {
      return NextResponse.json({ error: errors.join(', ') }, { status: 400 })
    }

    // ── Артикули: чистене и ограничения ────────────────────────────────────
    const cleanItems: { product_name: string; quantity: number; unit_price: number; total_price: number }[] = []
    const variantRefs: (string | null)[] = []
    for (const raw of items as any[]) {
      const quantity   = Math.min(100, Math.max(1, parseInt(String(raw?.quantity ?? 1), 10) || 1))
      const unit_price = num(raw?.unit_price ?? raw?.price ?? 0)
      if (!Number.isFinite(unit_price) || unit_price < 0 || unit_price > 100000) {
        return NextResponse.json({ error: 'Невалидна цена на артикул' }, { status: 400 })
      }
      const givenTotal = num(raw?.total_price)
      const total_price = Number.isFinite(givenTotal) && givenTotal >= 0 && givenTotal <= 1000000
        ? round2(givenTotal)
        : round2(unit_price * quantity)

      variantRefs.push(typeof raw?.variant_id === 'string' && /^[0-9a-f-]{36}$/i.test(raw.variant_id) ? raw.variant_id : null)
      cleanItems.push({
        product_name: str(raw?.product_name ?? raw?.name, 200) || 'Продукт',
        quantity,
        unit_price:   round2(unit_price),
        total_price,
      })
    }

    // ── Проверка на цените срещу базата (само маркира — не блокира поръчката) ──
    // Артикул без оферта трябва да е на цената на варианта; артикул с оферта
    // (отстъпка/пакет) може да е по-евтин, но никога по-скъп от варианта.
    let priceFlag = ''
    try {
      const ids = Array.from(new Set(variantRefs.filter((v): v is string => !!v)))
      if (ids.length) {
        const { data: vars } = await supabaseAdmin.from('product_variants').select('id, price').in('id', ids)
        const priceById = new Map((vars || []).map((v: any) => [v.id as string, Number(v.price)]))
        const bad: string[] = []
        cleanItems.forEach((it, idx) => {
          const dbp = variantRefs[idx] ? priceById.get(variantRefs[idx] as string) : undefined
          if (dbp === undefined || !Number.isFinite(dbp)) return
          const isOffer = /^\[(UPSELL|CROSS)\]/.test(it.product_name)
          const over  = it.unit_price > dbp + 0.01
          const under = !isOffer && it.unit_price < dbp - 0.01
          if (over || under) bad.push(`${it.product_name}: ${it.unit_price} вместо ${dbp}`)
        })
        if (bad.length) {
          priceFlag = '[ЦЕНА? ' + bad.join('; ').slice(0, 300) + ']'
          console.warn('[orders] Разминаване в цени с базата:', bad.join('; '))
        }
      }
    } catch (e) { console.error('[orders] price check failed:', e) }

    const computed = round2(cleanItems.reduce((s, i) => s + i.total_price, 0) + parsedShipping)
    if (Math.abs(computed - parsedTotal) > 0.05) {
      console.warn(`[orders] Разминаване в сумата: изчислено ${computed}, подадено ${parsedTotal}`)
    }

    // ── Обработка на фактура ───────────────────────────────────────────────
    let invoiceData: Record<string, any> | null = null
    let wantsInvoice = false

    if (invoice && typeof invoice === 'object' && invoice.type && invoice.type !== 'none') {
      wantsInvoice = true
      if (invoice.type === 'company') {
        invoiceData = {
          type:                   'company',
          company_name:           str(invoice.company_name, 200)    || null,
          company_eik:            str(invoice.company_eik, 30)      || null,
          company_address:        str(invoice.company_address, 300) || null,
          company_mol:            str(invoice.company_mol, 120)     || null,
          company_vat_registered: invoice.company_vat_registered === true,
          company_vat_number:     str(invoice.company_vat_number, 30) || null,
        }
      } else if (invoice.type === 'person') {
        invoiceData = {
          type:           'person',
          person_names:   str(invoice.person_names, 120)   || null,
          person_egn:     str(invoice.person_egn, 20)      || null,
          person_address: str(invoice.person_address, 300) || null,
          person_phone:   str(invoice.person_phone, 40)    || null,
        }
      }
    }

    const validCouriers   = Object.keys(COURIER_LABELS)
    const selectedCourier = validCouriers.includes(courier) ? courier : 'econt'

    // ── Вмъкване на поръчка ────────────────────────────────────────────────
    const insertPayload = {
      customer_name,
      customer_phone,
      customer_email:   customer_email || null,
      customer_address,
      customer_city,
      customer_notes:   [customer_notes, priceFlag].filter(Boolean).join(' ') || null,
      payment_method,
      courier:          selectedCourier,
      subtotal:         parsedSubtotal,
      shipping:         parsedShipping,
      total:            parsedTotal,
      utm_source:       utm_source || null,
      utm_campaign:     utm_campaign || null,
      wants_invoice:    wantsInvoice,
      invoice_data:     invoiceData,
    }

    const { data: order, error: orderError } = await supabaseAdmin
      .from('orders')
      .insert(insertPayload)
      .select()
      .single()

    if (orderError || !order) {
      console.error('❌ Order insert error:', orderError?.message)
      return NextResponse.json(
        { error: 'Грешка при запис на поръчката. Моля опитай отново.' },
        { status: 500 }
      )
    }

    // ── Вмъкване на артикули ───────────────────────────────────────────────
    const orderItems = cleanItems.map(i => ({ order_id: order.id, ...i }))

    const { error: itemsError } = await supabaseAdmin.from('order_items').insert(orderItems)
    if (itemsError) {
      console.error('❌ Order items error:', itemsError.message)
      await supabaseAdmin.from('orders').delete().eq('id', order.id)
      return NextResponse.json(
        { error: 'Грешка при запис на артикулите. Моля опитай отново.' },
        { status: 500 }
      )
    }

    // ✅ Поръчано е → количката на този клиент не получава напомняне (и ако DELETE-ът от
    //    браузъра не мине). По имейл и по телефон. Грешка тук не спира поръчката.
    try {
      const done = { converted: true, updated_at: new Date().toISOString() }
      if (customer_email) {
        await supabaseAdmin.from('abandoned_carts').update(done)
          .eq('email', customer_email.toLowerCase()).eq('converted', false)
      }
      const phones = Array.from(new Set([customer_phone, mobilePhone(customer_phone)].filter(Boolean))) as string[]
      await supabaseAdmin.from('abandoned_carts').update(done)
        .in('phone', phones).eq('converted', false)
    } catch (e) { console.error('[orders] cart convert failed:', e) }

    // ✅ v17 — абонамент / отказ според количката
    const optOut = body.marketing_optout === true
    if (customer_email && (optOut || body.marketing_consent === true)) {
      try {
        await saveCheckoutChoice({ email: customer_email, name: customer_name, phone: customer_phone, optOut })
      } catch (e: any) { console.error('[orders] consent save failed:', e?.message || e) }
    }

    // ── Emails (подателят идва от Настройки) ────────────────────────────────
    // ✅ v13 — поръчката вече Е записана. Каквото и да стане с писмата (шаблон,
    //    настройки, SES), клиентът получава "успех". Всеки опит се логва в
    //    transactional_email_logs (успех или грешка).
    const sendCustomerEmail = async () => {
      if (!order.customer_email) return
      if (!(await isEnabled('order_confirmation'))) {
        await logEmail({ to_email: order.customer_email, subject: `Поръчка ${order.order_number}`, category: 'order', status: 'skipped', error: 'писмото е изключено от „Писма“' })
        return
      }
      let subject = ''
      try {
        const tpl = await renderOrderEmail('order_confirmation', order, orderItems)
        subject = tpl.subject
        const result = await sendEmail({ to: order.customer_email, subject, html: tpl.html, tag: 'order' })
        await logTransactionalEmail({
          order_id: order.id, to_email: order.customer_email, kind: 'order_confirmation',
          subject, success: true, ses_message_id: result.messageId,
        })
      } catch (e: any) {
        console.error('Customer email error:', e?.message || e)
        await logTransactionalEmail({
          order_id: order.id, to_email: order.customer_email, kind: 'order_confirmation',
          subject: subject || '(шаблонът не се генерира)', success: false, error: e?.message || e,
        })
      }
    }

    const sendAdminEmail = async () => {
      if (!(await isEnabled('admin_order'))) return
      let adminEmail = process.env.ADMIN_EMAIL || 'support@dennyangelow.com'
      let subject = ''
      try {
        const { data: adminEmailSetting } = await supabaseAdmin
          .from('settings').select('value').eq('key', 'admin_email').maybeSingle()
        adminEmail = adminEmailSetting?.value || adminEmail

        const tpl = await renderOrderEmail('admin_order', order, orderItems)
        subject = tpl.subject
        const result = await sendEmail({ to: adminEmail, subject, html: tpl.html, tag: 'admin' })
        await logTransactionalEmail({
          order_id: order.id, to_email: adminEmail, kind: 'admin_notify',
          subject, success: true, ses_message_id: result.messageId,
        })
      } catch (e: any) {
        console.error('Admin email error:', e?.message || e)
        await logTransactionalEmail({
          order_id: order.id, to_email: adminEmail, kind: 'admin_notify',
          subject: subject || '(шаблонът не се генерира)', success: false, error: e?.message || e,
        })
      }
    }

    // И двете функции хващат собствените си грешки → Promise.all никога не отхвърля
    await Promise.all([sendCustomerEmail(), sendAdminEmail()])

    console.log('✅ Order created:', order.order_number, wantsInvoice ? `| Фактура: ${invoiceData?.type}` : '')

    return NextResponse.json({
      success: true,
      order_number: order.order_number,
      order_id: order.id,
    })
  } catch (error: any) {
    console.error('❌ Order creation failed:', error?.message || error)
    return NextResponse.json(
      { error: 'Грешка при поръчката. Моля опитай отново.' },
      { status: 500 }
    )
  }
}

// Записва клиента според избора му в количката.
// optOut=false → абонира се (consent_source='checkout_softoptin'); optOut=true → не получава оферти.
const NO_OFFERS = 'no-offers'

async function saveCheckoutChoice(p: { email: string; name: string; phone: string; optOut: boolean }) {
  const email = p.email.toLowerCase()
  const now = new Date().toISOString()

  const { data: existing, error: readError } = await supabaseAdmin
    .from('leads').select('id, name, phone, subscribed, consent_at, tags').eq('email', email).maybeSingle()
  if (readError) throw new Error(readError.message)

  if (existing) {
    // Отписаният си остава отписан — нова поръчка не отменя отписването
    if (existing.subscribed === false) return
    const tags: string[] = existing.tags || []
    const patch: Record<string, unknown> = { updated_at: now }
    if (p.optOut) {
      patch.consent_at = null
      patch.consent_source = 'checkout_optout'
      if (!tags.includes(NO_OFFERS)) patch.tags = [...tags, NO_OFFERS]
    } else if (!existing.consent_at && !tags.includes(NO_OFFERS)) {
      // Пазим първата дата на съгласие; веднъж отказал — не го абонираме пак от количката
      patch.consent_at = now
      patch.consent_source = 'checkout_softoptin'
    }
    if (!existing.name)  patch.name  = p.name
    if (!existing.phone) patch.phone = p.phone
    const { error } = await supabaseAdmin.from('leads').update(patch).eq('id', existing.id)
    if (error) throw new Error(error.message)
    return
  }

  const { error } = await supabaseAdmin.from('leads').insert({
    email, name: p.name, phone: p.phone,
    source: 'order', subscribed: true,
    tags:           p.optOut ? ['customer', NO_OFFERS] : ['customer'],
    consent_at:     p.optOut ? null : now,
    consent_source: p.optOut ? 'checkout_optout' : 'checkout_softoptin',
    updated_at:     now,
  })
  // 23505 = записан междувременно от друга заявка
  if (error && error.code !== '23505') throw new Error(error.message)
}

// GET — само за admin (защитено в middleware.ts)
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const page   = Math.max(1, parseInt(searchParams.get('page')  || '1', 10) || 1)
  const limit  = Math.min(1000, Math.max(1, parseInt(searchParams.get('limit') || '20', 10) || 20))
  const status = searchParams.get('status')
  const lean   = searchParams.get('lean') === '1'
  const sinceDays = parseInt(searchParams.get('since_days') || '0', 10) || 0

  // ?changed_since=<ISO> → само новите и променените поръчки + общият брой (за да се познае изтрита)
  const changedSince = searchParams.get('changed_since')
  if (changedSince) {
    const since = new Date(changedSince)
    if (isNaN(since.getTime())) return NextResponse.json({ error: 'Невалидна дата' }, { status: 400 })
    const [changed, all] = await Promise.all([
      supabaseAdmin.from('orders').select('*, order_items(*)')
        .gte('updated_at', since.toISOString()).order('updated_at', { ascending: false }).limit(1000),
      supabaseAdmin.from('orders').select('id', { count: 'exact', head: true }),
    ])
    const failed = changed.error || all.error
    if (failed) return NextResponse.json({ error: failed.message }, { status: 500 })
    return NextResponse.json({ orders: changed.data, total_all: all.count })
  }

  let query = supabaseAdmin
    .from('orders')
    .select(lean ? '*' : '*, order_items(*)', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range((page - 1) * limit, page * limit - 1)

  if (status && status !== 'all') {
    query = query.eq('status', status)
  }
  if (sinceDays > 0) {
    query = query.gte('created_at', new Date(Date.now() - sinceDays * 86_400_000).toISOString())
  }

  const { data, error, count } = await query
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ orders: data, total: count, page, limit })
}
