// Strategy 3: React.cache() with no "use cache" boundary at all. Persistence is
// left to the fetch Data Cache (`force-cache` + tags), as in the shortened
// example posted in the discussion.
import { cache } from 'react'
import { draftMode } from 'next/headers'
import { fetchContentTypes, fetchPage } from '../strapi'

// Fetch Data Cache entries are keyed by URL and headers. This header keeps the
// two fetch-cache strategies in this repo from reading each other's entries.
const headers = { 'x-strategy': 'react-cache-outside' }

const getContentTypes = cache(() =>
  fetchContentTypes({
    cache: 'force-cache',
    next: { tags: ['content-types'] },
    headers,
  })
)

export const getPage = cache(async (documentId) => {
  const { isEnabled } = await draftMode()
  await getContentTypes()
  const contentTypes = await getContentTypes()
  return fetchPage(documentId, isEnabled ? 'draft' : 'published', contentTypes, {
    cache: 'force-cache',
    next: { tags: [`page/${documentId}`] },
    headers,
  })
})
