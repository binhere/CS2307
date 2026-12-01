// Tests for the AI settings form's model list: which entry a model name selects, and how the
// default entry is labelled.
// Run with: npm test (node --test, TypeScript sources loaded with --experimental-strip-types).
import assert from "node:assert/strict"
import { test } from "node:test"

const { DEFAULT_MODEL_CHOICE, OTHER_MODEL_CHOICE, defaultModelLabel, modelChoiceFor } = await import("./llm-models.ts")

const OPTIONS = ["gemini-9-flash", "gemini-9-pro"]

test("an empty model selects the provider's default", () => {
  assert.equal(modelChoiceFor("", OPTIONS), DEFAULT_MODEL_CHOICE)
  assert.equal(modelChoiceFor("   ", OPTIONS), DEFAULT_MODEL_CHOICE)
})

test("a listed model selects itself, an unlisted one keeps its text input", () => {
  assert.equal(modelChoiceFor("gemini-9-pro", OPTIONS), "gemini-9-pro")
  assert.equal(modelChoiceFor("my-fine-tune", OPTIONS), OTHER_MODEL_CHOICE)
})

test("the default entry names the default model only when the key can use it", () => {
  assert.equal(defaultModelLabel("gemini-9-flash", OPTIONS), "Mặc định (gemini-9-flash)")
  assert.equal(defaultModelLabel("gemini-2.5-flash", OPTIONS), "Mặc định của nhà cung cấp")
  assert.equal(defaultModelLabel(null, OPTIONS), "Mặc định của nhà cung cấp")
})
