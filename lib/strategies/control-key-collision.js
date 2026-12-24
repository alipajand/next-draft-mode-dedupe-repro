// NEGATIVE CONTROL. Do not use. A request-scoped memo whose key leaves out the
// document id: correctly isolated between requests, but every caller in a
// render receives whichever document was asked for first.
import { cache } from 'react'
import { draftMode } from 'next/headers'
import { connection } from 'next/server'
import { fetchContentTypes, fetchPage } from '../strapi'

const slotThisRender = cache(() => ({}))

export async function getPage(documentId) {
  await connection()
  const { isEnabled } = await draftMode()
  const slot = slotThisRender()
  slot.page ??= fetchContentTypes({ cache: 'no-store' }).then((contentTypes) =>
    fetchPage(documentId, isEnabled ? 'draft' : 'published', contentTypes, {
      cache: 'no-store',
    })
  )
  return slot.page
}
