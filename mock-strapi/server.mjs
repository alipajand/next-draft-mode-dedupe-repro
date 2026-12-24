// Minimal stand-in for a Strapi instance. No dependencies.
//
//   GET  /api/content-type-builder/content-types      -> schema ("feature flags")
//   GET  /api/pages/pages/:documentId?status=draft|published
//   GET  /__admin/counters                             -> request counters + log
//   POST /__admin/reset                                -> zero the counters
//   POST /__admin/reset-all                            -> zero counters and content versions
//   POST /__admin/bump[?id=a]                          -> simulate an edit (one doc or all)
//
// Every response carries a process-unique `serial`, so a test can tell whether
// two rendered values came from the same upstream response or from two.
import http from 'node:http'

const LATENCY_MS = Number(process.env.MOCK_LATENCY_MS ?? 40)
const DOCS = ['a', 'b', 'c', 'd', 'e']

let serial = 0
let counters = {}
let log = []
let versions = Object.fromEntries(DOCS.map((id) => [id, 1]))

const count = (key) => {
  counters[key] = (counters[key] ?? 0) + 1
}

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://mock')
  const { pathname } = url

  if (pathname === '/__admin/counters') {
    return send(res, 200, { counters, log })
  }
  if (pathname === '/__admin/reset') {
    counters = {}
    log = []
    return send(res, 200, { ok: true })
  }
  if (pathname === '/__admin/reset-all') {
    counters = {}
    log = []
    versions = Object.fromEntries(DOCS.map((id) => [id, 1]))
    return send(res, 200, { ok: true })
  }
  if (pathname === '/__admin/bump') {
    const id = url.searchParams.get('id')
    for (const doc of id ? [id] : DOCS) versions[doc] += 1
    return send(res, 200, { versions })
  }

  if (req.headers.authorization !== 'bearer test-token') {
    return send(res, 401, { error: 'unauthorized' })
  }

  const mySerial = ++serial
  log.push({ serial: mySerial, url: req.url })

  setTimeout(() => {
    if (pathname === '/api/content-type-builder/content-types') {
      count('content-types')
      return send(res, 200, {
        serial: mySerial,
        data: [
          { uid: 'plugin::pages.page', plugin: 'pages' },
          { uid: 'plugin::pagebuilder.section', plugin: 'pagebuilder' },
        ],
      })
    }

    const match = pathname.match(/^\/api\/pages\/pages\/([^/]+)$/)
    if (match) {
      const id = match[1]
      const status = url.searchParams.get('status') ?? 'published'
      if (!(id in versions)) return send(res, 404, { error: 'not found' })
      count(`page:${id}:${status}`)
      const marker = status === 'draft' ? 'DRAFT' : 'PUB'
      return send(res, 200, {
        data: {
          documentId: id,
          status,
          serial: mySerial,
          version: versions[id],
          // "DRAFT" must never show up in a response served without draft mode.
          title: `${marker}:${id}:v${versions[id]}`,
          populated: [...url.searchParams.keys()].filter((k) =>
            k.startsWith('populate')
          ),
        },
      })
    }

    send(res, 404, { error: 'not found' })
  }, LATENCY_MS)
})

const port = Number(process.env.PORT ?? 4010)
server.listen(port, '127.0.0.1', () => {
  console.log(`mock-strapi listening on http://127.0.0.1:${port}`)
})
