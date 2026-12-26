'use client'
// Прозорец „Viber“: избираш оферта, поправяш текста, копираш и отваряш чата
import { useEffect, useState } from 'react'
import { toast } from '@/components/ui/Toast'
import { normalizeBgPhone } from './customerUtils'
import { btn } from './CallButtons'

// {име}, {линк} и {срок} се попълват сами
const INTRO = 'Здравейте, {име}! 🌱\nПише Ви Denny Angelow – агроконсултант. Благодарим Ви, че вече поръчахте от нас!\n\n'
const OUTRO = '\n\n🚚 Безплатна доставка до офис на Еконт\n💵 Наложен платеж – плащате при получаване\n{срок}\n\n👉 Поръчайте оттук (данните Ви са попълнени):\n{линк}\n\nАко имате въпрос за културата, дозата или кога да приложите, пишете ми тук или ми се обадете.\nАко не желаете такива съобщения, отговорете СТОП.'

function template(title: string) {
  if (title.includes('3+1')) return INTRO +
    'За новия сезон подготвихме пакет 3+1 с Atlas Terra по 5 л: вземате 3 туби, а 4-тата (базова Atlas Terra) е ПОДАРЪК 🎁\n\n' +
    '✅ Пълна формула: Atlas Terra + AMINO + NITRO + подарък – 246.30 €\n' +
    '✅ Двойна доза AMINO: Atlas Terra + 2 × AMINO + подарък – 255.30 €\n' +
    '✅ Можете и своя комбинация\n\nПестите 72.90 € – колкото струва подаръчната туба.' + OUTRO
  return INTRO + `За новия сезон имаме специална оферта:\n🎁 ${title}\n\nМожете да комбинирате Atlas Terra, AMINO и NITRO според културата си.` + OUTRO
}

export function ViberOffer({ orderId, name, phone, onClose }: { orderId: string; name: string; phone: string; onClose: () => void }) {
  const [offers, setOffers] = useState<any[]>([])
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [link, setLink] = useState('')
  const [lastSent, setLastSent] = useState<string | null>(null)
  const [card, setCard] = useState('')

  const post = async (body: object) => {
    const res = await fetch('/api/prefill/link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const d = await res.json()
    if (!res.ok) throw new Error(d.error)
    return d
  }
  const pick = (t: string) => {
    setTitle(t); setCard('')
    let saved: string | null = null
    try { saved = localStorage.getItem(`viber:${t}`) } catch {}
    setText(saved || template(t))
  }

  useEffect(() => {
    post({ order_id: orderId })
      .then(d => { setLink(window.location.origin + d.path); setLastSent(d.lastSent) })
      .catch(e => toast.error(e.message || 'Грешка'))
    fetch('/api/marketing').then(r => r.json()).then(d => {
      const list = (d.offers || []).filter((o: any) => o.active && o.type === 'bundle')
      setOffers(list)
      if (list[0]) pick((list.find((o: any) => o.title.includes('3+1')) || list[0]).title)
    }).catch(() => toast.error('Офертите не се заредиха'))
  }, [orderId]) // eslint-disable-line react-hooks/exhaustive-deps

  const urgency = offers.find(o => o.title === title)?.urgency_text || ''
  const offer = offers.find(o => o.title === title)
  const cards: any[] = offer?.display_style === 'showcase' ? offer.showcase_cards || [] : []
  const cardId = card || cards[0]?.id
  const offerHash = cardId ? `o=${offer.id}&c=${cardId}` : ''
  const fullLink = offerHash && link ? `${link}&${offerHash}` : link
  const copyPublic = () => {
    const url = `${window.location.origin}/#${offerHash}`
    navigator.clipboard.writeText(url).then(() => toast.success('Общият линк е копиран'), () => window.prompt('Копирай линка:', url))
  }
  const message = text.replace('{име}', name.trim().split(' ')[0]).replace('{срок}', urgency).replace('{линк}', fullLink)

  const send = async () => {
    try { await navigator.clipboard.writeText(message) }
    catch { window.prompt('Копирай съобщението:', message); }
    window.location.href = `viber://chat?number=%2B359${normalizeBgPhone(phone)}`
    toast.success('Копирано. Постави го във Viber.')
    post({ order_id: orderId, sent: title }).then(() => setLastSent(new Date().toISOString()))
      .catch(() => toast.error('Не се записа, че си пратил'))
  }

  return (
    <div onClick={e => { e.stopPropagation(); onClose() }} style={{ position: 'fixed', inset: 0, zIndex: 2000, background: 'rgba(0,0,0,.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 14, padding: 16, width: 560, maxWidth: '100%', maxHeight: '92vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <strong>Оферта по Viber до {name}</strong>
        {lastSent && <div style={{ fontSize: 13, color: '#b45309' }}>Последно си пратил оферта на {new Date(lastSent).toLocaleDateString('bg-BG')}.</div>}
        <select value={title} onChange={e => pick(e.target.value)} style={btn}>
          {offers.map(o => <option key={o.id} value={o.title}>{o.title}</option>)}
        </select>
        {cards.length > 0 && (
          <label style={{ fontSize: 13 }}>Кой пакет да влезе в количката:{' '}
            <select value={cardId} onChange={e => setCard(e.target.value)} style={btn}>
              {cards.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
        )}
        <textarea value={text} rows={16} style={{ ...btn, cursor: 'text', fontWeight: 400, fontSize: 13, lineHeight: 1.5 }}
          onChange={e => { setText(e.target.value); try { localStorage.setItem(`viber:${title}`, e.target.value) } catch {} }} />
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button style={btn} onClick={() => { try { localStorage.removeItem(`viber:${title}`) } catch {} setText(template(title)) }}>Първоначален текст</button>
          {offerHash && <button style={btn} onClick={copyPublic} title="Без лични данни – за Facebook и групи">Общ линк</button>}
          <button style={btn} onClick={onClose}>Затвори</button>
          <button disabled={!link || !title} onClick={send} style={{ ...btn, background: '#7360f2', color: '#fff' }}>Копирай и отвори Viber</button>
        </div>
      </div>
    </div>
  )
}
