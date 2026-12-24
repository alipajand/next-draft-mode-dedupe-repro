// Run through scripts/run-version.mjs, which builds the app, starts it next to
// the mock Strapi, and sets APP_URL / MOCK_URL / RESULTS_FILE.
import { before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { evaluateAll, evaluateLimits, DOCS } from './harness.mjs'

const RECOMMENDED = 'split'
// `next dev` has no prerendered pages and no build cache to persist, so the
// persistence checks only apply to a production build.
const production = process.env.APP_MODE !== 'dev'
const productionOnly = { skip: production ? false : 'production build only' }
let results
let limits

before(async () => {
  results = await evaluateAll()
  limits = await evaluateLimits()
  if (process.env.RESULTS_FILE) {
    fs.writeFileSync(process.env.RESULTS_FILE, JSON.stringify(results, null, 2))
    fs.writeFileSync(
      process.env.RESULTS_FILE.replace(/\.json$/, '.limits.json'),
      JSON.stringify(limits, null, 2)
    )
  }
})

describe(`recommended strategy (${RECOMMENDED})`, () => {
  const criterion = (name) => () =>
    assert.equal(results[RECOMMENDED].criteria[name], true, name)

  test('fresh draft content on every preview request', criterion('freshDraft'))
  test('one metadata request per draft render', criterion('dedupeMetadata'))
  test('one request per document per draft render', criterion('dedupeDocuments'))
  test('distinct document ids resolve to their own content', criterion('distinctIds'))
  test('published content stays persistently cached', productionOnly, criterion('persistentPublished'))
  test('revalidating a tag refreshes exactly that document', productionOnly, criterion('tagInvalidation'))
  test('no draft content in anonymous responses', criterion('noDraftLeak'))
  test('simultaneous requests are isolated', criterion('requestIsolation'))

  test('a draft render costs exactly 1 metadata + 4 document requests', () => {
    for (const run of ['draft1', 'draft2']) {
      const { upstream } = results[RECOMMENDED].runs[run]
      assert.equal(upstream.contentTypes, 1)
      assert.deepEqual(upstream.draft, Object.fromEntries(DOCS.map((d) => [d, 1])))
      assert.equal(upstream.total, 5)
    }
  })

  test('generateMetadata() sees the same draft as the page', () => {
    const { draft2 } = results[RECOMMENDED].runs
    assert.equal(draft2.metadataTitle, 'DRAFT:a:v2')
  })

  test('the same holds behind a public function that takes an options object', () => {
    const { criteria, runs } = results['split-obj']
    const { persistentPublished, tagInvalidation, ...requestScoped } = criteria
    assert.deepEqual(new Set(Object.values(requestScoped)), new Set([true]))
    if (production) assert.ok(persistentPublished && tagInvalidation)
    assert.equal(runs.draft1.upstream.total, 5)
  })

  test('the simultaneous requests really overlapped', () => {
    // Otherwise the isolation criterion above would have passed untested.
    assert.equal(results[RECOMMENDED].burstOverlapped, true)
    assert.equal(results['split-obj'].burstOverlapped, true)
  })

  test('two simultaneous previews cost exactly twice one preview', productionOnly, () => {
    const { upstream } = results[RECOMMENDED].runs.concurrent
    assert.equal(upstream.contentTypes, 2)
    assert.equal(upstream.draftTotal, 8)
    // The anonymous request in the burst regenerates the invalidated `c` only.
    assert.deepEqual(upstream.published, { c: 1 })
  })
})

// Not failures: the boundaries of the recommended strategy, pinned so that a
// change in either direction is noticed.
describe('known limits of the recommended strategy', () => {
  test('called inside two cached parents: one fetch per parent', () => {
    assert.equal(limits.cachedParents.status, 200)
    assert.equal(limits.cachedParents.upstream.contentTypes, 2)
    assert.equal(limits.cachedParents.upstream.draft.a, 2)
  })

  test('called twice in a Route Handler: no memoization', (t) => {
    assert.equal(limits.routeHandler.status, 200)
    if (!limits.routeHandler.body.includes('DRAFT')) {
      // Next.js <= 16.3.7 answers a prerendered GET handler with published
      // content even when the Draft Mode cookie is present.
      return t.skip('this Next.js version does not apply Draft Mode here')
    }
    assert.equal(limits.routeHandler.upstream.contentTypes, 2)
    assert.equal(limits.routeHandler.upstream.draft.a, 2)
  })
})

// How draftAware() matches arguments. The first version of the helper keyed
// its memo by JSON.stringify(args): undefined, null, NaN and Infinity were one
// entry, a Date shared an entry with its ISO string, BigInt and circular
// arguments threw, and a thrown error was not memoized.
describe('draftAware() argument matching', () => {
  const token = (name) => {
    const value = limits.memoKeys[name]
    assert.ok(value, `no token rendered for "${name}"`)
    return value
  }
  const shared = (a, b) => assert.equal(token(a), token(b), `${a} and ${b} should share one call`)
  const separate = (a, b) => assert.notEqual(token(a), token(b), `${a} and ${b} must not share a call`)
  const succeeded = (name) => assert.doesNotMatch(token(name), /^error:/, `${name} failed`)

  test('equal primitives share one call, sequentially and concurrently', () => {
    shared('string', 'string-again')
    shared('nan', 'nan-again')
    shared('bigint', 'bigint-again')
    shared('concurrent-1', 'concurrent-2')
    for (const name of ['string', 'nan', 'bigint', 'concurrent-1']) succeeded(name)
  })

  test('different primitives never share a call', () => {
    const names = ['undefined', 'null', 'nan', 'infinity', 'number', 'numeric-string', 'string']
    for (const name of names) succeeded(name)
    assert.equal(new Set(names.map(token)).size, names.length)
  })

  test('objects match by identity, not by content', () => {
    separate('date', 'date-as-string')
    separate('object', 'equal-object')
    shared('circular', 'circular-again')
    for (const name of ['date', 'object', 'circular']) succeeded(name)
  })

  test('a failure is memoized for the render, thrown or rejected', () => {
    assert.match(token('throws'), /^error:/)
    assert.match(token('rejects'), /^error:/)
    shared('throws', 'throws-again')
    shared('rejects', 'rejects-again')
    separate('throws', 'rejects')
  })
})

// The criteria are only worth something if they can fail. Each control breaks
// one property on purpose and must be caught.
describe('negative controls', () => {
  test('missing deduplication is detected', () => {
    const { criteria, runs } = results['control-no-dedupe']
    assert.equal(criteria.dedupeMetadata, false)
    assert.equal(criteria.dedupeDocuments, false)
    assert.ok(runs.draft1.upstream.contentTypes > 1)
    // ...while the properties it does have are still recognised.
    assert.equal(criteria.freshDraft, true)
    assert.equal(criteria.noDraftLeak, true)
    assert.equal(criteria.requestIsolation, true)
    // Nothing is cached either, and both cache criteria say so.
    assert.equal(criteria.persistentPublished, false)
    assert.equal(criteria.tagInvalidation, false)
  })

  test('a memo key that ignores the document id is detected', () => {
    const { criteria } = results['control-key-collision']
    assert.equal(criteria.distinctIds, false, 'a slot showed the wrong document')
  })

  test('a process-global cache is detected', () => {
    const { criteria } = results['control-global-map']
    assert.equal(criteria.noDraftLeak, false, 'draft leaked to an anonymous visitor')
    assert.equal(criteria.freshDraft, false, 'preview kept serving the first copy')
    assert.equal(criteria.requestIsolation, false, 'requests shared one response')
  })
})
