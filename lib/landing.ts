// lib/landing.ts — блокове и шаблони на лендинг страниците (таблица landing_pages)
export type BlockType = 'hero' | 'text' | 'packages' | 'products' | 'affiliate' | 'faq' | 'form'
export interface Block { type: BlockType; title?: string; body?: string; image?: string; button?: string; slugs?: string[] }
export interface LandingPage { id: string; slug: string; title: string; status: 'draft' | 'published' | 'archived'; template: string; blocks: Block[] }

export const BLOCK_NAMES: Record<BlockType, string> = {
  hero: 'Заглавие', text: 'Текст и снимка', packages: 'Пакети от „Маркетинг“', products: 'Мои продукти',
  affiliate: 'Афилиейт продукти', faq: 'Въпроси', form: 'Форма за телефон',
}

const hero = (title: string): Block => ({ type: 'hero', title, body: '' })
const form: Block = { type: 'form', title: 'Искаш съвет? Остави телефон', button: 'Обади ми се' }

export const TEMPLATES: Record<string, { name: string; blocks: Block[] }> = {
  offer:     { name: 'Оферта с пакети',    blocks: [hero('Вземи литри подарък'), { type: 'packages' }, { type: 'faq', title: 'Въпроси', body: '' }, form] },
  product:   { name: 'Един продукт',       blocks: [hero('Заглавие за продукта'), { type: 'products', slugs: [] }, { type: 'text', title: 'Защо точно той', body: '' }, form] },
  affiliate: { name: 'Афилиейт подборка',  blocks: [hero('Моята подборка'), { type: 'affiliate', slugs: [] }, form] },
  contacts:  { name: 'Събиране на телефони', blocks: [hero('Безплатна консултация'), form] },
}
