// Loads one listing's details by id for pages that show several listings by id (saved listings,
// the comparison), telling "gone from the catalog" apart from "could not load".
import { fetchJson, HttpError, isAbortError, type ApiEnvelope } from "./http"

/** Result of loading one listing: shown, gone (removed or expired), or failed for another reason. */
export type ListingDetailsLoad<Listing> =
  | { status: "found"; listing: Listing }
  | { status: "missing" }
  | { status: "failed" }

/**
 * Fetches one listing through GET /api/properties/[id].
 * @param id - the listing id (or internal id; the backend accepts both).
 * @param signal - aborts the request, e.g. when the page leaves.
 * @returns "found" with the listing, "missing" when the backend has no active listing with that id,
 *   "failed" for any other error, or null when the request was aborted.
 */
export async function fetchListingDetails<Listing>(
  id: number,
  signal: AbortSignal,
): Promise<ListingDetailsLoad<Listing> | null> {
  try {
    const payload = await fetchJson<ApiEnvelope<Listing>>(`/api/properties/${id}`, { signal, cache: "no-store" })
    // The backend answers an unknown or inactive id with 200 and `data: null` rather than a 404.
    return payload?.data ? { status: "found", listing: payload.data } : { status: "missing" }
  } catch (error) {
    if (isAbortError(error)) return null
    return error instanceof HttpError && error.status === 404 ? { status: "missing" } : { status: "failed" }
  }
}
