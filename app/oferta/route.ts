// app/oferta/route.ts — v2
// Сервира content/oferta.html. ✅ v2: пакетите следват „Маркетинг“ — спряна оферта скрива своите пакети,
// а ако и двете са спрени, /oferta препраща към началната. Обновява се до около минута.
import { readFileSync } from 'fs'
import path from 'path'
import { supabaseAdmin } from '@/lib/supabase'

export const revalidate = 60

async function hiddenPackages(): Promise<string[]> {
  const { data, error } = await supabaseAdmin.from('marketing_settings').select('config').eq('id', 1).maybeSingle()
  if (error || !data?.config) return []   // при грешка показваме всичко, страницата не пада
  const active = ((data.config as any).offers || []).filter((o: any) =>
    o.active && o.type === 'bundle' && Number(o.bundle_requirements?.[0]?.size_liters) === 20)
  const small = active.some((o: any) => o.reward_mode !== 'proportional' && o.bundle_requirements[0].qty === 5)
  const big   = active.some((o: any) => o.reward_mode === 'proportional' && o.bundle_requirements[0].qty === 15)
  return [...(small ? [] : ['100']), ...(big ? [] : ['300', '600'])]
}

export async function GET() {
  const hidden = await hiddenPackages()
  if (hidden.length === 3) return new Response(null, { status: 307, headers: { Location: '/' } })

  let html = readFileSync(path.join(process.cwd(), 'content', 'oferta.html'), 'utf8')
  if (hidden.length) {
    const css = hidden.map(p => `.tier:has([data-vol="${p} л"])`).join(',')
    html = html.replace('</head>', `<style>${css}{display:none}</style></head>`)
  }
  return new Response(html, {
    headers: {
      'Content-Type':  'text/html; charset=utf-8',
      'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300',
      'X-Robots-Tag':  'noindex, follow',
    },
  })
}
