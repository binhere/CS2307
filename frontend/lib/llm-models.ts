// What the AI settings form's model list shows for a typed or saved model name. The provider's list
// comes from POST /api/llm/models; an empty model means the provider's default.

/** List entry that clears the model, so the backend uses the provider's default. */
export const DEFAULT_MODEL_CHOICE = "__default__"
/** List entry that reveals a text input for a model the list does not show. */
export const OTHER_MODEL_CHOICE = "__other__"

/**
 * Pick the list entry that represents the form's model.
 * @param model - the model name in the form ("" for the provider's default).
 * @param options - model ids the provider listed for the key.
 * @returns DEFAULT_MODEL_CHOICE for "", the model itself when listed, OTHER_MODEL_CHOICE otherwise
 *   (a name saved earlier or typed by hand), so its text input stays visible.
 */
export function modelChoiceFor(model: string, options: readonly string[]): string {
  const trimmed = model.trim()
  if (!trimmed) return DEFAULT_MODEL_CHOICE
  return options.includes(trimmed) ? trimmed : OTHER_MODEL_CHOICE
}

/**
 * Label of the default entry: name the default model only when the key can actually use it, so a
 * default the provider has since retired is not offered as if it worked.
 * @param defaultModel - the provider's default model from the provider catalog, if any.
 * @param options - model ids the provider listed for the key.
 * @returns e.g. "Mặc định (gemini-2.5-flash)", or "Mặc định của nhà cung cấp".
 */
export function defaultModelLabel(defaultModel: string | null | undefined, options: readonly string[]): string {
  return defaultModel && options.includes(defaultModel) ? `Mặc định (${defaultModel})` : "Mặc định của nhà cung cấp"
}
