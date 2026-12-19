// app/api/blog/stats/route.ts — v1
// Статистика „по статия“ за админ панела (таб „Блог“ → „📊 Резултати“). САМО за админ.
//   • прегледи и уникални посетители — от page_views (пътища /blog/<slug>), без твоите (is_internal) посещения
//   • кликове по продуктови карти (партньорски + собствени) — от blog_clicks (sql/02_blog_stats.sql)
//   • leads (изтеглени наръчници) — от leads, по utm_campaign = blog-<slug> (праща го BlogHandbookEmbed)
// Ако blog_clicks още не съществува → clicksReady:false и панелът показва подсказка; прегледите и leads работят.

import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { isAdminRequest } from '@/lib/admin-guard'

const PAGE = 1000

async function fetchAll<T>(build: (from: number, to: number) => any): Promise<{ rows: T[]; error: any }> {
  const rows: T[] = []
  for (let from = 0; from < 200000; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1)
    if (error) return { rows, error }
    rows.push(...((data || []) as T[]))
    if (!data || data.length < PAGE) break
  }
  return { rows, error: null }
}

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Неоторизиран достъп' }, { status: 401 })
  }
  try {
    const daysRaw = parseInt(new URL(req.url).searchParams.get('days') || '30', 10)
    const days    = [7, 30, 90].includes(daysRaw) ? daysRaw : 30
    const since   = new Date(Date.now() - days * 86400000).toISOString()

    // 1) статии
    const postsRes = await supabaseAdmin
      .from('blog_posts').select('slug, title, category, status, published_at')
      .eq('active', true).order('published_at', { ascending: false })
    if (postsRes.error) throw postsRes.error

    // 2) прегледи
    const viewsRes = await fetchAll<{ path: string; visitor_id: string | null }>((from, to) =>
      supabaseAdmin.from('page_views').select('path, visitor_id')
        .like('path', '/blog/%').eq('is_internal', false).gte('created_at', since)
        .order('created_at', { ascending: false }).range(from, to))
    if (viewsRes.error) throw viewsRes.error

    const views:  Record<string, number>      = {}
    const unique: Record<string, Set<string>> = {}
    for (const v of viewsRes.rows) {
      const slug = String(v.path || '').replace(/^\/blog\//, '').replace(/\/$/, '')
      if (!slug || slug.includes('/') || slug === 'rss.xml') continue
      views[slug] = (views[slug] || 0) + 1
      if (v.visitor_id) (unique[slug] ||= new Set()).add(v.visitor_id)
    }

    // 3) кликове по карти (таблицата може да не съществува още)
    let clicksReady = true
    let clicksError = ''
    const clicks: Record<string, { affiliate: number; own: number }> = {}
    const targets: Record<string, { type: string; slug: string; count: number }> = {}
    const clicksRes = await fetchAll<{ post_slug: string; target_type: string; target_slug: string }>((from, to) =>
      supabaseAdmin.from('blog_clicks').select('post_slug, target_type, target_slug')
        .eq('is_internal', false).gte('created_at', since)
        .order('created_at', { ascending: false }).range(from, to))
    if (clicksRes.error) {
      clicksReady = false
      clicksError = String(clicksRes.error.message || clicksRes.error)
    } else {
      for (const c of clicksRes.rows) {
        const e = (clicks[c.post_slug] ||= { affiliate: 0, own: 0 })
        if (c.target_type === 'own') e.own++; else e.affiliate++
        const k = `${c.target_type}:${c.target_slug}`
        const t = (targets[k] ||= { type: c.target_type, slug: c.target_slug, count: 0 })
        t.count++
      }
    }

    // 4) leads от форми за наръчник в статии
    const leads: Record<string, number> = {}
    let leadsOther = 0
    const leadsRes = await fetchAll<{ utm_campaign: string | null; source: string | null }>((from, to) =>
      supabaseAdmin.from('leads').select('utm_campaign, source')
        .gte('downloaded_at', since).or('utm_campaign.like.blog-*,source.eq.blog')
        .order('downloaded_at', { ascending: false }).range(from, to))
    if (!leadsRes.error) {
      for (const l of leadsRes.rows) {
        const m = /^blog-(.+)$/.exec(l.utm_campaign || '')
        if (m) leads[m[1]] = (leads[m[1]] || 0) + 1; else leadsOther++
      }
    }

    const posts = (postsRes.data || []).map((p: any) => {
      const v = views[p.slug] || 0
      const c = clicks[p.slug] || { affiliate: 0, own: 0 }
      return {
        slug: p.slug, title: p.title, category: p.category, status: p.status, published_at: p.published_at,
        views: v, unique: unique[p.slug]?.size || 0,
        affiliateClicks: c.affiliate, ownClicks: c.own, leads: leads[p.slug] || 0,
        ctr: v > 0 ? Math.round(((c.affiliate + c.own) / v) * 1000) / 10 : 0,
      }
    }).sort((a, b) => b.views - a.views)

    const sum = (f: (p: typeof posts[number]) => number) => posts.reduce((s, p) => s + f(p), 0)
    return NextResponse.json({
      days, clicksReady, clicksError,
      totals: {
        views: sum(p => p.views), affiliateClicks: sum(p => p.affiliateClicks),
        ownClicks: sum(p => p.ownClicks), leads: sum(p => p.leads), leadsOther,
      },
      posts,
      topTargets: Object.values(targets).sort((a, b) => b.count - a.count).slice(0, 10),
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err: any) {
    console.error('[blog/stats]', err?.message || err)
    return NextResponse.json({ error: 'Статистиката не може да се изчисли', detail: err?.message }, { status: 500 })
  }
}
