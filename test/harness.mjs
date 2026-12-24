// Drives a running app + mock Strapi and turns what it observes into numbers
// and pass/fail criteria. Phases run across all strategies in lockstep because
// the mock's content versions and the cache tags are shared between them.
const APP = process.env.APP_URL
const MOCK = process.env.MOCK_URL

export const STRATEGIES = [
  { name: 'nested', label: '1. nested "use cache"' },
  { name: 'nested-obj', label: '1b. nested "use cache", object argument' },
  { name: 'react-cache-inside', label: '2. React.cache inside "use cache"' },
  { name: 'react-cache-outside', label: '3. React.cache, no "use cache"' },
  { name: 'fetch-memo', label: '4. fetch memoization only' },
  { name: 'pass-metadata', label: '5. schema passed as argument' },
  { name: 'split', label: '6. split published / draft' },
  { name: 'split-obj', label: '6b. split published / draft, object argument' },
  // The draft-first visit is what lets the global map capture a draft and
  // serve it to the next anonymous visitor.
  { name: 'control-global-map', label: 'control: module-level Map', draftFirst: true },
  { name: 'control-no-dedupe', label: 'control: no deduplication' },
  { name: 'control-key-collision', label: 'control: memo key ignores the id' },
]

export const DOCS = ['a', 'b', 'c', 'e']
const SLOTS = 8

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const mock = (path, method = 'POST') =>
  fetch(MOCK + path, { method }).then((res) => res.json())

async function readCounters() {
  return (await mock('/__admin/counters', 'GET')).counters
}

// Wait until the upstream counters stop moving, so work that finishes after
// the response (cache writes, background regeneration) is still counted.
async function settledCounters() {
  let previous = JSON.stringify(await readCounters())
  for (let i = 0; i < 40; i++) {
    await sleep(150)
    const current = JSON.stringify(await readCounters())
    if (current === previous) return JSON.parse(current)
    previous = current
  }
  return JSON.parse(previous)
}

function summarize(counters) {
  const summary = { contentTypes: counters['content-types'] ?? 0, draft: {}, published: {} }
  for (const [key, value] of Object.entries(counters)) {
    const match = key.match(/^page:(.+):(draft|published)$/)
    if (match) summary[match[2]][match[1]] = value
  }
  const sum = (object) => Object.values(object).reduce((a, b) => a + b, 0)
  summary.draftTotal = sum(summary.draft)
  summary.publishedTotal = sum(summary.published)
  summary.total = summary.contentTypes + summary.draftTotal + summary.publishedTotal
  return summary
}

function parseSlots(html) {
  const slots = {}
  const pattern =
    /<li data-slot="([^"]+)" data-doc="([^"]+)" data-title="([^"]+)" data-serial="([^"]+)" data-ct="([^"]+)"/g
  for (const [, slot, doc, title, serial, ct] of html.matchAll(pattern)) {
    slots[slot] = { doc, title, serial: Number(serial), ct: Number(ct) }
  }
  return slots
}

function parseProbes(html) {
  const pattern = /<li data-probe="([^"]+)" data-token="([^"]+)"/g
  return Object.fromEntries([...html.matchAll(pattern)].map(([, name, token]) => [name, token]))
}

async function get(path, cookie) {
  const res = await fetch(APP + path, {
    headers: cookie ? { cookie } : {},
    cache: 'no-store',
  })
  const html = await res.text()
  return {
    status: res.status,
    body: res.headers.get('content-type')?.includes('json') ? html : undefined,
    // Set by generateMetadata(), a further consumer of document `a`.
    metadataTitle: html.match(/<title>([^<]*)<\/title>/)?.[1] ?? null,
    slots: parseSlots(html),
    probes: parseProbes(html),
    containsDraftMarker: html.includes('DRAFT'),
  }
}

// `reset` also empties the mock's request log, so afterwards the log holds
// exactly the upstream requests this measurement caused, in arrival order.
async function measured(request) {
  await mock('/__admin/reset')
  const response = await request()
  const upstream = summarize(await settledCounters())
  const { log } = await mock('/__admin/counters', 'GET')
  upstream.firstSerial = log.length ? log[0].serial : null
  upstream.lastSerial = log.length ? log.at(-1).serial : null
  return { ...response, upstream }
}

async function draftCookie() {
  const res = await fetch(APP + '/api/draft/enable', { cache: 'no-store' })
  const cookie = res.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .find((value) => value.startsWith('__prerender_bypass='))
  if (!cookie) throw new Error('draft mode cookie was not set')
  return cookie
}

const revalidate = (tag) =>
  fetch(`${APP}/api/revalidate?tag=${tag}`, { method: 'POST' })

// The first request after an invalidation may be answered with the stale copy
// while the route regenerates, so ask twice and keep the second answer.
async function regenerated(path) {
  await get(path)
  await sleep(300)
  return get(path)
}

const titles = (response, marker, version) =>
  Object.keys(response.slots).length === SLOTS &&
  Object.values(response.slots).every(
    ({ doc, title }) => title === `${marker}:${doc}:v${version}`
  )

export async function evaluateAll(strategies = STRATEGIES) {
  await mock('/__admin/reset-all')
  const cookie = await draftCookie()
  const runs = Object.fromEntries(strategies.map((s) => [s.name, {}]))
  const each = async (step) => {
    for (const strategy of strategies) {
      await step(runs[strategy.name], '/' + strategy.name, strategy)
    }
  }

  // Phase 0 (controls only): a draft visit before anyone else.
  await each(async (run, path, strategy) => {
    if (strategy.draftFirst) run.draft0 = await measured(() => get(path, cookie))
  })
  // Phase 1: anonymous visitors, content at v1.
  await each(async (run, path) => {
    run.published1 = await measured(() => get(path))
    run.published2 = await measured(() => get(path))
  })
  // Phase 2: first preview request.
  await each(async (run, path) => {
    run.draft1 = await measured(() => get(path, cookie))
  })
  // Phase 3: an editor saves every document (v2). No webhook fires.
  await mock('/__admin/bump')
  await each(async (run, path) => {
    run.draft2 = await measured(() => get(path, cookie))
    run.published3 = await measured(() => get(path))
  })
  // Phase 4: the webhook revalidates document `a`. The route regenerates, and
  // every cached function runs once in this server process. (The built-in
  // "use cache" handler is in-memory, so entries created by `next build` are
  // not there to be reused; this first regeneration also warms it.)
  await revalidate('page/a')
  await each(async (run, path) => {
    run.published4 = await measured(() => regenerated(path))
  })
  // Phase 5: another edit to every document (v3), then the webhook
  // revalidates only document `b`. Nothing else may be refetched.
  await mock('/__admin/bump')
  await revalidate('page/b')
  await each(async (run, path) => {
    run.published5 = await measured(() => regenerated(path))
  })
  // Phase 6: document `c` has just been invalidated, so the next anonymous
  // request has to regenerate it. That request arrives between two previews
  // that are loading the same document. If fills are shared across requests,
  // the anonymous visitor is handed a draft (or a preview is handed published
  // content), and the wrong copy can end up in the persistent cache.
  await each(async (run, path) => {
    await revalidate('page/c')
    run.concurrent = await measured(async () => {
      const first = get(path, cookie)
      await sleep(10)
      const [draftA, anonymous, draftB] = await Promise.all([
        first,
        get(path),
        get(path, cookie),
      ])
      return { draftA, draftB, anonymous }
    })
    run.afterBurst = await regenerated(path)
  })

  return Object.fromEntries(
    strategies.map((strategy) => [
      strategy.name,
      {
        ...strategy,
        runs: runs[strategy.name],
        criteria: judge(runs[strategy.name]),
        burstOverlapped: burstOverlapped(runs[strategy.name].concurrent),
      },
    ])
  )
}

// Every upstream response a rendered page was built from.
const serials = (response) =>
  new Set(Object.values(response.slots).flatMap(({ serial, ct }) => [serial, ct]))

// The isolation criteria mean nothing unless the three requests of the burst
// were in flight together. The mock numbers its responses in the order the
// requests arrive, so overlap shows as interleaved serials: each preview's
// first request precedes the other's last, and the anonymous request fetched
// something in between. Only responses fetched during the burst count; a page
// assembled from older responses proves nothing about timing.
function burstOverlapped({ draftA, draftB, anonymous, upstream }) {
  const { firstSerial, lastSerial } = upstream
  if (firstSerial === null) return false
  const during = (response) =>
    [...serials(response)].filter((serial) => serial >= firstSerial && serial <= lastSerial)
  const [a, b, other] = [during(draftA), during(draftB), during(anonymous)]
  if (!a.length || !b.length || !other.length) return false
  return (
    Math.min(...a) < Math.max(...b) &&
    Math.min(...b) < Math.max(...a) &&
    other.some((serial) => serial > Math.min(...a, ...b) && serial < Math.max(...a, ...b))
  )
}

function judge(run) {
  const anonymous = [
    run.published1,
    run.published2,
    run.published3,
    run.published4,
    run.published5,
    run.concurrent.anonymous,
    run.afterBurst,
  ]
  const drafts = [run.draft1, run.draft2]
  const everyResponse = [
    ...anonymous,
    ...drafts,
    run.concurrent.draftA,
    run.concurrent.draftB,
  ]
  const overlap = (a, b) => [...serials(a)].some((value) => serials(b).has(value))

  return {
    // Fresh draft content on every separate preview request.
    freshDraft: titles(run.draft1, 'DRAFT', 1) && titles(run.draft2, 'DRAFT', 2),
    // Identical metadata requests collapse to one per render.
    dedupeMetadata: drafts.every((d) => d.upstream.contentTypes === 1),
    // Each document is requested once per render, however often it is used.
    dedupeDocuments: drafts.every(
      (d) =>
        d.upstream.publishedTotal === 0 &&
        DOCS.every((doc) => d.upstream.draft[doc] === 1)
    ),
    // Every slot shows the document it asked for.
    distinctIds: everyResponse.every(
      (r) =>
        r.status === 200 &&
        Object.keys(r.slots).length === SLOTS &&
        Object.values(r.slots).every(({ doc, title }) => title.split(':')[1] === doc)
    ),
    // Published content is served from the cache: no upstream traffic, and an
    // unannounced edit does not show up.
    persistentPublished:
      run.published1.upstream.total === 0 &&
      run.published2.upstream.total === 0 &&
      run.published3.upstream.total === 0 &&
      titles(run.published3, 'PUB', 1),
    // Revalidating a tag replaces the stale document, and (once the cache is
    // warm) refetches that document only.
    tagInvalidation:
      Object.keys(run.published4.slots).length === SLOTS &&
      Object.values(run.published4.slots).every(
        ({ doc, title }) => doc !== 'a' || title === 'PUB:a:v2'
      ) &&
      Object.keys(run.published5.slots).length === SLOTS &&
      Object.values(run.published5.slots).every(({ doc, title }) =>
        doc === 'b'
          ? title === 'PUB:b:v3'
          : title === Object.values(run.published4.slots).find((s) => s.doc === doc).title
      ) &&
      run.published5.upstream.published.b === 1 &&
      ['a', 'c', 'e'].every((doc) => !run.published5.upstream.published[doc]) &&
      run.published5.upstream.contentTypes === 0 &&
      run.published5.upstream.draftTotal === 0,
    // No anonymous response ever contains draft content.
    noDraftLeak: anonymous.every((r) => !r.containsDraftMarker),
    // Simultaneous previews each fetch their own data and see current content.
    requestIsolation:
      titles(run.concurrent.draftA, 'DRAFT', 3) &&
      titles(run.concurrent.draftB, 'DRAFT', 3) &&
      !overlap(run.concurrent.draftA, run.concurrent.draftB) &&
      !overlap(run.concurrent.draftA, run.concurrent.anonymous) &&
      !overlap(run.concurrent.draftB, run.concurrent.anonymous),
  }
}

// Where the recommended strategy stops deduplicating. These are measurements,
// not criteria: each is one preview request and its upstream cost.
export async function evaluateLimits() {
  const cookie = await draftCookie()
  const probe = async (path) => {
    const { status, body, upstream } = await measured(() => get(path, cookie))
    return { status, body, upstream }
  }
  return {
    cachedParents: await probe('/limits/cached-parents'),
    routeHandler: await probe('/api/limits/route-handler'),
    // No upstream traffic: which calls shared one execution of the draft
    // function, read from the tokens the page renders.
    memoKeys: (await get('/limits/memo-keys', cookie)).probes,
  }
}
