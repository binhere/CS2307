import { proxyJson } from "@/lib/backend"

/**
 * Proxy for the data dashboard API (aggregate numbers only; the backend requires a signed-in user).
 * @param request - incoming request carrying the visitor's bearer token; no query parameters are used.
 * @returns the backend's envelope and status.
 */
export async function GET(request: Request) {
  return proxyJson(request, "/v1/monitoring")
}
