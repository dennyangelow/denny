// lib/email-links.ts — v1
// Всеки линк към сайта в маркетинг писмо носи белег кое писмо е. Кошницата го записва в поръчката
// (orders.utm_source / utm_campaign), така се разпознават „директните“ поръчки от писмата.

export const MARKETING_CATEGORIES = ['guide', 'guide_series', 'cart', 'post_order', 'campaign']
const SKIP = ['/unsubscribe', '/api/', '/admin', '/otziv']

function ownHosts(): string[] {
  const hosts = ['dennyangelow.com']
  try { hosts.push(new URL(process.env.NEXT_PUBLIC_SITE_URL || '').hostname.replace(/^www\./, '')) } catch { /* няма зададен */ }
  return hosts
}

export function tagLinks(html: string, category?: string, ref?: string | null): string {
  if (!ref || !category || !MARKETING_CATEGORIES.includes(category)) return html
  const hosts = ownHosts()
  return html.replace(/href="([^"]+)"/g, (whole, raw: string) => {
    try {
      const url = new URL(raw.replace(/&amp;/g, '&'))
      if (!/^https?:$/.test(url.protocol) || !hosts.includes(url.hostname.replace(/^www\./, ''))) return whole
      if (SKIP.some(p => url.pathname.startsWith(p)) || url.searchParams.has('utm_source')) return whole
      url.searchParams.set('utm_source', 'email')
      url.searchParams.set('utm_medium', 'email')
      url.searchParams.set('utm_campaign', ref.slice(0, 100))
      return `href="${url.toString().replace(/&/g, '&amp;')}"`
    } catch {
      return whole
    }
  })
}
