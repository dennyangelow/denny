// lib/system-emails.ts — v1
// „Системните“ писма (поръчка, изпратена, напомняне за пратка, наръчник) на едно място:
// включено/изключено + по желание твой текст. Пази се в settings.system_emails (JSON).
// Докато не редактираш дадено писмо, то изглежда точно както досега.
// Само за сървъра.

import { supabaseAdmin } from '@/lib/supabase'
import {
  orderConfirmationEmail, adminNotifyEmail, welcomeEmail, buildCustomEmail,
  wrapper, plainToHtml, looksLikeHtml, orderFooter,
} from '@/lib/email-templates'
import { getCurrencySymbol } from '@/lib/currency'
import { getEmailSettings } from '@/lib/email-settings'

export const SYSTEM_EMAIL_KEYS = [
  'order_confirmation', 'admin_order', 'order_shipped', 'pickup_reminder', 'guide_delivery',
] as const
export type SystemEmailKey = typeof SYSTEM_EMAIL_KEYS[number]

export interface SystemEmailConfig {
  enabled?: boolean
  subject?: string
  body?:    string
  sms?:     string   // само pickup_reminder
}

interface Meta {
  label: string
  when: string
  to: string
  enabledByDefault: boolean
  manual?: boolean            // праща се само с бутон → няма ключ
  vars: [string, string][]
  subject: string             // начален текст в редактора
  body: string
  sms?: string
}

const ORDER_VARS: [string, string][] = [
  ['name', 'Име'], ['order_number', 'Номер на поръчка'], ['total', 'Обща сума'], ['items', 'Списък с продуктите'],
  ['shipping', 'Доставка'], ['city', 'Град'], ['address', 'Адрес'], ['courier', 'Куриер'], ['reply_to', 'Имейл за въпроси'],
]

export const SYSTEM_EMAILS: Record<SystemEmailKey, Meta> = {
  order_confirmation: {
    label: 'Поръчката е приета', when: 'Веднага след поръчка, ако клиентът е оставил имейл',
    to: 'Клиента', enabledByDefault: true, vars: ORDER_VARS,
    subject: 'Поръчка #{{order_number}} — Denny Angelow',
    body: `Здравейте, {{name}}.

Благодарим за поръчката! 🌱 Тя е приета и ще я подготвим за изпращане.

{{items}}

Доставка до: {{city}}, {{address}}

Въпроси по поръчката? Пишете ни на {{reply_to}}.`,
  },
  admin_order: {
    label: 'Нова поръчка (до теб)', when: 'Веднага след всяка поръчка',
    to: 'Теб (имейлът от Настройки)', enabledByDefault: true,
    vars: [...ORDER_VARS, ['phone', 'Телефон'], ['email', 'Имейл на клиента'], ['notes', 'Бележка'], ['admin_url', 'Линк към панела']],
    subject: 'НОВА ПОРЪЧКА: #{{order_number}} ({{name}})',
    body: `Нова поръчка от {{name}}, тел. {{phone}}

{{items}}

Адрес: {{city}}, {{address}}

{{notes}}

{{admin_url}}`,
  },
  order_shipped: {
    label: 'Поръчката е изпратена', when: 'Когато маркираш поръчка „Изпратена“ или добавиш товарителница',
    to: 'Клиента', enabledByDefault: false,
    vars: [...ORDER_VARS, ['tracking_number', 'Товарителница'], ['tracking_box', 'Рамка с товарителницата']],
    subject: '🚚 Поръчка {{order_number}} е изпратена',
    body: `Здравей, {{name}}!

Добра новина: поръчка {{order_number}} пътува към теб с {{courier}}. 🚚

{{tracking_box}}

Обикновено пристига за 1-2 работни дни. Дръж телефона под ръка, за да не изпуснеш куриера.

Въпрос за продукта или приложението му? Просто отговори на този имейл.

Поздрави,
Дени`,
  },
  pickup_reminder: {
    label: 'Напомняне за непотърсена пратка', when: 'Само когато натиснеш „📮 Напомни“ в поръчката',
    to: 'Клиента', enabledByDefault: true, manual: true,
    vars: [...ORDER_VARS, ['tracking_number', 'Товарителница'], ['tracking_box', 'Рамка с товарителницата']],
    subject: 'Пратката ти те чака — поръчка {{order_number}}',
    body: `Здравей, {{name}}!

Пратката по поръчка {{order_number}} ({{total}}) вече те чака в {{courier}}. 📦

{{tracking_box}}

Вземи я при първа възможност, за да не бъде върната. Така продуктът ще е при теб, когато ти потрябва.

Ако не можеш да стигнеш до офиса или адресът не е удобен, отговори на този имейл и ще намерим решение.

Поздрави,
Дени`,
    sms: 'Здравейте, {{name}}! Пратката по поръчка {{order_number}} ({{total}}) Ви чака в {{courier}}. Моля, вземете я, преди да бъде върната. Благодаря! Denny Angelow',
  },
  guide_delivery: {
    label: 'Наръчникът е готов', when: 'Веднага след изтегляне на наръчник (ако серия не праща писмо веднага)',
    to: 'Изтеглилия', enabledByDefault: true,
    vars: [['name', 'Име'], ['pdf_url', 'Линк към PDF'], ['page_url', 'Страница на наръчника'], ['shop_url', 'Магазинът']],
    subject: '{{name}}, ето твоя наръчник! 📗',
    body: `Здравей, {{name}}!

Наръчникът е готов. Изтегли го от тук:
{{pdf_url}}

Ако имаш въпроси за реколтата си, отговори директно на този имейл.`,
  },
}

const SETTINGS_KEY = 'system_emails'
export type ConfigMap = Partial<Record<SystemEmailKey, SystemEmailConfig>>

/** strict=true хвърля при грешка (за запис, да не презапишем с празно). */
export async function readSystemConfig(strict = false): Promise<ConfigMap> {
  try {
    const { data, error } = await supabaseAdmin
      .from('settings').select('value').eq('key', SETTINGS_KEY).maybeSingle()
    if (error) throw new Error(error.message)
    return data?.value ? JSON.parse(data.value) : {}
  } catch (e: any) {
    if (strict) throw e
    console.error('[system-emails] настройките не се четат:', e?.message || e)
    return {}
  }
}

export async function writeSystemConfig(key: SystemEmailKey, next: SystemEmailConfig) {
  const all = await readSystemConfig(true)
  all[key] = next
  const { error } = await supabaseAdmin
    .from('settings').upsert({ key: SETTINGS_KEY, value: JSON.stringify(all) }, { onConflict: 'key' })
  if (error) throw new Error(error.message)
}

export async function isEnabled(key: SystemEmailKey): Promise<boolean> {
  const cfg = await readSystemConfig()
  return cfg[key]?.enabled ?? SYSTEM_EMAILS[key].enabledByDefault
}

// ─── Рендване ────────────────────────────────────────────────────────────────
const esc = (v: unknown) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const oneLine = (s: string, max = 150) => s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
const BLOCK_VARS = ['items', 'tracking_box']
const courierName = (c: unknown) => (String(c ?? '').toLowerCase() === 'speedy' ? 'Спиди' : 'Еконт')

const fill = (tpl: string, vars: Record<string, string>, asHtml: boolean) =>
  tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, k: string) => {
    const v = vars[k] ?? ''
    return asHtml && !BLOCK_VARS.includes(k) ? esc(v) : v
  })

function trackingBox(number: unknown): string {
  if (!number) return ''
  return `<div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:16px;margin:16px 0;text-align:center">
    <p style="font-size:12px;font-weight:700;color:#15803d;text-transform:uppercase;margin:0 0 6px">Номер за проследяване</p>
    <p style="font-size:20px;font-weight:900;color:#166534;font-family:monospace;margin:0">${esc(number)}</p>
  </div>`
}

async function orderVars(order: any, items: any[]): Promise<Record<string, string>> {
  const symbol = await getCurrencySymbol()
  const { replyTo } = await getEmailSettings()
  const fmt = (n: unknown) => `${Number(n || 0).toFixed(2)} ${symbol}`
  const shipping = Number(order.shipping || 0) === 0 ? 'Безплатна' : fmt(order.shipping)
  const site = (process.env.NEXT_PUBLIC_SITE_URL || 'https://dennyangelow.com').replace(/\/+$/, '')
  const list = items.map(i =>
    `<li style="font-size:14px;margin-bottom:8px"><strong>${esc(i.product_name)}</strong> (x${esc(i.quantity)}) — ${fmt(i.total_price)}</li>`).join('')
  return {
    name: String(order.customer_name || 'приятел'),
    order_number: String(order.order_number ?? ''),
    total: fmt(order.total),
    shipping,
    city: String(order.customer_city || ''),
    address: String(order.customer_address || ''),
    courier: courierName(order.courier),
    reply_to: replyTo,
    phone: String(order.customer_phone || ''),
    email: String(order.customer_email || ''),
    notes: String(order.customer_notes || ''),
    admin_url: `${site}/admin`,
    tracking_number: String(order.tracking_number || ''),
    tracking_box: trackingBox(order.tracking_number),
    items: `<div style="background:#f9fafb;padding:16px;border-radius:12px;margin:0 0 16px">
      <ul style="padding-left:20px;margin:0">${list}</ul>
      <p style="margin:12px 0 0;border-top:1px solid #eee;padding-top:8px;font-size:13px">Доставка: <strong>${shipping}</strong></p>
      <p style="margin:6px 0 0;font-weight:800">ОБЩО: ${fmt(order.total)}</p>
    </div>`,
  }
}

async function renderText(subject: string, body: string, vars: Record<string, string>, icon: string, footerHtml = '') {
  let raw = looksLikeHtml(body) ? body : plainToHtml(body)
  // списъкът/рамката не бива да са вътре в <p>
  raw = raw.replace(/<p [^>]*>\s*(\{\{\s*(?:items|tracking_box)\s*\}\})\s*<\/p>/g, '$1')
  const content = fill(raw, vars, true).replace(/<p [^>]*>\s*<\/p>/g, '')
  const { senderTagline } = await getEmailSettings()
  return { subject: oneLine(fill(subject, vars, false)), html: wrapper(content, footerHtml, senderTagline, icon) }
}

/** Досегашното писмо „изпратена“ — без промяна. */
function defaultShipped(order: any) {
  return {
    subject: `🚚 Поръчка ${oneLine(String(order.order_number ?? ''))} е изпратена`,
    html: `
      <div style="font-family:sans-serif;max-width:600px;margin:0 auto;color:#111">
        <div style="background:linear-gradient(135deg,#0f1f16,#2d6a4f);padding:28px;border-radius:12px 12px 0 0;text-align:center">
          <p style="font-size:32px;margin:0">🚚</p>
          <h1 style="color:#fff;font-size:20px;margin:8px 0 0">Поръчката ти е на път!</h1>
        </div>
        <div style="padding:28px;border:1px solid #eee;border-top:none;border-radius:0 0 12px 12px">
          <p>Здравей, <strong>${esc(order.customer_name)}</strong>!</p>
          <p>Поръчка <strong>${esc(order.order_number)}</strong> беше изпратена с <strong>${courierName(order.courier)}</strong>.</p>
          ${trackingBox(order.tracking_number)}
          <p style="color:#6b7280;font-size:13px">Доставката е 1-2 работни дни за цяла България.</p>
        </div>
      </div>`,
  }
}

type OrderKey = Exclude<SystemEmailKey, 'guide_delivery'>

/** Писмо за поръчка. draft = непазени промени (преглед/тест). */
export async function renderOrderEmail(key: OrderKey, order: any, items: any[], draft?: SystemEmailConfig) {
  const cfg = draft ?? (await readSystemConfig())[key] ?? {}
  if (!cfg.subject || !cfg.body) {
    if (key === 'order_confirmation') return orderConfirmationEmail({ order, items })
    if (key === 'admin_order') return adminNotifyEmail({ order, items, siteUrl: process.env.NEXT_PUBLIC_SITE_URL })
    if (key === 'order_shipped') return defaultShipped(order)
  }
  const meta = SYSTEM_EMAILS[key]
  return renderText(
    cfg.subject || meta.subject, cfg.body || meta.body,
    await orderVars(order, items), key === 'order_shipped' ? '🚚' : '📦',
    key === 'admin_order' ? '' : await orderFooter(),
  )
}

export async function renderPickupSms(order: any, draft?: SystemEmailConfig): Promise<string> {
  const cfg = draft ?? (await readSystemConfig()).pickup_reminder ?? {}
  return fill(cfg.sms || SYSTEM_EMAILS.pickup_reminder.sms!, await orderVars(order, []), false)
}

export async function renderGuideEmail(p: { email: string; name?: string; slug: string }, draft?: SystemEmailConfig) {
  let subject = draft?.subject
  let body = draft?.body
  if (!subject || !body) {
    const { data } = await supabaseAdmin
      .from('email_templates').select('subject, body_html').eq('template_key', 'naruchnik_welcome').maybeSingle()
    subject = data?.subject
    body = data?.body_html
  }
  return subject && body
    ? buildCustomEmail({ subjectTemplate: subject, bodyHtmlTemplate: body, ...p })
    : welcomeEmail(p)
}
