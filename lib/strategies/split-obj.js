// Strategy 6b: `split`, called with a fresh options object every time. The
// helper keys its draft memo by the JSON of the arguments, so this must cost
// the same as passing a string.
import { cacheTag } from 'next/cache'
import { fetchContentTypes, fetchPage } from '../strapi'
import { draftAware } from './draft-aware'

async function getPublishedContentTypes() {
  'use cache'
  cacheTag('content-types')
  return fetchContentTypes({ cache: 'no-store' })
}

async function getPublishedPage({ documentId }) {
  'use cache'
  cacheTag(`page/${documentId}`)
  const contentTypes = await getPublishedContentTypes()
  return fetchPage(documentId, 'published', contentTypes, { cache: 'no-store' })
}

const getContentTypes = draftAware(getPublishedContentTypes, () =>
  fetchContentTypes({ cache: 'no-store' })
)

const getPageByOptions = draftAware(getPublishedPage, async ({ documentId }) => {
  const contentTypes = await getContentTypes()
  return fetchPage(documentId, 'draft', contentTypes, { cache: 'no-store' })
})

export const getPage = (documentId) => getPageByOptions({ documentId })
