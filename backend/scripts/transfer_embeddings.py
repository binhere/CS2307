#!/usr/bin/env python3
"""Embed the site's listings that have no vector on this machine, then upload the vectors.

Why: the server's embedding service may run on a small CPU share, where a listing takes about a minute;
a backlog of thousands takes days there and half an hour on a laptop. The site's /api/embeddings
routes (administrators only) hand out the listings without a vector and store uploaded vectors.

Before uploading anything the script checks that this machine embeds like the server:
  1. the local Ollama version and the model's digest match deploy/embedding/Dockerfile;
  2. listings the server already embedded, embedded again here, give the same vectors
     (cosine similarity at least --minimum-similarity).

Input: the site's address, an administrator's username (password from TRANSFER_PASSWORD or a prompt),
and a local Ollama with the same model, e.g. the "embedding" service of docker-compose.
Output: progress lines on stdout; vectors stored on the site. Running it again continues where it
stopped: the site only hands out listings that still have no vector.

Usage (from the repository root):
    python3 backend/scripts/transfer_embeddings.py --site http://localhost:3000 --username owner
"""

from __future__ import annotations

import argparse
import getpass
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional

REPOSITORY_ROOT = Path(__file__).resolve().parents[2]
EMBEDDING_DOCKERFILE = REPOSITORY_ROOT / "deploy" / "embedding" / "Dockerfile"
USER_AGENT = "cs2307-embedding-transfer/1.0"
NETWORK_ATTEMPTS = 4


class TransferError(RuntimeError):
    """A check failed or the site refused a request; the message says which and why."""


def request_json(method: str, url: str, body: Optional[dict] = None, token: Optional[str] = None,
                 timeout: float = 300) -> Any:
    """Send one JSON request, retrying network errors and 5xx answers with a growing pause.

    Args:
        method: HTTP method.
        url: Full address.
        body: JSON body, or None.
        token: Bearer token, or None.
        timeout: Seconds to wait for the answer.

    Returns:
        Any: The decoded JSON answer.

    Raises:
        TransferError: A 4xx answer (with the site's own error detail) or repeated failures.
    """
    headers = {"Content-Type": "application/json", "User-Agent": USER_AGENT}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(body).encode() if body is not None else None
    last_error = ""
    for attempt in range(NETWORK_ATTEMPTS):
        request = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            detail = error.read().decode(errors="replace")[:500]
            if error.code < 500:
                raise TransferError(f"{method} {url} answered {error.code}: {detail}") from None
            last_error = f"{error.code}: {detail}"
        except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
            last_error = str(error)
        time.sleep(2 ** attempt)
    raise TransferError(f"{method} {url} failed {NETWORK_ATTEMPTS} times; last error: {last_error}")


def expected_embedding_image() -> Dict[str, str]:
    """The Ollama version and model digest the server's embedding image is built with.

    Returns:
        dict: {"ollama_version": "0.19.0", "model": tag, "digest": sha256 hex}, read from the Dockerfile.
    """
    dockerfile = EMBEDDING_DOCKERFILE.read_text()

    def argument(name: str) -> str:
        match = re.search(rf"^ARG {name}=(\S+)", dockerfile, flags=re.MULTILINE)
        if not match:
            raise TransferError(f"{EMBEDDING_DOCKERFILE} has no ARG {name}")
        return match.group(1)

    return {"ollama_version": argument("OLLAMA_IMAGE").rsplit(":", 1)[-1], "model": argument("EMBEDDING_MODEL"),
            "digest": argument("EMBEDDING_MODEL_MANIFEST_SHA256")}


def check_local_ollama(ollama_url: str, server_model: str) -> None:
    """Make sure the local Ollama runs the server's Ollama version and the exact same model weights.

    Args:
        ollama_url: Local Ollama address, e.g. http://localhost:11434.
        server_model: The model the site embeds with.

    Raises:
        TransferError: Another version, the model missing, or a different digest.
    """
    expected = expected_embedding_image()
    if server_model != expected["model"]:
        raise TransferError(f"the site embeds with {server_model} but the embedding image builds {expected['model']}")
    version = request_json("GET", f"{ollama_url}/api/version")["version"]
    if version != expected["ollama_version"]:
        raise TransferError(f"local Ollama is {version}; the server runs {expected['ollama_version']}")
    tags = request_json("GET", f"{ollama_url}/api/tags")["models"]
    digest = next((model["digest"] for model in tags if model["name"] == server_model), None)
    if digest is None:
        raise TransferError(f"local Ollama has no {server_model}; pull it first")
    if digest != expected["digest"]:
        raise TransferError(f"local {server_model} has digest {digest}; the server's is {expected['digest']}")
    print(f"Local Ollama {version} with {server_model} ({digest[:12]}) matches the server image")


def embed(ollama_url: str, model: str, texts: List[str]) -> List[List[float]]:
    """Embed texts through the local Ollama's OpenAI-compatible endpoint, the one the server uses.

    Args:
        ollama_url: Local Ollama address.
        model: Model tag.
        texts: Inputs with the passage prefix already in front.

    Returns:
        list: One unit-length vector per text, in order.
    """
    answer = request_json("POST", f"{ollama_url}/v1/embeddings", {"model": model, "input": texts})
    vectors = [item["embedding"] for item in sorted(answer["data"], key=lambda item: item["index"])]
    return [unit_length(vector) for vector in vectors]


def unit_length(vector: List[float]) -> List[float]:
    """Scale a vector to length 1, as the server does before storing.

    Args:
        vector: Components.

    Returns:
        list: The scaled components.
    """
    length = math.sqrt(sum(value * value for value in vector)) or 1.0
    return [value / length for value in vector]


def cosine_similarity(first: List[float], second: List[float]) -> float:
    """Cosine similarity of two vectors.

    Args:
        first: Components.
        second: Components, same size.

    Returns:
        float: Between -1 and 1.
    """
    dot = sum(left * right for left, right in zip(first, second))
    return dot / ((math.sqrt(sum(value * value for value in first)) * math.sqrt(sum(value * value for value in second))) or 1.0)


def check_against_server(site: str, token: str, ollama_url: str, reference_count: int, minimum_similarity: float) -> dict:
    """Embed listings the server already embedded and compare the vectors.

    Args:
        site: The site's address.
        token: Administrator's bearer token.
        ollama_url: Local Ollama address.
        reference_count: How many server-made vectors to compare with.
        minimum_similarity: The lowest cosine similarity accepted.

    Returns:
        dict: The site's transfer settings {"model", "passage_prefix", "dimension"}.

    Raises:
        TransferError: No reference listing, or a vector too far from the server's.
    """
    reference = request_json("GET", f"{site}/api/embeddings/reference?limit={reference_count}", token=token)["data"]
    check_local_ollama(ollama_url, reference["model"])
    if not reference["listings"]:
        raise TransferError("the site has no listing with a vector to compare with; "
                            "wait until the server embedded one, or pass --skip-reference-check")
    similarities = []
    for listing in reference["listings"]:
        local_vector = embed(ollama_url, reference["model"], [reference["passage_prefix"] + listing["search_text"]])[0]
        similarities.append(cosine_similarity(local_vector, listing["embedding"]))
    print(f"Compared {len(similarities)} listings with the server's vectors: "
          f"cosine similarity {min(similarities):.6f} to {max(similarities):.6f}")
    if min(similarities) < minimum_similarity:
        raise TransferError(f"a vector differs from the server's (cosine {min(similarities):.6f} < {minimum_similarity}); nothing uploaded")
    return {key: reference[key] for key in ("model", "passage_prefix", "dimension")}


def transfer(arguments: argparse.Namespace, password: str) -> None:
    """Log in, check this machine against the server, then embed and upload every pending listing.

    Args:
        arguments: Parsed command-line options.
        password: The administrator's password.
    """
    site = arguments.site.rstrip("/")
    ollama_url = arguments.ollama.rstrip("/")
    login = request_json("POST", f"{site}/api/auth/login", {"username": arguments.username, "password": password})
    token = login["data"]["access_token"]
    if arguments.skip_reference_check:
        settings = request_json("GET", f"{site}/api/embeddings/pending?limit=1", token=token)["data"]
        check_local_ollama(ollama_url, settings["model"])
    else:
        settings = check_against_server(site, token, ollama_url, arguments.reference_count, arguments.minimum_similarity)
    if arguments.check_only:
        return

    after_id, stored, skipped, started = 0, 0, 0, time.monotonic()
    while True:
        page = request_json("GET", f"{site}/api/embeddings/pending?after_id={after_id}&limit={arguments.page_size}", token=token)["data"]
        listings = page["listings"]
        if not listings:
            break
        vectors = []
        for start in range(0, len(listings), arguments.batch_size):
            batch = listings[start:start + arguments.batch_size]
            texts = [settings["passage_prefix"] + listing["search_text"] for listing in batch]
            for listing, vector in zip(batch, embed(ollama_url, settings["model"], texts)):
                vectors.append({"id": listing["id"], "text_hash": listing["text_hash"], "embedding": vector})
        for start in range(0, len(vectors), arguments.upload_size):
            chunk = vectors[start:start + arguments.upload_size]
            result = request_json("PUT", f"{site}/api/embeddings", {"model": settings["model"], "vectors": chunk}, token=token)["data"]
            stored += result["stored"]
            skipped += len(result["skipped_ids"])
        elapsed = time.monotonic() - started
        print(f"Stored {stored}, skipped {skipped}, about {max(page['remaining'] - len(listings), 0)} left "
              f"({elapsed / max(stored + skipped, 1):.2f} s per listing)", flush=True)
        if page["next_after_id"] is None:
            break
        after_id = page["next_after_id"]
    print(f"Done: {stored} vectors stored, {skipped} skipped (already embedded, text changed or listing gone)")


def main() -> int:
    """Parse options, ask for the password and run the transfer.

    Returns:
        int: 0 on success, 1 when a check failed or the site refused a request.
    """
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--site", required=True, help="the site's address, e.g. http://localhost:3000")
    parser.add_argument("--username", required=True, help="an administrator account (users.is_admin)")
    parser.add_argument("--ollama", default="http://localhost:11434", help="local Ollama address")
    parser.add_argument("--batch-size", type=int, default=1, help="listings per local embedding request (the server sends one)")
    parser.add_argument("--page-size", type=int, default=200, help="listings fetched per page (at most 500)")
    parser.add_argument("--upload-size", type=int, default=100, help="vectors per upload (at most 500)")
    parser.add_argument("--reference-count", type=int, default=5, help="server-made vectors to compare with")
    parser.add_argument("--minimum-similarity", type=float, default=0.999, help="lowest accepted cosine similarity")
    parser.add_argument("--skip-reference-check", action="store_true", help="only when the site has no vector yet")
    parser.add_argument("--check-only", action="store_true", help="run the checks, upload nothing")
    arguments = parser.parse_args()
    password = os.environ.get("TRANSFER_PASSWORD") or getpass.getpass(f"Password for {arguments.username}: ")
    try:
        transfer(arguments, password)
    except TransferError as error:
        print(f"Stopped: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
