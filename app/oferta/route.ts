// app/oferta/route.ts — v1
// Сервира самостоятелната рекламна страница content/oferta.html на адрес /oferta (без общия layout на сайта).
// Файлът се чете при build (force-static) — редактираш content/oferta.html и правиш нов deploy.
import { readFileSync } from 'fs'
import path from 'path'

export const dynamic = 'force-static'

export async function GET() {
  const html = readFileSync(path.join(process.cwd(), 'content', 'oferta.html'), 'utf8')
  return new Response(html, {
    headers: {
      'Content-Type':  'text/html; charset=utf-8',
      'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=86400',
      'X-Robots-Tag':  'noindex, follow',
    },
  })
}
