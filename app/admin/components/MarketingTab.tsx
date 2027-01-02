'use client'
// app/admin/components/MarketingTab.tsx — v4 redesign + v5 защита
// ✅ v6: общият components/ui/ImageUpload (компресия до WebP, SEO имена, drag&drop) вместо
//    собствения дубликат; махнат втори <ToastContainer /> (вече е в admin/page.tsx → двойни съобщения).
// ✅ v5: ако настройките не са се заредили (грешка от /api/marketing), запазването е
//    блокирано — иначе празните "defaults" презаписваха всичките ти оферти.

import React, { useState, useEffect, useCallback, useRef, type ReactNode, type CSSProperties } from 'react'
import { useCurrency } from './CurrencyContext'
import { toast } from '@/components/ui/Toast'
import { ImageUpload } from '@/components/ui/ImageUpload'

// ─── Типове ───────────────────────────────────────────────────────────────────

export interface BundleRequirement {
  product_id: string
  variant_id: string
  qty: number
  product_ids?: string[]   // ✅ Групово условие: сумират се количествата на ВСИЧКИ изброени продукти заедно
                            //    (напр. "който и да е от Atlas Terra/AMINO/NITRO, стига да е 20л")
  size_liters?: number     // ✅ За групово условие: филтър по литри (напр. 20 = "който и да е 20л вариант")
}

// ✅ Едно "готово" визуално вариант на bundle-а — снимка + фиксирана комбинация
// продукти/бройки, показани като статична карта с 1 бутон "Добави", вместо
// интерактивните степъри. Няколко showcase_cards на ЕДНА оферта = няколко
// рекламни визии, водещи до СЪЩОТО bundle_requirements правило отдолу.
export interface ShowcaseCardPick { product_id: string; qty: number }
export interface ShowcaseCard { id: string; image_url: string; label?: string; featured?: boolean; preset_picks: ShowcaseCardPick[] }

export interface UpsellOffer {
  id: string
  type: 'cart_upsell' | 'cross_sell' | 'post_purchase' | 'bundle'
  active: boolean
  title: string
  description: string
  emoji: string
  image_url?: string
  badge_text?: string
  badge_color?: string
  trigger_type: 'always' | 'product_in_cart' | 'cart_above' | 'cart_below' | 'bundle_requirements'
  trigger_value?: string
  trigger_variant_id?: string
  offer_product_id?: string
  offer_variant_id?: string
  reward_choice_product_ids?: string[]  // ✅ Ако е зададено — клиентът избира САМ измежду тези продукти коя е наградата
  reward_choice_size_liters?: number    // ✅ Литри на варианта, който клиентът получава от избрания продукт
  discount_pct?: number
  bundle_price?: number   // ✅ Пакетна цена: ако е зададена (>0), взима превес над discount_pct.
                          //    Означава крайна обща цена за тригер-варианта + офертния вариант заедно.
  bundle_requirements?: BundleRequirement[]  // ✅ За trigger_type='bundle_requirements' — множество условия (продукт+вариант+кол-во)
  reward_qty?: number                         // ✅ Колко бройки от offer_product_id/offer_variant_id се дават (по подразбиране 1)
  reward_mode?: 'choice' | 'proportional'     // ✅ undefined/'choice' = сегашното "избери сам" поведение,
                                                //    'proportional' = авто-разбивка по съотношение на платеното,
                                                //    повтаря се на всеки нов праг (виж lib/offers.ts)
  sort_order: number
  in_large_card?: boolean
  show_on_homepage?: boolean       // ✅ undefined/true = показва се във витрината "🎁" на началната. false = скрита
                                    //    само от homepage витрината, но си остава напълно активна навсякъде другаде.
  display_style?: 'interactive' | 'showcase'  // ✅ 'interactive' (default) = степъри. 'showcase' = готови карти (виж по-долу).
  showcase_cards?: ShowcaseCard[]  // ✅ Само когато display_style === 'showcase'.
  card_note?: string               // текст под бутона „Вземи пакета“
  urgency_text?: string            // ✅ Кратък текст за краен срок/спешност, показва се до всеки бутон "Добави"
  cta_label?: string                // ✅ Текст на бутона на всяка showcase карта (default "🛒 Вземи пакета")
}

export interface MarketingSettings {
  large_card?: { enabled?: boolean; show_price?: boolean; form_title?: string; perks?: string; perks_big?: string; image_url?: string; title?: string; subtitle?: string; cta_label?: string; default_paid?: number }
  upsell_enabled: boolean
  cross_sell_enabled: boolean
  post_purchase_enabled: boolean
  progress_bar_enabled: boolean
  progress_goal_amount: number
  progress_goal_label: string
  post_purchase_delay: number
  offers: UpsellOffer[]
}

interface ProductVariant { id: string; label: string; size_liters: number; price: number; compare_price?: number }
interface OwnProduct { id: string; name: string; emoji?: string; image_url?: string; price?: number; variants?: ProductVariant[] }

const DEFAULT_SETTINGS: MarketingSettings = {
  upsell_enabled: true,
  cross_sell_enabled: true,
  post_purchase_enabled: true,
  progress_bar_enabled: true,
  progress_goal_amount: 60,
  progress_goal_label: 'Безплатна доставка',
  post_purchase_delay: 2,
  offers: [],
}

const TYPE_META: Record<UpsellOffer['type'], { label: string; icon: string; color: string; bg: string; desc: string }> = {
  cart_upsell:   { label: 'Cart Upsell',   icon: '⬆️', color: '#7c3aed', bg: '#f5f3ff', desc: 'По-голямо/по-добро от вече добавено (upgrade на съществуващ продукт)' },
  cross_sell:    { label: 'Cross-sell',    icon: '🔀', color: '#0369a1', bg: '#eff6ff', desc: 'Различен продукт, допълващ поръчката (напр. тор + биостимулатор)' },
  post_purchase: { label: 'Post-purchase', icon: '🎁', color: '#dc2626', bg: '#fff1f2', desc: 'Оферта след потвърждение — отделна поръчка' },
  bundle:        { label: 'Bundle',        icon: '📦', color: '#ea580c', bg: '#fff7ed', desc: 'Множество продукти/количества в количката → бонус (напр. 5×20л + 1×20л подарък)' },
}

const TRIGGER_META: Record<UpsellOffer['trigger_type'], string> = {
  always:              'Винаги',
  product_in_cart:     'Продукт в количката',
  cart_above:          'Количката НАД сума',
  cart_below:          'Количката ПОД сума',
  bundle_requirements: 'Множество продукти (bundle)',
}

function genId() {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36)
}

const EMPTY_OFFER = (type: UpsellOffer['type'] = 'cart_upsell', sortOrder = 0): UpsellOffer => ({
  id: genId(), type, active: true, title: '', description: '', emoji: '🌿', image_url: '',
  badge_text: '', badge_color: '#16a34a', trigger_type: type === 'bundle' ? 'bundle_requirements' : 'always',
  trigger_value: '', trigger_variant_id: '', offer_product_id: '', offer_variant_id: '', discount_pct: 0,
  bundle_requirements: type === 'bundle' ? [{ product_id: '', variant_id: '', qty: 1 }] : [], reward_qty: 1, sort_order: sortOrder,
})

// ─── UI Primitives ────────────────────────────────────────────────────────────

function Label({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div style={{ marginBottom: 6 }}>
      <div style={{ fontSize: 10.5, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' as const, letterSpacing: '0.08em' }}>{children}</div>
      {hint && <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>{hint}</div>}
    </div>
  )
}

function Field({ value, onChange, placeholder, type = 'text', style = {}, rows }: {
  value: string | number; onChange: (v: string) => void
  placeholder?: string; type?: string; style?: CSSProperties; rows?: number
}) {
  const base: CSSProperties = {
    width: '100%', padding: '10px 14px', border: '1.5px solid #e2e8f0', borderRadius: 12,
    fontFamily: 'inherit', fontSize: 16, color: '#0f172a', background: '#fff',
    outline: 'none', boxSizing: 'border-box', transition: 'border-color .15s, box-shadow .15s', ...style,
  }
  const onFocus = (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    e.currentTarget.style.borderColor = '#16a34a'
    e.currentTarget.style.boxShadow = '0 0 0 3px rgba(22,163,74,.1)'
  }
  const onBlur = (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    e.currentTarget.style.borderColor = '#e2e8f0'
    e.currentTarget.style.boxShadow = 'none'
  }
  if (rows) return <textarea value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} rows={rows} style={{ ...base, resize: 'vertical' }} onFocus={onFocus} onBlur={onBlur} />
  return <input type={type} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} style={base} onFocus={onFocus} onBlur={onBlur} />
}

function Toggle({ checked, onChange, label, sublabel }: { checked: boolean; onChange: (v: boolean) => void; label: string; sublabel?: string }) {
  return (
    <div onClick={() => onChange(!checked)}
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 14px', borderRadius: 12, cursor: 'pointer', transition: 'background .15s' }}
      onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = '#f8fafc' }}
      onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = 'transparent' }}>
      <div>
        <div style={{ fontSize: 14, color: '#0f172a', fontWeight: 600 }}>{label}</div>
        {sublabel && <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>{sublabel}</div>}
      </div>
      <div style={{ width: 46, height: 26, borderRadius: 99, background: checked ? '#16a34a' : '#e2e8f0', position: 'relative', transition: 'background .2s', flexShrink: 0 }}>
        <div style={{ position: 'absolute', top: 3, left: checked ? 23 : 3, width: 20, height: 20, borderRadius: '50%', background: '#fff', transition: 'left .2s', boxShadow: '0 1px 4px rgba(0,0,0,.2)' }} />
      </div>
    </div>
  )
}

function Chip({ color, bg, children }: { color: string; bg: string; children: ReactNode }) {
  return <span style={{ fontSize: 10, fontWeight: 800, color, background: bg, padding: '2px 8px', borderRadius: 99, whiteSpace: 'nowrap' as const, border: `1px solid ${color}25` }}>{children}</span>
}

// ─── Loading Skeleton ─────────────────────────────────────────────────────────

function Skeleton() {
  return (
    <div style={{ padding: '8px 0' }}>
      <style>{`@keyframes sk{0%{background-position:-200% center}100%{background-position:200% center}}.sk{background:linear-gradient(90deg,#f1f5f9 25%,#e2e8f0 50%,#f1f5f9 75%);background-size:200% 100%;animation:sk 1.5s infinite;border-radius:8px}`}</style>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 12, marginBottom: 20 }}>
        {[1,2,3].map(i => (
          <div key={i} style={{ background: '#fff', border: '1px solid #f1f5f9', borderRadius: 18, padding: '20px 22px' }}>
            <div className="sk" style={{ width: 34, height: 34, borderRadius: 10, marginBottom: 14 }} />
            <div className="sk" style={{ height: 10, width: '55%', marginBottom: 8 }} />
            <div className="sk" style={{ height: 26, width: '40%' }} />
          </div>
        ))}
      </div>
      {[1,2].map(i => (
        <div key={i} style={{ background: '#fff', border: '1px solid #f1f5f9', borderRadius: 20, padding: '24px 28px', marginBottom: 16 }}>
          <div className="sk" style={{ height: 15, width: '22%', marginBottom: 10 }} />
          <div className="sk" style={{ height: 11, width: '50%', marginBottom: 22 }} />
          {[1,2,3].map(j => (
            <div key={j} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', marginBottom: 2 }}>
              <div><div className="sk" style={{ height: 13, width: 130, marginBottom: 7 }} /><div className="sk" style={{ height: 10, width: 80 }} /></div>
              <div className="sk" style={{ width: 46, height: 26, borderRadius: 99 }} />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

// ─── Error State ──────────────────────────────────────────────────────────────

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div style={{ padding: '60px 20px', textAlign: 'center' }}>
      <div style={{ fontSize: 48, marginBottom: 16 }}>⚠️</div>
      <h3 style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 800, color: '#0f172a' }}>Грешка при зареждане</h3>
      <p style={{ margin: '0 0 24px', fontSize: 13.5, color: '#64748b', maxWidth: 400, lineHeight: 1.6, display: 'inline-block' }}>{message}</p><br />
      <button onClick={onRetry} style={{ padding: '10px 24px', background: 'linear-gradient(135deg,#16a34a,#15803d)', color: '#fff', border: 'none', borderRadius: 12, fontWeight: 700, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit', boxShadow: '0 4px 12px rgba(22,163,74,.3)' }}>
        🔄 Опитай отново
      </button>
      <div style={{ marginTop: 20, padding: '14px 18px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 12, maxWidth: 520, margin: '20px auto 0', textAlign: 'left' }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: '#92400e', marginBottom: 6 }}>💡 Изпълни в Supabase SQL Editor:</div>
        <code style={{ fontSize: 11, color: '#78350f', lineHeight: 1.8, display: 'block' }}>
          CREATE TABLE IF NOT EXISTS marketing_settings (id INTEGER PRIMARY KEY DEFAULT 1, config JSONB DEFAULT {'{}'}::jsonb, updated_at TIMESTAMPTZ DEFAULT NOW());<br />
          INSERT INTO marketing_settings (id, config) VALUES (1, {'{}'}::jsonb) ON CONFLICT (id) DO NOTHING;
        </code>
      </div>
    </div>
  )
}

// ─── Stat Card ────────────────────────────────────────────────────────────────

function StatCard({ icon, label, active, total, color, bg, onClick }: { icon: string; label: string; active: number; total: number; color: string; bg: string; onClick: () => void }) {
  return (
    <div onClick={onClick}
      style={{ background: bg, border: `1.5px solid ${color}20`, borderRadius: 18, padding: '20px 22px', cursor: 'pointer', transition: 'all .18s', position: 'relative', overflow: 'hidden' }}
      onMouseEnter={e => { const el = e.currentTarget as HTMLElement; el.style.transform = 'translateY(-2px)'; el.style.boxShadow = `0 8px 28px ${color}25` }}
      onMouseLeave={e => { const el = e.currentTarget as HTMLElement; el.style.transform = 'translateY(0)'; el.style.boxShadow = 'none' }}>
      <div style={{ fontSize: 24, marginBottom: 10 }}>{icon}</div>
      <div style={{ fontSize: 10.5, fontWeight: 800, color, textTransform: 'uppercase' as const, letterSpacing: '0.08em', marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 28, fontWeight: 900, color, letterSpacing: '-0.03em', lineHeight: 1 }}>
        {total === 0 ? '—' : active}
        {total > 0 && <span style={{ fontSize: 14, fontWeight: 500, opacity: 0.45 }}>/{total}</span>}
      </div>
      <div style={{ fontSize: 11.5, color, opacity: 0.6, marginTop: 5, fontWeight: 500 }}>
        {total === 0 ? 'Без оферти' : `${active} активни`}
      </div>
      <div style={{ position: 'absolute', right: 16, top: '50%', transform: 'translateY(-50%)', fontSize: 20, opacity: 0.12, color }}>→</div>
    </div>
  )
}

// ─── Progress Preview ─────────────────────────────────────────────────────────

function ProgressPreview({ goal, current, label, currencySymbol = '€' }: { goal: number; current: number; label: string; currencySymbol?: string }) {
  const pct = Math.min(100, (current / goal) * 100)
  return (
    <div style={{ background: 'linear-gradient(135deg,#f0fdf4,#dcfce7)', border: '1px solid #bbf7d0', borderRadius: 14, padding: '16px 18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10, fontSize: 13 }}>
        <span style={{ fontWeight: 700, color: '#166534' }}>🚚 {label}</span>
        <span style={{ color: '#6b7280', fontSize: 12 }}>Остават {(goal - current).toFixed(0)} {currencySymbol}</span>
      </div>
      <div style={{ background: 'rgba(255,255,255,.6)', borderRadius: 99, height: 10, overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: 'linear-gradient(90deg,#16a34a,#4ade80)', borderRadius: 99 }} />
      </div>
      <div style={{ fontSize: 11.5, color: '#6b7280', marginTop: 6, textAlign: 'right' as const }}>{current} / {goal} {currencySymbol}</div>
    </div>
  )
}


// ─── Product Picker ───────────────────────────────────────────────────────────

function ProductVariantPicker({
  productId, variantId, onProductChange, onVariantChange, products, currencySymbol = '€',
  label = 'Офериран продукт & вариант', hint = 'Клик за избор'
}: {
  productId: string; variantId: string
  onProductChange: (id: string) => void; onVariantChange: (id: string) => void
  products: OwnProduct[]
  currencySymbol?: string
  label?: string
  hint?: string
}) {
  // Fully controlled — props are the single source of truth
  const selProduct = products.find((p: OwnProduct) => p.id === productId)
  const variants   = selProduct?.variants || []
  const selVariant = variants.find((v: ProductVariant) => v.id === variantId)

  function pickProduct(pid: string) {
    const next = productId === pid ? '' : pid
    onProductChange(next)
    onVariantChange('')
  }

  function pickVariant(vid: string) {
    const next = variantId === vid ? '' : vid
    onVariantChange(next)
  }

  return (
    <div>
      <Label hint={hint}>{label}</Label>

      {/* Product buttons */}
      <div style={{ display: 'flex', flexDirection: 'column' as const, gap: 4, marginBottom: 8 }}>
        {products.length === 0 && (
          <div style={{ padding: 12, color: '#94a3b8', fontSize: 13, border: '1px dashed #e2e8f0', borderRadius: 10 }}>Зареждане...</div>
        )}
        {products.map(p => {
          const isSel = p.id === productId
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => pickProduct(p.id)}
              style={{
                width: '100%', padding: '10px 14px', textAlign: 'left' as const,
                border: `2px solid ${isSel ? '#16a34a' : '#e2e8f0'}`,
                borderRadius: 10, background: isSel ? '#f0fdf4' : '#fff',
                cursor: 'pointer', fontFamily: 'inherit', fontSize: 13.5,
                display: 'flex', alignItems: 'center', gap: 10,
                fontWeight: isSel ? 700 : 500,
                color: isSel ? '#16a34a' : '#0f172a',
                transition: 'all .15s',
              }}
            >
              {p.image_url
                ? <img src={p.image_url} alt="" style={{ width: 30, height: 30, borderRadius: 7, objectFit: 'cover', flexShrink: 0 }} />
                : <span style={{ fontSize: 20, flexShrink: 0 }}>{p.emoji || '📦'}</span>
              }
              <span style={{ flex: 1 }}>{p.name}</span>
              {isSel && <span style={{ fontSize: 14, color: '#16a34a' }}>✓</span>}
            </button>
          )
        })}
      </div>

      {/* Variant buttons — shown only when product is selected */}
      {selProduct && variants.length > 0 && (
        <div style={{ marginBottom: 8, padding: '12px', background: '#f8fafc', borderRadius: 10, border: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: 10.5, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' as const, letterSpacing: '0.08em', marginBottom: 8 }}>📦 Избери вариант</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' as const }}>
            {variants.map(v => {
              const isSel = v.id === variantId
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => pickVariant(v.id)}
                  style={{
                    padding: '8px 16px', border: `2px solid ${isSel ? '#16a34a' : '#e2e8f0'}`,
                    borderRadius: 10, background: isSel ? '#f0fdf4' : '#fff',
                    cursor: 'pointer', fontFamily: 'inherit',
                    display: 'flex', flexDirection: 'column' as const, alignItems: 'center', gap: 2,
                  }}
                >
                  <span style={{ fontSize: 12.5, fontWeight: 800, color: isSel ? '#16a34a' : '#0f172a' }}>{v.label}</span>
                  <span style={{ fontSize: 11, color: isSel ? '#15803d' : '#64748b', fontWeight: 600 }}>{Number(v.price).toFixed(2)} {currencySymbol || '€'}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {selProduct && variants.length === 0 && (
        <div style={{ padding: '8px 12px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, fontSize: 12, color: '#92400e', marginBottom: 8 }}>
          ⚠️ Продуктът няма варианти
        </div>
      )}

      {selProduct && (
        <div style={{ padding: '10px 12px', background: '#f0fdf4', borderRadius: 10, display: 'flex', alignItems: 'center', gap: 10, border: '1px solid #bbf7d0', marginTop: 4 }}>
          <div style={{ width: 32, height: 32, borderRadius: 8, overflow: 'hidden', background: '#fff', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {selProduct.image_url ? <img src={selProduct.image_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ fontSize: 16 }}>{selProduct.emoji || '📦'}</span>}
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: '#15803d' }}>{selProduct.name}</div>
            {selVariant
              ? <div style={{ fontSize: 11, color: '#16a34a', fontWeight: 700 }}>✓ {selVariant.label} — {Number(selVariant.price).toFixed(2)} {currencySymbol || '€'}</div>
              : <div style={{ fontSize: 11, color: '#f59e0b', fontWeight: 600 }}>⚠️ Избери вариант</div>
            }
          </div>
          <button
            type="button"
            onClick={() => { onProductChange(''); onVariantChange('') }}
            style={{ fontSize: 12, color: '#dc2626', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 700, padding: '4px 8px' }}
          >✕</button>
        </div>
      )}
    </div>
  )
}


// ─── ProductPicker (legacy fallback) ─────────────────────────────────────────
function ProductPicker({ value, onChange, products, currencySymbol = '€' }: { value: string; onChange: (id: string) => void; products: OwnProduct[]; currencySymbol?: string }) {
  const sel = products.find(p => p.id === value)
  return (
    <div>
      <Label hint="Избери от твоите продукти в таб Продукти">Оферен продукт</Label>
      <div style={{ position: 'relative' }}>
        <select value={value} onChange={e => onChange(e.target.value)}
          style={{ width: '100%', padding: '10px 14px', paddingLeft: sel?.image_url ? 48 : 14, border: '1.5px solid #e2e8f0', borderRadius: 12, fontFamily: 'inherit', fontSize: 13.5, background: '#fff', color: value ? '#0f172a' : '#94a3b8', outline: 'none', cursor: 'pointer', appearance: 'none' as any }}>
          <option value="">— Избери продукт —</option>
          {products.map(p => <option key={p.id} value={p.id}>{p.emoji ? `${p.emoji} ` : ''}{p.name}{p.price ? ` — ${p.price.toFixed(2)} ${currencySymbol}` : ''}</option>)}
        </select>
        {sel?.image_url && (
          <div style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', width: 28, height: 28, borderRadius: 6, overflow: 'hidden', pointerEvents: 'none' }}>
            <img src={sel.image_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          </div>
        )}
        <div style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none', color: '#94a3b8', fontSize: 11 }}>▼</div>
      </div>
      {sel && (
        <div style={{ marginTop: 8, padding: '10px 12px', background: '#f8fafc', borderRadius: 10, display: 'flex', alignItems: 'center', gap: 10, border: '1px solid #f1f5f9' }}>
          <div style={{ width: 36, height: 36, borderRadius: 8, overflow: 'hidden', background: '#fff', flexShrink: 0, border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {sel.image_url ? <img src={sel.image_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ fontSize: 18 }}>{sel.emoji || '📦'}</span>}
          </div>
          <div style={{ flex: 1 }}><div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>{sel.name}</div>{sel.price && <div style={{ fontSize: 11.5, color: '#16a34a', fontWeight: 600 }}>{sel.price.toFixed(2)} {currencySymbol || '€'}</div>}</div>
          <button onClick={() => onChange('')} style={{ fontSize: 11, color: '#dc2626', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit' }}>✕</button>
        </div>
      )}
    </div>
  )
}


// ─── BundleRequirementsEditor — списък от условия (продукт+вариант+количество) ──
function BundleRequirementsEditor({ requirements, onChange, products, currencySymbol = '€' }: {
  requirements: BundleRequirement[]
  onChange: (reqs: BundleRequirement[]) => void
  products: OwnProduct[]
  currencySymbol?: string
}) {
  // ⚠️ Fix за race condition: избор на продукт вика onProductChange() и onVariantChange('')
  // синхронно едно след друго (виж ProductVariantPicker.pickProduct). И двете четяха
  // стария `requirements` пропс от рендъра, затова 2-рото извикване презаписваше
  // резултата на 1-вото и изборът на продукт никога не се задържаше.
  // reqRef пази синхронно най-актуалния масив между двете извиквания в същия tick.
  const reqRef = useRef(requirements)
  reqRef.current = requirements

  const update = (idx: number, patch: Partial<BundleRequirement>) => {
    const next = reqRef.current.map((r, i) => i === idx ? { ...r, ...patch } : r)
    reqRef.current = next
    onChange(next)
  }
  const remove = (idx: number) => { const next = requirements.filter((_, i) => i !== idx); reqRef.current = next; onChange(next) }
  const add = () => { const next = [...requirements, { product_id: '', variant_id: '', qty: 1 }]; reqRef.current = next; onChange(next) }

  const chipStyle = (active: boolean, color = '#ea580c') => ({
    display: 'flex', alignItems: 'center', gap: 5, padding: '6px 10px', borderRadius: 9,
    border: active ? `1.5px solid ${color}` : '1.5px solid #e2e8f0',
    background: active ? `${color}12` : '#fff',
    fontSize: 12, fontWeight: 700, color: active ? color : '#475569',
    cursor: 'pointer', fontFamily: 'inherit',
  })

  return (
    <div style={{ marginTop: 12 }}>
      <Label hint="Всички условия трябва да са изпълнени едновременно в количката (или в поръчката, за post-purchase)">
        Условия за bundle-а
      </Label>
      <div style={{ display: 'flex', flexDirection: 'column' as const, gap: 10 }}>
        {requirements.map((req, idx) => {
          const isGroup = Array.isArray(req.product_ids)
          const product = products.find(p => p.id === req.product_id)
          const variant = product?.variants?.find(v => v.id === req.variant_id)
          return (
            <div key={idx} style={{ padding: '12px 14px', background: '#fff7ed', border: '1.5px solid #fed7aa', borderRadius: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontSize: 11, fontWeight: 800, color: '#9a3412' }}>Условие {idx + 1}</span>
                {requirements.length > 1 && (
                  <button type="button" onClick={() => remove(idx)}
                    style={{ fontSize: 11, color: '#dc2626', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 700 }}>✕ Премахни</button>
                )}
              </div>

              {/* ✅ Режим: конкретен продукт vs. група продукти (сумират се заедно) */}
              <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
                <button type="button" onClick={() => update(idx, { product_ids: undefined, size_liters: undefined })}
                  style={chipStyle(!isGroup)}>Конкретен продукт</button>
                <button type="button" onClick={() => update(idx, { product_id: '', variant_id: '', product_ids: req.product_ids || [], size_liters: req.size_liters || 20 })}
                  style={chipStyle(isGroup)}>Група продукти (кой да е)</button>
              </div>

              {isGroup ? (
                <>
                  <Label hint="Сумират се количествата на ВСИЧКИ избрани продукти заедно, независимо в каква комбинация">
                    Кои продукти да се броят заедно
                  </Label>
                  <div style={{ display: 'flex', flexWrap: 'wrap' as const, gap: 6, marginBottom: 10 }}>
                    {products.map(p => {
                      const checked = (req.product_ids || []).includes(p.id)
                      return (
                        <button key={p.id} type="button"
                          onClick={() => {
                            const cur = req.product_ids || []
                            const next = checked ? cur.filter(id => id !== p.id) : [...cur, p.id]
                            update(idx, { product_ids: next })
                          }}
                          style={chipStyle(checked)}>
                          {checked ? '✓ ' : ''}{p.emoji || '🌿'} {p.name}
                        </button>
                      )
                    })}
                  </div>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' as const }}>
                    <div style={{ maxWidth: 140 }}>
                      <Label hint="напр. 20 за 20-литрови туби">Литри (размер на варианта)</Label>
                      <Field type="number" value={req.size_liters || 0} onChange={v => update(idx, { size_liters: Math.max(0, Number(v)) })} placeholder="20" />
                    </div>
                    <div style={{ maxWidth: 140 }}>
                      <Label hint="общо, сумирано между продуктите">Количество</Label>
                      <Field type="number" value={req.qty || 1} onChange={v => update(idx, { qty: Math.max(1, Number(v)) })} placeholder="5" />
                    </div>
                  </div>
                  {(req.product_ids?.length || 0) === 0 ? (
                    <div style={{ marginTop: 8, fontSize: 11.5, color: '#dc2626', fontWeight: 700, background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '6px 10px' }}>
                      ⚠️ Не е чекнат нито един продукт по-горе — условието НЯМА да проработи. Чекни поне 2 продукта.
                    </div>
                  ) : (req.size_liters || 0) === 0 ? (
                    <div style={{ marginTop: 8, fontSize: 11.5, color: '#dc2626', fontWeight: 700, background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '6px 10px' }}>
                      ⚠️ Литрите са 0 — задай реалния размер (напр. 20), иначе условието не филтрира по вариант правилно.
                    </div>
                  ) : (
                    <div style={{ marginTop: 6, fontSize: 11, color: '#9a3412' }}>
                      → нужни общо {req.qty || 1} × {req.size_liters}л туби, сумирано между: {(req.product_ids || []).map(id => products.find(p => p.id === id)?.name || '?').join(' + ')}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <ProductVariantPicker
                    label="Продукт" hint="Кой продукт трябва да е в количката"
                    productId={req.product_id} variantId={req.variant_id}
                    onProductChange={v => update(idx, { product_id: v, variant_id: '' })}
                    onVariantChange={v => update(idx, { variant_id: v })}
                    products={products} currencySymbol={currencySymbol}
                  />
                  <div style={{ marginTop: 8, maxWidth: 140 }}>
                    <Label hint="минимален брой">Количество</Label>
                    <Field type="number" value={req.qty || 1} onChange={v => update(idx, { qty: Math.max(1, Number(v)) })} placeholder="1" />
                  </div>
                  {variant && (
                    <div style={{ marginTop: 6, fontSize: 11, color: '#9a3412' }}>
                      → нужни {req.qty || 1} × {variant.label} ({(variant.price * (req.qty || 1)).toFixed(2)} {currencySymbol} общо при пълна цена)
                    </div>
                  )}
                </>
              )}
            </div>
          )
        })}
      </div>
      <button type="button" onClick={add}
        style={{ marginTop: 10, padding: '8px 16px', background: '#fff', color: '#ea580c', border: '1.5px dashed #fdba74', borderRadius: 10, fontWeight: 700, fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit' }}>
        + Добави условие (продукт)
      </button>
    </div>
  )
}

// ─── ShowcaseCardsEditor — готови визуални карти (снимка + фиксирана комбинация) ──
function ShowcaseCardsEditor({ cards, onChange, products }: {
  cards: ShowcaseCard[]
  onChange: (cards: ShowcaseCard[]) => void
  products: OwnProduct[]
}) {
  const update = (idx: number, patch: Partial<ShowcaseCard>) =>
    onChange(cards.map((c, i) => i === idx ? { ...c, ...patch } : c))
  const remove = (idx: number) => onChange(cards.filter((_, i) => i !== idx))
  const add = () => onChange([...cards, { id: genId(), image_url: '', label: `Вариант ${cards.length + 1}`, preset_picks: [] }])

  const updatePick = (cardIdx: number, pickIdx: number, patch: Partial<ShowcaseCardPick>) => {
    const card = cards[cardIdx]
    update(cardIdx, { preset_picks: card.preset_picks.map((p, i) => i === pickIdx ? { ...p, ...patch } : p) })
  }
  const removePick = (cardIdx: number, pickIdx: number) => {
    const card = cards[cardIdx]
    update(cardIdx, { preset_picks: card.preset_picks.filter((_, i) => i !== pickIdx) })
  }
  const addPick = (cardIdx: number) => {
    const card = cards[cardIdx]
    update(cardIdx, { preset_picks: [...card.preset_picks, { product_id: '', qty: 1 }] })
  }

  return (
    <div style={{ marginTop: 12 }}>
      <Label hint='Всяка карта = 1 готова визия (напр. рекламна снимка) с 1 бутон "Добави в количката", който директно слага точната комбинация — без степъри. Няколко карти могат да сочат към едно и също условие по-горе.'>
        Витринни карти
      </Label>
      <div style={{ display: 'flex', flexDirection: 'column' as const, gap: 12 }}>
        {cards.map((card, idx) => (
          <div key={card.id} style={{ padding: '12px 14px', background: '#f8fafc', border: '1.5px solid #e2e8f0', borderRadius: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <span style={{ fontSize: 11, fontWeight: 800, color: '#334155' }}>Карта {idx + 1}</span>
              <button type="button" onClick={() => remove(idx)}
                style={{ fontSize: 11, color: '#dc2626', background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 700 }}>✕ Премахни</button>
            </div>
            <div style={{ display: 'flex', gap: 14, marginBottom: 10, flexWrap: 'wrap' as const }}>
              <div style={{ maxWidth: 220, flex: 1 }}>
                <Label>Етикет (по избор)</Label>
                <Field value={card.label || ''} onChange={v => update(idx, { label: v })} placeholder="Вариант 1" />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', paddingTop: 22, fontSize: 12.5, fontWeight: 700, color: '#334155', userSelect: 'none' as const }}>
                <input type="checkbox" checked={!!card.featured} onChange={e => update(idx, { featured: e.target.checked })}
                  style={{ width: 15, height: 15, accentColor: '#dc2626', cursor: 'pointer' }} />
                🔥 Най-търсен (бадж върху снимката)
              </label>
            </div>
            <ImageUpload value={card.image_url} onChange={v => update(idx, { image_url: v })} folder="marketing" label="Снимка на картата" height={120} nameHint={card.label || 'bundle-card'} />
            <div style={{ marginTop: 10 }}>
              <Label hint="Точно тези продукти + бройки се добавят в количката с 1 клик върху бутона на картата">
                Съдържание на комбинацията
              </Label>
              <div style={{ display: 'flex', flexDirection: 'column' as const, gap: 6 }}>
                {card.preset_picks.map((pick, pIdx) => (
                  <div key={pIdx} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <select value={pick.product_id} onChange={e => updatePick(idx, pIdx, { product_id: e.target.value })}
                      style={{ flex: 1, padding: '8px 10px', border: '1.5px solid #e2e8f0', borderRadius: 9, fontFamily: 'inherit', fontSize: 12.5, background: '#fff', color: '#0f172a' }}>
                      <option value="">— избери продукт —</option>
                      {products.map(p => <option key={p.id} value={p.id}>{p.emoji || '🌿'} {p.name}</option>)}
                    </select>
                    <Field type="number" value={pick.qty || 1} onChange={v => updatePick(idx, pIdx, { qty: Math.max(1, Number(v)) })}
                      style={{ width: 64, flexShrink: 0 }} />
                    <button type="button" onClick={() => removePick(idx, pIdx)}
                      style={{ width: 30, height: 34, border: 'none', background: '#fff1f2', color: '#dc2626', borderRadius: 8, cursor: 'pointer', fontSize: 13, flexShrink: 0 }}>✕</button>
                  </div>
                ))}
                {card.preset_picks.length === 0 && (
                  <div style={{ fontSize: 11.5, color: '#dc2626', fontWeight: 700, background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '6px 10px' }}>
                    ⚠️ Без нито един продукт бутонът на картата няма да добавя нищо.
                  </div>
                )}
              </div>
              <button type="button" onClick={() => addPick(idx)}
                style={{ marginTop: 8, padding: '6px 12px', background: '#fff', color: '#334155', border: '1.5px dashed #cbd5e1', borderRadius: 8, fontWeight: 700, fontSize: 11.5, cursor: 'pointer', fontFamily: 'inherit' }}>
                + Добави продукт в комбинацията
              </button>
            </div>
          </div>
        ))}
      </div>
      <button type="button" onClick={add}
        style={{ marginTop: 10, padding: '8px 16px', background: '#fff', color: '#334155', border: '1.5px dashed #cbd5e1', borderRadius: 10, fontWeight: 700, fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit' }}>
        + Добави карта
      </button>
    </div>
  )
}

// ─── OfferCard ────────────────────────────────────────────────────────────────

function OfferCard({ offer, index, total, onUpdate, onDelete, onMove, products, currencySymbol = '€', open, onToggleOpen }: {
  offer: UpsellOffer; index: number; total: number
  onUpdate: (patch: Partial<UpsellOffer>) => void; onDelete: () => void; onMove: (dir: 1 | -1) => void; products: OwnProduct[]
  currencySymbol?: string
  open: boolean; onToggleOpen: () => void
}) {
  const meta = TYPE_META[offer.type]
  const isFirst = index === 0
  const isLast  = index === total - 1

  return (
    <div style={{ border: `1.5px solid ${offer.active ? meta.color + '25' : '#f1f5f9'}`, borderRadius: 16, background: offer.active ? '#fff' : '#fafafa', overflow: 'hidden', transition: 'all .2s', marginBottom: 8, boxShadow: offer.active ? `0 2px 12px ${meta.color}08` : 'none' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '13px 16px' }}>
        <div style={{ width: 44, height: 44, borderRadius: 12, background: meta.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, flexShrink: 0, border: `1px solid ${meta.color}15`, overflow: 'hidden' }}>
          {offer.image_url ? <img src={offer.image_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : offer.emoji || meta.icon}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: offer.active ? '#0f172a' : '#94a3b8', whiteSpace: 'nowrap' as const, overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {offer.title || <em style={{ color: '#cbd5e1', fontStyle: 'normal' }}>Без заглавие</em>}
          </div>
          <div style={{ display: 'flex', gap: 5, marginTop: 5, flexWrap: 'wrap' as const }}>
            <Chip color={meta.color} bg={meta.bg}>{meta.icon} {meta.label}</Chip>
            <Chip color="#64748b" bg="#f8fafc">
              {TRIGGER_META[offer.trigger_type]}
              {offer.trigger_type === 'bundle_requirements'
                ? ` (${(offer.bundle_requirements || []).filter(r => r.product_id).length} усл.)`
                : offer.trigger_value ? `: ${offer.trigger_value}` : ''}
            </Chip>
            {offer.bundle_price ? <Chip color="#b45309" bg="#fefce8">🎁 Пакет {offer.bundle_price.toFixed(2)} {currencySymbol}</Chip>
              : offer.discount_pct ? <Chip color="#dc2626" bg="#fff1f2">-{offer.discount_pct}%</Chip> : null}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          <button onClick={e => { e.stopPropagation(); onMove(-1) }} disabled={isFirst}
            style={{ width: 28, height: 28, border: 'none', background: '#f8fafc', borderRadius: 8, cursor: isFirst ? 'not-allowed' : 'pointer', opacity: isFirst ? 0.3 : 0.7, fontSize: 12 }}>↑</button>
          <button onClick={e => { e.stopPropagation(); onMove(1) }} disabled={isLast}
            style={{ width: 28, height: 28, border: 'none', background: '#f8fafc', borderRadius: 8, cursor: isLast ? 'not-allowed' : 'pointer', opacity: isLast ? 0.3 : 0.7, fontSize: 12 }}>↓</button>
          <div onClick={e => { e.stopPropagation(); onUpdate({ active: !offer.active }) }}
            style={{ width: 42, height: 24, borderRadius: 99, background: offer.active ? '#16a34a' : '#e2e8f0', position: 'relative', cursor: 'pointer', transition: 'background .2s', marginLeft: 2 }}>
            <div style={{ position: 'absolute', top: 2, left: offer.active ? 20 : 2, width: 20, height: 20, borderRadius: '50%', background: '#fff', transition: 'left .2s', boxShadow: '0 1px 3px rgba(0,0,0,.2)' }} />
          </div>
          <button onClick={e => { e.stopPropagation(); onToggleOpen() }}
            style={{ width: 28, height: 28, border: 'none', background: open ? meta.color + '15' : '#f8fafc', borderRadius: 8, cursor: 'pointer', fontSize: 11, color: open ? meta.color : '#64748b', transition: 'all .15s', marginLeft: 2 }}>
            {open ? '▲' : '▼'}
          </button>
        </div>
      </div>

      {open && (
        <div style={{ padding: '0 18px 22px', borderTop: `1px solid ${meta.color}15` }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 12, marginTop: 16 }}>
            <div>
              <Label>Тип оферта</Label>
              <select value={offer.type} onChange={e => {
                const nextType = e.target.value as UpsellOffer['type']
                onUpdate(nextType === 'bundle' ? { type: nextType } : { type: nextType, reward_choice_product_ids: undefined, reward_choice_size_liters: undefined })
              }}
                style={{ width: '100%', padding: '10px 14px', border: '1.5px solid #e2e8f0', borderRadius: 12, fontFamily: 'inherit', fontSize: 13, background: '#fff', color: '#0f172a', outline: 'none' }}>
                {(Object.keys(TYPE_META) as UpsellOffer['type'][]).map(t => <option key={t} value={t}>{TYPE_META[t].icon} {TYPE_META[t].label}</option>)}
              </select>
            </div>
            <div><Label>Emoji</Label><Field value={offer.emoji} onChange={v => onUpdate({ emoji: v })} placeholder="🌿" /></div>
          </div>
          <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 14px', background: '#f8fafc', border: '1.5px solid #e2e8f0', borderRadius: 12 }}>
            <div>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: '#0f172a' }}>Показвай на началната страница</div>
              <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                Изключи, за да остане активна само в количката/продуктовите страници, без да е във витрината 🎁 на началната
              </div>
            </div>
            <div
              onClick={() => onUpdate({ show_on_homepage: offer.show_on_homepage === false })}
              style={{ width: 42, height: 24, borderRadius: 99, background: offer.show_on_homepage !== false ? '#16a34a' : '#e2e8f0', position: 'relative', cursor: 'pointer', transition: 'background .2s', flexShrink: 0 }}>
              <div style={{ position: 'absolute', top: 2, left: offer.show_on_homepage !== false ? 20 : 2, width: 20, height: 20, borderRadius: '50%', background: '#fff', transition: 'left .2s', boxShadow: '0 1px 3px rgba(0,0,0,.2)' }} />
            </div>
          </div>
          {offer.type === 'bundle' && Number(offer.bundle_requirements?.[0]?.size_liters) === 20 && (offer.bundle_requirements?.[0]?.qty || 0) >= 5 && (
            <label style={{ marginTop: 12, display: 'flex', gap: 10, alignItems: 'center', padding: '10px 14px', background: '#f8fafc', border: '1.5px solid #e2e8f0', borderRadius: 12, fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
              <input type="checkbox" checked={offer.in_large_card !== false} onChange={e => onUpdate({ in_large_card: e.target.checked })} />
              Участва в картата за големи пакети (без тик се показва като отделна оферта)
            </label>
          )}
          <div style={{ marginTop: 12 }}><Label>Заглавие *</Label><Field value={offer.title} onChange={v => onUpdate({ title: v })} placeholder="Добави 20л и спести 15%" /></div>
          <div style={{ marginTop: 12 }}><Label>Описание</Label><Field value={offer.description} onChange={v => onUpdate({ description: v })} placeholder="Кратко убедително съобщение..." rows={2} /></div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 12 }}>
            <div><Label hint='Напр. "Само днес"'>Badge текст</Label><Field value={offer.badge_text || ''} onChange={v => onUpdate({ badge_text: v })} placeholder="Само днес" /></div>
            <div>
              <Label>Badge цвят</Label>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="color" value={offer.badge_color || '#16a34a'} onChange={e => onUpdate({ badge_color: e.target.value })}
                  style={{ width: 40, height: 40, border: '1.5px solid #e2e8f0', borderRadius: 10, padding: 3, cursor: 'pointer', flexShrink: 0 }} />
                <Field value={offer.badge_color || '#16a34a'} onChange={v => onUpdate({ badge_color: v })} style={{ flex: 1 }} />
              </div>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 12 }}>
            <div>
              <Label>Тригер</Label>
              <select value={offer.trigger_type} onChange={e => onUpdate({ trigger_type: e.target.value as UpsellOffer['trigger_type'] })}
                style={{ width: '100%', padding: '10px 14px', border: '1.5px solid #e2e8f0', borderRadius: 12, fontFamily: 'inherit', fontSize: 13, background: '#fff', color: '#0f172a', outline: 'none' }}>
                {(Object.keys(TRIGGER_META) as UpsellOffer['trigger_type'][]).map(t => <option key={t} value={t}>{TRIGGER_META[t]}</option>)}
              </select>
            </div>
            {offer.trigger_type !== 'always' && offer.trigger_type !== 'product_in_cart' && offer.trigger_type !== 'bundle_requirements' && (
              <div>
                <Label hint={`сума в ${currencySymbol}`}>Стойност</Label>
                <Field value={offer.trigger_value || ''} onChange={v => onUpdate({ trigger_value: v })} placeholder="60" />
              </div>
            )}
          </div>
          {offer.trigger_type === 'product_in_cart' && (
            <div style={{ marginTop: 12 }}>
              <ProductVariantPicker
                label="Продукт в количката (тригер)"
                hint="Избери и вариант, ако тригерът трябва да важи само за конкретни литри"
                productId={offer.trigger_value || ''}
                variantId={offer.trigger_variant_id || ''}
                onProductChange={v => onUpdate({ trigger_value: v, trigger_variant_id: '' })}
                onVariantChange={v => onUpdate({ trigger_variant_id: v })}
                products={products}
                currencySymbol={currencySymbol}
              />
            </div>
          )}
          {offer.trigger_type === 'bundle_requirements' && (
            <BundleRequirementsEditor
              requirements={offer.bundle_requirements || []}
              onChange={reqs => onUpdate({ bundle_requirements: reqs })}
              products={products}
              currencySymbol={currencySymbol}
            />
          )}

          {offer.type === 'bundle' && offer.trigger_type === 'bundle_requirements' && (
            <div style={{ marginTop: 16 }}>
              <Label hint='Интерактивен = клиентът сам разпределя бройки чрез +/- степъри. Витрина = готови статични карти (твоя снимка) с 1 бутон "Добави", директно с точна фиксирана комбинация — по-добро за рекламни визии.'>
                Начин на показване на началната
              </Label>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button"
                  onClick={() => onUpdate({ display_style: 'interactive' })}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 5, padding: '7px 12px', borderRadius: 9,
                    border: offer.display_style !== 'showcase' ? '1.5px solid #ea580c' : '1.5px solid #e2e8f0',
                    background: offer.display_style !== 'showcase' ? '#ea580c12' : '#fff',
                    fontSize: 12, fontWeight: 700, color: offer.display_style !== 'showcase' ? '#ea580c' : '#475569',
                    cursor: 'pointer', fontFamily: 'inherit',
                  }}>🎚 Интерактивен избор</button>
                <button type="button"
                  onClick={() => onUpdate({
                    display_style: 'showcase',
                    showcase_cards: offer.showcase_cards?.length ? offer.showcase_cards : [{ id: genId(), image_url: '', label: 'Вариант 1', preset_picks: [] }],
                  })}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 5, padding: '7px 12px', borderRadius: 9,
                    border: offer.display_style === 'showcase' ? '1.5px solid #ea580c' : '1.5px solid #e2e8f0',
                    background: offer.display_style === 'showcase' ? '#ea580c12' : '#fff',
                    fontSize: 12, fontWeight: 700, color: offer.display_style === 'showcase' ? '#ea580c' : '#475569',
                    cursor: 'pointer', fontFamily: 'inherit',
                  }}>🖼 Готови карти (витрина)</button>
              </div>
              {offer.display_style === 'showcase' && (
                <>
                  <ShowcaseCardsEditor
                    cards={offer.showcase_cards || []}
                    onChange={cards => onUpdate({ showcase_cards: cards })}
                    products={products}
                  />
                  <div style={{ marginTop: 12, display: 'flex', gap: 12, flexWrap: 'wrap' as const }}>
                    <div style={{ maxWidth: 260, flex: 1 }}>
                      <Label hint='Текстът на бутона на всяка карта. Кратко е по-добре — на мобилен дълъг текст може да не се събере на 1 ред.'>
                        Текст на бутона
                      </Label>
                      <Field value={offer.cta_label || ''} onChange={v => onUpdate({ cta_label: v })}
                        placeholder="🛒 Вземи пакета" />
                    </div>
                    <div style={{ maxWidth: 260, flex: 1 }}>
                      <Label hint='По избор — кратък текст (напр. краен срок), показва се точно до бутона "Добави в количката" на всяка карта, за усещане за спешност.'>
                        Текст за спешност/краен срок
                      </Label>
                      <Field value={offer.urgency_text || ''} onChange={v => onUpdate({ urgency_text: v })}
                        placeholder="⏳ Валидно до 30.09.2026" />
                    </div>
                    <div style={{ maxWidth: 260, flex: 1 }}>
                      <Label hint='Показва се под бутона на всяка карта. Спестената сума и цената на литър се смятат сами от цените на продуктите.'>
                        Текст под бутона
                      </Label>
                      <Field value={offer.card_note || ''} onChange={v => onUpdate({ card_note: v })}
                        placeholder="🚚 Безплатна доставка · 💵 Плащаш при получаване" />
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
          <div style={{ marginTop: 12 }}>
            {offer.type === 'bundle' && (
              <div style={{ fontSize: 10.5, fontWeight: 800, color: '#ea580c', textTransform: 'uppercase' as const, letterSpacing: '0.07em', marginBottom: 6 }}>
                🎁 Награда (какво получава клиентът)
              </div>
            )}
            {offer.type === 'bundle' && (() => {
              const isProportional = offer.reward_mode === 'proportional'
              const isChoice = !isProportional && !!offer.reward_choice_product_ids
              const isFixed = !isProportional && !isChoice
              const chip = (active: boolean) => ({
                display: 'flex', alignItems: 'center', gap: 5, padding: '6px 10px', borderRadius: 9,
                border: active ? '1.5px solid #ea580c' : '1.5px solid #e2e8f0',
                background: active ? '#fff7ed' : '#fff',
                fontSize: 12, fontWeight: 700, color: active ? '#9a3412' : '#475569',
                cursor: 'pointer', fontFamily: 'inherit',
              })
              return (
                <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' as const }}>
                  <button type="button" onClick={() => onUpdate({ reward_mode: undefined, reward_choice_product_ids: undefined, reward_choice_size_liters: undefined })}
                    style={chip(isFixed)}>Фиксиран продукт</button>
                  <button type="button" onClick={() => onUpdate({ reward_mode: 'choice', reward_choice_product_ids: offer.reward_choice_product_ids || [], reward_choice_size_liters: offer.reward_choice_size_liters || 20, offer_product_id: '', offer_variant_id: '' })}
                    style={chip(isChoice)}>Клиентът избира сам</button>
                  <button type="button" onClick={() => onUpdate({ reward_mode: 'proportional', reward_choice_product_ids: offer.reward_choice_product_ids || [], reward_choice_size_liters: offer.reward_choice_size_liters || 20, offer_product_id: '', offer_variant_id: '' })}
                    style={chip(isProportional)}>Пропорционално съотношение</button>
                </div>
              )
            })()}
            {offer.type === 'bundle' && offer.reward_choice_product_ids ? (
              <>
                <Label hint={offer.reward_mode === 'proportional'
                  ? 'Тези продукти участват в автоматичното разпределение на подаръка — системата сама смята пропорцията според купеното, клиентът не избира нищо ръчно'
                  : 'Клиентът ще види бутони с тези продукти и сам ще посочи кой иска като подарък'}>
                  {offer.reward_mode === 'proportional' ? 'Измежду кои продукти се разпределя подаръкът' : 'Измежду кои продукти да избира'}
                </Label>
                <div style={{ display: 'flex', flexWrap: 'wrap' as const, gap: 6, marginBottom: 10 }}>
                  {products.map(p => {
                    const checked = (offer.reward_choice_product_ids || []).includes(p.id)
                    return (
                      <button key={p.id} type="button"
                        onClick={() => {
                          const cur = offer.reward_choice_product_ids || []
                          const next = checked ? cur.filter(id => id !== p.id) : [...cur, p.id]
                          onUpdate({ reward_choice_product_ids: next })
                        }}
                        style={{
                          display: 'flex', alignItems: 'center', gap: 5, padding: '6px 10px', borderRadius: 9,
                          border: checked ? '1.5px solid #ea580c' : '1.5px solid #e2e8f0',
                          background: checked ? '#fff7ed' : '#fff',
                          fontSize: 12, fontWeight: 700, color: checked ? '#9a3412' : '#475569',
                          cursor: 'pointer', fontFamily: 'inherit',
                        }}>
                        {checked ? '✓ ' : ''}{p.emoji || '🌿'} {p.name}
                      </button>
                    )
                  })}
                </div>
                <div style={{ maxWidth: 140 }}>
                  <Label hint="кой вариант (по литри) получава клиентът, независимо кой продукт избере">Литри на подаръка</Label>
                  <Field type="number" value={offer.reward_choice_size_liters || 0} onChange={v => onUpdate({ reward_choice_size_liters: Math.max(0, Number(v)) })} placeholder="20" />
                </div>
              </>
            ) : (
              <ProductVariantPicker
                productId={offer.offer_product_id || ''}
                variantId={offer.offer_variant_id || ''}
                onProductChange={v => {
                  // Авто-копира снимката на продукта в офертата
                  const selProd = products.find((p: OwnProduct) => p.id === v)
                  const autoImg = selProd?.image_url || ''
                  onUpdate({ offer_product_id: v, offer_variant_id: '', image_url: autoImg || offer.image_url })
                }}
                onVariantChange={v => onUpdate({ offer_variant_id: v })}
                products={products}
                currencySymbol={currencySymbol}
              />
            )}
          </div>
          <div style={{ display: 'flex', gap: 12, marginTop: 12, flexWrap: 'wrap' as const }}>
            <div style={{ maxWidth: 200 }}>
              <Label hint={offer.type === 'bundle' ? '100 = напълно безплатно' : '0 = без отстъпка'}>Отстъпка %</Label>
              <Field type="number" value={offer.discount_pct || 0} onChange={v => onUpdate({ discount_pct: Math.max(0, Math.min(100, Number(v))) })} placeholder="0" />
            </div>
            {offer.type === 'bundle' && (
              <div style={{ maxWidth: 160 }}>
                <Label hint={offer.reward_mode === 'proportional'
                  ? 'общо бройки подарък за ЦЕЛИЯ праг — ще се разпределят пропорционално между избраните продукти (напр. 6 бр. × 20л = 120л)'
                  : 'напр. 1 бр. подарък'}>Количество награда</Label>
                <Field type="number" value={offer.reward_qty || 1} onChange={v => onUpdate({ reward_qty: Math.max(1, Number(v)) })} placeholder="1" />
              </div>
            )}
          </div>

          {/* ✅ Пакетна цена (Bundle) — само за cross-sell с тригер "продукт в количката" */}
          {offer.type === 'cross_sell' && offer.trigger_type === 'product_in_cart' && (() => {
            const triggerProduct = products.find(p => p.id === offer.trigger_value)
            const triggerVariant = triggerProduct?.variants?.find(v => v.id === offer.trigger_variant_id)
            const offerProduct   = products.find(p => p.id === offer.offer_product_id)
            const offerVariant   = offerProduct?.variants?.find(v => v.id === offer.offer_variant_id)
            const bothPicked     = !!triggerVariant && !!offerVariant
            const originalTotal  = (triggerVariant?.price || 0) + (offerVariant?.price || 0)
            const bundlePrice    = offer.bundle_price || 0
            const savings        = bundlePrice > 0 ? Math.max(0, originalTotal - bundlePrice) : 0
            const savingsPct     = bundlePrice > 0 && originalTotal > 0 ? Math.round((savings / originalTotal) * 100) : 0
            return (
              <div style={{ marginTop: 16, padding: '14px 16px', background: '#fefce8', border: '1px solid #fde68a', borderRadius: 12 }}>
                <div style={{ fontSize: 11, fontWeight: 800, color: '#92400e', textTransform: 'uppercase' as const, letterSpacing: '0.06em', marginBottom: 8 }}>
                  🎁 Пакетна цена (по избор)
                </div>
                {!bothPicked ? (
                  <div style={{ fontSize: 12, color: '#b45309' }}>Избери и тригер-варианта, и офертния вариант отгоре, за да зададеш обща пакетна цена.</div>
                ) : (
                  <>
                    <div style={{ fontSize: 12, color: '#78350f', marginBottom: 8 }}>
                      {triggerVariant.label} ({triggerVariant.price.toFixed(2)} {currencySymbol}) + {offerVariant.label} ({offerVariant.price.toFixed(2)} {currencySymbol}) = <strong>{originalTotal.toFixed(2)} {currencySymbol}</strong> поотделно
                    </div>
                    <div style={{ maxWidth: 220 }}>
                      <Label hint="Празно/0 = без пакетна цена, взима се Отстъпка % отгоре">Обща цена на пакета</Label>
                      <Field type="number" value={offer.bundle_price || 0} onChange={v => onUpdate({ bundle_price: Math.max(0, Number(v)) })} placeholder={originalTotal.toFixed(2)} />
                    </div>
                    {bundlePrice > 0 && (
                      <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' as const }}>
                        <Chip color="#16a34a" bg="#f0fdf4">Спестява {savings.toFixed(2)} {currencySymbol}</Chip>
                        <Chip color="#dc2626" bg="#fff1f2">-{savingsPct}% реална отстъпка на пакета</Chip>
                      </div>
                    )}
                  </>
                )}
              </div>
            )
          })()}
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' as const, letterSpacing: '0.08em', marginBottom: 6 }}>
              Снимка на офертата
              {offer.offer_product_id && offer.image_url && (
                <span style={{ marginLeft: 8, fontSize: 10, fontWeight: 600, color: '#16a34a', background: '#f0fdf4', padding: '1px 7px', borderRadius: 5, border: '1px solid #bbf7d0', textTransform: 'none' }}>
                  ✓ Авто от продукт
                </span>
              )}
            </div>
            <ImageUpload value={offer.image_url || ''} onChange={v => onUpdate({ image_url: v })} folder="marketing" label="Качи или смени снимка" height={120} nameHint={offer.title || 'offer'} />
          </div>
          <div style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-end' }}>
            <button onClick={onDelete}
              style={{ padding: '8px 18px', background: '#fff1f2', color: '#dc2626', border: '1px solid #fecaca', borderRadius: 10, fontWeight: 700, fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 6 }}
              onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = '#ffe4e6' }}
              onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = '#fff1f2' }}>
              🗑 Изтрий
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

export function MarketingTab() {
  const { symbol: currencySymbol, fmt: fmtCurrency } = useCurrency()
  const [settings, setSettings]     = useState<MarketingSettings>(DEFAULT_SETTINGS)
  const [saving, setSaving]         = useState(false)
  const [loading, setLoading]       = useState(true)
  const [error, setError]           = useState<string | null>(null)
  const [hasChanges, setHasChanges] = useState(false)
  const [section, setSection]       = useState<'general' | 'offers' | 'preview'>('general')
  const [savedSnapshot, setSavedSnapshot] = useState<string>('')
  const [ownProducts, setOwnProducts] = useState<OwnProduct[]>([])
  // Пази кои OfferCard-ове са отворени — извън компонента за да не се reset-ват при onUpdate
  const [openOfferIds, setOpenOfferIds] = useState<Set<string>>(new Set())
  const toggleOfferOpen = useCallback((id: string) => {
    setOpenOfferIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }, [])

  const fetchSettings = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const [mktRes, prodRes] = await Promise.allSettled([
        fetch('/api/marketing', { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() }),
        Promise.all([
          fetch('/api/own-products').then(r => r.ok ? r.json() : { products: [] }),
          fetch('/api/own-products/variants?admin=1').then(r => r.ok ? r.json() : { variants: [] }),
        ]).then(([pData, vData]) => ({ products: pData.products || [], allVariants: vData.variants || [] })),
      ])
      if (mktRes.status === 'fulfilled') {
        const merged = { ...DEFAULT_SETTINGS, ...mktRes.value }
        if (!Array.isArray(merged.offers)) merged.offers = []
        setSettings(merged)
        setSavedSnapshot(JSON.stringify(merged))
      } else {
        setError((mktRes as any).reason?.message || 'Грешка при зареждане')
        setSavedSnapshot(JSON.stringify(DEFAULT_SETTINGS))
      }

      if (prodRes.status === 'fulfilled') {
        const { products: rawProds, allVariants } = (prodRes as any).value
        setOwnProducts((rawProds || []).map((p: any) => {
          const rawVariants: any[] = (allVariants || []).filter((v: any) => v.product_id === p.id)
          return {
            id: p.id,
            name: p.name,
            emoji: p.emoji,
            image_url: p.image_url,
            price: p.price,
            variants: rawVariants
              .sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
              .map((v: any) => ({
                id: v.id,
                label: v.label || (v.size_liters ? `${v.size_liters}л` : 'Вариант'),
                size_liters: v.size_liters,
                price: Number(v.price) || 0,
                compare_price: v.compare_price,
              })),
          }
        }))
      }
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { fetchSettings() }, [fetchSettings])
  useEffect(() => { setHasChanges(JSON.stringify(settings) !== savedSnapshot) }, [settings, savedSnapshot])

  const handleSave = async () => {
    if (error) { toast.error('Настройките не са заредени — запазването е блокирано, за да не се изтрият офертите. Натисни „Опитай отново“.'); return }
    setSaving(true)
    try {
      const res = await fetch('/api/marketing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings) })
      if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error || `HTTP ${res.status}`) }
      setSavedSnapshot(JSON.stringify(settings))
      setHasChanges(false); setError(null)
      toast.success('✅ Маркетинг настройките са запазени!')
    } catch (err: any) {
      toast.error(`❌ Грешка: ${err.message}`)
    } finally { setSaving(false) }
  }

  const updateOffer = useCallback((id: string, patch: Partial<UpsellOffer>) =>
    setSettings(s => ({ ...s, offers: s.offers.map(o => o.id === id ? { ...o, ...patch } : o) })), [])
  const setLargeCard = (patch: NonNullable<MarketingSettings['large_card']>) => setSettings(s => ({ ...s, large_card: { ...s.large_card, ...patch } }))
  const deleteOffer = useCallback((id: string) => setSettings(s => ({ ...s, offers: s.offers.filter(o => o.id !== id) })), [])
  const addOffer    = useCallback((type: UpsellOffer['type']) => setSettings(s => ({ ...s, offers: [...s.offers, EMPTY_OFFER(type, s.offers.length)] })), [])
  const moveOffer   = useCallback((index: number, dir: 1 | -1) => setSettings(s => {
    const arr = [...s.offers]; const t = index + dir
    if (t < 0 || t >= arr.length) return s
    ;[arr[index], arr[t]] = [arr[t], arr[index]]
    return { ...s, offers: arr }
  }), [])

  const g = {
    cart_upsell:   settings.offers.filter(o => o.type === 'cart_upsell'),
    cross_sell:    settings.offers.filter(o => o.type === 'cross_sell'),
    bundle:        settings.offers.filter(o => o.type === 'bundle'),
    post_purchase: settings.offers.filter(o => o.type === 'post_purchase'),
  }
  const totalActive = settings.offers.filter(o => o.active).length

  return (
    <>
      <style>{`
        .mkt { font-family: var(--font-dm-sans),sans-serif; padding: 32px 36px; max-width: 960px; }
        @media(max-width:768px) { .mkt { padding: 20px 16px; } }

        .mkt-card { background:#fff; border:1px solid #f1f5f9; border-radius:20px; padding:24px 28px; margin-bottom:16px; box-shadow:0 1px 3px rgba(0,0,0,.04),0 4px 16px rgba(0,0,0,.03); transition:box-shadow .2s; }
        .mkt-card:hover { box-shadow:0 2px 8px rgba(0,0,0,.06),0 8px 24px rgba(0,0,0,.05); }

        .mkt-title { font-size:15px; font-weight:800; color:#0f172a; margin:0 0 3px; letter-spacing:-.01em; }
        .mkt-sub   { font-size:12.5px; color:#94a3b8; margin:0 0 20px; line-height:1.5; }
        .mkt-divider { height:1px; background:#f1f5f9; margin:6px 0; }

        .mkt-tabs { display:flex; gap:4px; background:#f8fafc; border-radius:14px; padding:4px; margin-bottom:24px; width:fit-content; border:1px solid #f1f5f9; }
        .mkt-tab  { padding:9px 22px; border:none; border-radius:10px; font-family:inherit; font-size:13px; font-weight:700; cursor:pointer; transition:all .18s; background:transparent; color:#94a3b8; }
        .mkt-tab:hover:not(.on) { color:#64748b; background:rgba(255,255,255,.5); }
        .mkt-tab.on { background:#fff; color:#0f172a; box-shadow:0 1px 6px rgba(0,0,0,.1),0 0 0 1px rgba(0,0,0,.04); }

        .mkt-stat-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:12px; margin-bottom:20px; }
        @media(max-width:580px) { .mkt-stat-grid { grid-template-columns:1fr; } }

        .mkt-add-btn { padding:9px 18px; border:none; border-radius:10px; font-family:inherit; font-weight:700; font-size:12.5px; cursor:pointer; transition:all .15s; flex-shrink:0; }
        .mkt-add-btn:hover { filter:brightness(1.08); transform:translateY(-1px); box-shadow:0 4px 12px rgba(0,0,0,.15); }

        .mkt-empty { text-align:center; padding:32px 0; border:2px dashed #e2e8f0; border-radius:16px; color:#cbd5e1; }

        .save-bar { position:sticky; bottom:0; background:rgba(255,255,255,.96); backdrop-filter:blur(12px); -webkit-backdrop-filter:blur(12px); border-top:1px solid #f1f5f9; padding:16px 0; display:flex; justify-content:space-between; align-items:center; margin-top:24px; z-index:10; gap:12px; }
        .save-btn { padding:12px 32px; border:none; border-radius:12px; font-family:inherit; font-size:14px; font-weight:800; cursor:pointer; transition:all .2s; letter-spacing:-.01em; }
        .save-btn:disabled { cursor:not-allowed; }

        @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:.5} }
        @keyframes fadeIn { from{opacity:0;transform:translateY(6px)} to{opacity:1;transform:translateY(0)} }
        .mkt-fade { animation:fadeIn .25s ease; }

        @media(max-width:640px) { .mkt-card { padding:18px 16px; } .save-bar { flex-direction:column; } }
      `}</style>

      <div className="mkt">

        {/* ── Header ── */}
        <div style={{ marginBottom: 28 }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 22 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <div style={{ width: 46, height: 46, borderRadius: 14, background: 'linear-gradient(135deg,#16a34a,#15803d)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, boxShadow: '0 4px 16px rgba(22,163,74,.35)', flexShrink: 0 }}>📣</div>
              <div>
                <h2 style={{ margin: 0, fontSize: 22, fontWeight: 900, color: '#0f172a', letterSpacing: '-.025em' }}>Маркетинг & Upsell</h2>
                <p style={{ margin: '3px 0 0', fontSize: 13, color: '#94a3b8', fontWeight: 400 }}>Оферти, cross-sell и post-purchase настройки</p>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {totalActive > 0 && (
                <div style={{ background: 'linear-gradient(135deg,#f0fdf4,#dcfce7)', border: '1px solid #bbf7d0', borderRadius: 12, padding: '7px 16px', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ width: 7, height: 7, borderRadius: '50%', background: '#16a34a', animation: 'pulse 2s infinite' }} />
                  <span style={{ fontSize: 13, fontWeight: 700, color: '#15803d' }}>{totalActive} активни</span>
                </div>
              )}
              {error && (
                <div style={{ background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 10, padding: '6px 14px', fontSize: 12, color: '#c2410c', fontWeight: 600 }}>⚠️ Defaults режим</div>
              )}
            </div>
          </div>

          {/* Tab bar */}
          <div className="mkt-tabs">
            <button className={`mkt-tab${section === 'general' ? ' on' : ''}`} onClick={() => setSection('general')}>⚙️ Общи</button>
            <button className={`mkt-tab${section === 'offers' ? ' on' : ''}`} onClick={() => setSection('offers')}>
              🎯 Оферти
              {settings.offers.length > 0 && (
                <span style={{ background: '#16a34a', color: '#fff', borderRadius: 99, fontSize: 10, padding: '1px 7px', marginLeft: 7, fontWeight: 900 }}>
                  {totalActive}/{settings.offers.length}
                </span>
              )}
            </button>
            <button className={`mkt-tab${section === 'preview' ? ' on' : ''}`} onClick={() => setSection('preview')}>👁 Преглед</button>
          </div>
        </div>

        {/* Loading */}
        {loading && <Skeleton />}

        {/* Error state */}
        {!loading && error && <ErrorState message={error} onRetry={fetchSettings} />}

        {/* Content */}
        {!loading && (
          <div className="mkt-fade">

            {/* ── Общи ── */}
            {section === 'general' && (
              <>
                <div className="mkt-stat-grid">
                  <StatCard icon="⬆️" label="Cart Upsell"  active={g.cart_upsell.filter(o=>o.active).length}  total={g.cart_upsell.length}  color="#7c3aed" bg="#f5f3ff" onClick={() => setSection('offers')} />
                  <StatCard icon="🔀" label="Cross-sell"    active={g.cross_sell.filter(o=>o.active).length}    total={g.cross_sell.length}    color="#0369a1" bg="#eff6ff" onClick={() => setSection('offers')} />
                  <StatCard icon="📦" label="Bundle"        active={g.bundle.filter(o=>o.active).length}        total={g.bundle.length}        color="#ea580c" bg="#fff7ed" onClick={() => setSection('offers')} />
                  <StatCard icon="🎁" label="Post-purchase" active={g.post_purchase.filter(o=>o.active).length} total={g.post_purchase.length} color="#dc2626" bg="#fff1f2" onClick={() => setSection('offers')} />
                </div>

                <div className="mkt-card">
                  <p className="mkt-title">🔘 Включване / изключване</p>
                  <p className="mkt-sub">Глобално управление — спира показването без да изтрива офертите</p>
                  <Toggle checked={settings.upsell_enabled}        onChange={v => setSettings(s => ({ ...s, upsell_enabled: v }))}        label="Cart Upsell"   sublabel="Предложения вътре в количката" />
                  <div className="mkt-divider" />
                  <Toggle checked={settings.cross_sell_enabled}    onChange={v => setSettings(s => ({ ...s, cross_sell_enabled: v }))}    label="Cross-sell"    sublabel="Допълващи продукти в количката" />
                  <div className="mkt-divider" />
                  <Toggle checked={settings.post_purchase_enabled} onChange={v => setSettings(s => ({ ...s, post_purchase_enabled: v }))} label="Post-purchase" sublabel="Оферта след потвърждение на поръчка" />
                </div>

                <div className="mkt-card">
                  <p className="mkt-title">📊 Progress Bar в количката</p>
                  <p className="mkt-sub">Показва колко остава до достигане на целта (напр. безплатна доставка)</p>
                  <Toggle checked={settings.progress_bar_enabled} onChange={v => setSettings(s => ({ ...s, progress_bar_enabled: v }))} label="Включи progress bar" />
                  {settings.progress_bar_enabled && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 18 }}>
                      <div><Label hint={`Сума в ${currencySymbol}`}>{`Цел (${currencySymbol})`}</Label><Field type="number" value={settings.progress_goal_amount} onChange={v => setSettings(s => ({ ...s, progress_goal_amount: Number(v) }))} placeholder="60" /></div>
                      <div><Label hint='Напр. "Безплатна доставка"'>Текст на целта</Label><Field value={settings.progress_goal_label} onChange={v => setSettings(s => ({ ...s, progress_goal_label: v }))} placeholder="Безплатна доставка" /></div>
                    </div>
                  )}
                </div>

                <div className="mkt-card">
                  <p className="mkt-title">🎁 Post-purchase забавяне</p>
                  <p className="mkt-sub">Колко секунди след потвърждение да се появи офертата</p>
                  <div style={{ maxWidth: 200 }}>
                    <Label hint="0 = веднага">Забавяне (секунди)</Label>
                    <Field type="number" value={settings.post_purchase_delay} onChange={v => setSettings(s => ({ ...s, post_purchase_delay: Math.max(0, Number(v)) }))} placeholder="2" />
                  </div>
                </div>
              </>
            )}

            {/* ── Оферти ── */}
            {section === 'offers' && (
              <>
                <div className="mkt-card">
                  <p className="mkt-title">Карта за големи пакети</p>
                  <p className="mkt-sub">Общата карта за туби по 20 л. Празно поле = текстът по подразбиране. Натисни „Запази“ след промяна.</p>
                  <Toggle checked={settings.large_card?.enabled !== false} onChange={v => setLargeCard({ enabled: v })} label="Покажи картата" sublabel="Изключена: скрива се от сайта, а офертите продължават да важат в количката" />
                  {(() => {
                    const inCard = settings.offers.filter(o => o.active && o.in_large_card !== false && o.show_on_homepage !== false && o.type === 'bundle' && Number(o.bundle_requirements?.[0]?.size_liters) === 20 && (o.bundle_requirements?.[0]?.qty || 0) >= 5)
                    return (
                      <div style={{ margin: '12px 0', padding: '10px 14px', borderRadius: 12, fontSize: 12.5, background: inCard.length ? '#f0fdf4' : '#fffbeb', color: inCard.length ? '#166534' : '#92400e' }}>
                        {inCard.length
                          ? <>Пакетите идват от тези оферти:{inCard.map(o => <div key={o.id}>• {o.title}</div>)}</>
                          : 'Картата НЕ се показва: няма включена bundle оферта за поне 5 туби по 20 л с тик „Участва в картата“.'}
                      </div>
                    )
                  })()}
                  <p className="mkt-sub">Сивият текст в празните полета е този по подразбиране. Пиши върху него, за да го смениш.</p>
                  <Toggle checked={settings.large_card?.show_price !== false} onChange={v => setLargeCard({ show_price: v })} label="Показвай цената" sublabel="Изчислява се от цените на 20 л туби в „Продукти“" />
                  <ImageUpload value={settings.large_card?.image_url || ''} onChange={v => setLargeCard({ image_url: v })} folder="marketing" label="Снимка на тубите (PNG без фон)" height={140} nameHint="atlas-terra-amino-nitro-tubi-20-litra" />
                  <div style={{ marginTop: 12 }}><Label hint="Текстът след знака | отива на втори ред, откроен">Заглавие</Label><Field value={settings.large_card?.title || ''} onChange={v => setLargeCard({ title: v })} placeholder="Atlas Terra в туби по 20 л | до 40% подарък" /></div>
                  <div style={{ marginTop: 12 }}><Label>Подзаглавие</Label><Field value={settings.large_card?.subtitle || ''} onChange={v => setLargeCard({ subtitle: v })} placeholder="Течен биостимулант за фермери и големи площи. Комбинирай тубите Terra, AMINO и NITRO според културите си." /></div>
                  <div style={{ marginTop: 12 }}><Label hint="Празно = „Искам +120 л подарък“. Свой текст получава накрая „за 420 л“">Текст на бутона</Label><Field value={settings.large_card?.cta_label || ''} onChange={v => setLargeCard({ cta_label: v })} placeholder="Искам +120 л подарък" /></div>
                  <div style={{ marginTop: 12 }}><Label>Текст над полетата</Label><Field value={settings.large_card?.form_title || ''} onChange={v => setLargeCard({ form_title: v })} placeholder="Остави телефон и ще ти се обадя" /></div>
                  <div style={{ marginTop: 12 }}><Label>Доставка и плащане (под 300 л)</Label><Field value={settings.large_card?.perks || ''} onChange={v => setLargeCard({ perks: v })} placeholder="Безплатна доставка · Плащане при доставка или разсрочено · …" /></div>
                  <div style={{ marginTop: 12 }}><Label>Доставка и плащане (300 л и нагоре)</Label><Field value={settings.large_card?.perks_big || ''} onChange={v => setLargeCard({ perks_big: v })} placeholder="Безплатна лична доставка от нас, не с Еконт · Плащане при доставка или разсрочено · …" /></div>
                  <div style={{ marginTop: 12 }}><Label>Избран по подразбиране (платени литри)</Label><Field type="number" value={settings.large_card?.default_paid || ''} onChange={v => setLargeCard({ default_paid: Number(v) || undefined })} placeholder="300" /></div>
                </div>
                {(['cart_upsell', 'cross_sell', 'bundle', 'post_purchase'] as UpsellOffer['type'][]).map(type => {
                  const meta = TYPE_META[type]
                  const typeOffers = settings.offers.filter(o => o.type === type)
                  return (
                    <div className="mkt-card" key={type}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 16, gap: 12 }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 4 }}>
                            <div style={{ width: 30, height: 30, borderRadius: 9, background: meta.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, border: `1px solid ${meta.color}20` }}>{meta.icon}</div>
                            <p className="mkt-title" style={{ color: meta.color, marginBottom: 0 }}>{meta.label}</p>
                          </div>
                          <p className="mkt-sub" style={{ marginBottom: 0, paddingLeft: 39 }}>{meta.desc}</p>
                        </div>
                        <button className="mkt-add-btn" onClick={() => addOffer(type)} style={{ background: meta.color, color: '#fff' }}>+ Добави</button>
                      </div>

                      {typeOffers.length === 0 ? (
                        <div className="mkt-empty">
                          <div style={{ fontSize: 28, marginBottom: 8 }}>{meta.icon}</div>
                          <div style={{ fontSize: 13 }}>Няма оферти. Натисни &ldquo;+ Добави&rdquo;.</div>
                        </div>
                      ) : (
                        typeOffers.map(offer => {
                          const gi = settings.offers.findIndex(o => o.id === offer.id)
                          return (
                            <OfferCard key={offer.id} offer={offer} index={gi} total={settings.offers.length}
                              products={ownProducts}
                              currencySymbol={currencySymbol}
                              open={openOfferIds.has(offer.id)}
                              onToggleOpen={() => toggleOfferOpen(offer.id)}
                              onUpdate={patch => updateOffer(offer.id, patch)} onDelete={() => deleteOffer(offer.id)} onMove={dir => moveOffer(gi, dir)} />
                          )
                        })
                      )}
                    </div>
                  )
                })}
              </>
            )}

            {/* ── Преглед ── */}
            {section === 'preview' && (
              <div className="mkt-card">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4, flexWrap: 'wrap', gap: 8 }}>
                  <p className="mkt-title">👁 Визуален преглед</p>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', background: '#f8fafc', padding: '4px 12px', borderRadius: 99, border: '1px solid #f1f5f9' }}>
                    Така изглеждат офертите на клиентите
                  </span>
                </div>
                <p className="mkt-sub">Симулация на количката и предложенията</p>

                {/* Progress Bar Preview */}
                {settings.progress_bar_enabled && (
                  <div style={{ marginBottom: 20 }}>
                    <div style={{ fontSize: 10.5, fontWeight: 800, color: '#16a34a', textTransform: 'uppercase' as const, letterSpacing: '0.07em', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 6, padding: '2px 8px' }}>📊 Progress Bar — пример при 38 {currencySymbol}</span>
                    </div>
                    <ProgressPreview goal={settings.progress_goal_amount} current={38} label={settings.progress_goal_label} currencySymbol={currencySymbol} />
                  </div>
                )}

                {settings.offers.filter(o => o.active).length === 0 && !settings.progress_bar_enabled ? (
                  <div style={{ textAlign: 'center', padding: '50px 0', color: '#cbd5e1', border: '2px dashed #f1f5f9', borderRadius: 16 }}>
                    <div style={{ fontSize: 44, marginBottom: 12 }}>🎯</div>
                    <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>Няма активни оферти</div>
                    <div style={{ fontSize: 12, color: '#94a3b8' }}>Добави в таб „Оферти" и включи ги</div>
                  </div>
                ) : (
                  <>
                    {/* Group by type */}
                    {(['cart_upsell', 'cross_sell', 'bundle', 'post_purchase'] as UpsellOffer['type'][]).map(type => {
                      const typeOffers = settings.offers.filter(o => o.active && o.type === type)
                      if (typeOffers.length === 0) return null
                      const meta = TYPE_META[type]
                      return (
                        <div key={type} style={{ marginBottom: 20 }}>
                          {/* Section header */}
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, padding: '6px 12px', background: meta.bg, borderRadius: 10, border: `1px solid ${meta.color}20` }}>
                            <span style={{ fontSize: 14 }}>{meta.icon}</span>
                            <span style={{ fontSize: 11, fontWeight: 800, color: meta.color, textTransform: 'uppercase' as const, letterSpacing: '0.07em' }}>{meta.label}</span>
                            <span style={{ fontSize: 11, color: meta.color, opacity: 0.6, fontWeight: 500 }}>{meta.desc}</span>
                            <span style={{ marginLeft: 'auto', fontSize: 11, fontWeight: 700, color: meta.color, background: `${meta.color}15`, padding: '2px 8px', borderRadius: 99 }}>{typeOffers.length}</span>
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column' as const, gap: 8 }}>
                            {typeOffers.map(offer => {
                              const selProduct = ownProducts.find(p => p.id === offer.offer_product_id)
                              const selVariant = selProduct?.variants?.find(v => v.id === offer.offer_variant_id)
                              return (
                                <div key={offer.id} style={{
                                  display: 'flex', gap: 12, alignItems: 'center',
                                  background: '#fff', border: `1.5px solid ${meta.color}20`,
                                  borderRadius: 14, padding: '14px 16px',
                                  boxShadow: `0 2px 10px ${meta.color}08`,
                                  transition: 'transform .15s',
                                }}>
                                  {/* Image / Emoji */}
                                  <div style={{ width: 46, height: 46, borderRadius: 12, background: meta.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, flexShrink: 0, boxShadow: `0 2px 8px ${meta.color}15`, overflow: 'hidden', border: `1px solid ${meta.color}15` }}>
                                    {offer.image_url
                                      ? <img src={offer.image_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                      : offer.emoji}
                                  </div>
                                  {/* Content */}
                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' as const, marginBottom: 3 }}>
                                      <span style={{ fontSize: 13.5, fontWeight: 800, color: '#0f172a' }}>{offer.title || '(без заглавие)'}</span>
                                      {offer.badge_text && (
                                        <span style={{ fontSize: 10, fontWeight: 800, color: '#fff', background: offer.badge_color || '#16a34a', padding: '2px 8px', borderRadius: 99 }}>{offer.badge_text}</span>
                                      )}
                                    </div>
                                    {offer.description && <div style={{ fontSize: 12, color: '#64748b', lineHeight: 1.4, marginBottom: 5 }}>{offer.description}</div>}
                                    {/* Product + Variant pill */}
                                    {selProduct && (
                                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' as const }}>
                                        <span style={{ fontSize: 11, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '2px 8px', color: '#475569', fontWeight: 600 }}>
                                          {selProduct.emoji} {selProduct.name}
                                        </span>
                                        {selVariant && (
                                          <span style={{ fontSize: 11, background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, padding: '2px 8px', color: '#15803d', fontWeight: 700 }}>
                                            📦 {selVariant.label} — {selVariant.price.toFixed(2)} {currencySymbol}
                                          </span>
                                        )}
                                        {offer.bundle_price ? (
                                          <span style={{ fontSize: 11, background: '#fefce8', border: '1px solid #fde68a', borderRadius: 8, padding: '2px 8px', color: '#b45309', fontWeight: 700 }}>
                                            🎁 Пакет {offer.bundle_price.toFixed(2)} {currencySymbol}
                                          </span>
                                        ) : offer.discount_pct ? (
                                          <span style={{ fontSize: 11, background: '#fff1f2', border: '1px solid #fecaca', borderRadius: 8, padding: '2px 8px', color: '#dc2626', fontWeight: 700 }}>
                                            -{offer.discount_pct}%
                                          </span>
                                        ) : null}
                                      </div>
                                    )}
                                  </div>
                                  {/* Type badge */}
                                  <div style={{ flexShrink: 0 }}>
                                    <span style={{ fontSize: 10, fontWeight: 800, color: meta.color, background: meta.bg, padding: '4px 10px', borderRadius: 99, border: `1px solid ${meta.color}25`, whiteSpace: 'nowrap' as const }}>
                                      {meta.icon} {meta.label}
                                    </span>
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}

                    {/* Summary footer */}
                    <div style={{ marginTop: 8, padding: '12px 16px', background: 'linear-gradient(135deg,#f0fdf4,#dcfce7)', border: '1px solid #bbf7d0', borderRadius: 12, display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span style={{ fontSize: 18 }}>✅</span>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: '#15803d' }}>{settings.offers.filter(o => o.active).length} активни оферти</div>
                        <div style={{ fontSize: 11, color: '#16a34a', marginTop: 1 }}>
                          {[
                            settings.upsell_enabled && 'Cart Upsell ✓',
                            settings.cross_sell_enabled && 'Cross-sell ✓',
                            settings.post_purchase_enabled && 'Post-purchase ✓',
                          ].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* ── Save bar ── */}
            <div className="save-bar">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, color: hasChanges ? '#f59e0b' : '#94a3b8' }}>
                <div style={{ width: 8, height: 8, borderRadius: '50%', background: hasChanges ? '#f59e0b' : '#94a3b8', flexShrink: 0, transition: 'background .3s' }} />
                {hasChanges ? 'Има незапазени промени' : 'Всичко е запазено'}
              </div>
              <button onClick={handleSave} disabled={saving || !hasChanges || !!error} className="save-btn"
                style={{
                  background: saving ? '#94a3b8' : hasChanges ? 'linear-gradient(135deg,#16a34a,#15803d)' : '#f1f5f9',
                  color: hasChanges && !saving ? '#fff' : '#94a3b8',
                  boxShadow: hasChanges && !saving ? '0 4px 16px rgba(22,163,74,.35)' : 'none',
                }}>
                {saving ? '⏳ Запазване...' : '💾 Запази настройките'}
              </button>
            </div>

          </div>
        )}

      </div>
    </>
  )
}
