// Strategy 2: React.cache() used inside a persistent cache boundary.
import { cache } from 'react'
import { cacheTag } from 'next/cache'
import { draftMode } from 'next/headers'
import { fetchContentTypes, fetchPage } from '../strapi'

const getContentTypes = cache(() => fetchContentTypes({ cache: 'no-store' }))

export async function getPage(documentId) {
  'use cache'
  cacheTag(`page/${documentId}`, 'content-types')
  const { isEnabled } = await draftMode()
  await getContentTypes()
  const contentTypes = await getContentTypes()
  return fetchPage(documentId, isEnabled ? 'draft' : 'published', contentTypes, {
    cache: 'no-store',
  })
}
