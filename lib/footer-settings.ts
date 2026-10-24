// lib/footer-settings.ts — v1
// ✅ НОВО: споделен помощник. Клиентските страници (naruchnik, produkti, produkt) подаваха на
//    SiteFooter ЦЕЛИЯ settings обект — всички ключове от таблицата отиваха в HTML-а/RSC payload-а
//    на всяка страница. SiteFooter реално чете само тези 8 ключа.
//    Ако добавиш нов ключ във footer-а, добави го и тук.

export const FOOTER_KEYS = [
  'footer_about_text', 'site_email', 'site_phone', 'whatsapp_number',
  'social_facebook_url', 'social_instagram_url', 'social_youtube_url', 'social_tiktok_url',
] as const

export function pickFooterSettings(all: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!all || typeof all !== 'object') return out
  const src = all as Record<string, unknown>
  for (const k of FOOTER_KEYS) {
    const v = src[k]
    if (typeof v === 'string') out[k] = v
  }
  return out
}
