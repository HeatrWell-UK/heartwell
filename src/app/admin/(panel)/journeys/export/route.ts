// The event explorer's rows as a CSV: the same filters as the screen. Codes and
// a short one-way key per visit, never a name, phone or address. Admins only.
import { NextResponse } from 'next/server'
import { getAdmin } from '@/lib/auth/admin'
import { eventsCsv } from '@/lib/admin/journey-explorer'
import { loadJourneyEvents } from '@/lib/admin/load-journey-explorer'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  if (!(await getAdmin())) return new NextResponse(null, { status: 403 })
  const report = await loadJourneyEvents(Object.fromEntries(new URL(request.url).searchParams)).catch(() => null)
  if (!report) return NextResponse.json({ error: 'The events could not be read.' }, { status: 502 })
  return new NextResponse(eventsCsv(report.rows), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="journey-events-${new Date().toISOString().slice(0, 10)}.csv"`, 'Cache-Control': 'private, no-store' },
  })
}
