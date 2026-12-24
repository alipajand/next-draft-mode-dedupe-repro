import { Suspense } from 'react'

// Every strategy renders this same tree, so request counts are comparable.
//
//   menu     a, b, c, a   four sibling components, called concurrently
//   content  a            a fifth concurrent consumer of the same document
//   late     a -> e -> a  sequential calls: `e` starts only after the first
//                         wave has settled, and the last `a` repeats a call
//                         that completed long before
//
// plus generateMetadata(), which reads `a` once more for the <title>.
//
// Distinct documents: a, b, c, e. Ideal upstream cost of one draft render:
// 1 content-types request + 4 page requests.
export function createPage(name, getPage) {
  async function Item({ slot, id }) {
    const page = await getPage(id)
    return <Row slot={slot} id={id} page={page} />
  }

  async function Late() {
    const first = await getPage('a')
    const second = await getPage('e')
    const third = await getPage('a')
    return (
      <ul>
        <Row slot="late-1" id="a" page={first} />
        <Row slot="late-2" id="e" page={second} />
        <Row slot="late-3" id="a" page={third} />
      </ul>
    )
  }

  return function Page() {
    return (
      <main data-strategy={name}>
        <Suspense fallback={<p>menu…</p>}>
          <ul>
            <Item slot="menu-1" id="a" />
            <Item slot="menu-2" id="b" />
            <Item slot="menu-3" id="c" />
            <Item slot="menu-4" id="a" />
          </ul>
        </Suspense>
        <Suspense fallback={<p>content…</p>}>
          <ul>
            <Item slot="content" id="a" />
          </ul>
        </Suspense>
        <Suspense fallback={<p>late…</p>}>
          <Late />
        </Suspense>
      </main>
    )
  }
}

function Row({ slot, id, page }) {
  return (
    <li
      data-slot={slot}
      data-doc={id}
      data-title={page.title}
      data-serial={page.serial}
      data-ct={page.ctSerial}
    >
      {page.title}
    </li>
  )
}

export function createMetadata(getPage) {
  return async function generateMetadata() {
    const page = await getPage('a')
    return { title: page.title }
  }
}
