// Отворен личен линк (/#p=...) → записва данните там, откъдето количката ги чете.
export async function applyPrefillLink(): Promise<void> {
  const hash = new URLSearchParams(window.location.hash.slice(1))
  const token = hash.get('p'), offer = hash.get('o'), card = hash.get('c')
  if (!token && !offer) return
  window.history.replaceState(null, '', window.location.pathname + window.location.search)
  if (offer && card) {
    // пакетът се слага в количката от OffersShowcase; същият линк не добавя два пъти в рамките на час
    try {
      const seen = `da_offer_added:${offer}:${card}`
      if (Date.now() - Number(localStorage.getItem(seen) || 0) > 3_600_000) {
        localStorage.setItem(seen, String(Date.now()))
        sessionStorage.setItem('da_pending_offer', JSON.stringify({ o: offer, c: card }))
        window.dispatchEvent(new Event('offer:pending'))
      }
    } catch {}
  }
  if (!token) return
  const get = (url: string, init?: RequestInit) =>
    fetch(url, { ...init, signal: AbortSignal.timeout(6000) }).then(r => r.ok ? r.json() : null)
  try {
    const d = await get('/api/prefill', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
    })
    if (!d) return
    const saved: Record<string, unknown> = { name: d.name || '', phone: d.phone || '', email: d.email || '', invoice: d.invoice || undefined }
    const write = () => localStorage.setItem('da_customer_v1', JSON.stringify(saved))
    write()
    // офисът: намираме същия град и офис в списъка на Еконт
    const city = (await get('/api/econt/cities'))?.cities?.find((c: any) => c.name === d.city)
    if (!city) return
    const list = await get(`/api/econt/offices?cityId=${city.id}&cityName=${encodeURIComponent(city.name)}`)
    const office = list?.offices?.find((o: any) => `Офис Еконт: ${o.name}, ${o.address}` === d.address)
    if (office) { saved.econt = { city, office }; write() }
  } catch {}   // при грешка клиентът просто попълва сам
}
