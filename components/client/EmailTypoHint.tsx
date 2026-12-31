'use client'
// components/client/EmailTypoHint.tsx — v1
// „Имаш предвид …@gmail.com?“ под поле за имейл. Един клик поправя адреса.

import { suggestEmail } from '@/lib/email-typo'

export function EmailTypoHint({ email, onAccept }: { email: string; onAccept: (fixed: string) => void }) {
  const fixed = suggestEmail(email)
  if (!fixed) return null
  return (
    <div role="status" style={{ marginTop: 5, fontSize: 12, color: '#92400e', textAlign: 'left', width: '100%' }}>
      Имаш предвид{' '}
      <button type="button" onClick={() => onAccept(fixed)}
        style={{ background: 'none', border: 'none', padding: 0, color: '#166534', fontWeight: 800, textDecoration: 'underline', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, wordBreak: 'break-all' }}>
        {fixed}
      </button>
      ?
    </div>
  )
}
