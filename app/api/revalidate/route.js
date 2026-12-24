import { revalidateTag } from 'next/cache'

// Stand-in for a Strapi webhook. `expire: 0` expires the tag immediately
// instead of serving stale content while revalidating.
export async function POST(request) {
  const tag = new URL(request.url).searchParams.get('tag')
  revalidateTag(tag, { expire: 0 })
  return Response.json({ revalidated: tag })
}
