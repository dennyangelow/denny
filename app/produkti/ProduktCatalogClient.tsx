'use client'
// app/produkti/ProduktCatalogClient.tsx — v5
// ✅ v5 (спрямо v4):
//   - "Популярни" се подрежда тук от clickCounts (сървърът вече не праща втори пълен масив
//     sortedByClicks — payload-ът падна ~двойно).
//   - Скролът вече е IntersectionObserver (rootMargin 500px), не scroll listener с
//     getBoundingClientRect() на всяко събитие (форсиран reflow). Фалшивият "loading" с
//     скелет-карти махнат — данните са вече в паметта, скелетите просто премигваха 2 кадъра.
//   - Автокомплийтът е истински combobox: ↑/↓ избират, Enter отваря, Esc затваря
//     (aria-activedescendant). Преди имаше role="combobox" без клавиатурна навигация.
//   - <a> → next/link с prefetch={false} (81 линка в A-Я списъка нямаше да се prefetch-нат),
//     избор от автокомплийта — router.push вместо window.location.href (пълно презареждане).
//   - overflowX:'clip' вместо 'hidden' — hidden прави обвивката scroll-контейнер и чупи
//     position:sticky на хедъра.
//   - рейтингът е с 1 знак (4.7/5, не 4.666666), "1 отзив" в ед. число, вярна кавичка „…“.
// ✅ НОВИ ФУНКЦИИ спрямо v3:
//   1. Autocomplete търсачка — instant dropdown с до 5 резултата при писане
//   2. Сортиране: "Популярни" (по кликове) / "По ред" (sort_order) / "А-Я" (азбучен)
//   3. sortedByClicks и clickCounts пропси от сървъра
//   4. "🔥 N клика" badge на картите (само ако > 0)
//   5. Запазено всичко от v3 — нищо не е премахнато

import { useState, useMemo, useEffect, useRef, useCallback } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { AffiliateProduct } from '@/lib/affiliate'
import { getRating } from '@/lib/affiliate'
// ✅ НОВО: обединеният header + admin-управляемата конфигурация за
//    количката на страници без количка (виж lib/header-cart.ts)
import SiteHeader from '@/components/layout/SiteHeader'
import type { HeaderCartConfig } from '@/lib/header-cart'
// ✅ НОВО: заменя минималния хардкоднат footer (само copyright) по-долу
import SiteFooter from '@/components/layout/SiteFooter'
// ⚠️ ФИКС (LCP 3.9s / PageSpeed Insights, produkti mobile): картите тук
// ползваха суров <img>, не SafeImg → нула next/image оптимизация (без
// WebP/AVIF, без srcset) на РЕАЛНИЯ каталог с продукти. Homepage вече
// мина на SafeImg по-рано — produkti изостана. Виж коментарите долу при
// рендъра на картата за пълния разбор.
import { SafeImg } from '@/components/client/SafeImg'

const BATCH = 6

type SortMode = 'popular' | 'order' | 'alpha'

interface Props {
  products:        AffiliateProduct[]   // оригинален ред (sort_order)
  clickCounts?:    Record<string, number> // брой кликове по slug — за подредба "Популярни"
  categories:      string[]
  initialVisible?: number
  initialSort?:    SortMode
  // ✅ НОВО: конфигурация за количката в менюто, подадена от page.tsx
  //    (getSettings() + getHeaderCartConfig('produkti'))
  headerCart?:     HeaderCartConfig
  // ✅ НОВО: подава се на SiteFooter за settings-driven контакти
  settings?:       Record<string, string>
}

// ✅ Групиране на тесните SEO категории в 6 разбираеми "чадър" филтъра.
// category_label си остава детайлен (за SEO/картата), но филтърът горе
// показва само тези групи — иначе 28 чипа с count=1 задръстват страницата.
// ✅ Всяка category_label може да принадлежи на НЯКОЛКО групи (масив), не само
// на една — важно за 3-в-1/комбинирани продукти (напр. Прев-Голд е едновременно
// фунгицид, инсектицид И акарицид — трябва да излиза и в трите филтъра).
const CATEGORY_GROUPS: Record<string, string[]> = {
  'Системен фунгицид':                 ['Фунгициди'],
  'Меден фунгицид':                    ['Фунгициди'],
  'Системен фунгицид за почва':        ['Фунгициди'],
  'Комбиниран фунгицид':               ['Фунгициди'],
  'Широкоспектърен фунгицид':          ['Фунгициди'],
  'Комбиниран фунгицид за овощни':     ['Фунгициди'],
  'Комбиниран фунгицид за лозя':       ['Фунгициди'],
  'Системен DMI фунгицид':             ['Фунгициди'],
  'Комбиниран SDHI + QoI фунгицид':    ['Фунгициди'],
  'Комбиниран системен фунгицид':      ['Фунгициди'],
  'Комбиниран ботрицид':               ['Фунгициди'],
  'Комбиниран мулти-сайт фунгицид':    ['Фунгициди'],
  'Контактен био фунгицид':            ['Фунгициди'],

  'Биологичен инсектицид':             ['Инсектициди и Акарициди'],
  'Системен инсектицид':               ['Инсектициди и Акарициди'],
  'Акарицид и инсектицид':             ['Инсектициди и Акарициди'],

  'Тотален хербицид':                  ['Хербициди'],
  'Селективен хербицид':               ['Хербициди'],

  'NPK тор с микроелементи':           ['Торове'],
  'Органичен биотор':                  ['Торове'],
  'Органичен течен тор':               ['Торове'],
  'Фосфитен тор':                      ['Торове'],
  'Гранулиран NPK тор':                ['Торове'],
  'PK тор за качество на плода':       ['Торове'],

  'Биостимулатор за имунитет':         ['Биостимулатори'],
  'Калциев биостимулатор':             ['Биостимулатори'],
  'Биостимулатор от водорасли':        ['Биостимулатори'],

  // ✅ Прев-Голд и подобни истински 3-в-1 продукти — участват във всички
  // релевантни филтри, не само в отделен "Комбинирани" бъкет.
  'Био защита на растенията':          ['Фунгициди', 'Инсектициди и Акарициди', 'Комбинирани 3-в-1'],
}

const GROUP_ICONS: Record<string, string> = {
  'Фунгициди':                 '🍄',
  'Инсектициди и Акарициди':   '🐛',
  'Хербициди':                 '🌾',
  'Торове':                    '⭐',
  'Биостимулатори':            '🌿',
  'Комбинирани 3-в-1':         '🛡️',
  'Други':                     '📦',
}

function getCategoryGroups(product: { category_label?: string | null; filter_groups?: string[] | null }): string[] {
  // ✅ Приоритет 1: ръчно избраните групи от админ панела (filter_groups в базата)
  if (Array.isArray(product.filter_groups) && product.filter_groups.length > 0) {
    return product.filter_groups
  }
  // Fallback: старото автоматично картиране по category_label — за продукти,
  // на които администраторът още не е задал filter_groups ръчно.
  const label = product.category_label
  if (!label) return ['Други']
  return CATEGORY_GROUPS[label] || ['Други']
}

// CAT_ICONS — детайлни икони, показвани на самата карта (не във филтъра)
const CAT_ICONS: Record<string, string> = {
  'Биостимулатор':               '🌿',
  'Биостимулатор за имунитет':   '🌿',
  'Калциев биостимулатор':       '💧',
  'Системен фунгицид':           '🍄',
  'Биологичен инсектицид':       '🐛',
  'Био защита на растенията':    '🛡️',
  'NPK тор с микроелементи':     '⭐',
  'Инсектицид':                  '🐛',
  'Фунгицид':                    '🍄',
  'Тор':                         '🌱',
  'Листно торене':               '🌱',
  'Меден фунгицид':              '🟤',
  'Системен фунгицид за почва':  '💧',
  'Комбиниран фунгицид':         '🔵',
  'Органичен биотор':            '🪱',
  'Органичен течен тор':         '🌱',
  'Биостимулатор от водорасли':  '🌊',
  'Фосфитен тор':                '🔮',
  'Широкоспектърен фунгицид':    '🌿',
  'Комбиниран фунгицид за овощни': '🍑',
  'Комбиниран фунгицид за лозя': '🍇',
  'Системен инсектицид':         '🪲',
  'Акарицид и инсектицид':       '🕷️',
  'Селективен хербицид':         '🌾',
}

function Stars({ rating }: { rating: number }) {
  return (
    <span style={{ display:'inline-flex', gap:1 }} aria-label={`Рейтинг ${rating} от 5`} role="img">
      {[1,2,3,4,5].map(i => (
        <span key={i} aria-hidden="true"
          style={{ fontSize:13, color: i <= Math.round(rating) ? '#f59e0b' : '#e2e8f0', lineHeight:1 }}>★</span>
      ))}
    </span>
  )
}

// ── Autocomplete dropdown ────────────────────────────────────────────────────
function SearchDropdown({
  results,
  activeIndex,
  onSelect,
  onHover,
}: {
  results: AffiliateProduct[]
  activeIndex: number
  onSelect: (p: AffiliateProduct) => void
  onHover: (i: number) => void
}) {
  if (results.length === 0) return null
  return (
    <div
      id="pk-search-listbox"
      role="listbox"
      aria-label="Резултати от търсенето"
      style={{
        position: 'absolute',
        top: 'calc(100% + 6px)',
        left: 0, right: 0,
        background: '#fff',
        border: '1.5px solid #e2e8f0',
        borderRadius: 14,
        boxShadow: '0 8px 32px rgba(0,0,0,.12)',
        zIndex: 100,
        overflow: 'hidden',
      }}
    >
      {results.map((p, i) => (
        <button
          key={p.id}
          id={`pk-opt-${i}`}
          type="button"
          role="option"
          aria-selected={i === activeIndex}
          tabIndex={-1}
          onClick={() => onSelect(p)}
          onMouseEnter={() => onHover(i)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 11,
            width: '100%',
            padding: '10px 14px',
            background: i === activeIndex ? '#f0fdf4' : 'none',
            border: 'none',
            borderBottom: '1px solid #f1f5f9',
            cursor: 'pointer',
            textAlign: 'left',
            fontFamily: "var(--font-dm-sans), sans-serif",
            transition: 'background .12s',
          }}
        >
          {p.image_url ? (
            <img src={p.image_url} alt="" width={36} height={36} loading="lazy"
              style={{ width:36, height:36, objectFit:'contain', borderRadius:8, flexShrink:0, mixBlendMode:'multiply' }} />
          ) : (
            <span style={{ fontSize:22, flexShrink:0, width:36, textAlign:'center' }} aria-hidden="true">{p.emoji || '🌿'}</span>
          )}
          <div style={{ flex:1, minWidth:0 }}>
            <div style={{ fontSize:13.5, fontWeight:700, color:'#0f172a', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
              {p.name}
            </div>
            <div style={{ fontSize:11, color: p.color || '#16a34a', fontWeight:700, textTransform:'uppercase', letterSpacing:'.04em', marginTop:1 }}>
              {p.category_label || p.subtitle}
            </div>
          </div>
          <span style={{ fontSize:11, color:'#9ca3af', flexShrink:0 }} aria-hidden="true">→</span>
        </button>
      ))}
      <div style={{ padding:'8px 14px', fontSize:11, color:'#9ca3af', textAlign:'center' }}>
        ↑↓ за избор · Enter за отваряне · Esc за затваряне
      </div>
    </div>
  )
}

export function ProduktCatalogClient({
  products,
  clickCounts = {},
  categories,
  initialVisible = BATCH,
  initialSort = 'popular',
  headerCart,
  settings,
}: Props) {
  const [activeFilter, setActiveFilter] = useState<string>('all')
  const [search,       setSearch]       = useState('')
  const [searchFocus,  setSearchFocus]  = useState(false)
  const [sortMode,     setSortMode]     = useState<SortMode>(initialSort)
  const [visible,      setVisible]      = useState(initialVisible)
  const [activeIdx,    setActiveIdx]    = useState(-1)
  const router = useRouter()

  const searchRef    = useRef<HTMLInputElement>(null)
  const dropdownRef  = useRef<HTMLDivElement>(null)

  // ── Затваряне на dropdown при клик извън него ────────────────────────────
  useEffect(() => {
    const fn = (e: MouseEvent) => {
      if (
        searchRef.current && !searchRef.current.contains(e.target as Node) &&
        dropdownRef.current && !dropdownRef.current.contains(e.target as Node)
      ) {
        setSearchFocus(false)
      }
    }
    document.addEventListener('mousedown', fn)
    return () => document.removeEventListener('mousedown', fn)
  }, [])

  // ── Групирани категории (6 чадър-филтъра вместо 28 тесни) ────────────────
  const groupedCategories = useMemo(() => {
    const set = new Set<string>()
    products.forEach(p => getCategoryGroups(p).forEach(g => set.add(g)))
    // Фиксиран, логичен ред вместо случаен от Set-а
    const order = ['Фунгициди', 'Инсектициди и Акарициди', 'Хербициди', 'Торове', 'Биостимулатори', 'Комбинирани 3-в-1', 'Други']
    return order.filter(g => set.has(g))
  }, [products])

  // ── Базов списък спрямо sort mode ────────────────────────────────────────
  const baseList = useMemo(() => {
    if (sortMode === 'popular') {
      // стабилна сортировка: при равни кликове остава оригиналният sort_order
      return [...products].sort((a, b) => (clickCounts[b.slug] || 0) - (clickCounts[a.slug] || 0))
    }
    if (sortMode === 'alpha')  return [...products].sort((a, b) => a.name.localeCompare(b.name, 'bg'))
    return products  // 'order' — sort_order от DB
  }, [sortMode, products, clickCounts])

  // ── Автокомплийт резултати (max 5, само при focus + писане) ─────────────
  const autocompleteResults = useMemo(() => {
    if (!search.trim() || search.length < 2) return []
    const q = search.toLowerCase()
    return products.filter(p =>
      p.name.toLowerCase().includes(q) ||
      p.subtitle?.toLowerCase().includes(q) ||
      p.category_label?.toLowerCase().includes(q) ||
      p.active_substance?.toLowerCase().includes(q) ||
      (p.crops || []).some(c => c.toLowerCase().includes(q))
    ).slice(0, 5)
  }, [search, products])

  // ── Филтриране на основния grid ──────────────────────────────────────────
  const filtered = useMemo(() => {
    let list = baseList
    if (activeFilter !== 'all') {
      list = list.filter(p => getCategoryGroups(p).includes(activeFilter))
    }
    if (search.trim()) {
      const q = search.toLowerCase()
      list = list.filter(p =>
        p.name.toLowerCase().includes(q) ||
        p.subtitle?.toLowerCase().includes(q) ||
        p.description?.toLowerCase().includes(q) ||
        p.category_label?.toLowerCase().includes(q) ||
        p.active_substance?.toLowerCase().includes(q) ||
        (p.crops || []).some(c => c.toLowerCase().includes(q))
      )
    }
    return list
  }, [baseList, activeFilter, search])

  // ── Reset visible при промяна ────────────────────────────────────────────
  useEffect(() => {
    setVisible(initialVisible)
  }, [search, initialVisible])

  // ── Lazy loading ─────────────────────────────────────────────────────────
  const loadMore = useCallback(() => {
    setVisible(v => v + BATCH)
  }, [])

  const visibleCards = filtered.slice(0, visible)
  const hasMore      = visible < filtered.length

  // ✅ IntersectionObserver върху невидим sentinel в края на grid-а. visible е в зависимостите:
  // след всяко зареждане observer-ът се създава наново и ако sentinel-ът още е в зоната (дълъг
  // екран), веднага зарежда следващата порция — без guard флагове и без scroll listener.
  const sentinelElRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!hasMore) return
    const el = sentinelElRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return // има и ръчен бутон "Зареди още"
    const io = new IntersectionObserver(
      entries => { if (entries.some(e => e.isIntersecting)) loadMore() },
      { rootMargin: '500px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [hasMore, visible, loadMore])

  // ── Handlers ─────────────────────────────────────────────────────────────
  const handleFilter = useCallback((cat: string) => {
    setActiveFilter(cat)
    setVisible(initialVisible)
    document.getElementById('pk-grid-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [initialVisible])

  const handleClearSearch = useCallback(() => {
    setSearch('')
    setActiveFilter('all')
    setSearchFocus(false)
  }, [])

  // При избор от dropdown — отиваме директно на продуктовата страница
  const handleAutocompleteSelect = useCallback((p: AffiliateProduct) => {
    router.push(`/produkt/${p.slug}`)
  }, [router])

  const showDropdown = searchFocus && search.length >= 2 && autocompleteResults.length > 0
  // при ново търсене — нищо не е избрано
  useEffect(() => { setActiveIdx(-1) }, [search])

  /* ══════════════════════════════════════════════════════════════════════════ */
  return (
    <div style={{
      fontFamily: "var(--font-dm-sans),-apple-system,sans-serif",
      background: '#fafaf8',
      minHeight:  '100vh',
      overflowX:  'clip',
    }}>

      {/* ══ HEADER — обединен компонент; количката е изключена по подразбиране
          тук и се управлява от админ панела (SettingsTab → "🛒 Количка по
          страници"). ══ */}
      <SiteHeader
        showCart={headerCart?.enabled ?? false}
        cartFallbackLabel={headerCart?.label}
        cartFallbackHref={headerCart?.href}
      />

      {/* ══ HERO ══ */}
      <div className="pk-hero">
        <div className="pk-hero-line" />
        <div className="pk-hero-inner">
          <nav className="pk-bc" aria-label="Навигация">
            <Link href="/" prefetch={false}>Начало</Link>
            <span aria-hidden="true">›</span>
            <strong>Продукти</strong>
          </nav>
          <div style={{ textAlign:'center', paddingBottom:8 }}>
            <p className="pk-hero-tag">Препоръчани продукти</p>
            <h1 className="pk-hero-title">Проверени от Практиката</h1>
            <p className="pk-hero-desc">
              {products.length} продукта — лично тествани и препоръчани от Denny Angelow
            </p>
          </div>
        </div>
      </div>

      {/* ══ СЪДЪРЖАНИЕ ══ */}
      <div className="pk-content">

        {/* ── Search + Sort row ── */}
        <div style={{ display:'flex', gap:10, alignItems:'flex-start', marginBottom:16, flexWrap:'wrap' }}>

          {/* ✅ AUTOCOMPLETE ТЪРСАЧКА */}
          <div className="pk-search-wrap" style={{ position:'relative', flex:'1 1 260px', marginBottom:0 }}>
            <span className="pk-search-icon" aria-hidden="true">🔍</span>
            <input
              ref={searchRef}
              type="search"
              className="pk-search"
              placeholder="Търси препарат, болест или култура..."
              value={search}
              onChange={e => { setSearch(e.target.value); setVisible(initialVisible) }}
              onFocus={() => setSearchFocus(true)}
              onKeyDown={e => {
                const n = autocompleteResults.length
                if (e.key === 'ArrowDown' && showDropdown) { e.preventDefault(); setActiveIdx(i => (i + 1) % n) }
                else if (e.key === 'ArrowUp' && showDropdown) { e.preventDefault(); setActiveIdx(i => (i <= 0 ? n - 1 : i - 1)) }
                else if (e.key === 'Enter') {
                  if (showDropdown && activeIdx >= 0 && autocompleteResults[activeIdx]) {
                    e.preventDefault()
                    handleAutocompleteSelect(autocompleteResults[activeIdx])
                  } else {
                    setSearchFocus(false)
                  }
                }
                else if (e.key === 'Escape') { setSearchFocus(false); setSearch('') }
              }}
              aria-label="Търсене в продуктите"
              // ⚠️ ФИКС (Agentic Browsing "Elements must only use supported
              // ARIA attributes"): aria-expanded/aria-autocomplete не са
              // поддържани за обикновен <input type="search"> (implicit role
              // "searchbox") — валидни са само за role="combobox". Добавени
              // role="combobox" + aria-controls, сочещ към listbox-а с
              // резултатите (виж SearchDropdown по-долу).
              role="combobox"
              aria-controls="pk-search-listbox"
              aria-activedescendant={showDropdown && activeIdx >= 0 ? `pk-opt-${activeIdx}` : undefined}
              aria-autocomplete="list"
              aria-expanded={showDropdown}
              autoComplete="off"
            />
            {search && (
              <button className="pk-search-x" onClick={handleClearSearch} aria-label="Изчисти търсенето">✕</button>
            )}

            {/* ✅ DROPDOWN */}
            {showDropdown && (
              <div ref={dropdownRef}>
                <SearchDropdown
                  results={autocompleteResults}
                  activeIndex={activeIdx}
                  onSelect={handleAutocompleteSelect}
                  onHover={setActiveIdx}
                />
              </div>
            )}
          </div>

          {/* ✅ SORT DROPDOWN */}
          <div style={{ position:'relative', flexShrink:0 }}>
            <select
              value={sortMode}
              onChange={e => { setSortMode(e.target.value as SortMode); setVisible(initialVisible) }}
              style={{
                padding: '13px 36px 13px 14px',
                border: '1.5px solid #e2e8f0',
                borderRadius: 14,
                fontSize: 13.5,
                fontFamily: "var(--font-dm-sans), sans-serif",
                fontWeight: 600,
                color: '#374151',
                background: '#fff',
                cursor: 'pointer',
                outline: 'none',
                appearance: 'none',
                WebkitAppearance: 'none',
                backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' stroke='%239ca3af' stroke-width='1.5' fill='none' stroke-linecap='round'/%3E%3C/svg%3E")`,
                backgroundRepeat: 'no-repeat',
                backgroundPosition: 'right 12px center',
                minWidth: 150,
              }}
              aria-label="Сортиране"
            >
              <option value="popular">🔥 Популярни</option>
              <option value="order">📋 По ред</option>
              <option value="alpha">🔤 А-Я</option>
            </select>
          </div>
        </div>

        {/* ── Филтри ── */}
        <div id="pk-grid-anchor" className="pk-filters" role="group" aria-label="Филтър по категория">
          <button
            className={`pk-chip${activeFilter === 'all' ? ' pk-chip--on' : ''}`}
            onClick={() => handleFilter('all')}
          >
            🌱 Всички <span className="pk-chip-n">{products.length}</span>
          </button>
          {groupedCategories.map(cat => {
            const count = products.filter(p => getCategoryGroups(p).includes(cat)).length
            return (
              <button
                key={cat}
                className={`pk-chip${activeFilter === cat ? ' pk-chip--on' : ''}`}
                onClick={() => handleFilter(cat)}
              >
                {GROUP_ICONS[cat] || '🌿'} {cat}
                <span className="pk-chip-n">{count}</span>
              </button>
            )
          })}
        </div>

        {/* ── Брой резултати ── */}
        {(search || activeFilter !== 'all') && filtered.length > 0 && (
          <p className="pk-count" role="status" aria-live="polite">
            {filtered.length} продукт{filtered.length !== 1 ? 'а' : ''}
            {activeFilter !== 'all' && ` · ${activeFilter}`}
            {search && ` · „${search}“`}
          </p>
        )}

        {/* ── Empty state ── */}
        {filtered.length === 0 && (
          <div className="pk-empty" role="status">
            <div style={{ fontSize:48, marginBottom:14 }}>🌿</div>
            <p style={{ fontSize:15, color:'#6b7280', marginBottom:18 }}>
              Няма продукти за <strong>„{search}“</strong>
            </p>
            <button className="pk-empty-btn" onClick={handleClearSearch}>
              Покажи всички
            </button>
          </div>
        )}

        {/* ══ GRID ══ */}
        {filtered.length > 0 && (
          <>
            <div className="pk-grid" role="list" aria-label="Продуктов каталог">
              {visibleCards.map((p, idx) => {
                const color    = p.color || '#16a34a'
                const rating   = getRating(p)
                const pageUrl  = `/produkt/${p.slug}`
                const bullets  = Array.isArray(p.bullets) && p.bullets.length
                  ? p.bullets
                  : Array.isArray(p.features) ? p.features : []
                // ⚠️ ФИКС (LCP 3.9s срещу FCP 1.8s — 2.1s разлика, класически
                // "eager overload" симптом): преди ВСИЧКИТЕ initialVisible (12!)
                // карти зареждаха с loading="eager" + decoding="sync"
                // ЕДНОВРЕМЕННО. На throttled мрежа (PageSpeed тества Slow 4G)
                // 12 неоптимизирани CloudFront снимки се борят за bandwidth в
                // първите секунди — точно снимката, която РЕАЛНО е LCP
                // елементът (първата карта, горе-ляво), стои на опашка зад
                // другите 11. Сега само idx===0 получава priority (виж SafeImg
                // по-долу) — това е единствената снимка, видима над fold-а на
                // мобилно (виж PageSpeed filmstrip: 1 карта на ред). Останалите
                // от батча зареждат нормално, без изкуствен "eager" натиск.
                const isLCPImage = idx === 0

                return (
                  <div key={p.id} className="pk-card" role="listitem">

                    {/* Снимка */}
                    <Link href={pageUrl} prefetch={false} className="pk-card-img-wrap" tabIndex={-1} aria-hidden="true">
                      {p.badge_text && (
                        <span className="pk-badge" style={{ background: p.badge_color || color }}>
                          {p.badge_text}
                        </span>
                      )}
                      {p.tag_text && (
                        <span className="pk-tag">
                          {p.emoji} {p.tag_text}
                        </span>
                      )}
                      {p.image_url ? (
                        <SafeImg
                          src={p.image_url}
                          alt={p.image_alt || p.name}
                          width={220}
                          height={180}
                          className="pk-card-img"
                          fallbackEmoji={p.emoji || '🌿'}
                          // ✅ priority=true САМО на първата карта (LCP елементът,
                          // потвърдено от filmstrip-а) — preload-ва я и я маха от
                          // browser-ната lazy queue, без да пипа приоритета на
                          // останалите 11.
                          priority={isLCPImage}
                          // ⚠️ ФИКС v2 (PageSpeed "Improve image delivery" —
                          // след деплой на v1 фикса PageSpeed показа ново нещо:
                          // "image file larger than needed (230x400) for its
                          // displayed dimensions (63x110)" — 16.4 от 17.8 KiB
                          // отиват на вятъра, ПОВТОРЕНО на всяка карта).
                          // Причина: sizes="130px" разчиташе на ШИРИНАТА на
                          // .pk-card-img-wrap контейнера, но снимките са
                          // object-fit:contain И повечето продукти (бутилки/
                          // пакети) са портретни — реалната рендната ширина е
                          // ограничена от max-height (110px мобилно / 180px
                          // desktop), не от контейнерната ширина, и излиза
                          // ~0.55-0.6× по-тясна. next/image генерира srcset
                          // спрямо sizes, без да знае за object-fit/aspect
                          // ratio-то на конкретния файл → взима 2-3× по-голяма
                          // ширина от нужната за ВСЕКИ портретен продукт.
                          // ⚠️ ФИКС v3 (PageSpeed продължава да показва "larger
                          // than needed" — реалната desktop ширина, измерена от
                          // PageSpeed, е 122px, не 190px). Причина: max-height:180px
                          // + object-fit:contain върху портретна снимка (бутилка/
                          // пакет) дава рендната ширина ≈ 180 × (реално aspect
                          // ratio на конкретния продукт, típично 0.6-0.68) ≈ 108-122px
                          // — 190px беше твърде щедра горна граница. Свалено до
                          // 150px (същата стойност вече ползвана безопасно на
                          // (max-width:960px) breakpoint-а) — пази малко запас за
                          // по-широки/квадратни продукти, без да пилее bandwidth
                          // за типичните тесни бутилки/пакети.
                          sizes="(max-width: 640px) 90px, 150px"
                          quality={idx < 3 ? 80 : 70}
                        />
                      ) : (
                        <span style={{ fontSize:64 }} aria-hidden="true">{p.emoji || '🌿'}</span>
                      )}
                    </Link>

                    {/* Тяло */}
                    <div className="pk-card-body">
                      {(p.badge_text || p.tag_text) && (
                        <div className="pk-mobile-badges">
                          {p.badge_text && (
                            <span className="pk-mobile-badge" style={{ background: p.badge_color || color }}>
                              {p.badge_text}
                            </span>
                          )}
                          {p.tag_text && (
                            <span className="pk-mobile-tag">{p.emoji} {p.tag_text}</span>
                          )}
                        </div>
                      )}

                      {p.category_label && (
                        <div className="pk-card-cat" style={{ color }}>
                          {CAT_ICONS[p.category_label] || p.emoji || '🌿'}{' '}{p.category_label}
                        </div>
                      )}

                      <Link href={pageUrl} prefetch={false} style={{ textDecoration:'none' }}>
                        <h2 className="pk-card-title">{p.name}</h2>
                      </Link>

                      {p.subtitle && <p className="pk-card-sub">{p.subtitle}</p>}

                      {/* ✅ ФИКС: getRating(p) връща 0 при липса на реален рейтинг
                          (виж lib/affiliate.ts) — но блокът се рендваше безусловно,
                          значи всеки продукт без реален рейтинг показваше "0/5"
                          с празни звезди вместо просто да скрие реда. */}
                      {rating > 0 && (
                        <div style={{ display:'flex', alignItems:'center', gap:6, marginBottom:8 }}>
                          <Stars rating={rating} />
                          <span style={{ fontSize:12, fontWeight:700, color:'#374151' }}>{rating.toFixed(1)}/5</span>
                          {Number(p.review_count) > 0 && (
                            <span style={{ fontSize:11, color:'#9ca3af' }}>
                              ({p.review_count} {Number(p.review_count) === 1 ? 'отзив' : 'отзива'})
                            </span>
                          )}
                        </div>
                      )}

                      {bullets.slice(0, 2).length > 0 && (
                        <ul className="pk-bullets">
                          {bullets.slice(0, 2).map((b, j) => (
                            <li key={j} className="pk-bullet">
                              <span className="pk-bullet-dot" style={{ background: color }} aria-hidden="true">✓</span>
                              {b}
                            </li>
                          ))}
                        </ul>
                      )}

                      <div className="pk-chips-row">
                        {p.quarantine_days === 0 && (
                          <span className="pk-chip-meta pk-chip-green">✓ 0 дни карантина</span>
                        )}
                        {typeof p.quarantine_days === 'number' && p.quarantine_days > 0 && (
                          <span className="pk-chip-meta pk-chip-orange">{p.quarantine_days}д. карантина</span>
                        )}
                        {p.volume && <span className="pk-chip-meta">{p.volume}</span>}
                        {p.season && <span className="pk-chip-meta">🌤 {p.season}</span>}
                      </div>

                      {p.price && (
                        <div style={{ display:'flex', alignItems:'baseline', gap:4, margin:'6px 0 2px' }}>
                          <span style={{ fontFamily:"var(--font-cormorant),serif", fontSize:26, fontWeight:700, color:'#0f172a', lineHeight:1 }}>
                            {Number(p.price).toFixed(2)}
                          </span>
                          <span style={{ fontSize:13, fontWeight:700, color:'#374151' }}>
                            {p.price_currency || 'EUR'}
                          </span>
                        </div>
                      )}

                      <Link
                        href={pageUrl}
                        prefetch={false}
                        className="pk-cta-btn"
                        style={{
                          background: `linear-gradient(135deg,${color},${color}dd)`,
                          boxShadow:  `0 6px 20px ${color}33`,
                        }}
                      >
                        Прочети повече →
                      </Link>
                    </div>
                  </div>
                )
              })}

              {hasMore && (
                // ⚠️ ФИКС (Agentic Browsing): .pk-grid е role="list" — деца без роля са невалидни;
                // sentinel-ът е декоративен → role="presentation".
                <div ref={sentinelElRef} className="pk-sentinel" role="presentation" aria-hidden="true" style={{ gridColumn:'1/-1' }} />
              )}
            </div>

            {filtered.length > initialVisible && (
              <p className="pk-load-info" aria-live="polite">
                Показани {Math.min(visible, filtered.length)} от {filtered.length} продукта
                {hasMore && (
                  <button className="pk-load-more-btn" onClick={loadMore} aria-label="Зареди още продукти">
                    Зареди още ↓
                  </button>
                )}
              </p>
            )}
          </>
        )}

        {/* ── Пълен списък — винаги в SSR HTML ─────────────────────────────
            ✅ ДОБАВЕНО: за разлика от .pk-grid по-горе (който показва само
            {initialVisible} продукта, докато остатъкът се разкрива при scroll/
            IntersectionObserver), този блок рендира РЕАЛЕН <a href> към ВСЕКИ
            продукт, независимо от filter/sort/visible състоянието. Google не
            скролва при обхождане — с този блок вече не разчита само на
            JSON-LD ItemList schema, за да намери линк тежест от /produkti към
            всяка от 81-те produkt страници. Полезен е и за реални
            потребители, които предпочитат бърз азбучен преглед. ── */}
        {products.length > 0 && (
          <div className="pk-all-links">
            <h2 className="pk-all-links-title">Всички продукти (А-Я)</h2>
            <div className="pk-all-links-grid">
              {[...products]
                .sort((a, b) => a.name.localeCompare(b.name, 'bg'))
                .map(p => (
                  <Link key={p.id} href={`/produkt/${p.slug}`} prefetch={false} className="pk-all-links-item">
                    {p.name}
                  </Link>
                ))}
            </div>
          </div>
        )}

        {/* ── Bottom CTA ── */}
        <div className="pk-bottom-cta">
          <div style={{ fontSize:40, marginBottom:12 }}>🍅</div>
          <h2 className="pk-bottom-title">Не знаеш кое е подходящо за теб?</h2>
          <p className="pk-bottom-desc">
            Изтегли безплатния наръчник — там ще намериш пълен план за отглеждане и кой
            продукт кога да приложиш.
          </p>
          <div className="pk-bottom-btns">
            <Link href="/#handbooks" prefetch={false} className="pk-bottom-btn-primary">🎁 Вземи безплатния наръчник</Link>
            <Link href="/" prefetch={false} className="pk-bottom-btn-ghost">← Назад към началото</Link>
          </div>
        </div>

      </div>

      {/* ✅ Заменя минималния copyright-only footer с пълния споделен SiteFooter */}
      <SiteFooter settings={settings} />

    </div>
  )
}
