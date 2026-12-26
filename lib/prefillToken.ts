// Подписан личен линк: <поръчка>.<срок>.<подпис>. Без подписа не може да се познае или промени.
import { createHmac, timingSafeEqual } from 'crypto'

const sign = (data: string, secret: string) =>
  createHmac('sha256', secret).update(`prefill:${data}`).digest('base64url')

export function createToken(orderId: string, days = 30): string | null {
  const secret = process.env.ADMIN_SECRET
  if (!secret) return null
  const data = `${orderId}.${Math.floor(Date.now() / 1000) + days * 86400}`
  return `${data}.${sign(data, secret)}`
}

export function readToken(token: string): string | null {
  const secret = process.env.ADMIN_SECRET
  const [orderId, exp, sig] = token.split('.')
  if (!secret || !orderId || !exp || !sig) return null
  const good = Buffer.from(sign(`${orderId}.${exp}`, secret))
  const got = Buffer.from(sig)
  if (got.length !== good.length || !timingSafeEqual(got, good)) return null
  return Number(exp) * 1000 > Date.now() ? orderId : null
}
