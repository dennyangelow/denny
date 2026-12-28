// lib/offer-stats.ts — /oferta за 30 дни: посетители → заявки → спечелени, по източник (utm_source)
import { supabaseAdmin } from '@/lib/supabase'

export interface SourceStat { source: string; visitors: number; requests: number; won: number; value: number }

export async function offerStats(): Promise<SourceStat[]> {
  const since = new Date(Date.now() - 30 * 86400000).toISOString()
  const map = new Map<string, SourceStat & { ids: Set<string> }>()
  const get = (s: string | null) => {
    const k = (s || 'директно / друго').toLowerCase()
    let v = map.get(k)
    if (!v) map.set(k, v = { source: k, visitors: 0, requests: 0, won: 0, value: 0, ids: new Set() })
    return v
  }
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseAdmin.from('page_views').select('id, visitor_id, utm_source')
      .like('path', '/oferta%').eq('is_internal', false).gte('created_at', since).order('id').range(from, from + 999)
    if (error) throw new Error(error.message)
    for (const r of data || []) get(r.utm_source).ids.add(r.visitor_id || r.id)
    if (!data || data.length < 1000) break
  }
  const { data, error } = await supabaseAdmin.from('offer_requests').select('utm_source, status, order_value')
    .eq('is_internal', false).gte('created_at', since).limit(1000)
  if (error) throw new Error(error.message)
  for (const r of data || []) {
    const v = get(r.utm_source)
    v.requests++
    if (r.status === 'won') { v.won++; v.value += Number(r.order_value) || 0 }
  }
  return Array.from(map.values()).map(({ ids, ...v }) => ({ ...v, visitors: ids.size })).sort((a, b) => b.visitors - a.visitors)
}
