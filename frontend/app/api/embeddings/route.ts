import { proxyJson } from "@/lib/backend"

/**
 * Proxy for uploading listing vectors made on another machine (administrators only; used by
 * backend/scripts/transfer_embeddings.py, not by the site).
 * @param request - PUT with the administrator's bearer token and a body { model, vectors: [{ id, text_hash, embedding }] }.
 * @returns the backend's envelope ({ stored, skipped_ids }) and status: 401 signed out, 403 not an administrator.
 */
export async function PUT(request: Request) {
  return proxyJson(request, "/v1/embeddings")
}
