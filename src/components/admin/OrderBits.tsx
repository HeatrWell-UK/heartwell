import { StagePill } from '@/components/admin/kit/OrderRows'
import { Pill, type Tone } from '@/components/admin/kit/ui'
import { isStatus, STATUS_LABEL } from '@/lib/admin/orders'

export function OrderStatusBadge({ status, className }: { status: string; className?: string }) {
  return <StagePill status={status} label={isStatus(status) ? STATUS_LABEL[status] : status} className={className} />
}

const TONE = { plain: 'quiet', test: 'quiet', warn: 'action', source: 'info', hold: 'quiet' } as const satisfies Record<string, Tone>

export function Tag({ children, tone = 'plain' }: { children: React.ReactNode; tone?: keyof typeof TONE }) {
  return <Pill tone={TONE[tone]}>{children}</Pill>
}

export const SOURCE_LABEL: Record<string, string> = { website: 'Website', whatsapp: 'WhatsApp', phone: 'Phone' }
