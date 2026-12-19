// app/api/analytics/page-view/route.ts — v16
// ✅ v16: статистиката се чете от таблица page_view_stats_cache (1 ред, отговаря за милисекунди).
//    Таблицата се обновява на всеки 5 мин от pg_cron (виж page_view_stats_cache.sql), БЕЗ лимита на
//    API заявките. Ако кешът е по-стар от 10 мин / липсва, GET смята page_view_stats() на място и
//    записва резултата в кеша. При грешка (statement timeout) се връща последният кеш, не null.
//    Ред на проверка: памет (60с) → таблица (до 10 мин) → изчисление → стар кеш. ?fresh=1 = изчисление.
//    POST е непроменен.
//
// ✅ v15 (запазено): GET пази резултата на page_view_stats() в паметта 60 сек (и обединява едновременните
//    заявки в една). Тежката SQL функция (~54 хил. реда) вече не се изчислява при всяко отваряне/
//    рефреш на таблото. Ако изчислението се провали, а има стар резултат → връща него (stale),
//    вместо грешка. ?fresh=1 заобикаля кеша. POST е непроменен.
//    Съвет: пусни и page_views_index.sql (индекс по created_at) в Supabase → SQL Editor.
//
// ✅ v14: приема internal=true от PageViewTracker (устройство, отворило ?da_internal=1) → is_internal.
// (v13 слива твоя v12 с подобренията)
// POST (публичен — вика го PageViewTracker от посетителите) записва едно посещение.
// GET  (само admin — middleware.ts го защитава) връща готовата статистика от SQL
//      функцията page_view_stats() (виж page_views_v2.sql).
//
// ✅ v13 спрямо твоя v12:
//   • ПРИЧИНАТА ЗА НУЛИТЕ: GET викаше rpc('get_pageview_analytics') и при ВСЯКАКВА
//     грешка тихо връщаше обект с нули (catch блока). Истинската грешка оставаше само
//     в терминала. Сега GET вика page_view_stats() (виж page_views_v2.sql), а при
//     грешка връща 500 със съобщение — таблото показва грешка, не фалшиви нули.
//   • Запазено от v12: rate limit 90/60 сек (429), ограничения по дължина, path
//     започва с "/", разширеният списък с ботове.
//   • Ботове (Googlebot, Lighthouse, headless…) не се записват.
//   • Собственият ти трафик (localhost, dev, IP от ANALYTICS_EXCLUDE_IPS) се записва
//     с is_internal=true и не влиза в статистиките.
//   • Суров IP вече не се пази — само HMAC хеш (ip_hash). Старите колони
//     visitor_hash/page не се ползват (page = path, за съвместимост).
//   • Всички входове се чистят и ограничават по дължина.

import { NextRequest, NextResponse } from 'next/server'
import { createHmac } from 'crypto'
import { supabaseAdmin } from '@/lib/supabase'
import { rateLimit, getIP } from '@/lib/rate-limit'

const BOT_RE = /(googlebot|adsbot|bingbot|\bbot\b|crawler|spider|headless|lighthouse|gtmetrix|pagespeed|facebookexternalhit|meta-externalagent|bytespider|petalbot|ahrefsbot|semrushbot|gptbot|amazonbot|python-requests|axios|node-fetch|go-http|curl\/)/i
const MOBILE_RE = /Mobi|Android|iPhone|iPod/i
const ID_RE     = /^[A-Za-z0-9_-]{6,64}$/
const LOCAL_IPS = new Set(['::1', '127.0.0.1', '::ffff:127.0.0.1'])

const clean = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.trim().slice(0, max) : ''

function cleanPath(v: unknown): string | null {
  const s = clean(v, 300)
  if (!s.startsWith('/')) return null
  const p = s.split(/[?#]/)[0] || '/'
  if (p.startsWith('/admin') || p.startsWith('/api')) return null
  return p
}

function hashIp(ip: string): string | null {
  if (!ip || ip === 'unknown') return null
  const salt = process.env.ANALYTICS_SALT || process.env.ADMIN_SECRET || 'dev-analytics-salt'
  return createHmac('sha256', salt).update(ip).digest('hex').slice(0, 32)
}

const noContent = () => new NextResponse(null, { status: 204 })

export async function POST(req: NextRequest) {
  const ip = getIP(req)
  const rl = rateLimit(`pv:${ip}`, { limit: 90, window: 60 })
  if (!rl.success) {
    return NextResponse.json({ success: false, error: 'rate_limited' }, { status: 429 })
  }

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') return noContent()

  const ua   = clean(req.headers.get('user-agent'), 400)
  if (!ua || BOT_RE.test(ua)) return noContent()

  const path = cleanPath((body as any).path)
  if (!path) return noContent()

  const excluded = (process.env.ANALYTICS_EXCLUDE_IPS || '').split(',').map(s => s.trim()).filter(Boolean)
  const host = req.headers.get('host') || ''
  const is_internal =
    process.env.NODE_ENV !== 'production' ||
    LOCAL_IPS.has(ip) || excluded.includes(ip) || /^(localhost|127\.)/.test(host) ||
    (body as any).internal === true

  const vid = clean((body as any).visitor_id, 64)
  const sid = clean((body as any).session_id, 64)

  const row = {
    page:         path,                                  // старата колона — държим я = path
    path,
    referrer:     clean((body as any).referrer, 500) || null,
    utm_source:   clean((body as any).utm_source, 100)   || null,
    utm_medium:   clean((body as any).utm_medium, 100)   || null,
    utm_campaign: clean((body as any).utm_campaign, 100) || null,
    ip_address:   null,                                  // не пазим суров IP
    ip_hash:      hashIp(ip),
    user_agent:   ua,
    is_mobile:    MOBILE_RE.test(ua),
    visitor_id:   ID_RE.test(vid) ? vid : null,
    session_id:   ID_RE.test(sid) ? sid : null,
    is_internal,
    is_bot:       false,
  }

  const { error } = await supabaseAdmin.from('page_views').insert(row)
  if (error) {
    console.error('[page-view] insert:', error.message)
    return new NextResponse(null, { status: 500 })
  }
  return noContent()
}

// ── Кеш на статистиката ────────────────────────────────────────────────────────
// 1) в паметта на инстанцията (60 сек)   2) таблица page_view_stats_cache (до 10 мин)
const MEM_TTL_MS = 60_000
const DB_TTL_MS  = 10 * 60_000
let memCache: { at: number; data: unknown } | null = null
let computing: Promise<{ data: unknown; error: { message: string } | null }> | null = null

async function readDbCache(): Promise<{ data: unknown; at: number } | null> {
  try {
    const { data, error } = await supabaseAdmin
      .from('page_view_stats_cache').select('data, updated_at').eq('id', 1).maybeSingle()
    if (error || !data?.data) return null
    return { data: data.data, at: new Date(data.updated_at as string).getTime() || 0 }
  } catch { return null }
}

async function writeDbCache(data: unknown) {
  try {
    const { error } = await supabaseAdmin
      .from('page_view_stats_cache').upsert({ id: 1, data, updated_at: new Date().toISOString() })
    if (error) console.warn('[page-view] cache write:', error.message)
  } catch (e) { console.warn('[page-view] cache write failed:', e) }
}

export async function GET(req: NextRequest) {
  const fresh = new URL(req.url).searchParams.get('fresh') === '1'
  const ok = (data: unknown, tag: string, cc = 'private, max-age=30') =>
    NextResponse.json(data, { headers: { 'Cache-Control': cc, 'X-Cache': tag } })

  if (!fresh && memCache && Date.now() - memCache.at < MEM_TTL_MS) return ok(memCache.data, 'MEM')

  const db = await readDbCache()
  if (!fresh && db && Date.now() - db.at < DB_TTL_MS) {
    memCache = { at: Date.now(), data: db.data }
    return ok(db.data, 'DB')
  }

  // Изчисляваме на място (едновременните заявки делят едно изчисление)
  if (!computing) {
    computing = Promise.resolve(supabaseAdmin.rpc('page_view_stats', { p_tz: 'Europe/Sofia' }))
      .then(r => ({ data: r.data as unknown, error: r.error ? { message: r.error.message } : null }))
      .finally(() => { computing = null })
  }
  const { data, error } = await computing

  if (!error && data) {
    memCache = { at: Date.now(), data }
    void writeDbCache(data)
    return ok(data, 'MISS')
  }

  console.error('[page-view] stats:', error?.message)
  const stale = db?.data ?? memCache?.data
  if (stale) return ok(stale, 'STALE', 'no-store')
  return NextResponse.json(
    { error: 'Статистиката не може да се изчисли', detail: error?.message ?? 'празен отговор',
      hint: 'Пусни page_view_stats_cache.sql в Supabase → SQL Editor.' },
    { status: 500 }
  )
}
