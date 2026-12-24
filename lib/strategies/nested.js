// Strategy 1: nested "use cache" functions. This is the architecture from the
// discussion: getPage is cached and calls a cached getContentTypes itself.
import { cacheTag } from 'next/cache'
import { draftMode } from 'next/headers'
import { fetchContentTypes, fetchPage } from '../strapi'

async function getContentTypes() {
  'use cache'
  cacheTag('content-types')
  return fetchContentTypes({ cache: 'no-store' })
}

// Called twice per page, like `hasPlugin('vehicles')` / `hasPlugin('pagebuilder')`.
const schema = async () => getContentTypes()

export async function getPage(documentId) {
  'use cache'
  cacheTag(`page/${documentId}`)
  const { isEnabled } = await draftMode()
  await schema()
  const contentTypes = await schema()
  return fetchPage(documentId, isEnabled ? 'draft' : 'published', contentTypes, {
    cache: 'no-store',
  })
}
