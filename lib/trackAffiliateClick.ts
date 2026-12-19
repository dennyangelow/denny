// lib/trackAffiliateClick.ts — v5
// ✅ v5: праща и visitor_id (същият като PageViewTracker) + НОВА функция trackBlogOwnClick() — клик по СОБСТВЕН
//    продукт от статия (отива само в blog_clicks, не в affiliate_clicks). Старите извиквания работят непроменени.
// ✅ v4: 4-ти по избор аргумент refPost — slug на статията, от която е кликнато (праща се като ref_post).
//    Старите извиквания (2–3 аргумента) работят непроменени. Сървърът (app/api/analytics/affiliate-click)
//    трябва да запише ref_post, за да се види КОЯ статия носи кликовете — до тогава полето се игнорира.
// Извиква се на ВСЕКИ клик върху афилиейт линк — от Client Components
//
// ✅ v3:
//   • partnerFromUrl(href) — извежда търговеца от адреса на линка ("https://www.agroapteki.com/x" → "agroapteki").
//     Нужно е, защото 5 407 клика в базата са със partner = "category": категорийните линкове (category_links)
//     нямаха попълнен partner и кодът падаше на резервната стойност "category" → не се знаеше при кой търговец
//     отива кликът. Сега липсващият partner се извежда от самия линк.
//   • празен/липсващ partner вече не се губи (route-ът връща 400 без partner) → пада на "unknown".

function getVisitorId(): string | undefined {
  try { return localStorage.getItem('da_vid') || undefined } catch { return undefined }
}

// ✅ v2: праща internal=true, ако устройството е маркирано с ?da_internal=1 (виж PageViewTracker.tsx)
function isInternalDevice(): boolean {
  try { return localStorage.getItem('da_internal') === '1' } catch { return false }
}

/** "https://www.agroapteki.com/shop/x" → "agroapteki"; вътрешен/невалиден адрес → "". */
export function partnerFromUrl(href: string | null | undefined): string {
  if (!href) return ''
  try {
    const host  = new URL(href).hostname.toLowerCase().replace(/^www\./, '')
    const parts = host.split('.').filter(Boolean)
    if (parts.length === 0) return ''
    // "foo.co.uk" → "foo"; "shop.agroapteki.com" → "agroapteki"
    const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'edu'])
    let label = parts.length >= 2 ? parts[parts.length - 2] : parts[0]
    if (SECOND_LEVEL.has(label) && parts.length >= 3) label = parts[parts.length - 3]
    return label.replace(/[^a-z0-9-]/g, '').slice(0, 60)
  } catch {
    return ''
  }
}

export async function trackAffiliateClick(
  partner: string,
  productSlug: string,
  // ✅ НОВО — откъде е кликнато (напр. 'blog', 'produkt-page'). По избор,
  //    за да не чупи стари извиквания без трети аргумент. Позволява
  //    разграничаване в статистиката без да жертваме реалния partner
  //    (виж GET в app/api/analytics/affiliate-click/route.ts → bySource).
  source?: string,
  refPost?: string,
): Promise<void> {
  try {
    partner = (partner || '').trim() || 'unknown'
    await fetch('/api/analytics/affiliate-click', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // keepalive = изпраща дори ако страницата navigates away веднага
      keepalive: true,
      body: JSON.stringify({ partner, product_slug: productSlug, source, ref_post: refPost, visitor_id: getVisitorId(), internal: isInternalDevice() }),
    })
  } catch {
    // Никога не блокираме потребителя заради tracking грешка
  }
}

/** ✅ v5: клик по СОБСТВЕН продукт (Atlas Terra) от статия → само статистиката „по статия“ (blog_clicks). */
export async function trackBlogOwnClick(productSlug: string, postSlug: string): Promise<void> {
  try {
    await fetch('/api/analytics/affiliate-click', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({ kind: 'own', product_slug: productSlug, ref_post: postSlug, source: 'blog', visitor_id: getVisitorId(), internal: isInternalDevice() }),
    })
  } catch {
    // Никога не блокираме потребителя заради tracking грешка
  }
}
