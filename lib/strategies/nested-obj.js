// Strategy 1b: identical to `nested`, but the cached function takes an options
// object. A fresh object per call defeats the reference-equality memo that
// wraps every "use cache" function, which is the more common real-world shape.
import { cacheTag } from 'next/cache'
import { draftMode } from 'next/headers'
import { fetchContentTypes, fetchPage } from '../strapi'

async function getContentTypes() {
  'use cache'
  cacheTag('content-types')
  return fetchContentTypes({ cache: 'no-store' })
}

async function getPageByOptions({ documentId }) {
  'use cache'
  cacheTag(`page/${documentId}`)
  const { isEnabled } = await draftMode()
  await getContentTypes()
  const contentTypes = await getContentTypes()
  return fetchPage(documentId, isEnabled ? 'draft' : 'published', contentTypes, {
    cache: 'no-store',
  })
}

export const getPage = (documentId) => getPageByOptions({ documentId })
