'use client'

import { PageError } from '@/components/admin/kit/states'

export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <PageError error={error} retry={reset} />
}
