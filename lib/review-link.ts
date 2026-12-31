// lib/review-link.ts — v1
// Личен подписан линк за отзив по поръчка: /otziv?order=<id>&t=<подпис>. Само за сървъра.

const enc = new TextEncoder()

async function sign(orderId: string): Promise<string> {
  const secret = process.env.UNSUBSCRIBE_SECRET || process.env.ADMIN_SECRET
    || (process.env.NODE_ENV !== 'production' ? 'dev-review-secret' : '')
  if (!secret) throw new Error('липсва UNSUBSCRIBE_SECRET')
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`review.${orderId}`))
  return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('')
}

export async function reviewUrl(siteUrl: string, orderId: string): Promise<string> {
  return `${siteUrl}/otziv?order=${encodeURIComponent(orderId)}&t=${await sign(orderId)}`
}

export async function verifyReviewToken(orderId: string, token: string): Promise<boolean> {
  if (!orderId || !token) return false
  const expected = await sign(orderId)
  if (expected.length !== token.length) return false
  let diff = 0
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ token.charCodeAt(i)
  return diff === 0
}
