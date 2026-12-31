// lib/email-typo.ts — v1
// Подсказка при сгрешен домейн на имейл (gmial.com → gmail.com).
// Само ПРЕДЛАГА — нищо не се поправя без клик. Списъкът е изричен, за да не
// пипа истински домейни (напр. gmx.com, mail.com).

const FIXES: Record<string, string[]> = {
  'gmail.com':   ['gmial.com', 'gmal.com', 'gmai.com', 'gamil.com', 'gnail.com', 'gmil.com', 'gmaill.com', 'gmail.co', 'gmail.cm', 'gmail.con', 'gmail.cmo', 'gmail.om', 'gmail.comm', 'gmail.vom', 'gmail.xom', 'gmail.bg', 'gmail.cim'],
  'abv.bg':      ['abv.gb', 'abv.bh', 'abv.bgg', 'abv.vg', 'abv.nb', 'abv.com', 'abb.bg', 'avb.bg', 'abv.bf', 'abv.bv'],
  'yahoo.com':   ['yaho.com', 'yahooo.com', 'yhoo.com', 'yahho.com', 'yahoo.con', 'yahoo.co', 'yahoo.cm'],
  'hotmail.com': ['hotmial.com', 'hotmai.com', 'hotmal.com', 'hotmail.con', 'hotmail.co'],
  'outlook.com': ['outlok.com', 'outlook.con', 'outlook.co'],
  'icloud.com':  ['iclod.com', 'icloud.con', 'icoud.com'],
  'mail.bg':     ['mail.bgg', 'mail.gb'],
}

const BY_TYPO = new Map<string, string>()
for (const [right, wrong] of Object.entries(FIXES)) wrong.forEach(w => BY_TYPO.set(w, right))

export function suggestEmail(email: string): string | null {
  const v = email.trim().toLowerCase()
  const at = v.lastIndexOf('@')
  if (at < 1) return null
  const right = BY_TYPO.get(v.slice(at + 1))
  return right ? `${v.slice(0, at)}@${right}` : null
}
