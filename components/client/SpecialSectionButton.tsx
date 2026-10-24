'use client'
// components/client/SpecialSectionButton.tsx
// Client component за бутона в special_sections — добавя affiliate click tracking
// ✅ v2: преди кликът НЕ се броеше изобщо, ако липсва partner или slug. Сега partner се извежда от адреса на линка,
//    липсващ slug → 'special-section', и всичко се записва с източник 'special-section'.

import { trackAffiliateClick, partnerFromUrl } from '@/lib/trackAffiliateClick'

interface Props {
  href: string
  text: string
  slug: string
  partner?: string
}

export function SpecialSectionButton({ href, text, slug, partner }: Props) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="ginegar-btn"
      onClick={() => {
        const p = partner || partnerFromUrl(href)
        if (p) trackAffiliateClick(p, slug || 'special-section', 'special-section')
      }}
    >
      {text}
    </a>
  )
}
