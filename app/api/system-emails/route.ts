// app/api/system-emails/route.ts — v1
// Екранът „✉️ Всички писма“. Защитен от middleware (админ) + проверка тук.
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { isAdminRequest } from '@/lib/admin-guard'
import { sendEmail } from '@/lib/mailer'
import {
  SYSTEM_EMAILS, SYSTEM_EMAIL_KEYS, SystemEmailKey, SystemEmailConfig,
  readSystemConfig, writeSystemConfig, renderOrderEmail, renderGuideEmail, renderPickupSms,
} from '@/lib/system-emails'

export const dynamic = 'force-dynamic'

async function guideTemplate() {
  const { data } = await supabaseAdmin
    .from('email_templates').select('subject, body_html').eq('template_key', 'naruchnik_welcome').maybeSingle()
  return data?.subject && data?.body_html ? { subject: data.subject, body: data.body_html } : null
}

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    const cfg = await readSystemConfig(true)
    const guide = await guideTemplate()
    const emails = await Promise.all(SYSTEM_EMAIL_KEYS.map(async key => {
      const m = SYSTEM_EMAILS[key]
      const c = cfg[key] || {}
      const own = key === 'guide_delivery' ? guide : (c.subject && c.body ? { subject: c.subject, body: c.body } : null)
      return {
        key, label: m.label, when: m.when, to: m.to, manual: !!m.manual, vars: m.vars,
        enabled: c.enabled ?? m.enabledByDefault,
        custom: !!own,
        subject: own?.subject ?? m.subject,
        body: own?.body ?? m.body,
        sms: m.sms ? (c.sms || m.sms) : null,
      }
    }))
    return NextResponse.json({ emails })
  } catch (e: any) {
    console.error('[system-emails] GET:', e?.message || e)
    return NextResponse.json({ error: 'Писмата не се заредиха' }, { status: 500 })
  }
}

const SAMPLE_ITEMS = [
  { product_name: 'Atlas Terra 20 л', quantity: 1, total_price: 40 },
  { product_name: 'Atlas Terra AMINO 1 л', quantity: 2, total_price: 30 },
]
const SAMPLE_ORDER = {
  order_number: 'ПРИМЕР-1', customer_name: 'Иван Петров', customer_phone: '0888 000 000',
  customer_email: 'ivan@example.com', customer_city: 'Пловдив', customer_address: 'офис на Еконт „Център“',
  customer_notes: 'Обадете се преди доставка', courier: 'econt', tracking_number: null,
  total: 76, shipping: 6,
}

async function render(key: SystemEmailKey, to: string, draft?: SystemEmailConfig) {
  if (key === 'guide_delivery') {
    const { data } = await supabaseAdmin.from('naruchnici').select('slug').eq('active', true).limit(1).maybeSingle()
    return renderGuideEmail({ email: to, name: 'Иван', slug: data?.slug || 'super-domati' }, draft)
  }
  return renderOrderEmail(key, SAMPLE_ORDER, SAMPLE_ITEMS, draft)
}

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const b = await req.json().catch(() => null)
  const key = b?.key as SystemEmailKey
  if (!SYSTEM_EMAIL_KEYS.includes(key)) return NextResponse.json({ error: 'Непознато писмо' }, { status: 400 })

  const subject = clean(b.subject, 200)
  const body = clean(b.body, 100000)
  const sms = clean(b.sms, 600)
  const draft = subject && body ? { subject, body, sms } : undefined

  try {
    const current = (await readSystemConfig(true))[key] || {}

    switch (b.action) {
      case 'toggle':
        await writeSystemConfig(key, { ...current, enabled: b.enabled === true })
        return NextResponse.json({ ok: true })

      case 'save':
        if (!draft) return NextResponse.json({ error: 'Темата и текстът са задължителни' }, { status: 400 })
        if (key === 'guide_delivery') {
          // Текстът на наръчника живее в библиотеката с темплейти (ползва го и серията)
          const { error } = await supabaseAdmin.from('email_templates').upsert(
            { template_key: 'naruchnik_welcome', subject, body_html: body, updated_at: new Date().toISOString() },
            { onConflict: 'template_key' })
          if (error) throw new Error(error.message)
        } else {
          await writeSystemConfig(key, { ...current, subject, body, ...(sms ? { sms } : {}) })
        }
        return NextResponse.json({ ok: true })

      case 'reset':
        if (key === 'guide_delivery') return NextResponse.json({ error: 'Този текст се управлява от Темплейти' }, { status: 400 })
        await writeSystemConfig(key, { enabled: current.enabled })
        return NextResponse.json({ ok: true })

      case 'preview': {
        const out = await render(key, 'primer@example.com', b.custom ? draft : {})
        const smsText = key === 'pickup_reminder' ? await renderPickupSms(SAMPLE_ORDER, { sms }) : null
        return NextResponse.json({ ...out, sms: smsText })
      }

      case 'test': {
        const to = clean(b.to, 255)
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return NextResponse.json({ error: 'Въведи валиден имейл за теста' }, { status: 400 })
        const out = await render(key, to, b.custom ? draft : {})
        await sendEmail({ to, subject: `[ТЕСТ] ${out.subject}`, html: out.html, tag: 'test' })
        return NextResponse.json({ ok: true })
      }

      default:
        return NextResponse.json({ error: 'Непознато действие' }, { status: 400 })
    }
  } catch (e: any) {
    console.error('[system-emails] POST:', e?.message || e)
    return NextResponse.json({ error: String(e?.message || 'Грешка').slice(0, 200) }, { status: 500 })
  }
}
