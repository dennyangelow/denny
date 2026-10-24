'use client'

// components/layout/SiteHeader.tsx — v2
// ✅ v2: вътрешните линкове са next/link (клиентска навигация, без пълно презареждане);
//    prefetch={false} за да не се дърпат 7 страници при всяко зареждане.
// ✅ Началният брой в количката се чете от localStorage при mount — така бутонът показва
//    "(3)" веднага, а не чак след като се зареди отложеният CartSystem (до 3s).
//    Ключът 'denny_cart_v2' и форматът { items:[{qty}], savedAt } са от CartSystem.tsx.
// ✅ Контрактът с количката е непроменен: cart:count (слуша), cart:open (праща).
// ✅ Мобилното меню се затваря с Escape.

import { useState, useEffect } from 'react'
import Link from 'next/link'

interface Props {
  /** false на страници без количка. Премахва listener-а и бутона. Default: true. */
  showCart?:          boolean
  /** Запазени за обратна съвместимост — не влияят на markup-а. */
  shippingPrice?:     number
  freeShippingAbove?: number
  /** Текст/линк вдясно, когато showCart=false. */
  cartFallbackLabel?: string
  cartFallbackHref?:  string
  variant?:           'light' | 'dark'
}

const CART_KEY = 'denny_cart_v2'
const CART_TTL = 7 * 24 * 60 * 60 * 1000

function readStoredCount(): number {
  try {
    const raw = localStorage.getItem(CART_KEY)
    if (!raw) return 0
    const parsed = JSON.parse(raw)
    if (Date.now() - (parsed.savedAt || 0) > CART_TTL) return 0
    if (!Array.isArray(parsed.items)) return 0
    return parsed.items.reduce((s: number, i: { qty?: number }) => s + (Number(i?.qty) || 0), 0)
  } catch { return 0 }
}

const MOBILE_LINKS: [string, string][] = [
  ['/#produkti',     'Продукти'],
  ['/produkti',      '📦 Всички продукти'],
  ['/#atlas',        'Atlas Terra'],
  ['/#testimonials', 'Отзиви'],
  ['/#faq',          'Въпроси'],
  ['/blog',          '📝 Блог'],
]

export default function SiteHeader({
  showCart          = true,
  cartFallbackLabel = '← Всички продукти',
  cartFallbackHref  = '/produkti',
  variant           = 'light',
}: Props) {
  const [scrolled,       setScrolled]       = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [cartCount,      setCartCount]      = useState(0)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 30)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    if (!showCart) return
    setCartCount(readStoredCount())
    const handler = (e: Event) => setCartCount((e as CustomEvent<number>).detail)
    window.addEventListener('cart:count', handler)
    return () => window.removeEventListener('cart:count', handler)
  }, [showCart])

  useEffect(() => {
    if (!mobileMenuOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMobileMenuOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mobileMenuOpen])

  const openCart = () => window.dispatchEvent(new CustomEvent('cart:open'))

  return (
    <>
      <header className={`site-header${scrolled ? ' scrolled' : ''}${variant === 'dark' ? ' site-header--dark' : ''}`}>
        <Link href="/" prefetch={false} className="header-logo">
          <span style={{ fontSize: 24 }}>🍅</span>
          <div>
            <div className="logo-name">Denny Angelow</div>
            <div className="logo-sub">Агро Консултант</div>
          </div>
        </Link>

        <nav className="header-nav" aria-label="Главно меню">
          <Link href="/#produkti"     prefetch={false} className="nav-link">Продукти</Link>
          <Link href="/produkti"      prefetch={false} className="nav-link nav-link--all-products">Всички →</Link>
          <Link href="/#atlas"        prefetch={false} className="nav-link">Atlas Terra</Link>
          <Link href="/#ginegar"      prefetch={false} className="nav-link">Ginegar</Link>
          <Link href="/#testimonials" prefetch={false} className="nav-link">Отзиви</Link>
          <Link href="/#faq"          prefetch={false} className="nav-link">Въпроси</Link>
          <Link href="/blog"          prefetch={false} className="nav-link">Блог</Link>
        </nav>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {showCart ? (
            <button
              type="button"
              onClick={openCart}
              className={`cart-btn${cartCount > 0 ? ' cart-btn--active' : ''}`}
            >
              🛒 {cartCount > 0 ? `(${cartCount}) ` : ''}Количка
            </button>
          ) : (
            <Link href={cartFallbackHref} prefetch={false} className="cart-btn" style={{ textDecoration: 'none' }}>
              {cartFallbackLabel}
            </Link>
          )}
          <button
            type="button"
            className="mob-btn"
            onClick={() => setMobileMenuOpen(v => !v)}
            aria-label="Меню"
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? '✕' : '☰'}
          </button>
        </div>
      </header>

      {mobileMenuOpen && (
        <div className="mob-nav">
          {MOBILE_LINKS.map(([h, l]) => (
            <Link key={h} href={h} prefetch={false} className="mob-nav-link" onClick={() => setMobileMenuOpen(false)}>
              {l}
            </Link>
          ))}
          {!showCart && (
            <Link
              href={cartFallbackHref}
              prefetch={false}
              className="mob-nav-link"
              style={{ color: '#16a34a', fontWeight: 800 }}
              onClick={() => setMobileMenuOpen(false)}
            >
              {cartFallbackLabel}
            </Link>
          )}
        </div>
      )}
    </>
  )
}
