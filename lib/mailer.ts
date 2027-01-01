// lib/mailer.ts — единна точка за изпращане на имейли в целия проект — v5
// ✅ v5: всяко изпращане (и неуспех) се записва в дневника email_messages.
//
// ✅ v4: два доставчика — Brevo и Amazon SES. Активният се чете от
//    settings.email_provider ('brevo' | 'ses'; липсва → 'ses', т.е. както досега).
//    Сменя се от Настройки → карта "Доставчик на имейли".
// ✅ v4: unsubscribeEmail → List-Unsubscribe хедър с отписване с един клик
//    (само през Brevo). Подавай го за маркетинг писма, НЕ за потвърждения на поръчки.
//
// Всеки route, който праща имейл, минава ЕДИНСТВЕНО през sendEmail().

import { sendViaSES, htmlToText, type SESSendResult } from '@/lib/ses'
import { sendViaBrevo } from '@/lib/brevo'
import { getEmailSettings } from '@/lib/email-settings'
import { createUnsubscribeToken } from '@/lib/unsubscribe-token'
import { supabaseAdmin } from '@/lib/supabase'
import { logEmail } from '@/lib/email-log'
import { tagLinks } from '@/lib/email-links'

export type EmailProvider = 'brevo' | 'ses'

export interface SendEmailParams {
  to:      string
  from?:   string
  subject: string
  html:    string
  unsubscribeEmail?: string
  provider?: EmailProvider   // само за тестовия бутон
  tag?: string               // вид писмо → разбивка в статистиките
  ref?: string               // кое точно писмо/кампания
}

export async function getEmailProvider(): Promise<EmailProvider> {
  const { data, error } = await supabaseAdmin
    .from('settings').select('value').eq('key', 'email_provider').maybeSingle()
  if (error) console.error('[mailer] не мога да прочета email_provider:', error.message)
  return data?.value === 'brevo' ? 'brevo' : 'ses'
}

/** "Име <имейл>" → { name, email } */
function parseFrom(from: string): { name: string; email: string } {
  const m = from.match(/^\s*(.*?)\s*<([^>]+)>\s*$/)
  return m ? { name: m[1].replace(/^"|"$/g, ''), email: m[2].trim() } : { name: '', email: from.trim() }
}

async function unsubscribeHeaders(email: string): Promise<Record<string, string> | undefined> {
  try {
    const site  = process.env.NEXT_PUBLIC_SITE_URL || 'https://dennyangelow.com'
    const clean = email.trim().toLowerCase()
    const token = await createUnsubscribeToken(clean)
    return {
      'List-Unsubscribe':      `<${site}/api/leads/unsubscribe?email=${encodeURIComponent(clean)}&token=${token}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    }
  } catch (e: any) {
    console.error('[mailer] List-Unsubscribe пропуснат:', e?.message || e)
    return undefined
  }
}

export async function sendEmail(params: SendEmailParams): Promise<SESSendResult> {
  const { to, subject, tag, ref } = params
  try {
    const result = await deliver({ ...params, html: tagLinks(params.html, tag, ref) })
    await logEmail({ to_email: to, subject, category: tag, ref, status: 'sent', message_id: result.messageId })
    return result
  } catch (e: any) {
    await logEmail({ to_email: to, subject, category: tag, ref, status: 'failed', error: String(e?.message || e) })
    throw e
  }
}

async function deliver({ to, from, subject, html, unsubscribeEmail, provider, tag }: SendEmailParams): Promise<SESSendResult> {
  const [active, settings] = await Promise.all([
    provider ? Promise.resolve(provider) : getEmailProvider(),
    getEmailSettings(),
  ])
  const sender = from ? parseFrom(from) : { name: settings.fromName, email: settings.fromAddr }

  if (active === 'brevo') {
    return sendViaBrevo({
      to, subject, html, tag,
      text:     htmlToText(html),
      fromName: sender.name || settings.fromName,
      fromAddr: sender.email,
      replyTo:  settings.replyTo,
      headers:  unsubscribeEmail ? await unsubscribeHeaders(unsubscribeEmail) : undefined,
    })
  }

  return sendViaSES({
    to, subject, html,
    from:    from || `${settings.fromName} <${settings.fromAddr}>`,
    replyTo: settings.replyTo,
  })
}
