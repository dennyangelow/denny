// app/admin/components/rangeUtils.ts — v5
// ✅ v5: "последните N дни" = N дни ВКЛЮЧИТЕЛНО днес (днес − (N−1) … днес).
//    Преди getCutoff() връщаше днес − N → поръчките за "7д" покриваха 8 дни, за "30д" 31 дни,
//    докато графиката показваше N дни, а предходният период беше точно N дни →
//    тенденцията (▲/▼ %) сравняваше N+1 дни с N дни и беше изкуствено завишена
//    (при 7д с ~14%). Сега и двата периода са точно N дни, както в ProductStatsSection.
// ✅ ПОПРАВКИ v4 (спрямо v3):
//   - Добавена bgDateNDaysAgo() — правилна БГ дата преди N дни (без UTC rolling window)
//     → Ползва UTC полунощ + setUTCDate() — работи лято и зима без DST проблеми
//   - getCutoff() поправен: ползва bgDateNDaysAgo() вместо UTC timestamp - N*86400000
//     → Поръчките вече се нулират точно в 00:00 БГ за всеки период
//   - getPrevCutoff() поправен: ползва bgDateNDaysAgo() за консистентност
//   - buildRevenueChart(): ползва bgDateNDaysAgo() за правилни БГ дати в chart-а
// ✅ ПОПРАВКИ v3/v2:
//   - toBulgarianDateStr() — всички дати се изчисляват в БГ часова зона (UTC+2/+3)
//   - getCutoff() вече връща правилна БГ дата (не UTC)
//   - filterByRange range=1 сравнява БГ дати, не UTC дати
//   - buildRevenueChart ползва БГ дати за генериране на масива с дни

export type Range = 1 | 7 | 30 | 90 | 365 | 'all'

export const RANGE_OPTIONS: { value: Range; label: string }[] = [
  { value: 1,     label: 'Днес'   },
  { value: 7,     label: '7д'     },
  { value: 30,    label: '30д'    },
  { value: 90,    label: '90д'    },
  { value: 365,   label: '1г'     },
  { value: 'all', label: 'Всичко' },
]

export function getRangeLabel(range: Range): string {
  return RANGE_OPTIONS.find(o => o.value === range)?.label ?? String(range)
}

// ─── Timezone helpers ─────────────────────────────────────────────────────────
// България е UTC+2 зима / UTC+3 лято (DST).
// Всички сравнения "днес" и "преди N дни" трябва да ползват БГ локалното време.

// ✅ v6: форматерите се създават веднъж. toLocale*String с timeZone прави нов при всяко
//    извикване и при хиляди редове блокираше браузъра.
const TZ = 'Europe/Sofia'
const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ })
const hourFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false })
const keyFmt  = new Intl.DateTimeFormat('sv-SE', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
})
// format() хвърля при невалидна дата, а toLocale*String връщаше "Invalid Date"
const safe = (f: Intl.DateTimeFormat, d: Date) => (isNaN(d.getTime()) ? 'Invalid Date' : f.format(d))

/** "yyyy-mm-dd hh:mm:ss" в БГ timezone */
export function bgKey(d: Date | string): string {
  return safe(keyFmt, new Date(d))
}

/**
 * Връща "yyyy-mm-dd" за дадена дата в БГ timezone.
 * Ако d не е подаден, ползва текущия момент.
 */
export function toBulgarianDateStr(d?: Date): string {
  return safe(dateFmt, d ?? new Date())
}

/**
 * Връща час (0-23) в БГ timezone за дадена дата.
 */
export function toBulgarianHour(d: Date): number {
  return parseInt(safe(hourFmt, d).slice(0, 2), 10)
}

/**
 * Текущ час (0-23) в БГ timezone.
 */
export function getCurrentBulgarianHour(): number {
  return toBulgarianHour(new Date())
}

// ─── Cutoff логика ────────────────────────────────────────────────────────────

/**
 * "yyyy-mm-dd" за N дни назад в БГ timezone.
 * ✅ Изваждаме N дни от БГ "днес" — не прост UTC offset.
 *    Работи правилно и лято (UTC+3) и зима (UTC+2).
 */
export function bgDateNDaysAgo(now: Date, days: number): string {
  const todayBg = toBulgarianDateStr(now)  // "2026-04-17"
  // Парсираме като local полунощ в Европа/София — за DST-правилно изваждане
  // Ползваме ISO дата без час → Date.UTC midnight, после коригираме с toBulgarianDateStr
  const utcMidnight = new Date(todayBg + 'T00:00:00Z') // UTC полунощ на БГ датата
  utcMidnight.setUTCDate(utcMidnight.getUTCDate() - days)
  return toBulgarianDateStr(utcMidnight)   // връщаме БГ представяне
}

/**
 * ISO date string на началото на периода в БГ timezone.
 * range=1   → днес в БГ (yyyy-mm-dd)
 * range=N   → преди N дни в БГ (от 00:00 БГ, не UTC rolling)
 * range=all → null (без cutoff)
 */
export function getCutoff(range: Range): string | null {
  if (range === 'all') return null
  const now = new Date()
  if (range === 1) return toBulgarianDateStr(now)
  // ✅ v5: N дни включително днес → (N − 1) дни назад
  return bgDateNDaysAgo(now, (range as number) - 1)
}

/**
 * Предходен период за trend сравнение.
 * range=1  → вчера в БГ timezone
 * range=N  → от -2N до -N дни (от БГ полунощ)
 * range=all → null
 */
export function getPrevCutoff(range: Range): { start: string; end: string } | null {
  if (range === 'all') return null
  const now = new Date()
  if (range === 1) {
    const yesterday = bgDateNDaysAgo(now, 1)
    return { start: yesterday, end: toBulgarianDateStr(now) }
  }
  const days = range as number
  // ✅ v5: предходните N дни, веднага преди текущите N (край изключен)
  return {
    start: bgDateNDaysAgo(now, days * 2 - 1),
    end:   bgDateNDaysAgo(now, days - 1),
  }
}

// ─── Filter helpers ───────────────────────────────────────────────────────────

/**
 * Взима БГ дата от created_at string (може да е UTC ISO string от Supabase).
 * Пример: "2024-06-15T22:30:00.000Z" → "2024-06-16" (в UTC+3 летно)
 */
function getLocalDateFromCreatedAt(created_at: string): string {
  return toBulgarianDateStr(new Date(created_at))
}

/** Филтрира масив по range, с правилни БГ дати */
export function filterByRange<T extends { created_at: string }>(items: T[], range: Range): T[] {
  const cutoff = getCutoff(range)
  if (!cutoff) return items
  if (range === 1) {
    // "Днес" в БГ timezone
    return items.filter(o => getLocalDateFromCreatedAt(o.created_at) === cutoff)
  }
  return items.filter(o => getLocalDateFromCreatedAt(o.created_at) >= cutoff)
}

/** Предходен период */
export function filterPrevPeriod<T extends { created_at: string }>(items: T[], range: Range): T[] {
  const prev = getPrevCutoff(range)
  if (!prev) return []
  return items.filter(o => {
    const d = getLocalDateFromCreatedAt(o.created_at)
    return d >= prev.start && d < prev.end
  })
}

/**
 * Строи daily/monthly revenue chart.
 * Приема вече филтрирани поръчки.
 * Всички дати са в БГ timezone.
 */
export function buildRevenueChart(
  filteredOrders: { created_at: string; total: any; status: string }[],
  range: Range
): { date: string; revenue: number }[] {
  const map: Record<string, number> = {}
  filteredOrders
    .filter(o => o.status !== 'cancelled')
    .forEach(o => {
      const d = getLocalDateFromCreatedAt(o.created_at)
      map[d] = (map[d] || 0) + Number(o.total)
    })

  const now = new Date()

  if (range === 'all') {
    const monthMap: Record<string, number> = {}
    Object.entries(map).forEach(([d, v]) => {
      const m = d.slice(0, 7)
      monthMap[m] = (monthMap[m] || 0) + v
    })
    return Object.entries(monthMap).sort().map(([date, revenue]) => ({ date, revenue }))
  }

  const days = range as number
  return Array.from({ length: days }, (_, i) => {
    // ✅ Ползваме bgDateNDaysAgo за всеки ден — правилни БГ дати
    const dateStr = bgDateNDaysAgo(now, days - 1 - i)
    return { date: dateStr.slice(5), revenue: map[dateStr] || 0 }
  })
}

/** X-axis интервал за да не се препокриват лейбъли */
export function getXAxisInterval(range: Range): number {
  if (range === 1)   return 0
  if (range === 7)   return 0
  if (range === 30)  return 5
  if (range === 90)  return 14
  if (range === 365) return 30
  return 2
}

/** Изчислява % промяна */
export function calcTrend(current: number, prev: number): number | null {
  if (prev === 0) return null
  return ((current - prev) / prev) * 100
}
