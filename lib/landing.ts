// lib/landing.ts — блокове и шаблони на лендинг страниците (таблица landing_pages)
export type BlockType = 'hero' | 'benefits' | 'packages' | 'products' | 'affiliate' | 'steps' | 'reviews' | 'text' | 'faq' | 'cta' | 'form'
export interface Block { type: BlockType; title?: string; body?: string; image?: string; button?: string; slugs?: string[] }
export interface LandingPage { id: string; slug: string; title: string; status: 'draft' | 'published' | 'archived'; template: string; blocks: Block[] }

export const BLOCKS: Record<BlockType, { name: string; icon: string; title?: boolean; body?: string; pairs?: [string, string]; image?: boolean; button?: boolean; note?: string }> = {
  hero:      { name: 'Първи екран', icon: '🚀', title: true, body: 'Подзаглавие', image: true, button: true },
  benefits:  { name: 'Предимства', icon: '✅', title: true, pairs: ['Предимство', 'Кратко обяснение'] },
  packages:  { name: 'Пакети от „Маркетинг“', icon: '🎁', note: 'Показва активните оферти за 20 л туби.' },
  products:  { name: 'Мои продукти', icon: '🌿', title: true },
  affiliate: { name: 'Афилиейт продукти', icon: '🤝', title: true },
  steps:     { name: 'Как става поръчката', icon: '🔢', title: true, pairs: ['Стъпка', 'Какво става'] },
  reviews:   { name: 'Отзиви', icon: '⭐', title: true, note: 'Показва одобрените отзиви от „Отзиви“.' },
  text:      { name: 'Текст и снимка', icon: '📝', title: true, body: 'Текст', image: true },
  faq:       { name: 'Въпроси', icon: '❓', title: true, pairs: ['Въпрос', 'Отговор'] },
  cta:       { name: 'Призив с бутон', icon: '📣', title: true, body: 'Кратък текст', button: true },
  form:      { name: 'Форма за телефон', icon: '📞', title: true, button: true },
}

const form: Block = { type: 'form', title: 'Остави телефон и ще ти се обадя', button: 'Обади ми се' }
const steps: Block = { type: 'steps', title: 'Как става', body: 'Оставяш телефон|Отнема 20 секунди.\nОбаждам ти се|Уточняваме култури, декари и продукти.\nПолучаваш пратката|Плащаш при доставка.' }
const faq: Block = { type: 'faq', title: 'Чести въпроси', body: 'Как се плаща?|При доставка.\nНе знам кой продукт ми трябва?|Ще го уточним по телефона според културата.' }
const why: Block = { type: 'benefits', title: 'Защо с мен', body: 'Лична консултация|Говориш директно с мен.\nПлащане при доставка|Не плащаш предварително.\nПлан по култури|Дози според това, което отглеждаш.' }
const hero = (title: string, body: string): Block => ({ type: 'hero', title, body, button: 'Искам обаждане' })

export const TEMPLATES: Record<string, { name: string; blocks: Block[] }> = {
  offer:     { name: '🎁 Оферта с пакети',     blocks: [hero('Вземи литри подарък', 'Избери пакет и остави телефон.'), { type: 'packages' }, why, steps, { type: 'reviews', title: 'Какво казват клиентите' }, faq, form] },
  product:   { name: '🌿 Един продукт',        blocks: [hero('Име на продукта', 'С едно изречение: какъв проблем решава.'), why, { type: 'products', title: 'Поръчай', slugs: [] }, faq, form] },
  affiliate: { name: '🤝 Афилиейт подборка',   blocks: [hero('Моята подборка', 'Продукти, подбрани по задача.'), { type: 'affiliate', title: 'Продукти', slugs: [] }, faq, form] },
  contacts:  { name: '📞 Събиране на телефони', blocks: [hero('Безплатна консултация', 'Кажи какво отглеждаш и ще ти помогна.'), why, steps, form] },
}
