// The admin's icons by what they mean, so pages name a job rather than a drawing.
import {
  ArrowRightIcon, BellIcon, BriefcaseIcon, ChartBarIcon, ChatCircleTextIcon, CompassIcon, CouchIcon, DotsThreeIcon, FlowArrowIcon, GearSixIcon, GlobeIcon, HouseIcon, LinkSimpleIcon,
  ListChecksIcon, MagnifyingGlassIcon, PathIcon, PlusIcon, PulseIcon, BroadcastIcon, ShieldCheckIcon, SignOutIcon, StackIcon, StarIcon, StorefrontIcon, TagIcon, TargetIcon, ToteIcon, VideoCameraIcon, XIcon,
} from '@phosphor-icons/react/ssr'
import type { Icon as Drawn } from '@phosphor-icons/react'

const ICONS = {
  home: HouseIcon, tasks: ListChecksIcon, orders: ToteIcon, leads: ChatCircleTextIcon, careers: BriefcaseIcon, source: CompassIcon,
  website: GlobeIcon, business: ChartBarIcon, journeys: PathIcon, conversions: BroadcastIcon, google: TargetIcon, links: LinkSimpleIcon,
  products: CouchIcon, categories: TagIcon, layers: StackIcon, reviews: StarIcon, videos: VideoCameraIcon, status: PulseIcon, settings: GearSixIcon, access: ShieldCheckIcon,
  more: DotsThreeIcon, search: MagnifyingGlassIcon, bell: BellIcon, shop: StorefrontIcon, plus: PlusIcon, close: XIcon, next: ArrowRightIcon, signout: SignOutIcon, explore: FlowArrowIcon,
} satisfies Record<string, Drawn>
export type IconName = keyof typeof ICONS

export function Icon({ name, size = 18, className }: { name: IconName; size?: number; className?: string }) {
  const Drawing = ICONS[name]
  return <Drawing aria-hidden="true" size={size} className={className} />
}
