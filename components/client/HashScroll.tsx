'use client'
// components/client/HashScroll.tsx — v1
// ПРОБЛЕМ: клик на "Ginegar" / "Въпроси" в менюто (/#ginegar, /#faq) отвеждаше на грешно място
// (напр. в блога) или не правеше нищо. Причина: браузърът скролва веднага, но след това страницата
// "расте" — зарежда се отложеният CSS, снимките, FadeIn секциите — и целта се измества надолу.
// Повторен клик на същия линк пък не скролваше, защото адресът вече е същият.
// РЕШЕНИЕ: след клик на линк с #котва (и при отваряне на страница с #котва) наместваме скрола към
// целта няколко пъти в следващите ~2 секунди, докато оформлението се уталожи. Спира веднага щом
// потребителят сам скролне (колело, докосване, клавиш) — не се бори с него.
import { useEffect } from 'react'

const RETRY_MS = [0, 120, 350, 700, 1200, 2000]

export function HashScroll() {
  useEffect(() => {
    let timers: ReturnType<typeof setTimeout>[] = []
    let cancelled = false

    const clear = () => { timers.forEach(clearTimeout); timers = [] }

    const scrollToId = (id: string) => {
      if (cancelled || !id) return
      const el = document.getElementById(id)
      if (!el) return
      const header = document.querySelector('header') as HTMLElement | null
      const offset = header ? header.getBoundingClientRect().height + 8 : 80
      const top = el.getBoundingClientRect().top + window.scrollY - offset
      window.scrollTo({ top: Math.max(0, top), behavior: 'instant' as ScrollBehavior })
    }

    const run = (id: string) => {
      clear()
      cancelled = false
      RETRY_MS.forEach(ms => timers.push(setTimeout(() => scrollToId(id), ms)))
    }

    // 1) Страница, отворена директно с #котва
    const initial = decodeURIComponent(window.location.hash.slice(1))
    if (initial) {
      if (document.readyState === 'complete') run(initial)
      else window.addEventListener('load', () => run(initial), { once: true })
    }

    // 2) Клик на линк към котва на ТАЗИ страница
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.('a') as HTMLAnchorElement | null
      if (!a || !a.hash || a.target === '_blank') return
      if (a.origin !== window.location.origin || a.pathname !== window.location.pathname) return
      const id = decodeURIComponent(a.hash.slice(1))
      if (!id || !document.getElementById(id)) return
      // след като Next/браузърът направят своето, ние уточняваме позицията
      setTimeout(() => run(id), 30)
    }

    // 3) Потребителят скролва сам → спираме
    const stop = () => { cancelled = true; clear() }

    document.addEventListener('click', onClick)
    window.addEventListener('wheel', stop, { passive: true })
    window.addEventListener('touchmove', stop, { passive: true })
    window.addEventListener('keydown', stop)

    return () => {
      clear()
      document.removeEventListener('click', onClick)
      window.removeEventListener('wheel', stop)
      window.removeEventListener('touchmove', stop)
      window.removeEventListener('keydown', stop)
    }
  }, [])

  return null
}
