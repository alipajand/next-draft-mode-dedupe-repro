// Strategy 4: no wrapper of any kind. Deduplication relies only on Next.js'
// built-in memoization of identical GET fetches within a render.
import { draftMode } from 'next/headers'
import { fetchContentTypes, fetchPage } from '../strapi'

// Fetch Data Cache entries are keyed by URL and headers. This header keeps the
// two fetch-cache strategies in this repo from reading each other's entries.
const headers = { 'x-strategy': 'fetch-memo' }

const getContentTypes = () =>
  fetchContentTypes({
    cache: 'force-cache',
    next: { tags: ['content-types'] },
    headers,
  })

export async function getPage(documentId) {
  const { isEnabled } = await draftMode()
  await getContentTypes()
  const contentTypes = await getContentTypes()
  return fetchPage(documentId, isEnabled ? 'draft' : 'published', contentTypes, {
    cache: 'force-cache',
    next: { tags: [`page/${documentId}`] },
    headers,
  })
}
