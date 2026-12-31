import type { MetadataRoute } from 'next'
import { getCabins } from '@/lib/data'
import { env } from '@/lib/env'

export const revalidate = 3600

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const url = env.canonicalUrl()
  const cabins = await getCabins().catch(() => [])
  return [
    { url, changeFrequency: 'weekly', priority: 1 },
    { url: `${url}/cabanas`, changeFrequency: 'weekly', priority: 0.9 },
    ...cabins.map((c) => ({ url: `${url}/cabanas/${c.slug}`, changeFrequency: 'weekly' as const, priority: 0.9, images: [c.cover_image.startsWith('http') ? c.cover_image : `${url}${c.cover_image}`] })),
    { url: `${url}/guia`, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${url}/condiciones`, changeFrequency: 'yearly', priority: 0.3 },
  ]
}
