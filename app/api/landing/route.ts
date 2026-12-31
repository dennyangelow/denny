// app/api/landing/route.ts — САМО админ: списък, създаване, редакция и триене на лендинг страници
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { isAdminRequest } from '@/lib/admin-guard'
import { TEMPLATES } from '@/lib/landing'

const no = (error: string, status = 400) => NextResponse.json({ error }, { status })

export const dynamic = 'force-dynamic'   // без кеш: админът винаги вижда последното
export const fetchCache = 'force-no-store'   // Next кешира заявките към Supabase — без това се виждат стари данни

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return no('Неоторизиран достъп', 401)
  const since = new Date(Date.now() - 30 * 86400000).toISOString()
  const [pages, own, aff] = await Promise.all([
    supabaseAdmin.from('landing_pages').select('*').order('created_at', { ascending: false }),
    supabaseAdmin.from('products').select('slug, name').eq('active', true).order('sort_order'),
    supabaseAdmin.from('affiliate_products').select('slug, name').eq('active', true).order('name'),
  ])
  if (pages.error) return no(pages.error.message, 500)
  const withStats = await Promise.all((pages.data || []).map(async p => {
    const path = `/oferta/${p.slug}`
    const [v, r] = await Promise.all([
      supabaseAdmin.from('page_views').select('id', { count: 'exact', head: true }).eq('path', path).eq('is_internal', false).gte('created_at', since),
      supabaseAdmin.from('offer_requests').select('id', { count: 'exact', head: true }).eq('landing', path).eq('is_internal', false).gte('created_at', since),
    ])
    return { ...p, views: v.count || 0, requests: r.count || 0 }
  }))
  return NextResponse.json({ pages: withStats, products: own.data || [], affiliate: aff.data || [] }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return no('Неоторизиран достъп', 401)
  const b = await req.json().catch(() => ({}))
  const slug = String(b.slug || '').toLowerCase().trim()
  if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(slug)) return no('Адресът: само латински букви, цифри и тире')
  const t = TEMPLATES[b.template] || TEMPLATES.offer
  const { error } = await supabaseAdmin.from('landing_pages').insert({ slug, title: String(b.title || slug).slice(0, 120), template: b.template || 'offer', blocks: b.blocks || t.blocks })
  if (error) return no(error.code === '23505' ? 'Вече има страница с този адрес' : error.message)
  return NextResponse.json({ ok: true })
}

export async function PATCH(req: NextRequest) {
  if (!(await isAdminRequest(req))) return no('Неоторизиран достъп', 401)
  const b = await req.json().catch(() => ({}))
  if (!b.id || !Array.isArray(b.blocks) || !['draft', 'published', 'archived'].includes(b.status)) return no('Невалидни данни')
  const { error } = await supabaseAdmin.from('landing_pages').update({ title: String(b.title).slice(0, 120), status: b.status, blocks: b.blocks }).eq('id', b.id)
  return error ? no(error.message, 500) : NextResponse.json({ ok: true })
}

export async function DELETE(req: NextRequest) {
  if (!(await isAdminRequest(req))) return no('Неоторизиран достъп', 401)
  const id = new URL(req.url).searchParams.get('id')
  if (!id) return no('Липсва ID')
  const { error } = await supabaseAdmin.from('landing_pages').delete().eq('id', id)
  return error ? no(error.message, 500) : NextResponse.json({ ok: true })
}
