// lib/brevo.ts — v1
// Транспорт през Brevo (HTTP API, без SDK). Нужна env променлива: BREVO_API_KEY.
// Вика се само от lib/mailer.ts.

import { MailError } from '@/lib/mail-error'

export interface BrevoEmailParams {
  to:       string
  fromName: string
  fromAddr: string
  subject:  string
  html:     string
  text:     string
  replyTo?: string
  headers?: Record<string, string>
  tag?:     string
}

export async function sendViaBrevo(p: BrevoEmailParams): Promise<{ messageId: string | undefined }> {
  const apiKey = process.env.BREVO_API_KEY
  if (!apiKey) throw new MailError('BREVO_API_KEY не е зададен във Vercel', true)

  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender:      { name: p.fromName, email: p.fromAddr },
      to:          [{ email: p.to }],
      subject:     p.subject,
      htmlContent: p.html,
      textContent: p.text,
      ...(p.replyTo ? { replyTo: { email: p.replyTo } } : {}),
      ...(p.headers ? { headers: p.headers } : {}),
      ...(p.tag ? { tags: [p.tag] } : {}),
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  })

  const data: any = await res.json().catch(() => ({}))
  if (!res.ok) {
    // Ключ/права, изчерпан лимит или проблем при Brevo → писмото не е виновно, опитваме по-късно.
    const retryLater = [401, 402, 403, 429].includes(res.status) || res.status >= 500
      || data?.code === 'not_enough_credits'
    throw new MailError(`Brevo ${res.status}: ${data?.message || data?.code || 'неизвестна грешка'}`, retryLater)
  }
  return { messageId: data?.messageId }
}
