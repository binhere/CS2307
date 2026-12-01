import { proxyJson } from "@/lib/backend"

/**
 * Proxy for the list of chat models the caller's own key can use.
 * @param request - POST carrying the X-LLM-* headers (provider, key, base URL for the custom provider).
 * @returns the backend's envelope ({ provider, models }) and status.
 */
export async function POST(request: Request) {
  return proxyJson(request, "/v1/llm/models")
}
