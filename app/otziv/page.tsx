// app/otziv/page.tsx — v1
// Страницата от молбата за отзив: клиентът вижда продуктите от поръчката си.

import type { Metadata } from 'next'
import { supabaseAdmin } from '@/lib/supabase'
import { verifyReviewToken } from '@/lib/review-link'
import { orderProducts } from '@/lib/order-products'
import { ReviewSubmitForm } from '@/components/client/ReviewSubmitForm'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Остави отзив — Denny Angelow', robots: { index: false, follow: false } }

export default async function ReviewPage({ searchParams }: { searchParams: { order?: string; t?: string } }) {
  const orderId = String(searchParams.order || '')
  const token = String(searchParams.t || '')
  const valid = await verifyReviewToken(orderId, token)

  const { data: order } = valid
    ? await supabaseAdmin.from('orders').select('customer_name, customer_city').eq('id', orderId).maybeSingle()
    : { data: null }
  const products = order ? await orderProducts(orderId) : []

  return (
    <main style={{ maxWidth: 560, margin: '0 auto', padding: '40px 16px', minHeight: '60vh' }}>
      <h1 style={{ fontSize: 24, fontWeight: 800, marginBottom: 8 }}>Как се представи продуктът?</h1>
      {!order || products.length === 0 ? (
        <p style={{ color: '#4b5563', lineHeight: 1.6 }}>
          Линкът не е валиден или поръчката вече не е налична. <a href="/" style={{ color: '#15803d', fontWeight: 700 }}>Към сайта</a>
        </p>
      ) : (
        <>
          <p style={{ color: '#4b5563', lineHeight: 1.6, marginBottom: 20 }}>
            Напиши честно какво мислиш — добро или лошо. Отзивът помага и на другите градинари.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {products.map(p => (
              <ReviewSubmitForm key={p.id} entityType="own_product" entityId={p.id} productName={p.name.split('—')[0].trim()}
                orderId={orderId} token={token} defaultName={String(order.customer_name || '')} defaultLocation={String(order.customer_city || '')} />
            ))}
          </div>
        </>
      )}
    </main>
  )
}
