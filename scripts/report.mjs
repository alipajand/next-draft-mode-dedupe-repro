#!/usr/bin/env node
// Usage: node scripts/report.mjs [--set <name>] [label ...]
//
// Prints the request-count and criteria tables for one set of results:
// results/<set>/, or without --set the original runs kept directly in
// results/. A label is a result's file name without ".json", for example
// 16.5.3, 16.5.3-dev or 16.6.0-canary.34.
import fs from 'node:fs'
import path from 'node:path'

const results = path.resolve(import.meta.dirname, '../results')
const args = process.argv.slice(2)
const setIndex = args.indexOf('--set')
const set = setIndex === -1 ? null : args[setIndex + 1]
if (setIndex !== -1 && (!set || set.startsWith('-'))) {
  console.error('--set needs the name of a directory in results/')
  process.exit(2)
}
const dir = set ? path.join(results, set) : results
const named = args.filter(
  (arg, index) => !arg.startsWith('--') && (setIndex === -1 || index !== setIndex + 1)
)

if (!fs.existsSync(dir)) {
  console.error(`no such result set: ${set}`)
  process.exit(2)
}

const labels = named.length
  ? named
  : fs
      .readdirSync(dir)
      .filter((file) => /\.json$/.test(file) && !/\.(build-requests|limits|meta)\.json$/.test(file))
      .map((file) => file.replace(/\.json$/, ''))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))

const CRITERIA = [
  ['freshDraft', 'fresh'],
  ['dedupeMetadata', 'meta×1'],
  ['dedupeDocuments', 'doc×1'],
  ['distinctIds', 'ids'],
  ['persistentPublished', 'persist'],
  ['tagInvalidation', 'tags'],
  ['noDraftLeak', 'no-leak'],
  ['requestIsolation', 'isolated'],
]

const pages = (upstream, kind) =>
  ['a', 'b', 'c', 'e'].map((doc) => upstream[kind][doc] ?? 0).join('/')

const readJson = (file) => JSON.parse(fs.readFileSync(path.join(dir, file)))

// Runs that left metadata but no results: failed builds, interrupted runs.
if (!named.length) {
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.meta.json'))) {
    const label = file.replace(/\.meta\.json$/, '')
    if (!labels.includes(label)) {
      console.log(`\n## Next.js ${label}\n\nNo results: ${readJson(file).outcome}.`)
    }
  }
}

for (const label of labels) {
  const strategies = readJson(`${label}.json`)
  console.log(`\n## Next.js ${label}\n`)

  if (fs.existsSync(path.join(dir, `${label}.meta.json`))) {
    const { requested, resolved, runtime, mode, tests, lockfile } = readJson(`${label}.meta.json`)
    console.log(
      `Requested next@${requested.next}, resolved ${resolved.next} (${mode}). ` +
        `React ${resolved.react} installed, ${resolved['react bundled in next']} bundled in next. ` +
        `Node.js ${runtime.node}, npm ${runtime.npm}, ${runtime.platform} ${runtime.arch}. ` +
        (lockfile ? `Installed from ${lockfile}. ` : 'No lockfile. ') +
        (tests ? `Tests: ${tests.pass} passed, ${tests.fail} failed, ${tests.skipped} skipped.` : '') +
        '\n'
    )
  } else {
    console.log('No environment metadata was recorded for this run. See results/README.md.\n')
  }

  console.log(
    '| strategy | draft render: content-types | draft render: pages a/b/c/e | anonymous request | after revalidating `page/b`: content-types, pages a/b/c/e | ' +
      CRITERIA.map(([, short]) => short).join(' | ') +
      ' |'
  )
  console.log('|---|---|---|---|---|' + CRITERIA.map(() => '---').join('|') + '|')
  for (const { label: strategy, runs, criteria } of Object.values(strategies)) {
    const draft = runs.draft2.upstream
    const anonymous = runs.published2.upstream
    const invalidated = runs.published5.upstream
    console.log(
      `| ${strategy} | ${draft.contentTypes} | ${pages(draft, 'draft')} | ${anonymous.total} | ` +
        `${invalidated.contentTypes}, ${pages(invalidated, 'published')} | ` +
        CRITERIA.map(([key]) => (criteria[key] ? 'pass' : '**FAIL**')).join(' | ') +
        ' |'
    )
  }
}

const sets = fs
  .readdirSync(results, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
if (sets.length) console.log(`\nResult sets: ${sets.join(', ')} (pass one with --set)`)
