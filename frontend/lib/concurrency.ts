// Runs many requests a few at a time: a page that loads every saved listing would otherwise fire
// them all at once, queueing behind the browser's per-host connection limit and loading the backend.

/**
 * Calls an async worker for every item with at most `limit` calls in flight, starting items in order.
 * @param items - the inputs, in order.
 * @param limit - the most calls running at once; below 1 (or not a number) counts as 1.
 * @param worker - called with each item and its index; it should catch its own per-item errors.
 * @param signal - optional; once aborted, no further item is started (running calls are left to
 *   the worker, which usually passes the same signal to fetch).
 * @returns the results in input order; an item never started because of the abort is undefined.
 * @throws the first error a worker throws, after the calls already running settle; items not yet
 *   started are then skipped.
 */
export async function mapWithConcurrency<Item, Result>(
  items: readonly Item[],
  limit: number,
  worker: (item: Item, index: number) => Promise<Result>,
  signal?: AbortSignal,
): Promise<(Result | undefined)[]> {
  const results: (Result | undefined)[] = new Array(items.length).fill(undefined)
  let nextIndex = 0
  let hasFailed = false
  let firstError: unknown = null

  const runQueue = async (): Promise<void> => {
    while (nextIndex < items.length && !hasFailed && !signal?.aborted) {
      const index = nextIndex
      nextIndex += 1
      try {
        results[index] = await worker(items[index], index)
      } catch (error) {
        if (!hasFailed) {
          hasFailed = true
          firstError = error
        }
      }
    }
  }

  const runnerCount = Math.min(Math.max(1, Math.floor(limit) || 1), items.length)
  await Promise.all(Array.from({ length: runnerCount }, runQueue))
  if (hasFailed) throw firstError
  return results
}
