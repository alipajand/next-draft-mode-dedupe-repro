// Strategy 6b: `split` behind a public function that takes an options object.
// draftAware() matches objects by identity, so a fresh object on every call
// would never be shared. The object is unpacked to its primitive id before
// the memoized function is called, which makes this cost the same as `split`.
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

const getPageById = draftAware(getPublishedPage, async (documentId) => {
  const contentTypes = await getContentTypes()
  return fetchPage(documentId, 'draft', contentTypes, { cache: 'no-store' })
})

const getPageByOptions = ({ documentId }) => getPageById(documentId)

export const getPage = (documentId) => getPageByOptions({ documentId })
