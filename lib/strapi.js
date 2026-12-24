// Low-level Strapi access shared by every strategy. Nothing here caches or
// memoizes; each strategy decides how these calls are wrapped.

const apiUrl = () => process.env.STRAPI_URL
const authorization = { Authorization: 'bearer test-token' }

// Extra headers passed by a caller are merged with the token, not replaced.
const withAuth = (init) => ({
  ...init,
  headers: { ...authorization, ...init?.headers },
})

export const contentTypesUrl = () =>
  `${apiUrl()}/api/content-type-builder/content-types`

export const hasPlugin = (contentTypes, name) =>
  contentTypes.data.some(({ plugin }) => plugin.includes(name))

// Mirrors the discussion: the query string depends on the Strapi schema.
export function pageUrl(documentId, status, contentTypes) {
  const params = new URLSearchParams({ status })
  params.set('populate[image][fields][0]', 'id')
  if (hasPlugin(contentTypes, 'vehicles')) {
    params.set('populate[searchResultsPage][fields][0]', 'id')
  }
  if (hasPlugin(contentTypes, 'pagebuilder')) {
    params.set('populate[beforeContentSections][fields][0]', 'id')
    params.set('populate[afterContentSections][fields][0]', 'id')
  }
  return `${apiUrl()}/api/pages/pages/${documentId}?${params}`
}

export async function fetchContentTypes(init) {
  const res = await fetch(contentTypesUrl(), withAuth(init))
  if (!res.ok) throw new Error(`content-types: ${res.status}`)
  return res.json() // { serial, data }
}

export async function fetchPage(documentId, status, contentTypes, init) {
  const res = await fetch(
    pageUrl(documentId, status, contentTypes),
    withAuth(init)
  )
  if (!res.ok) throw new Error(`page ${documentId}: ${res.status}`)
  const { data } = await res.json()
  // ctSerial records which content-types response this page was built from.
  return { ...data, ctSerial: contentTypes.serial }
}
