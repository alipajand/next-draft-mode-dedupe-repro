// NEGATIVE CONTROL. Do not use. Every call reaches the network: passing a
// `signal` opts a fetch out of Next.js' request memoization, and nothing else
// wraps the calls. Request-isolated and always fresh, but never deduplicated.
import { draftMode } from 'next/headers'
import { fetchContentTypes, fetchPage } from '../strapi'

const unmemoized = () => ({
  cache: 'no-store',
  signal: new AbortController().signal,
})

export async function getPage(documentId) {
  const { isEnabled } = await draftMode()
  await fetchContentTypes(unmemoized())
  const contentTypes = await fetchContentTypes(unmemoized())
  return fetchPage(
    documentId,
    isEnabled ? 'draft' : 'published',
    contentTypes,
    unmemoized()
  )
}
