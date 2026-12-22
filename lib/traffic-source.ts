// lib/traffic-source.ts — v1 (НОВ файл)
//
// Резервен източник на трафик, когато в линка НЯМА UTM параметри.
// Ползва се от:
//   • components/analytics/PageViewTracker.tsx — записва източника на първата страница от сесията
//   • components/client/CartSystem.tsx          — взима го при поръчка → orders.utm_source
//
// Ред на предимство при поръчка (resolveOrderSource):
//   1) явни UTM (или fbclid/ttclid/gclid) от тази сесия       → sessionStorage 'da_utm' (както досега)
//   2) източник, изведен от document.referrer / приложението   → sessionStorage 'da_src'
//   3) "първи досег" до 30 дни назад (ако клиентът се връща директно, но първо е дошъл от TikTok/Facebook…)
//                                                              → localStorage 'da_first'
//   4) 'direct' — няма никаква следа
//
// Само клиентска страна (sessionStorage/localStorage); нищо не се праща към трети страни.

export interface TrafficSource { source: string; medium: string }

const SRC_KEY      = 'da_src'
const FIRST_KEY    = 'da_first'
const UTM_KEY      = 'da_utm'
const FIRST_TTL_MS = 30 * 24 * 3600 * 1000

const norm = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9._-]+/g, '-').slice(0, 60)

function fromHost(hostRaw: string): TrafficSource | null {
  const host = hostRaw.toLowerCase().replace(/^(www|m|l|lm|mobile|out)\./, '')
  if (/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/.test(host)) return { source: 'facebook',  medium: 'referral' }
  if (/(^|\.)instagram\.com$/.test(host))                                return { source: 'instagram', medium: 'referral' }
  if (/(^|\.)tiktok\.com$/.test(host))                                   return { source: 'tiktok',    medium: 'referral' }
  if (/(^|\.)(youtube\.com|youtu\.be)$/.test(host))                      return { source: 'youtube',   medium: 'referral' }
  if (/(^|\.)(twitter\.com|x\.com|t\.co)$/.test(host))                   return { source: 'twitter',   medium: 'referral' }
  if (/(^|\.)(linkedin\.com|lnkd\.in)$/.test(host))                      return { source: 'linkedin',  medium: 'referral' }
  if (/(^|\.)pinterest\./.test(host))                                    return { source: 'pinterest', medium: 'referral' }
  if (/(^|\.)viber\.com$/.test(host))                                    return { source: 'viber',     medium: 'referral' }
  if (/(^|\.)google\.[a-z.]+$/.test(host))                               return { source: 'google',    medium: 'organic' }
  if (/(^|\.)bing\.com$/.test(host))                                     return { source: 'bing',      medium: 'organic' }
  if (/(^|\.)duckduckgo\.com$/.test(host))                               return { source: 'duckduckgo', medium: 'organic' }
  if (/(^|\.)yahoo\.com$/.test(host))                                    return { source: 'yahoo',     medium: 'organic' }
  return null
}

/** Изважда източника от referrer, а ако го няма — от приложението (вграден браузър на Facebook/Instagram/TikTok). */
export function detectSource(referrer: string, userAgent: string, ownHost: string): TrafficSource {
  const ref = (referrer || '').trim()

  if (ref.startsWith('android-app://')) {
    const pkg = ref.slice('android-app://'.length).toLowerCase()
    if (pkg.includes('facebook') || pkg.includes('orca'))  return { source: 'facebook',  medium: 'app' }
    if (pkg.includes('instagram'))                         return { source: 'instagram', medium: 'app' }
    if (pkg.includes('musically') || pkg.includes('tiktok') || pkg.includes('trill')) return { source: 'tiktok', medium: 'app' }
    if (pkg.includes('google.android.googlequicksearchbox')) return { source: 'google', medium: 'organic' }
    if (pkg.includes('viber'))                             return { source: 'viber',     medium: 'app' }
  } else if (ref) {
    try {
      const host = new URL(ref).hostname.toLowerCase()
      const own  = (ownHost || '').toLowerCase().replace(/^www\./, '')
      const plain = host.replace(/^www\./, '')
      if (own && (plain === own || plain.endsWith('.' + own))) {
        // вътрешен referrer — не е източник; пада към приложение/direct
      } else {
        const known = fromHost(host)
        if (known) return known
        if (plain) return { source: norm(plain), medium: 'referral' }
      }
    } catch { /* невалиден referrer — игнорираме */ }
  }

  const ua = userAgent || ''
  if (/FBAN|FBAV|FB_IAB|FBIOS/i.test(ua))                         return { source: 'facebook',  medium: 'in-app' }
  if (/Instagram/i.test(ua))                                      return { source: 'instagram', medium: 'in-app' }
  if (/musical_ly|TikTok|BytedanceWebview|trill/i.test(ua))        return { source: 'tiktok',    medium: 'in-app' }

  return { source: 'direct', medium: 'none' }
}

/**
 * Вика се от PageViewTracker на ПЪРВАТА страница от сесията.
 * explicitSource = utm_source, ако линкът вече носи UTM / fbclid / ttclid / gclid (тогава резервният не е нужен).
 */
export function recordLandingSource(explicitSource?: string) {
  try {
    const det = explicitSource
      ? { source: norm(explicitSource), medium: 'utm' }
      : detectSource(document.referrer, navigator.userAgent, window.location.hostname)

    sessionStorage.setItem(SRC_KEY, JSON.stringify(det))

    // "първи досег" — пази се само реален източник (не 'direct') и само ако няма пресен
    if (det.source !== 'direct') {
      let fresh = false
      try {
        const cur = JSON.parse(localStorage.getItem(FIRST_KEY) || 'null')
        fresh = !!cur?.source && Date.now() - Number(cur.at || 0) < FIRST_TTL_MS
      } catch { /* ignore */ }
      if (!fresh) localStorage.setItem(FIRST_KEY, JSON.stringify({ source: det.source, at: Date.now() }))
    }
  } catch { /* storage недостъпен */ }
}

/** Ползва се при поръчка. Връща полетата за /api/orders. */
export function resolveOrderSource(): { utm_source?: string; utm_campaign?: string } {
  try {
    // 1) явни UTM от тази сесия
    const u = JSON.parse(sessionStorage.getItem(UTM_KEY) || '{}')
    if (u && (u.utm_source || u.utm_campaign)) {
      return { utm_source: u.utm_source || undefined, utm_campaign: u.utm_campaign || undefined }
    }
  } catch { /* ignore */ }

  let sessionSrc = ''
  try {
    // 2) изведен от referrer/приложение в тази сесия
    const s = JSON.parse(sessionStorage.getItem(SRC_KEY) || 'null')
    sessionSrc = s?.source || ''
    if (sessionSrc && sessionSrc !== 'direct') return { utm_source: sessionSrc }
  } catch { /* ignore */ }

  try {
    // 3) първи досег до 30 дни назад
    const f = JSON.parse(localStorage.getItem(FIRST_KEY) || 'null')
    if (f?.source && Date.now() - Number(f.at || 0) < FIRST_TTL_MS) return { utm_source: String(f.source) }
  } catch { /* ignore */ }

  // 4) няма следа
  return sessionSrc ? { utm_source: sessionSrc } : {}
}
