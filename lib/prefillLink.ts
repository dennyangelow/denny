// Отворен личен линк (/#p=...) → записва данните там, откъдето количката ги чете.
export async function applyPrefillLink(): Promise<void> {
  const token = new URLSearchParams(window.location.hash.slice(1)).get('p')
  if (!token) return
  window.history.replaceState(null, '', window.location.pathname + window.location.search)
  const get = (url: string, init?: RequestInit) =>
    fetch(url, { ...init, signal: AbortSignal.timeout(6000) }).then(r => r.ok ? r.json() : null)
  try {
    const d = await get('/api/prefill', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
    })
    if (!d) return
    const saved: Record<string, unknown> = { name: d.name || '', phone: d.phone || '', email: '' }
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
