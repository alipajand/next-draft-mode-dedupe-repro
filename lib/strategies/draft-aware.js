import { cache } from 'react'
import { draftMode } from 'next/headers'

// Pairs a persistent ("use cache") implementation with a request-memoized one
// and picks between them per call.
//
// The draft memo is a Map that React.cache() hands out once per render. It is
// created outside any cache boundary, lives in the render's own cache scope,
// and is dropped when the request ends. Nothing is stored at module level.
// Calls are keyed by the JSON of their arguments, so `{ documentId: 'a' }`
// passed as a fresh object each time still hits the memo, and the memo does
// not depend on the data source being `fetch`.
//
// Reading `isEnabled` is not a dynamic API: during prerendering it is simply
// `false`, so the published branch stays statically renderable.
//
// Call draftAware() once, at module scope. Arguments must be JSON-serialisable.
export function draftAware(published, draft) {
  const callsThisRender = cache(() => new Map())

  return async function (...args) {
    const { isEnabled } = await draftMode()
    if (!isEnabled) return published(...args)

    const calls = callsThisRender()
    const key = JSON.stringify(args)
    if (!calls.has(key)) calls.set(key, draft(...args))
    return calls.get(key)
  }
}
