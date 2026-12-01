// Tests for the session-check rule: only a 401 ends a session; aborts, network errors and server
// failures leave the stored token alone.
// Run with: npm test (node --test, TypeScript sources loaded with --experimental-strip-types).
import assert from "node:assert/strict"
import { test } from "node:test"

const { classifySessionCheck } = await import("./auth-session.ts")

test("a 2xx answer confirms the session", () => {
  assert.equal(classifySessionCheck(200), "signed-in")
})

test("only a 401 rejects the stored token", () => {
  assert.equal(classifySessionCheck(401), "rejected")
})

test("aborts, network errors and server failures keep the token", () => {
  for (const status of [null, 403, 404, 429, 500, 502, 503]) {
    assert.equal(classifySessionCheck(status), "unknown", `status ${status}`)
  }
})
