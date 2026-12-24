// Strategy 5: the maintainer's suggestion. The schema is read outside the
// cached page function and passed in as an argument. Here that is done by a
// thin uncached wrapper so callers still write `getPage(documentId)`.
import { cacheTag } from 'next/cache'
import { draftMode } from 'next/headers'
import { fetchContentTypes, fetchPage } from '../strapi'

async function getContentTypes() {
  'use cache'
  cacheTag('content-types')
  return fetchContentTypes({ cache: 'no-store' })
}

async function getPageWithSchema(documentId, contentTypes) {
  'use cache'
  cacheTag(`page/${documentId}`)
  const { isEnabled } = await draftMode()
  return fetchPage(documentId, isEnabled ? 'draft' : 'published', contentTypes, {
    cache: 'no-store',
  })
}

export async function getPage(documentId) {
  return getPageWithSchema(documentId, await getContentTypes())
}
