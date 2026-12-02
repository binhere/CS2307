import { proxyJson } from "@/lib/backend"

/**
 * Proxy for one page of listings without a vector (administrators only; used by
 * backend/scripts/transfer_embeddings.py).
 * @param request - GET with the administrator's bearer token; `after_id` and `limit` query parameters are passed on.
 * @returns the backend's envelope ({ model, passage_prefix, dimension, listings, next_after_id, remaining }) and status.
 */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams
  const forwarded = new URLSearchParams()
  for (const name of ["after_id", "limit"]) {
    const value = query.get(name)
    if (value) forwarded.set(name, value)
  }
  const suffix = forwarded.size ? `?${forwarded}` : ""
  return proxyJson(request, `/v1/embeddings/pending${suffix}`)
}
