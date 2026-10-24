// app/poveritelnost/page.tsx — v1
// Политика за поверителност. Данните на администратора се четат от settings
// (company_name, company_eik, company_address, site_email) — попълни ги в админ панела.
import type { Metadata } from 'next'
import { supabaseAdmin } from '@/lib/supabase'

export const revalidate = 3600

export const metadata: Metadata = {
  title: 'Политика за поверителност | Denny Angelow',
  description: 'Как събираме, използваме и защитаваме личните ти данни.',
  alternates: { canonical: 'https://dennyangelow.com/poveritelnost' },
  robots: { index: true, follow: true },
}

async function getSettings(): Promise<Record<string, string>> {
  try {
    const { data } = await supabaseAdmin
      .from('settings').select('key, value')
      .in('key', ['company_name', 'company_eik', 'company_address', 'site_email'])
    return Object.fromEntries((data || []).map((r: any) => [r.key, String(r.value ?? '')]))
  } catch { return {} }
}

export default async function PrivacyPage() {
  const s = await getSettings()
  const name  = s.company_name  || 'Denny Angelow'
  const email = s.site_email || 'info@dennyangelow.com'
  const h2: React.CSSProperties = { fontSize: 20, margin: '28px 0 8px', color: '#14532d' }
  return (
    <main style={{ maxWidth: 760, margin: '0 auto', padding: '40px 18px 64px', lineHeight: 1.7, color: '#1f2937' }}>
      <h1 style={{ fontSize: 30, marginBottom: 6 }}>Политика за поверителност</h1>
      <p style={{ color: '#6b7280', fontSize: 14 }}>Последна актуализация: октомври 2026</p>

      <h2 style={h2}>Кой обработва данните ти</h2>
      <p>
        Администратор на данните е {name}
        {s.company_eik ? `, ЕИК ${s.company_eik}` : ''}
        {s.company_address ? `, ${s.company_address}` : ''}.
        Контакт: <a href={`mailto:${email}`}>{email}</a>.
      </p>

      <h2 style={h2}>Какви данни събираме</h2>
      <ul>
        <li>При изтегляне на наръчник: име, имейл, телефон.</li>
        <li>При поръчка: име, телефон, адрес за доставка, имейл и съдържание на поръчката.</li>
        <li>Анонимна статистика за посещенията и бисквитки за анализ (Google Analytics).</li>
      </ul>

      <h2 style={h2}>Защо и на какво основание</h2>
      <ul>
        <li>Изпращане на заявения наръчник и полезни съвети по имейл — със твоето съгласие.</li>
        <li>Изпълнение и доставка на поръчка — за изпълнение на договор.</li>
        <li>Статистика и подобряване на сайта — легитимен интерес / съгласие за бисквитки.</li>
      </ul>

      <h2 style={h2}>Колко време пазим данните</h2>
      <p>Данните за имейл списъка — докато не се отпишеш. Данните за поръчки — толкова, колкото изисква счетоводното законодателство.</p>

      <h2 style={h2}>С кого ги споделяме</h2>
      <p>Само с доставчици, необходими за работата на сайта: хостинг, база данни, изпращане на имейли и куриери. Не продаваме лични данни.</p>

      <h2 style={h2}>Твоите права</h2>
      <p>
        Можеш да поискаш достъп, поправка, изтриване или ограничаване на данните си, както и да оттеглиш съгласието си по всяко време —
        с линка „Отписване“ във всеки имейл или с писмо на <a href={`mailto:${email}`}>{email}</a>.
        Имаш право и на жалба до Комисията за защита на личните данни (cpdp.bg).
      </p>
    </main>
  )
}
