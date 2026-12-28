// app/api/email-stats/route.ts — v5
// ✅ v5: вярни числа при над 1000 записа; писмата с наръчник имат собствен етикет.
//
// ПОПРАВКИ v3 (спрямо v2) — "подобри статистиките както трябва":
//   ✅ НОВО: workflowStats — active/completed/exited броячи ПО workflow
//      (не само глобален open/click rate по стъпка). Вика се вече по
//      workflows+workflow_enrollments, не само email_logs. Включва до 3
//      примерни last_error съобщения за "exited" enrollments — преди
//      грешката "Email address is not verified..." (SES sandbox) се
//      виждаше само в CSV експорт от Supabase, никъде в самия админ панел.
//   ✅ НОВО: abandonedCarts.conversionRate — % от drafts, станали реална
//      поръчка (converted/total*100), вместо само суровите 4 числа —
//      по-бърз поглед дали фунела изобщо работи.
//
// Агрегира данните, които webhook-ът (/api/webhooks/ses) вече пише:
//   - email_logs.opened_at / clicked_at → open/click rate по стъпка
//   - leads.unsubscribe_reason ('hard_bounce' / 'spam_complaint') → bounce статистика
//   - abandoned_carts → фунел на изоставените колички
//   - workflows + workflow_enrollments → статус/грешки по автоматизация
//
// Admin-only (защитен през middleware.ts — всеки /api/* освен изрично
// публичните изключения в isPublicApiRequest()).

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'

// ✅ v4: админ данни — никога не се кешират/не се изчисляват при билд
export const dynamic = 'force-dynamic'

const LEGACY_STEP_LABELS: Record<number, string> = {
  1: 'Welcome (ден 0)',
  2: 'Follow-up (ден 2)',
  3: 'Follow-up (ден 5)',
  4: 'Follow-up (ден 10)',
}

export async function GET() {
  try {
    const since90d = new Date(Date.now() - 90 * 86400000).toISOString()
    const since30d = new Date(Date.now() - 30 * 86400000).toISOString()

    // ── Sequence logs (последните 90 дни) ─────────────────────────────────
    // Supabase връща най-много 1000 реда на заявка → четем на порции
    const logs: { sequence_name: string | null; step_number: number; opened_at: string | null; clicked_at: string | null }[] = []
    for (let from = 0; from < 100000; from += 1000) {
      const { data: page } = await supabaseAdmin
        .from('email_logs')
        .select('sequence_name, step_number, opened_at, clicked_at')
        .gte('sent_at', since90d)
        .order('sent_at', { ascending: false })
        .range(from, from + 999)
      logs.push(...(page || []))
      if (!page || page.length < 1000) break
    }

    // ✅ Реалните имена на workflow-ите, за sequence_name='workflow:<uuid>' редове
    const workflowIds = Array.from(new Set(
      logs
        .map(l => l.sequence_name)
        .filter((s): s is string => !!s && s.startsWith('workflow:'))
        .map(s => s.slice('workflow:'.length))
    ))
    const workflowNames = new Map<string, string>()
    if (workflowIds.length > 0) {
      const { data: wfs } = await supabaseAdmin.from('workflows').select('id, name').in('id', workflowIds)
      for (const wf of wfs || []) workflowNames.set(wf.id, wf.name)
    }

    const byKey = new Map<string, { label: string; sent: number; opened: number; clicked: number }>()
    for (const log of logs) {
      const key = `${log.sequence_name}::${log.step_number}`
      let label: string
      if (log.sequence_name?.startsWith('workflow:')) {
        const wfId = log.sequence_name.slice('workflow:'.length)
        label = `${workflowNames.get(wfId) || 'Автоматизация'} — стъпка ${log.step_number}`
      } else if (log.sequence_name?.startsWith('naruchnik:')) {
        label = `Наръчник (директно) — ${log.sequence_name.slice('naruchnik:'.length)}`
      } else {
        label = LEGACY_STEP_LABELS[log.step_number] || `${log.sequence_name || 'Стъпка'} ${log.step_number}`
      }
      const row = byKey.get(key) || { label, sent: 0, opened: 0, clicked: 0 }
      row.sent++
      if (log.opened_at)  row.opened++
      if (log.clicked_at) row.clicked++
      byKey.set(key, row)
    }

    const sequenceStats = Array.from(byKey.entries())
      .sort((a, b) => a[1].label.localeCompare(b[1].label, 'bg'))
      .map(([id, row]) => ({
        id,
        label: row.label,
        sent: row.sent,
        opened: row.opened,
        clicked: row.clicked,
        openRate:  row.sent > 0 ? +((row.opened  / row.sent) * 100).toFixed(1) : 0,
        clickRate: row.sent > 0 ? +((row.clicked / row.sent) * 100).toFixed(1) : 0,
      }))

    const totalSent    = sequenceStats.reduce((s, r) => s + r.sent, 0)
    const totalOpened  = sequenceStats.reduce((s, r) => s + r.opened, 0)
    const totalClicked = sequenceStats.reduce((s, r) => s + r.clicked, 0)

    // ── Bounce / complaint (последните 30 дни) ────────────────────────────
    const [hbRes, cmRes] = await Promise.allSettled([
      supabaseAdmin.from('leads').select('*', { count: 'exact', head: true })
        .eq('unsubscribe_reason', 'hard_bounce').gte('updated_at', since30d),
      supabaseAdmin.from('leads').select('*', { count: 'exact', head: true })
        .eq('unsubscribe_reason', 'spam_complaint').gte('updated_at', since30d),
    ])
    const hardBounces = hbRes.status === 'fulfilled' ? (hbRes.value.count ?? 0) : 0
    const complaints  = cmRes.status === 'fulfilled' ? (cmRes.value.count ?? 0) : 0
    if (hbRes.status === 'rejected') console.error('[email-stats] hardBounces query failed:', hbRes.reason)
    if (cmRes.status === 'rejected') console.error('[email-stats] complaints query failed:', cmRes.reason)

    // ── Abandoned carts фунел ──────────────────────────────────────────────
    const { count: draftsTotal } = await supabaseAdmin
      .from('abandoned_carts').select('*', { count: 'exact', head: true })

    const { count: converted } = await supabaseAdmin
      .from('abandoned_carts').select('*', { count: 'exact', head: true })
      .eq('converted', true)

    const { count: reminded } = await supabaseAdmin
      .from('abandoned_carts').select('*', { count: 'exact', head: true })
      .not('reminded_at', 'is', null)

    const { count: pending } = await supabaseAdmin
      .from('abandoned_carts').select('*', { count: 'exact', head: true })
      .eq('converted', false)
      .is('reminded_at', null)

    // ── ✅ НОВО v3: статус по workflow (active/completed/exited + грешки) ──
    const { data: workflows } = await supabaseAdmin
      .from('workflows')
      .select('id, name, trigger_type, active')

    const workflowStats = await Promise.all((workflows || []).map(async wf => {
      const count = async (status: string) => {
        const { count } = await supabaseAdmin
          .from('workflow_enrollments').select('id', { count: 'exact', head: true })
          .eq('workflow_id', wf.id).eq('status', status)
        return count ?? 0
      }
      const [active, completed, exited, errorRows] = await Promise.all([
        count('active'), count('completed'), count('exited'),
        supabaseAdmin.from('workflow_enrollments').select('last_error')
          .eq('workflow_id', wf.id).eq('status', 'exited').not('last_error', 'is', null)
          .order('updated_at', { ascending: false }).limit(50),
      ])
      const sampleErrors = Array.from(new Set(
        (errorRows.data || []).map(e => e.last_error as string)
      )).slice(0, 3)

      return {
        id: wf.id,
        name: wf.name,
        triggerType: wf.trigger_type,
        active: wf.active,
        enrollments: { active, completed, exited },
        sampleErrors,
      }
    }))

    return NextResponse.json({
      sequenceStats,
      totals: {
        sent: totalSent,
        opened: totalOpened,
        clicked: totalClicked,
        openRate:  totalSent > 0 ? +((totalOpened  / totalSent) * 100).toFixed(1) : 0,
        clickRate: totalSent > 0 ? +((totalClicked / totalSent) * 100).toFixed(1) : 0,
      },
      deliverability: {
        hardBounces,
        complaints,
      },
      abandonedCarts: {
        total:          draftsTotal ?? 0,
        converted:      converted   ?? 0,
        reminded:       reminded    ?? 0,
        pending:        pending     ?? 0,
        // ✅ v3: % от drafts, станали реална поръчка
        conversionRate: (draftsTotal ?? 0) > 0 ? +(((converted ?? 0) / (draftsTotal ?? 1)) * 100).toFixed(1) : 0,
      },
      workflowStats,
    })
  } catch (error: any) {
    console.error('[email-stats] error:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}
