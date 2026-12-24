// Known limit of the split strategy: when getPage() is called from inside
// someone else's "use cache" boundary, the draft memo lives in that boundary's
// isolated React.cache scope. Two cached parents means two scopes.
import { Suspense } from 'react'
import { getPage } from '../../../lib/strategies/split'

async function CachedParent({ slot }) {
  'use cache'
  const page = await getPage('a')
  return (
    <li
      data-slot={slot}
      data-doc="a"
      data-title={page.title}
      data-serial={page.serial}
      data-ct={page.ctSerial}
    >
      {page.title}
    </li>
  )
}

export default function Page() {
  return (
    <Suspense fallback={<p>…</p>}>
      <ul>
        <CachedParent slot="parent-1" />
        <CachedParent slot="parent-2" />
      </ul>
    </Suspense>
  )
}
