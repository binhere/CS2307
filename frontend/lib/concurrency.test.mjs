// Tests for mapWithConcurrency: results keep input order, the cap on calls in flight holds,
// an abort stops new calls and a worker error rejects.
// Run with: npm test (node --test, TypeScript sources loaded with --experimental-strip-types).
import assert from "node:assert/strict"
import { test } from "node:test"

const { mapWithConcurrency } = await import("./concurrency.ts")

/**
 * Resolves after a short delay, so calls overlap.
 * @param milliseconds - delay length.
 * @returns a promise resolved after the delay.
 */
function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

test("results keep the input order even when later calls finish first", async () => {
  const delays = [30, 5, 15, 1]
  const results = await mapWithConcurrency(delays, 2, async (delay, index) => {
    await wait(delay)
    return `${index}:${delay}`
  })
  assert.deepEqual(results, ["0:30", "1:5", "2:15", "3:1"])
})

test("never more than the limit runs at once", async () => {
  let running = 0
  let mostRunning = 0
  await mapWithConcurrency(Array.from({ length: 10 }, (_, index) => index), 3, async () => {
    running += 1
    mostRunning = Math.max(mostRunning, running)
    await wait(2)
    running -= 1
  })
  assert.equal(mostRunning, 3)
})

test("a limit below one runs one at a time", async () => {
  let running = 0
  let mostRunning = 0
  await mapWithConcurrency([1, 2, 3], 0, async () => {
    running += 1
    mostRunning = Math.max(mostRunning, running)
    await wait(1)
    running -= 1
  })
  assert.equal(mostRunning, 1)
})

test("an empty list resolves to an empty list", async () => {
  assert.deepEqual(await mapWithConcurrency([], 4, async () => 1), [])
})

test("an abort starts no further items", async () => {
  const controller = new AbortController()
  const started = []
  const results = await mapWithConcurrency(
    [0, 1, 2, 3, 4],
    1,
    async (item) => {
      started.push(item)
      if (item === 1) controller.abort()
      return item * 10
    },
    controller.signal,
  )
  assert.deepEqual(started, [0, 1])
  assert.deepEqual(results, [0, 10, undefined, undefined, undefined])
})

test("a worker error rejects and skips items not yet started", async () => {
  const started = []
  await assert.rejects(
    mapWithConcurrency([0, 1, 2, 3], 1, async (item) => {
      started.push(item)
      if (item === 1) throw new Error("boom")
      return item
    }),
    /boom/,
  )
  assert.deepEqual(started, [0, 1])
})
