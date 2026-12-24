// Known limit of the split strategy: React.cache() only memoizes while React
// is rendering. A Route Handler has no render, so repeated calls repeat.
import { getPage } from '../../../../lib/strategies/split'

export async function GET() {
  const first = await getPage('a')
  const second = await getPage('a')
  return Response.json({ titles: [first.title, second.title] })
}
