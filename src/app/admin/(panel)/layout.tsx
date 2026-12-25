import type { Metadata } from 'next'
import { requireAdmin } from '@/lib/admin-auth'
import { getAllCabinsAdmin } from '@/lib/data'
import { getSettings } from '@/lib/settings'
import { openErrorCount } from '../_lib/queries'
import { getNotices } from '@/lib/notices'
import { todayInChile } from '@/lib/dates'
import { signOut } from '../actions'
import { AdminProvider } from '../_components/admin-provider'
import { Shell } from '../_components/shell'

export const metadata: Metadata = { title: { default: 'Panel', template: '%s · Panel Altos de Cahuil' }, robots: { index: false } }

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdmin()
  const [cabins, settings, errorCount, notices] = await Promise.all([getAllCabinsAdmin(), getSettings(), openErrorCount().catch(() => null), getNotices().catch(() => [])])
  return (
    <AdminProvider
      times={{ checkIn: settings.check_in_from || '14:00', checkOut: settings.check_out_until || '12:00' }}
      cabins={cabins.map((c) => ({
        id: c.id,
        slug: c.slug,
        name: c.name,
        capacity: c.capacity,
        price_per_night: c.price_per_night,
        cleaning_fee: c.cleaning_fee,
        min_nights: c.min_nights,
      }))}
    >
      <Shell email={user.email ?? ''} signOut={signOut} errorCount={errorCount ?? 0} notices={notices} today={todayInChile()} noticeDays={settings.notice_days ?? 2}>
        {children}
      </Shell>
    </AdminProvider>
  )
}
