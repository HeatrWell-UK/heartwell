'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { setProductShown } from '@/app/admin/(panel)/catalogue/actions'
import { askFirst } from '@/components/admin/kit/confirm'

/** Hide a product from the shop, or show it again, from the list. Asks before hiding: customers stop seeing it. */
export function ShowHideButton({ id, title, shown }: { id: string; title: string; shown: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          if (shown && !(await askFirst({ title: `Hide ${title}?`, body: 'Customers stop seeing it straight away. Its orders, photos and SKUs stay, and you can show it again at any time.', action: 'Hide it' }))) return
          setBusy(true)
          setProblem(null)
          const r = await setProductShown(id, !shown).catch(() => ({ ok: false as const, message: 'Couldn’t reach the server. Try again.' }))
          setBusy(false)
          if (!r.ok) return setProblem(r.message ?? 'That didn’t save. Try again.')
          router.refresh()
        }}
      >
        {busy ? 'Saving' : shown ? 'Hide' : 'Show'}
        <span className="sr-only"> {title}</span>
      </button>
      {problem && (
        <span role="alert" className="mt-1 block max-w-40 text-xs text-red-700">
          {problem}
        </span>
      )}
    </>
  )
}
