#!/usr/bin/env node
// Usage: node scripts/report.mjs [version ...]
// Prints the request-count and criteria tables from results/<version>.json.
import fs from 'node:fs'
import path from 'node:path'

const dir = path.resolve(import.meta.dirname, '../results')
const versions = process.argv.slice(2).length
  ? process.argv.slice(2)
  : fs
      .readdirSync(dir)
      .filter((file) => /^\d.*\.json$/.test(file) && !/\.(build-requests|limits)\.json$/.test(file))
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

for (const version of versions) {
  const results = JSON.parse(fs.readFileSync(path.join(dir, `${version}.json`)))
  console.log(`\n## Next.js ${version}\n`)
  console.log(
    '| strategy | draft render: content-types | draft render: pages a/b/c/e | anonymous request | after revalidating `page/b`: content-types, pages a/b/c/e | ' +
      CRITERIA.map(([, short]) => short).join(' | ') +
      ' |'
  )
  console.log('|---|---|---|---|---|' + CRITERIA.map(() => '---').join('|') + '|')
  for (const { label, runs, criteria } of Object.values(results)) {
    const draft = runs.draft2.upstream
    const anonymous = runs.published2.upstream
    const invalidated = runs.published5.upstream
    console.log(
      `| ${label} | ${draft.contentTypes} | ${pages(draft, 'draft')} | ${anonymous.total} | ` +
        `${invalidated.contentTypes}, ${pages(invalidated, 'published')} | ` +
        CRITERIA.map(([key]) => (criteria[key] ? 'pass' : '**FAIL**')).join(' | ') +
        ' |'
    )
  }
}
