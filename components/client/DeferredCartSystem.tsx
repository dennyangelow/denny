'use client'
// components/client/DeferredCartSystem.tsx — v3
// ✅ v3: премахнат next/dynamic. Зареждаме CartSystem със собствен import() — така знаем
//    ТОЧНО кога е готов и преиграваме буферираните събития (cart:add / cart:open / cart:sync)
//    в effect СЛЕД като истинската количка е монтирана и е закачила listener-ите си.
//    (v2 ги пускаше в microtask, преди React да е commit-нал CartSystem → събитията се губеха.)
// ✅ Двоен клик на "Количка" преди зареждане вече не отваря и затваря drawer-а:
//    cart:open се буферира най-много веднъж (CartSystem го третира като toggle).
// ✅ Зареждането е отложено до idle (макс. 3s) или до първо cart:open.

import { useEffect, useRef, useState } from 'react'
import { applyPrefillLink } from '@/lib/prefillLink'
import type { ComponentProps, ComponentType } from 'react'
import type { CartSystem as CartSystemType } from '@/components/client/CartSystem'

type CartProps = ComponentProps<typeof CartSystemType>

const IDLE_TIMEOUT_MS = 3000
const BUFFERED_EVENTS = ['cart:add', 'cart:open', 'cart:sync'] as const

export function DeferredCartSystem(props: CartProps) {
  const [Cart, setCart] = useState<ComponentType<CartProps> | null>(null)
  const buffered = useRef<{ type: string; detail: unknown }[]>([])
  const loading = useRef(false)
  const bufferFn = useRef<((e: Event) => void) | null>(null)

  // 1) Буфериране + отложено зареждане
  useEffect(() => {
    let cancelled = false

    const load = () => {
      if (loading.current) return
      loading.current = true
      applyPrefillLink()
        .then(() => import('@/components/client/CartSystem'))
        .then(m => { if (!cancelled) setCart(() => m.CartSystem as ComponentType<CartProps>) })
        .catch(() => { loading.current = false })
    }

    const buffer = (e: Event) => {
      if (e.type === 'cart:open') {
        // toggle събитие — пазим най-много един
        if (!buffered.current.some(b => b.type === 'cart:open')) {
          buffered.current.push({ type: e.type, detail: undefined })
        }
        load() // потребителят иска количката СЕГА
        return
      }
      if (e.type === 'cart:sync') {
        if (!buffered.current.some(b => b.type === 'cart:sync')) {
          buffered.current.push({ type: e.type, detail: undefined })
        }
        return
      }
      buffered.current.push({ type: e.type, detail: (e as CustomEvent).detail })
      // добавяне на артикул → количката трябва да се зареди
      load()
    }
    bufferFn.current = buffer
    BUFFERED_EVENTS.forEach(t => window.addEventListener(t, buffer))

    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
      cancelIdleCallback?: (id: number) => void
    }
    const timeoutId = window.setTimeout(load, IDLE_TIMEOUT_MS)
    let idleId: number | undefined
    if (w.requestIdleCallback) {
      idleId = w.requestIdleCallback(() => { window.clearTimeout(timeoutId); load() }, { timeout: IDLE_TIMEOUT_MS })
    }

    return () => {
      cancelled = true
      BUFFERED_EVENTS.forEach(t => window.removeEventListener(t, buffer))
      bufferFn.current = null
      window.clearTimeout(timeoutId)
      if (idleId !== undefined) w.cancelIdleCallback?.(idleId)
    }
  }, [])

  // 2) Щом Cart е монтиран (effects на детето вече са се изпълнили) — преиграваме буфера.
  useEffect(() => {
    if (!Cart) return
    // спираме буферирането — от тук нататък истинската количка слуша директно
    const fn = bufferFn.current
    if (fn) BUFFERED_EVENTS.forEach(t => window.removeEventListener(t, fn))
    const list = buffered.current
    buffered.current = []
    list.forEach(ev => {
      window.dispatchEvent(new CustomEvent(ev.type, { detail: ev.detail }))
    })
  }, [Cart])

  if (!Cart) return null
  return <Cart {...props} />
}
