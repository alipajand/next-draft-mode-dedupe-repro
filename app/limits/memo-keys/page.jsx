// Pins how draftAware() matches arguments and treats failures. The draft
// function returns a token that is unique per execution, so two calls show the
// same token only if they shared one execution. Nothing here touches Strapi.
import { Suspense } from 'react'
import { draftAware } from '../../../lib/strategies/draft-aware'

const probe = draftAware(
  async () => 'published',
  (value) => {
    const token = crypto.randomUUID()
    if (value === 'throws') throw new Error(token)
    if (value === 'rejects') return Promise.reject(new Error(token))
    // Still pending when the second of two simultaneous calls arrives.
    if (value === 'concurrent') return new Promise((resolve) => setTimeout(resolve, 20, token))
    return Promise.resolve(token)
  }
)

const run = (value) => probe(value).catch((error) => `error:${error.message}`)

async function Probes() {
  const date = new Date(0)
  const circular = {}
  circular.self = circular

  const calls = [
    ['string', 'a'],
    ['string-again', 'a'],
    ['undefined', undefined],
    ['null', null],
    ['nan', NaN],
    ['nan-again', NaN],
    ['infinity', Infinity],
    ['number', 1],
    ['numeric-string', '1'],
    ['bigint', 10n],
    ['bigint-again', 10n],
    ['date', date],
    ['date-as-string', date.toJSON()],
    ['object', { id: 'a' }],
    ['equal-object', { id: 'a' }],
    ['circular', circular],
    ['circular-again', circular],
    ['throws', 'throws'],
    ['throws-again', 'throws'],
    ['rejects', 'rejects'],
    ['rejects-again', 'rejects'],
  ]

  // One after the other, so every repeat starts after the first has finished.
  const results = []
  for (const [name, value] of calls) results.push([name, await run(value)])

  const concurrent = await Promise.all([run('concurrent'), run('concurrent')])
  results.push(['concurrent-1', concurrent[0]], ['concurrent-2', concurrent[1]])

  return (
    <ul>
      {results.map(([name, token]) => (
        <li key={name} data-probe={name} data-token={token}>
          {name}
        </li>
      ))}
    </ul>
  )
}

export default function Page() {
  return (
    <Suspense fallback={<p>…</p>}>
      <Probes />
    </Suspense>
  )
}
