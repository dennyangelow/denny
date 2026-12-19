'use client'
// components/blog/AffiliateTrackedLink.tsx — v6
// ✅ v6: кликът по СОБСТЕН продукт (sponsored=false) със зададен refPost вече се записва в статистиката по статия
//    (trackBlogOwnClick). Партньорските се записват както досега (+ статията).
// ✅ v5: нов по избор prop refPost (slug на статията) → отива към trackAffiliateClick като ref_post.
// ✅ v4: next/link (клиентска навигация) вместо <a>; prefetch=false — статията може да има много
//    продуктови карти и не искаме да се дърпат всичките при зареждане. Tracking-ът е непроменен.
// ✅ v3: `source` вече има стойност по подразбиране 'blog'. Този компонент живее в components/blog и се
//    ползва САМО от статиите, а никой от извикващите не подаваше source → в базата 8 794 от 8 795 клика
//    бяха без източник. Така статистиката по канал (bySource) най-накрая показва откъде идват кликовете.
//    (Ако някъде подадеш друг source, например "produkt-page", той печели.)
// ✅ ФИКС спрямо v1: href тук е ВИНАГИ вътрешна страница на самия сайт —
//    /produkt/[slug] (affiliate) или /products/[slug] (own) — bridge/landing
//    страница с описание, снимки, ревюта. Реалният external линк към
//    мърчанта (AgroApteki и т.н.) е СЪВСЕМ отделен механизъм: бутон
//    "Купи", който отваря product.affiliate_url през window.open() в
//    handleBuy() (виж AffiliateProduktClient.tsx) — не е <a href> изобщо,
//    значи Google дори не го вижда като линк и не се нуждае от rel=nofollow.
//
//    Преди v1 слагаше rel="sponsored nofollow" + target="_blank" и на тази
//    ВЪТРЕШНА навигация, все едно е директен external линк — това казваше
//    на Google "не давай SEO тежест на тази собствена страница от сайта",
//    режейки вътрешната linking структура без причина. Сега линкът е
//    обикновен вътрешен линк (follow, в същия таб) — точно като всеки
//    друг линк в статията. Click tracking-ът за affiliate product embed-и
//    е запазен, само вече е чисто за аналитика, не влияе на rel/target.
import Link from 'next/link'
import { trackAffiliateClick, trackBlogOwnClick } from '@/lib/trackAffiliateClick'

interface Props {
  href: string
  slug: string
  /** Реалният партньор/търговец (напр. "agroapteki") — задължителен за
   *  affiliate_clicks таблицата, route.ts връща 400 без него. Подава се
   *  от resolved.partner (виж app/blog/[slug]/page.tsx resolveProductEmbeds).
   *  ✅ ФИКС: преди тук нямаше реален caller, който да подава partner —
   *  fallback-ът беше "blog", значи ВСЕКИ клик от статия пишеше "blog"
   *  като partner в базата, вместо реалния търговец. "unknown" по-долу е
   *  само защита при наистина липсващи данни (счупен resolveProductEmbeds
   *  ред), не постоянен заместител. */
  partner?: string
  /** ✅ НОВО — откъде е кликнато ('blog', 'produkt-page' и т.н.), отделно
   *  измерение от partner. Позволява статистика по канал БЕЗ да жертваш
   *  кой е реалният мърчант (виж bySource в GET-а на affiliate-click route). */
  source?: string
  /** slug на статията, в която е картата — за да се знае коя статия носи кликовете */
  refPost?: string
  /** true = продуктът идва от affiliate таблицата → трекваме клика за
   *  аналитика. НЕ означава rel=nofollow — href винаги е вътрешна страница. */
  sponsored: boolean
  children: React.ReactNode
  className?: string
}

export function AffiliateTrackedLink({ href, slug, partner, source = 'blog', refPost, sponsored, children, className }: Props) {
  return (
    <Link
      href={href}
      prefetch={false}
      className={className}
      onClick={() => {
        if (sponsored) trackAffiliateClick(partner || 'unknown', slug, source, refPost)
        else if (refPost) trackBlogOwnClick(slug, refPost)
      }}
    >
      {children}
    </Link>
  )
}
