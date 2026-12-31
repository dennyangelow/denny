// app/api/admin/email-provider/route.ts — v1
// GET  → активният доставчик и кои ключове са зададени (без стойностите им).
// POST { action: 'set',  provider }      → сменя доставчика.
// POST { action: 'test', provider, to }  → тестово писмо през избрания доставчик.

import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { isAdminRequest } from '@/lib/admin-guard'
import { sendEmail, getEmailProvider, type EmailProvider } from '@/lib/mailer'

export const dynamic = 'force-dynamic'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

const configured = () => ({
  brevo:        !!process.env.BREVO_API_KEY,
  brevoWebhook: !!process.env.BREVO_WEBHOOK_SECRET,
  ses:          !!(process.env.SES_ACCESS_KEY_ID && process.env.SES_SECRET_ACCESS_KEY),
})

const deny = () => NextResponse.json({ error: 'Неоторизиран достъп' }, { status: 401 })

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return deny()
  return NextResponse.json({ provider: await getEmailProvider(), configured: configured() })
}

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return deny()
  const body = await req.json().catch(() => ({}))
  const provider = body.provider as EmailProvider
  if (provider !== 'brevo' && provider !== 'ses') {
    return NextResponse.json({ error: 'Непознат доставчик' }, { status: 400 })
  }
  if (!configured()[provider]) {
    return NextResponse.json({ error: 'Липсват ключовете за този доставчик във Vercel' }, { status: 400 })
  }

  if (body.action === 'set') {
    const { error } = await supabaseAdmin
      .from('settings').upsert({ key: 'email_provider', value: provider }, { onConflict: 'key' })
    if (error) return NextResponse.json({ error: 'Грешка при запис' }, { status: 500 })
    return NextResponse.json({ success: true, provider })
  }

  if (body.action === 'test') {
    const to = String(body.to ?? '').trim().toLowerCase()
    if (!EMAIL_RE.test(to) || to.length > 254) {
      return NextResponse.json({ error: 'Невалиден имейл адрес' }, { status: 400 })
    }
    try {
      await sendEmail({
        tag: 'test',
        to, provider,
        subject: `[ТЕСТ] Писмо през ${provider === 'brevo' ? 'Brevo' : 'Amazon SES'}`,
        html: '<p>Здравей!</p><p>Ако четеш това, изпращането работи. ✅</p>',
      })
      return NextResponse.json({ success: true })
    } catch (e: any) {
      // админ-only ендпойнт: пълната грешка помага при настройката
      return NextResponse.json({ error: e?.message || 'Грешка при изпращане' }, { status: 502 })
    }
  }

  return NextResponse.json({ error: 'Непознато действие' }, { status: 400 })
}
