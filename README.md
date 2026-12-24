# Draft Mode and request deduplication with Cache Components

Reproduction for [vercel/next.js discussion 91915](https://github.com/vercel/next.js/discussions/91915):
with `cacheComponents: true`, enabling Draft Mode makes a Strapi-backed page
issue far more upstream requests than the same page does without it.

No Strapi instance and no credentials are needed. A small HTTP server in
`mock-strapi/` stands in for Strapi and counts every request it receives.
Installing Next.js needs access to the npm registry. After that, everything
runs on `127.0.0.1`.

## This is a test fixture

Do not deploy this application. It exists to be driven by the test suite on a
developer machine.

`/api/draft/enable`, `/api/draft/disable` and `/api/revalidate` accept requests
from anyone, with no secret, because the tests need to switch Draft Mode and
invalidate tags freely. On a real site, unauthenticated versions of these
routes would let any visitor read drafts and purge the cache. `test-token` is a
placeholder the mock checks for, not a credential.

## Run it

```bash
node scripts/run-version.mjs 16.5.3
```

That copies the app into `.runs/16.5.3/`, installs that Next.js version there,
runs `next build` and `next start` against the mock, and executes the tests.
Add `--dev` to run against `next dev` instead of a production build.

Print the tables from the saved results:

```bash
node scripts/report.mjs
```

### Versions

The suite has been run on these Next.js releases, and only these:

| Version | Why it is in the matrix |
| --- | --- |
| 16.2.1 | Current when the discussion was opened |
| 16.3.7 | Last release affected by [GHSA-3w37-wq28-93x7](https://github.com/vercel/next.js/security/advisories/GHSA-3w37-wq28-93x7) |
| 16.3.8 | First release with the fix |
| 16.4.6 | A release between the fix and the latest stable |
| 16.5.3 | Latest stable on 23 December 2026, also run with `next dev` |
| 16.6.0-canary.34 | Latest canary on 23 December 2026 |

Each of them has a lockfile in `locks/`, and the runner installs from it with
`npm ci`, so every package, direct or transitive, is the one the saved results
were produced with. `react` and `react-dom` are pinned to 19.3.1 in
`package.json`.

Any other version, or a dist-tag such as `canary`, is installed without a
lockfile and has not been tested:

```bash
node scripts/run-version.mjs canary
```

The result is filed under the exact version the tag resolved to, and the
requested and resolved versions are both recorded. The app uses
`cacheComponents`, `'use cache'` and `revalidateTag(tag, profile)`. Nothing
older than 16.2.1 has been tried.

Runs that recorded their environment used Node.js 24.22.1 and npm 12.2.3 on
macOS (arm64). The scripts use `import.meta.dirname`, which needs Node.js
20.11 or newer; nothing other than 24.22.1 has been run.

### Where results go

Each run writes to `results/<set>/`. `<set>` defaults to the UTC start time, so
a run never lands on top of an earlier one. To collect several runs in one
place, name the set:

```bash
node scripts/run-version.mjs 16.5.3 --set my-check
```

```bash
node scripts/report.mjs --set my-check
```

A result that already exists in a named set is replaced only with
`--overwrite`. The files directly in `results/` are the original runs and are
never written by the runner. [results/README.md](results/README.md) describes
each set.

Per run, `<version>.meta.json` records the requested and resolved Next.js
version, the installed `react` and `react-dom`, the React build bundled inside
`next`, Node.js, npm, platform, the commit of this repository, and every
installed package.

## What is in here

| Path | Purpose |
| --- | --- |
| `mock-strapi/server.mjs` | Content-types and page endpoints, draft/published content, request counters, an "edit" endpoint |
| `lib/strapi.js` | Uncached fetch helpers shared by every strategy |
| `lib/tree.jsx` | The component tree every route renders: concurrent duplicates, distinct ids, and sequential calls |
| `lib/strategies/*.js` | One `getPage(documentId)` implementation per approach |
| `lib/strategies/draft-aware.js` | The helper behind the recommended approach |
| `app/<strategy>/page.jsx` | One route per strategy |
| `app/limits/`, `app/api/limits/` | Where the recommended approach stops deduplicating, and how it matches arguments |
| `test/harness.mjs` | Drives the app, reads the counters, evaluates the criteria |
| `test/acceptance.test.mjs` | Assertions for the recommended strategy, its limits and the negative controls |
| `scripts/run-version.mjs` | Installs one Next.js version in isolation and runs everything against it |
| `locks/` | One `package-lock.json` per tested Next.js version |
| `results/` | Saved output, see [results/README.md](results/README.md) |

## Results

Upstream requests for one Draft Mode render, as content-types + pages, on
production builds. The ideal is 1+4.

| Strategy | 16.2.1 | 16.3.7 | 16.3.8 | 16.4.6 | 16.5.3 | 16.6.0-canary.34 |
| --- | --- | --- | --- | --- | --- | --- |
| `nested`: nested `'use cache'` | 4+4 | 2+4 | 2+4 | 2+4 | 2+4 | 2+4 |
| `nested-obj`: same, object argument | 9+9 | 3+5 | 3+5 | 3+5 | 3+5 | 3+5 |
| `react-cache-inside` | 4+4 | 4+4 | 4+4 | 4+4 | 4+4 | 4+4 |
| `react-cache-outside` | 1+4 | 1+4 | 1+4 | 1+4 | 1+4 | 1+4 |
| `fetch-memo` | 1+4 | 1+4 | 1+4 | 1+4 | 1+4 | 1+4 |
| `pass-metadata` | 1+4 | 1+4 | 1+4 | 1+4 | 1+4 | 1+4 |
| `split`, `split-obj` | 1+4 | 1+4 | 1+4 | 1+4 | 1+4 | 1+4 |
| `control-no-dedupe` | 16+8 | 16+8 | 16+8 | 16+8 | 16+8 | 16+8 |

In `next dev`, `fetch-memo` costs 18+9: fetch memoization did not deduplicate
there.

### 16.3.7 and the Draft Mode leak

On 16.3.7 the strategies whose draft path runs through `'use cache'`
(`nested`, `nested-obj`, `react-cache-inside`, `pass-metadata`) also fail
`noDraftLeak` and `requestIsolation`: an anonymous request that overlaps a
preview is served the draft. This is
[GHSA-3w37-wq28-93x7](https://github.com/vercel/next.js/security/advisories/GHSA-3w37-wq28-93x7)
(CVE-2026-94544). The GitHub Advisory Database lists `next` `>= 16.3.0, < 16.3.8`
as affected and 16.3.8 as the first patched version. It was fixed upstream by
[#99479](https://github.com/vercel/next.js/pull/99479), which first shipped in
16.4.0, and backported to 16.3.8 in
[bd9214f](https://github.com/vercel/next.js/commit/bd9214f9a32854a011bf5fe58e481dffe1bbf598),
the commit the advisory cites.

16.3.7 is in the matrix only to reproduce that leak under controlled
conditions. Do not use 16.3.0 to 16.3.7 with Draft Mode and Cache Components
(or `experimental.useCache`, which the advisory also names).

The suite checks one mechanism in one small app. A release that passes it,
16.2.1 included, has not been shown to be secure in any wider sense. For a
real site use a release that still receives security patches, at its latest
patch version.

## The component tree

Every strategy renders the same tree, so the counts are comparable:

- four sibling menu items asking for documents `a`, `b`, `c`, `a`
- a content block asking for `a`
- a component that awaits `a`, then `e`, then `a` again, one after the other
- `generateMetadata()` asking for `a`

Four distinct documents, nine calls. The cheapest correct draft render is one
content-types request and four page requests.

## The criteria

Each strategy is driven through the same sequence: anonymous requests, a
preview request, an edit, another preview, a tag revalidation, a second edit
and revalidation, then two previews and an anonymous request at the same
instant while a tag has just been invalidated.

| Criterion | Meaning |
| --- | --- |
| `freshDraft` | Each preview request shows the current draft |
| `dedupeMetadata` | One content-types request per preview render |
| `dedupeDocuments` | One request per document per preview render |
| `distinctIds` | Every slot shows the document it asked for |
| `persistentPublished` | Anonymous requests cause no upstream traffic and do not see unannounced edits |
| `tagInvalidation` | Revalidating `page/b` refreshes `b` and refetches nothing else |
| `noDraftLeak` | No anonymous response contains draft content |
| `requestIsolation` | Simultaneous previews share no upstream response, and neither shares one with an anonymous request |

Three routes exist only to prove the criteria can fail:
`control-no-dedupe` never deduplicates, `control-global-map` uses a
module-level `Map`, and `control-key-collision` memoizes per request but
leaves the document id out of the key.

## The helper and its arguments

`draftAware(published, draft)` in `lib/strategies/draft-aware.js` memoizes
draft calls with `React.cache` and nothing else. It is meant for primitive
arguments such as a document id:

- Equal primitives share one call. `1` and `'1'`, or `undefined` and `null`,
  are different calls.
- Objects, arrays and dates match only the same instance. A new object per
  call is fetched again each time, correctly but without sharing.
  `split-obj.js` shows the fix: unpack the object before the memoized call.
- A draft read that throws or rejects stays failed for the rest of that
  render.
- Calls with a different number of arguments are separate calls, and
  `draftAware()` itself must be called once, at module scope.

`/limits/memo-keys` pins each of these, and the test suite asserts them.

## Timing in the tests

Three steps depend on fixed delays, chosen against the mock's 40 ms response
time:

- The second and third requests of the concurrent burst start 10 ms after the
  first.
- Upstream counters are read once they have been unchanged for 150 ms.
- After an invalidation the route is requested twice, 300 ms apart, and the
  second response is used.

A late counter read or a slow regeneration shows up as a failed count. The
burst is different: if its requests did not overlap, the isolation checks
would pass without having tested anything. The mock numbers its responses in
order, so the suite asserts that the serial numbers of what the three
requests fetched during the burst interleave. None of these has been observed
to fail.

## Reading a `--dev` run

The test client sends `Cache-Control: no-cache`, which `next dev` treats as a
hard reload and answers with caches disabled. Anonymous request counts in a dev
run therefore say nothing about caching. The draft render counts are
comparable with production.
