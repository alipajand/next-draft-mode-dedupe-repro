// Strategy 6: one public getPage(documentId) backed by two implementations.
//
//   published -> nested "use cache" functions, tagged, persistent
//   draft     -> React.cache() + uncached fetch, memoized for one request only
//
// The draft reads pass `cache: 'no-store'`, so nothing can persist them. The
// published reads are left to "use cache".
import { cacheTag } from 'next/cache'
import { fetchContentTypes, fetchPage } from '../strapi'
import { draftAware } from './draft-aware'

async function getPublishedContentTypes() {
  'use cache'
  cacheTag('content-types')
  return fetchContentTypes()
}

async function getPublishedPage(documentId) {
  'use cache'
  cacheTag(`page/${documentId}`)
  const contentTypes = await getPublishedContentTypes()
  return fetchPage(documentId, 'published', contentTypes)
}

const getContentTypes = draftAware(getPublishedContentTypes, () =>
  fetchContentTypes({ cache: 'no-store' })
)

export const getPage = draftAware(getPublishedPage, async (documentId) => {
  const contentTypes = await getContentTypes()
  return fetchPage(documentId, 'draft', contentTypes, { cache: 'no-store' })
})
