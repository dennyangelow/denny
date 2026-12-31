// lib/order-products.ts — v1
// Кои наши продукти има в една поръчка (артикулите пазят само име, затова сравняваме по начало на името).

import { supabaseAdmin } from '@/lib/supabase'

export async function orderProducts(orderId: string): Promise<{ id: string; name: string }[]> {
  const [{ data: items }, { data: products }] = await Promise.all([
    supabaseAdmin.from('order_items').select('product_name').eq('order_id', orderId),
    supabaseAdmin.from('products').select('id, name'),
  ])
  const found = new Map<string, string>()
  const byLength = [...((products || []) as { id: string; name: string }[])].sort((a, b) => b.name.length - a.name.length)
  for (const item of (items || []) as { product_name: string }[]) {
    const name = String(item.product_name || '').replace(/^\[[A-Z-]+\]\s*/, '').trim().toLowerCase()
    // „Atlas Terra AMINO — … 5 литра“ трябва да хване AMINO, а не „Atlas Terra“ → първо най-дългите имена
    const match = byLength.find(p => {
      const full = p.name.trim().toLowerCase()
      const short = full.split('—')[0].trim()
      return name.startsWith(full) || name === short || name.startsWith(`${short} —`)
    })
    if (match) found.set(match.id, match.name)
  }
  return Array.from(found, ([id, name]) => ({ id, name }))
}
