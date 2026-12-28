'use client'
// app/admin/components/LandingEditor.tsx — създаване и редакция на лендинг страници
import { useCallback, useEffect, useState } from 'react'
import { BLOCK_NAMES, TEMPLATES, type Block, type BlockType, type LandingPage } from '@/lib/landing'

type Row = LandingPage & { views: number; requests: number }
type Item = { slug: string; name: string }

const box: React.CSSProperties = { background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: 14, marginTop: 10 }
const inp: React.CSSProperties = { width: '100%', padding: 9, border: '1.5px solid #e5e7eb', borderRadius: 8, fontFamily: 'inherit', fontSize: 14, marginTop: 6 }
const btn: React.CSSProperties = { border: '1.5px solid #e5e7eb', background: '#fff', borderRadius: 8, padding: '7px 12px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', color: '#374151', textDecoration: 'none' }

export function LandingEditor() {
  const [pages, setPages] = useState<Row[]>([])
  const [items, setItems] = useState<{ products: Item[]; affiliate: Item[] }>({ products: [], affiliate: [] })
  const [edit, setEdit] = useState<Row | null>(null)
  const [neu, setNeu] = useState({ title: '', slug: '', template: 'offer' })
  const [msg, setMsg] = useState('')

  const load = useCallback(() => {
    fetch('/api/landing', { cache: 'no-store' }).then(r => r.json()).then(d => {
      if (d.error) throw new Error(d.error)
      setPages(d.pages); setItems({ products: d.products, affiliate: d.affiliate })
    }).catch(e => setMsg(e.message))
  }, [])
  useEffect(load, [load])

  const call = async (method: string, body?: unknown, url = '/api/landing') => {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    const d = await r.json().catch(() => ({}))
    setMsg(r.ok ? '✓ Записано' : d.error || 'Грешка')
    if (r.ok) load()
    return r.ok
  }
  const setBlocks = (blocks: Block[]) => edit && setEdit({ ...edit, blocks })
  const patch = (i: number, p: Partial<Block>) => edit && setBlocks(edit.blocks.map((b, j) => j === i ? { ...b, ...p } : b))
  const move = (i: number, d: number) => {
    if (!edit || !edit.blocks[i + d]) return
    const b = [...edit.blocks];[b[i], b[i + d]] = [b[i + d], b[i]]; setBlocks(b)
  }

  if (edit) return (
    <div style={box}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button style={btn} onClick={() => { setEdit(null); setMsg('') }}>← Назад</button>
        <select style={btn} value={edit.status} onChange={e => setEdit({ ...edit, status: e.target.value as Row['status'] })}>
          <option value="draft">Чернова</option><option value="published">Публикувана</option><option value="archived">Архивирана</option>
        </select>
        <button style={{ ...btn, background: '#16a34a', color: '#fff' }} onClick={() => call('PATCH', edit)}>Запази</button>
        <a style={btn} href={`/oferta/${edit.slug}?da_internal=1`} target="_blank" rel="noreferrer">Преглед (след запис)</a>
        <span style={{ fontSize: 13 }}>{msg}</span>
      </div>
      <input style={inp} aria-label="Име на страницата" value={edit.title} onChange={e => setEdit({ ...edit, title: e.target.value })} />
      {edit.blocks.map((b, i) => (
        <div key={i} style={{ ...box, background: '#f9fafb' }}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <b style={{ flex: 1 }}>{BLOCK_NAMES[b.type]}</b>
            <button style={btn} aria-label="Нагоре" onClick={() => move(i, -1)}>↑</button>
            <button style={btn} aria-label="Надолу" onClick={() => move(i, 1)}>↓</button>
            <button style={btn} aria-label="Махни блока" onClick={() => setBlocks(edit.blocks.filter((_, j) => j !== i))}>✕</button>
          </div>
          {['hero', 'text', 'faq', 'form'].includes(b.type) && <input style={inp} placeholder="Заглавие" value={b.title || ''} onChange={e => patch(i, { title: e.target.value })} />}
          {['hero', 'text', 'faq'].includes(b.type) && <textarea style={{ ...inp, minHeight: 90 }} placeholder={b.type === 'faq' ? 'По един на ред: Въпрос|Отговор' : 'Текст'} value={b.body || ''} onChange={e => patch(i, { body: e.target.value })} />}
          {['hero', 'text'].includes(b.type) && <input style={inp} placeholder="Адрес на снимка (по желание)" value={b.image || ''} onChange={e => patch(i, { image: e.target.value })} />}
          {b.type === 'form' && <input style={inp} placeholder="Текст на бутона" value={b.button || ''} onChange={e => patch(i, { button: e.target.value })} />}
          {b.type === 'packages' && <p style={{ fontSize: 13, color: '#6b7280' }}>Показва активните оферти за 20 л туби от „Маркетинг“.</p>}
          {(b.type === 'products' || b.type === 'affiliate') && (
            <div style={{ maxHeight: 190, overflowY: 'auto', marginTop: 8 }}>
              {items[b.type].map(p => (
                <label key={p.slug} style={{ display: 'block', fontSize: 13.5, padding: 3 }}>
                  <input type="checkbox" checked={!!b.slugs?.includes(p.slug)}
                    onChange={e => patch(i, { slugs: e.target.checked ? [...(b.slugs || []), p.slug] : (b.slugs || []).filter(s => s !== p.slug) })} /> {p.name}
                </label>
              ))}
            </div>
          )}
        </div>
      ))}
      <select style={{ ...inp, maxWidth: 300 }} value="" aria-label="Добави блок" onChange={e => setBlocks([...edit.blocks, { type: e.target.value as BlockType }])}>
        <option value="" disabled>+ Добави блок</option>
        {Object.entries(BLOCK_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
    </div>
  )

  return (
    <div>
      <div style={box}>
        <b>➕ Нова страница</b>
        <input style={inp} placeholder="Име (напр. Пролетна оферта)" value={neu.title} onChange={e => setNeu({ ...neu, title: e.target.value })} />
        <input style={inp} placeholder="Адрес на латиница (proletna-oferta)" value={neu.slug} onChange={e => setNeu({ ...neu, slug: e.target.value })} />
        <select style={inp} value={neu.template} onChange={e => setNeu({ ...neu, template: e.target.value })}>
          {Object.entries(TEMPLATES).map(([k, t]) => <option key={k} value={k}>{t.name}</option>)}
        </select>
        <button style={{ ...btn, marginTop: 8 }} onClick={async () => { if (await call('POST', neu)) setNeu({ title: '', slug: '', template: 'offer' }) }}>Създай</button>
        <span style={{ fontSize: 13, marginLeft: 8 }}>{msg}</span>
      </div>
      {pages.map(p => (
        <div key={p.id} style={{ ...box, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ flex: '1 1 240px' }}>
            <b>{p.title}</b> <small>{p.status === 'published' ? '🟢 публикувана' : p.status === 'draft' ? '📝 чернова' : '📦 архив'}</small>
            <div style={{ fontSize: 12.5, color: '#6b7280' }}>/oferta/{p.slug} · 30 дни: {p.views} посещения, {p.requests} заявки</div>
          </div>
          <button style={btn} onClick={() => { setEdit(p); setMsg('') }}>Редактирай</button>
          <button style={btn} onClick={() => navigator.clipboard.writeText(`https://dennyangelow.com/oferta/${p.slug}`)}>Копирай линка</button>
          <button style={btn} onClick={() => call('POST', { title: `${p.title} (копие)`, slug: `${p.slug.slice(0, 50)}-${Date.now() % 10000}`, template: p.template, blocks: p.blocks })}>Дублирай</button>
          <button style={{ ...btn, color: '#b91c1c' }} onClick={() => { if (window.confirm(`Да изтрия „${p.title}“?`)) call('DELETE', undefined, `/api/landing?id=${p.id}`) }}>Изтрий</button>
        </div>
      ))}
    </div>
  )
}
