// app/api/email-center/route.ts — v5
// v5: пари от писмата (директни и повлияни поръчки).
// v4: доставени, отворени и кликнали се смятат върху едни и същи писма.
// v3: отваряния/кликове и за по-старите писма от сериите; „Проблеми“ в таблото = списъкът в дневника.
// v2: процентите са само върху проследявани писма (старите от архива не влизат) + колички.
// Табло и дневник от един източник: email_messages. Админ (middleware + проверка).
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { isAdminRequest } from '@/lib/admin-guard'
import { syncBrevoEvents } from '@/lib/brevo-sync'
import { emailOrders } from '@/lib/email-revenue'

export const dynamic = 'force-dynamic'

const COLS = 'id, to_email, subject, category, ref, status, error, message_id, tracked, created_at, delivered_at, opened_at, clicked_at, bounced_at, soft_bounced_at, blocked_at, spam_at, unsubscribed_at'

const CATEGORY: Record<string, string> = {
  order: 'Поръчката е приета', admin: 'Нова поръчка (до теб)', tracking: 'Поръчката е изпратена',
  pickup: 'Напомняне за пратка', guide: 'Наръчникът е готов', guide_series: 'Серия след наръчник',
  cart: 'Изоставена количка', post_order: 'Серия след поръчка', campaign: 'Кампания', test: 'Тест', other: 'Друго',
}

const flags = (m: any) => ({
  delivered: !!(m.delivered_at || m.opened_at || m.clicked_at),
  opened: !!(m.opened_at || m.clicked_at),
  clicked: !!m.clicked_at,
  bounced: !!m.bounced_at,
  spam: !!m.spam_at,
  unsubscribed: !!m.unsubscribed_at,
})

const isTest = (m: any) => m.category === 'test' || String(m.subject || '').startsWith('[ТЕСТ]')
const PROBLEM = ['failed', 'skipped', 'waiting']

const empty = () => ({ sent: 0, tracked: 0, delivered: 0, opened: 0, clicked: 0, failed: 0, skipped: 0, bounced: 0, spam: 0, unsubscribed: 0, untracked: 0 })
type Counts = ReturnType<typeof empty>

function add(c: Counts, m: any) {
  if (m.status === 'skipped') { c.skipped++; return }
  if (m.status === 'failed') { c.failed++; return }
  c.sent++
  const f = flags(m)
  // Трите процента са върху едни и същи писма (така „отворени“ никога не са повече от „доставени“):
  // писмата от новия дневник, всички пратени през Brevo и по-старите, за които има някакво събитие.
  const measurable = m.tracked || f.delivered || f.bounced || String(m.message_id || '').includes('@smtp-relay')
  if (!measurable) { c.untracked++; return }
  c.tracked++
  for (const k of ['delivered', 'opened', 'clicked', 'bounced', 'spam', 'unsubscribed'] as const) if (f[k]) c[k]++
}

function state(m: any): [string, string] {
  if (m.status === 'skipped') return ['skipped', 'Не е пратено']
  if (m.status === 'failed') return ['failed', 'Грешка']
  if (m.spam_at) return ['failed', 'Спам оплакване']
  if (m.bounced_at) return ['failed', 'Невалиден адрес']
  if (m.blocked_at) return ['failed', 'Блокирано']
  if (m.clicked_at) return ['clicked', 'Кликнато']
  if (m.opened_at) return ['opened', 'Отворено']
  if (m.delivered_at) return ['delivered', 'Доставено']
  if (m.soft_bounced_at) return ['waiting', 'Временна грешка']
  return ['sent', m.tracked ? 'Пратено, чака потвърждение' : 'Пратено']
}

async function workflowNames(): Promise<Map<string, string>> {
  const { data } = await supabaseAdmin.from('workflows').select('id, name')
  return new Map((data || []).map((w: any) => [w.id, w.name]))
}

function label(m: any, names: Map<string, string>): string {
  const ref = String(m.ref || '')
  if (ref.startsWith('workflow:')) {
    const [, id, step] = ref.split(':')
    return `${names.get(id) || 'Изтрита серия'} · писмо ${step}`
  }
  if (ref.startsWith('campaign:')) return `Кампания: ${ref.slice('campaign:'.length)}`
  if (ref.startsWith('naruchnik:')) return `Наръчникът е готов (${ref.slice('naruchnik:'.length)})`
  return CATEGORY[m.category] || m.category
}

// Един списък за дневника и за броя „Проблеми“, за да не се разминават.
async function buildList(rows: any[], names: Map<string, string>, since: string) {
  const list = rows.map(m => {
    const [s, text] = state(m)
    return { id: m.id, at: m.created_at, to: m.to_email, subject: m.subject, name: isTest(m) ? CATEGORY.test : label(m, names), state: s, stateText: text, reason: m.error || null, test: isTest(m) }
  })
  // Сериите, спрени за конкретен човек, и причината
  const { data: stopped } = await supabaseAdmin.from('workflow_enrollments')
    .select('id, workflow_id, status, last_error, updated_at, leads(email)')
    .not('last_error', 'is', null).gte('updated_at', since)
    .order('updated_at', { ascending: false }).limit(300)
  for (const e of (stopped || []) as any[]) {
    list.push({
      id: `e-${e.id}`, at: e.updated_at, to: e.leads?.email || '—', subject: '',
      name: names.get(e.workflow_id) || 'Серия',
      state: e.status === 'active' ? 'waiting' : 'skipped',
      stateText: e.status === 'active' ? 'Отложено' : 'Серията спря',
      reason: e.last_error, test: false,
    })
  }
  return list.sort((a, b) => (a.at < b.at ? 1 : -1))
}
const isProblem = (m: { state: string; test: boolean }) => !m.test && PROBLEM.includes(m.state)

// Поръчки и евро от писмата. Грешка тук не спира таблото.
async function revenue(since: string, names: Map<string, string>) {
  try {
    const list = (await emailOrders(since)).map(({ message, ...o }) => ({ ...o, letter: label(message, names) }))
    const sum = (l: typeof list) => Math.round(l.reduce((s, o) => s + o.total, 0) * 100) / 100
    return {
      direct: list.filter(o => o.type === 'direct').length,
      influenced: list.filter(o => o.type === 'influenced').length,
      expected: sum(list), received: sum(list.filter(o => o.status === 'delivered')),
      list,
    }
  } catch (e: any) {
    console.error('[email-center] приходи:', e?.message || e)
    return null
  }
}

// Колички: записват се, щом клиентът напише телефон или имейл на касата.
async function cartStats(since: string) {
  const { data, error } = await supabaseAdmin.from('abandoned_carts')
    .select('id, name, email, phone, items, total, updated_at, reminded_at, converted')
    .gte('updated_at', since).order('updated_at', { ascending: false }).limit(1000)
  if (error) return null
  const rows = (data || []) as any[]
  const idle = Date.now() - 30 * 60_000   // под 30 мин човекът може още да поръчва
  const done = rows.filter(c => c.converted)
  const open = rows.filter(c => !c.converted && new Date(c.updated_at).getTime() < idle)
  return {
    completed: done.length,
    unfinished: open.length,
    active: rows.length - done.length - open.length,
    reminded: rows.filter(c => c.reminded_at).length,
    recovered: done.filter(c => c.reminded_at).length,
    lost: Math.round(open.reduce((s, c) => s + (Number(c.total) || 0), 0) * 100) / 100,
    list: open.slice(0, 50).map(c => ({
      id: c.id, at: c.updated_at, name: c.name, phone: c.phone, email: c.email, total: Number(c.total) || 0,
      items: (Array.isArray(c.items) ? c.items : []).map((i: any) => `${i.quantity}× ${i.product_name}`).join(', '),
      reminded: !!c.reminded_at,
    })),
  }
}

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const q = req.nextUrl.searchParams
  const days = Math.min(365, Math.max(1, parseInt(q.get('days') || '30', 10) || 30))
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  // първо наваксваме от Brevo, после четем (най-често веднъж на 5 мин; „Обнови“ → веднага)
  const sync = await syncBrevoEvents({ days, force: q.get('sync') === '1' }).catch(() => null)

  const rows: any[] = []
  for (let from = 0; from < 30_000; from += 1000) {
    const { data, error } = await supabaseAdmin.from('email_messages').select(COLS)
      .gte('created_at', since).order('created_at', { ascending: false }).range(from, from + 999)
    if (error) {
      const missing = error.code === '42P01' || error.code === 'PGRST205'
      return NextResponse.json({ error: missing ? 'Дневникът още не е създаден — пусни supabase-email-center.sql в Supabase.' : error.message }, { status: 500 })
    }
    rows.push(...(data || []))
    if (!data || data.length < 1000) break
  }
  const names = await workflowNames()

  if (q.get('view') === 'log') {
    const filter = q.get('filter') || 'all'
    const search = (q.get('q') || '').trim().toLowerCase()
    const shown = Math.min(500, Math.max(50, parseInt(q.get('limit') || '50', 10) || 50))
    let list = await buildList(rows, names, since)
    if (filter === 'problems') list = list.filter(isProblem)
    if (filter === 'opened') list = list.filter(m => ['opened', 'clicked'].includes(m.state))
    if (filter === 'clicked') list = list.filter(m => m.state === 'clicked')
    if (search) list = list.filter(m => `${m.to} ${m.name} ${m.subject}`.toLowerCase().includes(search))
    return NextResponse.json({ total: list.length, items: list.slice(0, shown) })
  }

  const total = empty()
  const byName = new Map<string, Counts>()
  for (const m of rows) {
    if (isTest(m) || m.category === 'admin') continue   // писмата до теб не са статистика
    add(total, m)
    const key = label(m, names)
    const c = byName.get(key) || empty()
    add(c, m)
    byName.set(key, c)
  }
  // Пратени преди над час, за които Brevo не е върнал нищо
  const old = rows.filter(m => m.status === 'sent' && m.tracked && !['test', 'admin'].includes(m.category)
    && Date.now() - new Date(m.created_at).getTime() > 3_600_000)
  const noEvents = old.length > 0 && !rows.some(m => m.delivered_at || m.opened_at && m.tracked || m.bounced_at || m.blocked_at || m.soft_bounced_at)

  const problems = (await buildList(rows, names, since)).filter(isProblem)
  const failed = problems.filter(m => m.state === 'failed').length

  const money = await revenue(since, names)
  for (const o of money?.list || []) if (!byName.has(o.letter)) byName.set(o.letter, empty())
  const perLetter = (name: string) => {
    const mine = (money?.list || []).filter(o => o.letter === name)
    return { orders: mine.length, money: Math.round(mine.reduce((s, o) => s + o.total, 0) * 100) / 100 }
  }

  return NextResponse.json({
    money,
    days, total, noEvents, sync, problems: { total: problems.length, failed, other: problems.length - failed }, carts: await cartStats(since),
    emails: Array.from(byName.entries()).map(([name, c]) => ({ name, ...c, ...perLetter(name) })).sort((a, b) => b.money - a.money || b.sent - a.sent),
  })
}
