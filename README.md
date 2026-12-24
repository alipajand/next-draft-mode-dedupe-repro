# Draft Mode and request deduplication with Cache Components

Reproduction for [vercel/next.js discussion 91915](https://github.com/vercel/next.js/discussions/91915):
with `cacheComponents: true`, enabling Draft Mode makes a Strapi-backed page
issue far more upstream requests than the same page does without it.

No Strapi, credentials or network access are needed. A small HTTP server in
`mock-strapi/` stands in for Strapi and counts every request it receives.

## Run it

```bash
node scripts/run-version.mjs 16.5.3
```

That copies the app into `.runs/16.5.3/`, installs that Next.js version there,
runs `next build` and `next start` against the mock, and executes the tests.
Any published version works:

```bash
node scripts/run-version.mjs 16.2.1
```

```bash
node scripts/run-version.mjs canary
```

Print the tables from the saved results:

```bash
node scripts/report.mjs
```

Add `--dev` to run against `next dev` instead of a production build. The
persistence checks are not meaningful there; the request counts are.

Requires Node.js 22 or newer.

## What is in here

| Path | Purpose |
| --- | --- |
| `mock-strapi/server.mjs` | Content-types and page endpoints, draft/published content, request counters, an "edit" endpoint |
| `lib/strapi.js` | Uncached fetch helpers shared by every strategy |
| `lib/tree.jsx` | The component tree every route renders: concurrent duplicates, distinct ids, and sequential calls |
| `lib/strategies/*.js` | One `getPage(documentId)` implementation per approach |
| `lib/strategies/draft-aware.js` | The helper behind the recommended approach |
| `app/<strategy>/page.jsx` | One route per strategy |
| `app/limits/`, `app/api/limits/` | Where the recommended approach stops deduplicating |
| `test/harness.mjs` | Drives the app, reads the counters, evaluates the criteria |
| `test/acceptance.test.mjs` | Assertions for the recommended strategy and the negative controls |
| `results/` | Saved output of runs on 16.2.1, 16.3.7, 16.3.8, 16.4.6, 16.5.3, 16.6.0-canary.34, and `next dev` on 16.5.3 |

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

On 16.3.7 the strategies whose draft path runs through `'use cache'`
(`nested`, `nested-obj`, `react-cache-inside`, `pass-metadata`) also fail
`noDraftLeak` and `requestIsolation`: an anonymous request that overlaps a
preview is served the draft. That is the bug fixed in 16.3.8 by
[#99479](https://github.com/vercel/next.js/pull/99479).

In `next dev`, `fetch-memo` costs 18+9: fetch memoization did not deduplicate
there.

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

## Reading a `--dev` run

The test client sends `Cache-Control: no-cache`, which `next dev` treats as a
hard reload and answers with caches disabled. Anonymous request counts in a dev
run therefore say nothing about caching. The draft render counts are
comparable with production.
