// lib/revalidate-review.ts — v1
// Пречупва ISR кеша на страницата, към която принадлежи отзивът.
// Преди: одобрен/редактиран/изтрит отзив се виждаше чак след изтичане на
// revalidate (60 сек. до часове) — звездите и JSON-LD оставаха стари.
import { revalidatePath } from 'next/cache'
import { supabaseAdmin } from '@/lib/supabase'

const TABLES: Record<string, { table: string; paths: (slug: string) => string[] }> = {
  own_product:       { table: 'products',           paths: s => [`/products/${s}`, '/'] },
  affiliate_product: { table: 'affiliate_products', paths: s => [`/produkt/${s}`, '/produkti'] },
  handbook:          { table: 'naruchnici',         paths: s => [`/naruchnik/${s}`, '/'] },
}

export async function revalidateReviewEntity(
  entityType: string | null | undefined,
  entityId: string | null | undefined,
) {
  try {
    const cfg = entityType ? TABLES[entityType] : undefined
    if (!cfg || !entityId) { revalidatePath('/'); return }
    const { data } = await supabaseAdmin
      .from(cfg.table).select('slug').eq('id', entityId).maybeSingle()
    if (data?.slug) cfg.paths(data.slug).forEach(p => revalidatePath(p))
    else revalidatePath('/')
  } catch (e) {
    console.error('[revalidateReviewEntity]', e)
  }
}
