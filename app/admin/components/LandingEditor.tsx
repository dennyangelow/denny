'use client'
// app/admin/components/LandingEditor.tsx v2 — списък със страници + редактор с жив преглед
import { useCallback, useEffect, useState } from 'react'
import { BLOCKS, TEMPLATES, type Block, type BlockType, type LandingPage } from '@/lib/landing'

type Row = LandingPage & { views: number; requests: number }
type Item = { slug: string; name: string }

const CSS = `.le{padding:14px}.le-card{background:#fff;border:1px solid #e5e7eb;border-radius:14px;padding:14px;margin-bottom:10px}
.le input[type=text],.le input:not([type]),.le textarea,.le select{width:100%;box-sizing:border-box;padding:10px;border:1.5px solid #e5e7eb;border-radius:9px;font:inherit;font-size:14px;margin-top:6px;background:#fff}
.le-btn{border:1.5px solid #e5e7eb;background:#fff;border-radius:9px;padding:8px 13px;font:inherit;font-size:13px;font-weight:700;cursor:pointer;color:#374151;text-decoration:none}
.le-btn.go{background:#16a34a;border-color:#16a34a;color:#fff}.le-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.le-split{display:grid;grid-template-columns:minmax(320px,440px) 1fr;gap:14px;align-items:start}
.le-bar{position:fixed;left:220px;right:0;bottom:0;z-index:40;margin:0;border-radius:0;box-shadow:0 -4px 16px rgba(0,0,0,.08)}@media(max-width:768px){.le-bar{left:0}}
.le-view{position:sticky;top:8px}.le-view iframe{display:block;height:78vh;border:1px solid #d1d5db;border-radius:14px;background:#fff;margin:0 auto}
@media(max-width:1100px){.le-split{grid-template-columns:1fr}.le-view{position:static}}`

export function LandingEditor() {
  const [pages, setPages] = useState<Row[]>([])
  const [items, setItems] = useState<{ products: Item[]; affiliate: Item[] }>({ products: [], affiliate: [] })
  const [edit, setEdit] = useState<Row | null>(null)
  const [open, setOpen] = useState(0)
  const [dirty, setDirty] = useState(false)
  const [version, setVersion] = useState(0)
  const [phone, setPhone] = useState(true)
  const [search, setSearch] = useState('')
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
  const change = (next: Row) => { setEdit(next); setDirty(true); setMsg('') }
  const setBlocks = (blocks: Block[]) => edit && change({ ...edit, blocks })
  const patch = (i: number, p: Partial<Block>) => edit && setBlocks(edit.blocks.map((b, j) => j === i ? { ...b, ...p } : b))
  const move = (i: number, d: number) => {
    if (!edit || !edit.blocks[i + d]) return
    const b = [...edit.blocks];[b[i], b[i + d]] = [b[i + d], b[i]]; setBlocks(b); setOpen(i + d)
  }
  const save = async (status = edit?.status) => {
    if (!edit || !status) return
    const next = { ...edit, status }
    if (await call('PATCH', next)) {
      // ако междувременно си писал още, новият текст остава и ще се запише след малко
      setEdit(cur => { if (cur === edit) { setDirty(false); return next } return cur && { ...cur, status: next.status } })
      setVersion(v => v + 1)
    }
  }
  // черновата се записва сама 1 секунда след последната промяна; публикуваната — само с бутона
  useEffect(() => {
    if (!edit || !dirty) return
    const t = edit.status === 'published' ? null : setTimeout(() => save(), 1000)
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save() } }
    window.addEventListener('keydown', key)
    return () => { if (t) clearTimeout(t); window.removeEventListener('keydown', key) }
  }, [edit, dirty]) // eslint-disable-line react-hooks/exhaustive-deps

  const upload = async (i: number, file?: File) => {
    if (!file) return
    setMsg('Качвам снимката…')
    const fd = new FormData(); fd.append('file', file); fd.append('folder', 'marketing')
    const r = await fetch('/api/uploads', { method: 'POST', body: fd })
    const d = await r.json().catch(() => ({}))
    if (r.ok && d.url) patch(i, { image: d.url }); else setMsg(d.error || 'Снимката не се качи')
  }
  const openEditor = (p: Row) => { setEdit(p); setOpen(0); setDirty(false); setMsg(''); window.scrollTo({ top: 0 }) }

  if (edit) return (
    <div className="le" style={{ paddingBottom: 90 }}>
      <style>{CSS}</style>
      <div className="le-card le-row le-bar">
        <button className="le-btn" onClick={() => { if (!dirty || window.confirm('Имаш незаписани промени. Да изляза ли?')) setEdit(null) }}>← Всички страници</button>
        <b style={{ flex: 1 }}>/oferta/{edit.slug} {edit.status === 'published' ? '🟢' : '📝'}</b>
        <span style={{ fontSize: 13 }}>{msg || (dirty ? '● Незаписани промени' : '')}</span>
        <button className="le-btn" onClick={() => save()}>💾 Запази</button>
        <button className="le-btn go" onClick={() => save(edit.status === 'published' ? 'draft' : 'published')}>{edit.status === 'published' ? 'Свали от сайта' : '🚀 Публикувай'}</button>
      </div>
      <div className="le-split">
        <div>
          <input aria-label="Име на страницата" value={edit.title} onChange={e => change({ ...edit, title: e.target.value })} style={{ marginBottom: 10 }} />
          {edit.blocks.map((b, i) => {
            const def = BLOCKS[b.type], on = open === i
            const list = (b.body || '').split('\n').map(l => { const [a, ...r] = l.split('|'); return [a, r.join('|')] })
            const setList = (l: string[][]) => patch(i, { body: l.map(p => `${p[0].replace(/[|\n]/g, ' ')}|${p[1].replace(/\n/g, ' ')}`).join('\n') })
            return (
              <div key={i} className="le-card" style={on ? { borderColor: '#16a34a' } : undefined}>
                <div className="le-row">
                  <button className="le-btn" style={{ flex: 1, textAlign: 'left', border: 'none' }} aria-expanded={on} onClick={() => { setOpen(on ? -1 : i); setSearch('') }}>
                    {def.icon} {def.name} <small style={{ color: '#9ca3af' }}>{(b.title || '').slice(0, 28)}</small>
                  </button>
                  <button className="le-btn" aria-label="Нагоре" onClick={() => move(i, -1)}>↑</button>
                  <button className="le-btn" aria-label="Надолу" onClick={() => move(i, 1)}>↓</button>
                  <button className="le-btn" aria-label="Изтрий блока" onClick={() => { if (window.confirm(`Да махна „${def.name}“?`)) setBlocks(edit.blocks.filter((_, j) => j !== i)) }}>🗑</button>
                </div>
                {on && <>
                  {def.note && <p style={{ fontSize: 13, color: '#6b7280' }}>{def.note}</p>}
                  {def.title && <input placeholder="Заглавие" value={b.title || ''} onChange={e => patch(i, { title: e.target.value })} />}
                  {def.body && <textarea style={{ minHeight: 90 }} placeholder={def.body} value={b.body || ''} onChange={e => patch(i, { body: e.target.value })} />}
                  {def.pairs && <>
                    {list.map((p, j) => (
                      <div key={j} style={{ borderLeft: '3px solid #d1fae5', paddingLeft: 8, marginTop: 10 }}>
                        <input placeholder={def.pairs![0]} value={p[0]} onChange={e => setList(list.map((x, k) => k === j ? [e.target.value, x[1]] : x))} />
                        <textarea placeholder={def.pairs![1]} value={p[1]} onChange={e => setList(list.map((x, k) => k === j ? [x[0], e.target.value] : x))} />
                        <button className="le-btn" onClick={() => setList(list.filter((_, k) => k !== j))}>Махни</button>
                      </div>
                    ))}
                    <button className="le-btn" style={{ marginTop: 8 }} onClick={() => setList([...list.filter(p => p[0] || p[1]), ['', '']])}>+ Добави {def.pairs[0].toLowerCase()}</button>
                  </>}
                  {def.image && <div className="le-row" style={{ marginTop: 8 }}>
                    {b.image && <img src={b.image} alt="" style={{ height: 60, borderRadius: 8 }} />}
                    <label className="le-btn">📷 {b.image ? 'Смени' : 'Качи'} снимка<input type="file" accept="image/*" hidden onChange={e => upload(i, e.target.files?.[0])} /></label>
                    {b.image && <button className="le-btn" onClick={() => patch(i, { image: '' })}>Махни</button>}
                  </div>}
                  {def.button && <input placeholder="Текст на бутона" value={b.button || ''} onChange={e => patch(i, { button: e.target.value })} />}
                  {(b.type === 'products' || b.type === 'affiliate') && <>
                    <input placeholder="🔎 Търси продукт" value={search} onChange={e => setSearch(e.target.value)} />
                    <p style={{ fontSize: 12.5 }}>Избрани: {b.slugs?.length || 0}</p>
                    <div style={{ maxHeight: 220, overflowY: 'auto' }}>
                      {items[b.type].filter(p => p.name.toLowerCase().includes(search.toLowerCase())).map(p => (
                        <label key={p.slug} style={{ display: 'flex', gap: 8, fontSize: 14, padding: '5px 0' }}>
                          <input type="checkbox" checked={!!b.slugs?.includes(p.slug)} onChange={e => patch(i, { slugs: e.target.checked ? [...(b.slugs || []), p.slug] : (b.slugs || []).filter(s => s !== p.slug) })} /> {p.name}
                        </label>
                      ))}
                    </div>
                  </>}
                </>}
              </div>
            )
          })}
          <div className="le-card">
            <b style={{ fontSize: 13 }}>+ Добави блок</b>
            <div className="le-row" style={{ marginTop: 8 }}>
              {(Object.keys(BLOCKS) as BlockType[]).map(t => <button key={t} className="le-btn" onClick={() => { setBlocks([...edit.blocks, { ...(Object.values(TEMPLATES).flatMap(x => x.blocks).find(x => x.type === t) || { type: t, title: BLOCKS[t].name }) }]); setOpen(edit.blocks.length) }}>{BLOCKS[t].icon} {BLOCKS[t].name}</button>)}
            </div>
          </div>
        </div>
        <div className="le-view">
          <div className="le-row" style={{ justifyContent: 'center', marginBottom: 8 }}>
            <button className={`le-btn${phone ? ' go' : ''}`} onClick={() => setPhone(true)}>📱 Телефон</button>
            <button className={`le-btn${phone ? '' : ' go'}`} onClick={() => setPhone(false)}>🖥 Компютър</button>
            <a className="le-btn" href={`/oferta/${edit.slug}?da_internal=1`} target="_blank" rel="noreferrer">Отвори ↗</a>
          </div>
          <iframe key={version} title="Преглед" src={`/oferta/${edit.slug}?da_internal=1`} style={{ width: phone ? 390 : '100%', maxWidth: '100%' }} />
          <p style={{ fontSize: 12, textAlign: 'center', color: '#6b7280' }}>{edit.status === 'published' ? 'Страницата е на живо: промените влизат след „Запази“.' : 'Черновата се записва сама.'}</p>
        </div>
      </div>
    </div>
  )

  return (
    <div className="le">
      <style>{CSS}</style>
      <div className="le-card">
        <b>➕ Нова страница</b>
        <input placeholder="Име (напр. Пролетна оферта)" value={neu.title} onChange={e => setNeu({ ...neu, title: e.target.value })} />
        <input placeholder="Адрес на латиница (proletna-oferta)" value={neu.slug} onChange={e => setNeu({ ...neu, slug: e.target.value.toLowerCase().replace(/\s+/g, '-') })} />
        <select value={neu.template} onChange={e => setNeu({ ...neu, template: e.target.value })}>
          {Object.entries(TEMPLATES).map(([k, t]) => <option key={k} value={k}>{t.name}</option>)}
        </select>
        <div className="le-row" style={{ marginTop: 8 }}>
          <button className="le-btn go" onClick={async () => { if (await call('POST', neu)) setNeu({ title: '', slug: '', template: 'offer' }) }}>Създай</button>
          <span style={{ fontSize: 13 }}>{msg}</span>
        </div>
      </div>
      {pages.map(p => (
        <div key={p.id} className="le-card le-row">
          <div style={{ flex: '1 1 240px' }}>
            <b>{p.title}</b> <small>{p.status === 'published' ? '🟢 публикувана' : p.status === 'draft' ? '📝 чернова' : '📦 архив'}</small>
            <div style={{ fontSize: 12.5, color: '#6b7280' }}>/oferta/{p.slug} · 30 дни: {p.views} посещения, {p.requests} заявки{p.views ? ` (${Math.round(100 * p.requests / p.views)}%)` : ''}</div>
          </div>
          <button className="le-btn go" onClick={() => openEditor(p)}>✏️ Редактирай</button>
          <button className="le-btn" onClick={() => { navigator.clipboard.writeText(`https://dennyangelow.com/oferta/${p.slug}`); setMsg('✓ Линкът е копиран') }}>🔗 Линк</button>
          <button className="le-btn" onClick={() => call('POST', { title: `${p.title} (копие)`, slug: `${p.slug.slice(0, 50)}-${Date.now() % 10000}`, template: p.template, blocks: p.blocks })}>⧉ Копие</button>
          <button className="le-btn" style={{ color: '#b91c1c' }} onClick={() => { if (window.confirm(`Да изтрия „${p.title}“?`)) call('DELETE', undefined, `/api/landing?id=${p.id}`) }}>🗑</button>
        </div>
      ))}
    </div>
  )
}
