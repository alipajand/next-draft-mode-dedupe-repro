// NEGATIVE CONTROL. Do not use. A module-level promise cache, as suggested in
// the sibling discussion. It dedupes perfectly and is wrong in every other
// way: entries outlive the request, so drafts leak into published responses
// and nothing is ever refreshed.
//
// `connection()` keeps this route out of the build-time prerender. Without it
// `next build` fails outright (HANGING_PROMISE_REJECTION), because the Map
// hands a promise from one prerender pass to code running in another.
import { draftMode } from 'next/headers'
import { connection } from 'next/server'
import { fetchContentTypes, fetchPage } from '../strapi'

const store = new Map()
const once = (key, load) => {
  if (!store.has(key)) store.set(key, load())
  return store.get(key)
}

const getContentTypes = () =>
  once('content-types', () => fetchContentTypes({ cache: 'no-store' }))

export async function getPage(documentId) {
  await connection()
  const { isEnabled } = await draftMode()
  return once(`page:${documentId}`, async () => {
    const contentTypes = await getContentTypes()
    return fetchPage(documentId, isEnabled ? 'draft' : 'published', contentTypes, {
      cache: 'no-store',
    })
  })
}
