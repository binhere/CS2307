import { proxyJson } from "@/lib/backend"

/**
 * Proxy for listings with a server-made vector, which the transfer script compares its own vectors
 * with before uploading (administrators only).
 * @param request - GET with the administrator's bearer token; an optional `limit` query parameter is passed on.
 * @returns the backend's envelope ({ model, passage_prefix, dimension, listings: [{ id, search_text, embedding }] }) and status.
 */
export async function GET(request: Request) {
  const limit = new URL(request.url).searchParams.get("limit")
  return proxyJson(request, `/v1/embeddings/reference${limit ? `?limit=${encodeURIComponent(limit)}` : ""}`)
}
