// lib/phone.ts — v1
// Български мобилен номер в един вид (0888123456). Непълен/невалиден → null.
export function mobilePhone(value: unknown): string | null {
  if (typeof value !== 'string') return null
  let d = value.replace(/\D/g, '')
  if (d.startsWith('00359')) d = '0' + d.slice(5)
  else if (d.startsWith('359')) d = '0' + d.slice(3)
  return /^0(8[789]|9[89])\d{7}$/.test(d) ? d : null
}
