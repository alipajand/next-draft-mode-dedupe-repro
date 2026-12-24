# Saved results

Each run of `scripts/run-version.mjs` produces, per Next.js version:

| File | Content |
| --- | --- |
| `<version>.json` | Every response and upstream count of the test sequence, and the criteria, per strategy |
| `<version>.limits.json` | The measurements for the known limits and the argument-matching probes |
| `<version>.build.txt` | Output of `next build` |
| `<version>.build-requests.json` | Upstream requests made during the build |
| `<version>.meta.json` | Requested and resolved versions, environment, commit, test counts (from the second set on) |
| `<version>.test.txt` | Output of the test run (from the second set on) |

A `-dev` suffix marks a run against `next dev`.

## The files directly in this directory: original runs, 23 December 2026

Produced by commit `3ca21fc`, the first version of this repository. In that
version `draftAware()` keyed its memo by `JSON.stringify(args)`, `split-obj`
passed its options object straight to the helper, and the published reads of
`split` passed `cache: 'no-store'`.

No environment was recorded when these runs were made. The following was read
afterwards from the run directories, which still existed:

| Next.js | `react`, `react-dom` installed | React bundled in `next` |
| --- | --- | --- |
| 16.2.1 | 19.3.1 | 19.3.0-canary-3f0b9e61-20260317 |
| 16.3.7 | 19.3.1 | 19.3.0-canary-cbb046ab-20260731 |
| 16.3.8 | 19.3.1 | 19.3.0-canary-cbb046ab-20260731 |
| 16.4.6 | 19.3.1 | 19.3.0-canary-278794d7-20261002 |
| 16.5.3 and its dev run | 19.3.1 | 19.3.0-canary-89d7b2b4-20261123 |
| 16.6.0-canary.34 | 19.3.1 | 19.3.0-canary-a1612768-20261130 |

- `package.json` asked for `react` and `react-dom` `^19.2.0` at the time, and
  npm resolved both to 19.3.1.
- Server code in the App Router runs on the React build bundled in `next`.
  A page that prints `version` from `react` showed the bundled version on
  16.2.1 and 16.5.3.
- The complete dependency trees are the lockfiles in `../locks/`. Each resolves
  the same versions and integrity hashes as the lockfile npm wrote in the
  corresponding run directory; only the `react` and `react-dom` ranges in the
  root entry were changed to the exact version.
- The platform was macOS on arm64, going by the installed binaries.
- The Node.js and npm versions were not recorded. The same machine reported
  Node.js 24.22.1 and npm 12.2.3 about an hour later.

Test outcomes, from the runner's terminal output, which is not kept here:

| Run | Passed | Failed | Skipped |
| --- | --- | --- | --- |
| 16.2.1 | 16 | 0 | 1 |
| 16.3.7 | 16 | 0 | 1 |
| 16.3.8 | 17 | 0 | 0 |
| 16.4.6 | 17 | 0 | 0 |
| 16.5.3 | 17 | 0 | 0 |
| 16.6.0-canary.34 | 17 | 0 | 0 |
| 16.5.3 `next dev` | 14 | 0 | 3 |

## `2026-12-24/`: rerun after the helper and runner changes

Produced by commit `ac75709` with a clean working tree, each version installed
from its lockfile with `npm ci`. Node.js 24.22.1, npm 12.2.3, macOS arm64.

| Run | Passed | Failed | Skipped |
| --- | --- | --- | --- |
| 16.2.1 | 21 | 0 | 1 |
| 16.3.7 | 21 | 0 | 1 |
| 16.3.8 | 22 | 0 | 0 |
| 16.4.6 | 22 | 0 | 0 |
| 16.5.3 | 22 | 0 | 0 |
| 16.6.0-canary.34 | 22 | 0 | 0 |
| 16.5.3 `next dev` | 19 | 0 | 3 |

The five additional tests are the four argument-matching tests and the check
that the concurrent burst overlapped. The skip on 16.2.1 and 16.3.7 is the
Route Handler limit, which cannot be measured where a prerendered handler
ignores Draft Mode. The dev skips are the production-only cache checks.

Compared with the original runs, on all six production builds and for every
strategy: the draft render counts, the anonymous request counts, the counts
after revalidating `page/b` and the set of failing criteria are the same. That
includes `split` and `split-obj`, whose code changed, and the 16.3.7 leak in
the four strategies that route drafts through `'use cache'`.

One number changed, in the dev run only: an anonymous request to `split-obj`
costs 2 content-types and 4 page requests, where it cost 3 and 5. `next dev`
answers the test client with caches disabled, so repeated calls are only
shared by the `React.cache` wrapper the compiler adds to `'use cache'`
functions, which matches arguments by identity. The published function used to
receive a new object per call and now receives the id as a string.
