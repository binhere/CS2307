"""The chat models a user's own key can use, listed live from the provider.

Model names change every few months (and old ones are shut down), so the settings page asks the
provider instead of a list kept in this repository. Every supported provider speaks the OpenAI
protocol, whose `GET /models` lists what the key may call; that list also holds embedding, speech,
image and moderation models, which the chat agent cannot use and which are left out here.
"""

from __future__ import annotations

from typing import Any, Iterable, List, Mapping

import openai

from src.services.llm.credentials import LlmCredentials

LIST_TIMEOUT_SECONDS = 15

# Parts of a model id that mark a model the chat agent cannot use: it does not answer chat
# completions (embeddings, speech, images, video, moderation) or answers only through another API.
NON_CHAT_MARKERS = (
    "embed", "tts", "whisper", "transcribe", "audio", "realtime", "speech", "image", "imagen",
    "dall-e", "sora", "veo", "lyria", "moderation", "guard", "aqa", "live", "computer-use",
    "codex", "search", "turbo-instruct", "babbage", "davinci",
)


def chat_model_ids(models: Iterable[Mapping[str, Any]]) -> List[str]:
    """Keep the chat models of a provider's model list.

    Args:
        models: Entries of `GET /models`, each with an "id"; OpenRouter entries also carry
            "supported_parameters", and only those listing "tools" are kept, because the chat
            agent calls tools.

    Returns:
        list: Unique model ids in alphabetical order, the "models/" prefix of Gemini ids removed.
    """
    model_ids = set()
    for model in models:
        model_id = str(model.get("id") or "").strip()
        if model_id.startswith("models/"):
            model_id = model_id[len("models/"):]
        if not model_id:
            continue
        parameters = model.get("supported_parameters")
        if isinstance(parameters, list) and "tools" not in parameters:
            continue
        lowered = model_id.lower()
        if any(marker in lowered for marker in NON_CHAT_MARKERS):
            continue
        model_ids.add(model_id)
    return sorted(model_ids, key=str.lower)


async def list_chat_models(credentials: LlmCredentials) -> List[str]:
    """Ask the provider which chat models the caller's key can use.

    Args:
        credentials: The caller's provider endpoint and key; the key is used for this request only.

    Returns:
        list: Chat model ids, as chat_model_ids returns them.

    Raises:
        openai.OpenAIError: When the provider refuses the key or cannot be reached; callers map it
            with credential_error_from_exception.
    """
    client = openai.AsyncOpenAI(
        api_key=credentials.api_key, base_url=credentials.base_url, timeout=LIST_TIMEOUT_SECONDS, max_retries=0,
    )
    try:
        entries = [model.model_dump() async for model in client.models.list()]
    finally:
        await client.close()
    return chat_model_ids(entries)
