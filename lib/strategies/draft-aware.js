import { cache } from 'react'
import { draftMode } from 'next/headers'

// Returns one function that calls `published` normally and `draft` when Draft
// Mode is enabled. Draft calls are memoized by React.cache, which means for
// the current render only: nothing is stored at module level, and nothing
// outlives the request.
//
// Arguments: pass primitives (a document id, a locale, a page number).
// React.cache compares each argument the way a Map compares keys, so 'a'
// matches 'a', while 1 and '1', or undefined and null, are different calls.
// An object, array or Date matches only the very same instance. A new object
// on every call is therefore never shared: the result is still correct, it is
// just fetched again. Unpack it to primitives first, as split-obj.js does.
//
// Call draftAware() once, at module scope: React.cache keys its memo by the
// wrapped function, so a wrapper created per call would share nothing. Calls
// with a different number of arguments, such as f('a') and f('a', undefined),
// are also separate.
//
// Failures are memoized like results: if `draft` throws or its promise
// rejects, later calls with the same arguments in this render get the same
// error.
export function draftAware(published, draft) {
  const draftOncePerRender = cache(draft)

  return async function (...args) {
    const { isEnabled } = await draftMode()
    return isEnabled ? draftOncePerRender(...args) : published(...args)
  }
}
