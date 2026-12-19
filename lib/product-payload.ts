// lib/product-payload.ts — v1
// Чисти данните от админ формата за собствените продукти, преди да отидат в
// таблица `products` (ползва се от POST /api/own-products и PATCH /api/own-products/[id]).
//
// Защо: OwnProductsTab.startNew() праща `price: 0, compare_price: 0` и
// `testimonial: {...}`, а в `products` НЯМА такива колони (цената живее във
// `product_variants`). Supabase връща "Could not find the 'price' column" и
// нов продукт не може да се създаде; същото става при запис на съществуващ
// продукт, ако в полето "Цена" е въведено число.
//
// Махаме САМО ключове, за които знаем, че не са колони. Всичко останало минава
// непроменено — ако добавиш нова колона в Supabase, ще се записва без промяна тук.
// Ако някой ден добавиш колона price/compare_price/testimonial в products —
// махни я от този списък.

const NEVER_WRITE   = ['id', 'created_at', 'product_variants'] // не се пишат от клиента / вложен списък от GET
const NOT_COLUMNS   = ['price', 'compare_price', 'testimonial'] // няма такива колони в products

export function cleanProductPayload(body: Record<string, unknown>): {
  clean: Record<string, unknown>
  ignored: string[]
} {
  const clean: Record<string, unknown> = {}
  const ignored: string[] = []
  for (const [key, value] of Object.entries(body)) {
    if (key.startsWith('_') || NEVER_WRITE.includes(key)) continue
    if (NOT_COLUMNS.includes(key)) { ignored.push(key); continue }
    clean[key] = value
  }
  return { clean, ignored }
}
