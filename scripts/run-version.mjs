#!/usr/bin/env node
// Usage: node scripts/run-version.mjs [next-version] [--dev]
//
// Copies the app into an isolated directory, installs the requested Next.js
// version there, builds it against the mock Strapi, starts it, and runs the
// acceptance tests. Results land in results/<version>.json.
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const args = process.argv.slice(2)
const dev = args.includes('--dev')
const version =
  args.find((arg) => !arg.startsWith('--')) ??
  JSON.parse(fs.readFileSync(path.join(root, 'package.json'))).dependencies.next
const label = version + (dev ? '-dev' : '')
const runDir = path.join(process.env.RUNS_DIR ?? path.join(root, '.runs'), label)
const resultsDir = path.join(root, 'results')

const freePort = () =>
  new Promise((resolve) => {
    const server = net.createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })

async function waitFor(url, attempts = 120) {
  for (let i = 0; i < attempts; i++) {
    try {
      await fetch(url)
      return
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
  }
  throw new Error(`timed out waiting for ${url}`)
}

const children = []
const start = (command, commandArgs, options) => {
  const child = spawn(command, commandArgs, { stdio: 'inherit', ...options })
  children.push(child)
  return child
}
const stopAll = () => children.forEach((child) => child.kill('SIGTERM'))
process.on('exit', stopAll)
process.on('SIGINT', () => process.exit(130))

// 1. Isolated copy of the app with the requested Next.js version.
fs.mkdirSync(runDir, { recursive: true })
for (const entry of ['app', 'lib', '.next']) {
  fs.rmSync(path.join(runDir, entry), { recursive: true, force: true })
}
for (const entry of ['app', 'lib', 'next.config.mjs']) {
  fs.cpSync(path.join(root, entry), path.join(runDir, entry), { recursive: true })
}
if (!fs.existsSync(path.join(runDir, 'package.json'))) {
  fs.copyFileSync(path.join(root, 'package.json'), path.join(runDir, 'package.json'))
}
const installed = () => {
  try {
    const file = path.join(runDir, 'node_modules/next/package.json')
    return JSON.parse(fs.readFileSync(file)).version
  } catch {
    return null
  }
}
if (installed() !== version) {
  const install = spawnSync(
    'npm',
    ['install', `next@${version}`, '--save-exact', '--no-audit', '--no-fund'],
    { cwd: runDir, stdio: 'inherit' }
  )
  if (install.status !== 0) process.exit(install.status ?? 1)
}
const resolved = installed()

// 2. Mock Strapi, needed at build time as well: published pages prerender.
const mockPort = await freePort()
const appPort = await freePort()
const MOCK_URL = `http://127.0.0.1:${mockPort}`
const APP_URL = `http://127.0.0.1:${appPort}`
const env = {
  ...process.env,
  STRAPI_URL: MOCK_URL,
  NEXT_TELEMETRY_DISABLED: '1',
  NODE_ENV: dev ? 'development' : 'production',
}
start('node', [path.join(root, 'mock-strapi/server.mjs')], {
  env: { ...process.env, PORT: String(mockPort) },
  stdio: 'ignore',
})
await waitFor(`${MOCK_URL}/__admin/counters`)

// 3. Build and start (or run the dev server).
const next = path.join(runDir, 'node_modules/.bin/next')
fs.mkdirSync(resultsDir, { recursive: true })
if (!dev) {
  const build = spawnSync(next, ['build'], { cwd: runDir, env, encoding: 'utf8' })
  const output = build.stdout + build.stderr
  fs.writeFileSync(path.join(resultsDir, `${label}.build.txt`), output)
  process.stdout.write(output)
  if (build.status !== 0) process.exit(build.status ?? 1)
  const counters = await fetch(`${MOCK_URL}/__admin/counters`).then((r) => r.json())
  fs.writeFileSync(
    path.join(resultsDir, `${label}.build-requests.json`),
    JSON.stringify(counters.counters, null, 2)
  )
}
start(next, [dev ? 'dev' : 'start', '-p', String(appPort), '-H', '127.0.0.1'], {
  cwd: runDir,
  env,
})
await waitFor(`${APP_URL}/api/draft/disable`)

// 4. Acceptance tests.
console.log(`\nNext.js ${resolved} (${dev ? 'next dev' : 'next build && next start'})\n`)
const tests = spawnSync(
  process.execPath,
  ['--test', '--test-reporter=spec', path.join(root, 'test/acceptance.test.mjs')],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      APP_URL,
      MOCK_URL,
      APP_MODE: dev ? 'dev' : 'production',
      RESULTS_FILE: path.join(resultsDir, `${label}.json`),
    },
  }
)
stopAll()
process.exit(tests.status ?? 1)
