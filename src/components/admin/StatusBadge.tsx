import { Pill } from '@/components/admin/kit/ui'
import type { Level } from '@/lib/admin/status'

const STYLE = { ok: { tone: 'good', label: 'OK' }, warn: { tone: 'action', label: 'Not set up yet' }, error: { tone: 'bad', label: 'Problem' } } as const

/** Colour plus words, so the state never depends on colour alone. */
export function StatusBadge({ level, label }: { level: Level; label?: string }) {
  return (
    <Pill dot tone={STYLE[level].tone}>
      {label ?? STYLE[level].label}
    </Pill>
  )
}
