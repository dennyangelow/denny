// lib/blogRichText.tsx — v3
// ✅ v3 (спрямо v2; публичните exports са същите: renderRichText, richTextToPlain):
//   • **удебелен** текст — досега авторите нямаха как да подчертаят нищо в параграф.
//   • линкове със скоби в адреса — [Wikipedia](https://bg.wikipedia.org/wiki/Хумус_(почва)) —
//     преди регексът `[^)]+` режеше адреса на първата ")" и линкът излизаше счупен.
//   • вътрешните линкове минават през next/link (клиентска навигация, prefetch=false) вместо
//     <a> с пълно презареждане. Работи и в server, и в client компоненти (FaqAccordion).
//   • сигурността е непроменена: само "/път" (не "//домейн", не "/\") и https:// ; всичко друго
//     (javascript:, data:, http:) → само видимият текст. Нищо не минава през dangerouslySetInnerHTML.
import React from 'react'
import Link from 'next/link'

// Един регекс за двата синтаксиса. Групи: 1 = **bold**, 2 = [label], 3 = (href)
const TOKEN = /\*\*([^*\n]+)\*\*|\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g

export function renderRichText(text: string): React.ReactNode {
  const src = String(text ?? '')
  const re = new RegExp(TOKEN.source, 'g')
  const parts: React.ReactNode[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null
  let key = 0

  while ((match = re.exec(src)) !== null) {
    if (match.index > lastIndex) parts.push(src.slice(lastIndex, match.index))

    if (match[1] !== undefined) {
      parts.push(<strong key={`rt-${key++}`}>{match[1]}</strong>)
    } else {
      const label = match[2]
      const href  = match[3].trim()
      const isInternal = /^\/(?![\/\\])/.test(href)
      const isExternal = href.startsWith('https://')

      if (isInternal) {
        parts.push(<Link key={`rt-${key++}`} href={href} prefetch={false}>{label}</Link>)
      } else if (isExternal) {
        parts.push(
          <a key={`rt-${key++}`} href={href} target="_blank" rel="noopener noreferrer">{label}</a>
        )
      } else {
        // Небезопасен/непознат href формат — пазим видимия текст, махаме линка
        parts.push(label)
      }
    }
    lastIndex = re.lastIndex
  }

  if (lastIndex < src.length) parts.push(src.slice(lastIndex))
  return parts.length > 0 ? parts : src
}

// ✅ Чист текст (JSON-LD, meta, RSS): махa [текст](линк) и **удебелен** синтаксиса.
export function richTextToPlain(text: string): string {
  return String(text ?? '')
    .replace(/\[([^\]]+)\]\((?:[^()\s]|\([^()\s]*\))+\)/g, '$1')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
}
