import { redirect } from 'next/navigation'

/** Today became Home's "Needs doing" list and the Workstation behind it (Run 28). The address still works. */
export default function TodayPage() {
  redirect('/admin/workstation')
}
