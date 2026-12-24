#!/usr/bin/env node
// Usage: node scripts/run-version.mjs [next-version] [--dev] [--set <name>] [--overwrite]
//
// Copies the app into an isolated directory, installs the requested Next.js
// version there, builds it against the mock Strapi, starts it, and runs the
// acceptance tests.
//
// Output goes to results/<set>/<resolved-version>[-dev].*. <set> defaults to
// the UTC start time, so a run never lands on top of an earlier one. Within a
// named set an existing result is replaced only with --overwrite.
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'

const root = path.resolve(import.meta.dirname, '..')
const startedAt = new Date().toISOString()
const args = process.argv.slice(2)
const usage = (message) => {
  console.error(
    `${message}\nUsage: node scripts/run-version.mjs [next-version] [--dev] [--set <name>] [--overwrite]`
  )
  process.exit(2)
}
const unknown = args.find(
  (arg) => arg.startsWith('--') && !['--dev', '--overwrite', '--set'].includes(arg)
)
if (unknown) usage(`unknown option ${unknown}`)
const setIndex = args.indexOf('--set')
const dev = args.includes('--dev')
const overwrite = args.includes('--overwrite')
const set = setIndex === -1 ? startedAt.replace(/[-:]|\.\d+/g, '') : args[setIndex + 1]
const [requestedArg, ...extra] = args.filter(
  (arg, index) => !arg.startsWith('--') && (setIndex === -1 || index !== setIndex + 1)
)
if (extra.length) usage(`unexpected argument ${extra[0]}`)

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json')))
const pins = manifest.dependencies
const requested = requestedArg ?? pins.next
const suffix = dev ? '-dev' : ''

if (!set || !/^\w[\w.-]*$/.test(set)) {
  usage('--set needs a name that starts with a letter or digit and uses only letters, digits, ".", "_" and "-"')
}

const runDir = path.join(
  process.env.RUNS_DIR ?? path.join(root, '.runs'),
  requested.replace(/[^\w.-]/g, '_') + suffix
)
const resultsDir = path.join(root, 'results', set)

// --- child processes -------------------------------------------------------
// Each child leads its own process group, so `next` and whatever it forks can
// be stopped together, on success, on failure and on a signal alike.
const children = new Set()
const ownGroup = process.platform !== 'win32'

function start(command, commandArgs, options) {
  const child = spawn(command, commandArgs, {
    stdio: 'inherit',
    detached: ownGroup,
    ...options,
  })
  children.add(child)
  child.exited = new Promise((resolve) => {
    child.once('error', (error) => {
      console.error(`could not start ${command}: ${error.message}`)
      resolve(1)
    })
    child.once('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)))
  }).then((code) => {
    children.delete(child)
    return code
  })
  return child
}

function signalGroup(child, signal) {
  try {
    if (ownGroup) process.kill(-child.pid, signal)
    else child.kill(signal)
  } catch {
    // already gone
  }
}

async function stopAll() {
  const running = [...children]
  for (const child of running) signalGroup(child, 'SIGTERM')
  await Promise.race([
    Promise.all(running.map((child) => child.exited)),
    new Promise((resolve) => setTimeout(resolve, 5000)),
  ])
  // Whatever is left in those groups, leader or not.
  for (const child of running) signalGroup(child, 'SIGKILL')
}

// The run's metadata file, once there is one. After a signal only the
// interruption is recorded: the steps it cut short must not be written down as
// failed builds or failed tests.
let record = null
let interrupted = null
const conclude = (outcome) => {
  if (record && !interrupted) record({ ...outcome, finishedAt: new Date().toISOString() })
}

let finishing
const finish = (code) => (finishing ??= stopAll().then(() => process.exit(code)))
const onSignal = (signal, code) => {
  if (!interrupted) {
    conclude({ outcome: `interrupted (${signal})` })
    interrupted = signal
  }
  finish(code)
}
process.on('SIGINT', () => onSignal('SIGINT', 130))
process.on('SIGTERM', () => onSignal('SIGTERM', 143))
process.on('SIGHUP', () => onSignal('SIGHUP', 129))
process.on('exit', () => children.forEach((child) => signalGroup(child, 'SIGKILL')))

// Runs a command to completion. With `capture`, its output is echoed and
// returned as well.
async function run(command, commandArgs, { capture, ...options } = {}) {
  const child = start(command, commandArgs, {
    ...options,
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  })
  let output = ''
  if (capture) {
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (chunk) => {
        output += chunk
        process.stdout.write(chunk)
      })
    }
  }
  return { code: await child.exited, output }
}

const freePort = () =>
  new Promise((resolve) => {
    const server = net.createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })

// Resolves once `url` answers; rejects if the server exits first.
async function ready(child, name, url) {
  let exitCode
  child.exited.then((code) => (exitCode = code))
  for (let i = 0; i < 240; i++) {
    if (exitCode !== undefined) {
      throw new Error(`${name} exited with code ${exitCode} before it was ready`)
    }
    try {
      await fetch(url)
      return
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
  }
  throw new Error(`timed out waiting for ${name} at ${url}`)
}

// --- recorded facts --------------------------------------------------------
const readJson = (file) => JSON.parse(fs.readFileSync(file))
const installedVersion = (name) => {
  try {
    return readJson(path.join(runDir, 'node_modules', name, 'package.json')).version
  } catch {
    return null
  }
}
// The App Router renders with the React build that ships inside `next`, not
// with the `react` package installed next to it.
const bundledVersion = (name) => {
  try {
    const file = path.join(
      runDir,
      'node_modules/next/dist/compiled',
      name,
      `cjs/${name}.production.js`
    )
    return fs.readFileSync(file, 'utf8').match(/exports\.version = "([^"]+)"/)?.[1] ?? null
  } catch {
    return null
  }
}
// Every package the lockfile lists that is on disk, with the version found
// on disk.
const installedTree = () => {
  try {
    const { packages } = readJson(path.join(runDir, 'package-lock.json'))
    return Object.fromEntries(
      Object.keys(packages)
        .filter((dir) => dir && fs.existsSync(path.join(runDir, dir, 'package.json')))
        .map((dir) => [
          dir.replace(/^node_modules\//, ''),
          readJson(path.join(runDir, dir, 'package.json')).version,
        ])
        .sort(([a], [b]) => a.localeCompare(b))
    )
  } catch {
    return null
  }
}
const git = (...gitArgs) => {
  const result = spawnSync('git', gitArgs, { cwd: root, encoding: 'utf8' })
  return result.status === 0 ? result.stdout.trim() : null
}
// Saved output must not carry this machine's directory layout. Paths show up
// as written, resolved through symlinks, and as file:// URLs in stack traces.
const localPaths = [
  [runDir, '<run-dir>'],
  [root, '<repo>'],
  [os.homedir(), '~'],
].flatMap(([dir, label]) => {
  let real = dir
  try {
    real = fs.realpathSync(dir)
  } catch {
    // not created yet
  }
  return [...new Set([real, dir])].flatMap((variant) => [
    [pathToFileURL(variant).href, `file://${label}`],
    [variant, label],
  ])
})
const withoutLocalPaths = (text) =>
  localPaths.reduce((result, [local, label]) => result.replaceAll(local, label), text)

async function main() {
  // 1. Isolated copy of the app with the requested Next.js version.
  fs.mkdirSync(runDir, { recursive: true })
  for (const entry of ['app', 'lib', '.next']) {
    fs.rmSync(path.join(runDir, entry), { recursive: true, force: true })
  }
  for (const entry of ['app', 'lib', 'next.config.mjs']) {
    fs.cpSync(path.join(root, entry), path.join(runDir, entry), { recursive: true })
  }

  const exact = /^\d+\.\d+\.\d+(-[\w.-]+)?$/.test(requested)
  const lockFile = path.join(root, 'locks', `${requested}.json`)
  const locked = exact && fs.existsSync(lockFile)
  const runLock = path.join(runDir, 'package-lock.json')
  // Written only after an install has finished, so a half-installed directory
  // is never taken for a complete one.
  const stampFile = path.join(runDir, '.installed')
  const stamp = JSON.stringify({
    next: requested,
    react: pins.react,
    'react-dom': pins['react-dom'],
    lock: locked ? createHash('sha256').update(fs.readFileSync(lockFile)).digest('hex') : null,
  })
  const upToDate =
    exact &&
    fs.existsSync(stampFile) &&
    fs.readFileSync(stampFile, 'utf8') === stamp &&
    installedVersion('next') === requested

  if (!upToDate) {
    fs.rmSync(stampFile, { force: true })
    fs.writeFileSync(
      path.join(runDir, 'package.json'),
      JSON.stringify(
        {
          name: manifest.name,
          private: true,
          type: 'module',
          dependencies: { ...pins, next: requested },
        },
        null,
        2
      )
    )
    let install
    if (locked) {
      // Every package, direct or transitive, exactly as in locks/<version>.json.
      fs.copyFileSync(lockFile, runLock)
      install = await run('npm', ['ci', '--no-audit', '--no-fund'], { cwd: runDir })
    } else {
      console.log(
        `No lockfile for next@${requested} in locks/: transitive dependencies are resolved now.`
      )
      fs.rmSync(runLock, { force: true })
      install = await run(
        'npm',
        [
          'install',
          '--save-exact',
          '--no-audit',
          '--no-fund',
          `next@${requested}`,
          `react@${pins.react}`,
          `react-dom@${pins['react-dom']}`,
        ],
        { cwd: runDir }
      )
    }
    if (install.code !== 0) return install.code
    fs.writeFileSync(stampFile, stamp)
  }

  const resolved = installedVersion('next')
  const label = resolved + suffix
  const file = (extension) => path.join(resultsDir, `${label}.${extension}`)

  // 2. Never write over an earlier result by accident.
  fs.mkdirSync(resultsDir, { recursive: true })
  const existing = fs.readdirSync(resultsDir).filter((name) => name.startsWith(`${label}.`))
  if (existing.length && !overwrite) {
    console.error(
      `results/${set}/ already holds ${label}. Choose another --set, or pass --overwrite.`
    )
    return 2
  }
  for (const name of existing) fs.rmSync(path.join(resultsDir, name))

  const commit = git('rev-parse', 'HEAD')
  const meta = {
    label,
    mode: dev ? 'next dev' : 'next build && next start',
    startedAt,
    requested: { next: requested, react: pins.react, 'react-dom': pins['react-dom'] },
    resolved: {
      next: resolved,
      react: installedVersion('react'),
      'react-dom': installedVersion('react-dom'),
      'react bundled in next': bundledVersion('react'),
      'react-dom bundled in next': bundledVersion('react-dom'),
    },
    runtime: {
      node: process.version,
      npm: spawnSync('npm', ['--version'], { encoding: 'utf8' }).stdout?.trim() || null,
      platform: process.platform,
      arch: process.arch,
    },
    lockfile: locked ? `locks/${requested}.json` : null,
    repro: commit && {
      commit,
      uncommittedChanges: git('status', '--porcelain', '--', '.', ':!results') !== '',
    },
    installed: installedTree(),
  }
  record = (extra) =>
    fs.writeFileSync(file('meta.json'), JSON.stringify({ ...meta, ...extra }, null, 2) + '\n')
  record({ outcome: 'started' })

  // 3. Mock Strapi, needed at build time as well: published pages prerender.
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
  const mock = start(process.execPath, [path.join(root, 'mock-strapi/server.mjs')], {
    env: { ...process.env, PORT: String(mockPort) },
    stdio: 'ignore',
  })
  await ready(mock, 'mock Strapi', `${MOCK_URL}/__admin/counters`)

  // 4. Build and start (or run the dev server).
  const next = path.join(runDir, 'node_modules/.bin/next')
  if (!dev) {
    const build = await run(next, ['build'], { cwd: runDir, env, capture: true })
    fs.writeFileSync(file('build.txt'), withoutLocalPaths(build.output))
    if (build.code !== 0) {
      conclude({ outcome: 'build failed' })
      return build.code
    }
    const { counters } = await fetch(`${MOCK_URL}/__admin/counters`).then((r) => r.json())
    fs.writeFileSync(file('build-requests.json'), JSON.stringify(counters, null, 2))
  }
  const app = start(next, [dev ? 'dev' : 'start', '-p', String(appPort), '-H', '127.0.0.1'], {
    cwd: runDir,
    env,
  })
  await ready(app, dev ? 'next dev' : 'next start', `${APP_URL}/api/draft/disable`)

  // 5. Acceptance tests.
  console.log(`\nNext.js ${resolved} (${meta.mode}), results in results/${set}/\n`)
  const tests = await run(
    process.execPath,
    ['--test', '--test-reporter=spec', path.join(root, 'test/acceptance.test.mjs')],
    {
      capture: true,
      env: {
        ...process.env,
        APP_URL,
        MOCK_URL,
        APP_MODE: dev ? 'dev' : 'production',
        RESULTS_FILE: file('json'),
      },
    }
  )
  fs.writeFileSync(file('test.txt'), withoutLocalPaths(tests.output))
  const count = (name) => Number(tests.output.match(new RegExp(`^ℹ ${name} (\\d+)$`, 'm'))?.[1] ?? NaN)
  conclude({
    outcome: tests.code === 0 ? 'tests passed' : 'tests failed',
    tests: { pass: count('pass'), fail: count('fail'), skipped: count('skipped') },
  })
  return tests.code
}

let exitCode = 1
try {
  exitCode = await main()
} catch (error) {
  console.error(error)
  conclude({ outcome: 'error', error: withoutLocalPaths(String(error?.message ?? error)) })
}
await finish(exitCode)
