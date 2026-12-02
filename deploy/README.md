# Deployment images

The live site (https://cs2307.reais.codes) runs three images built by GitHub Actions on pushes to
`main`. The deployment's own configuration lives outside this repository; this file is the contract
it relies on.

| Image | Built from | Workflow (paths that trigger it) | Deployed |
|---|---|---|---|
| `ghcr.io/binhere/cs2307-backend` | `backend/Dockerfile` | `main-build.yml` (`backend/**`, `frontend/**`) | automatically (newest tag) |
| `ghcr.io/binhere/cs2307-frontend` | `frontend/Dockerfile` | `main-build.yml` (same run, same tag) | automatically (newest tag) |
| `ghcr.io/binhere/cs2307-embedding` | `deploy/embedding/Dockerfile` | `embedding-build.yml` (`deploy/embedding/**`) | by hand: the deployment pins the tag |

Every tag is `main-<commit date, UTC, YYYYMMDDHHMMSS>-<sha7>`, built for `linux/amd64` only (the
server is x86_64). There is no `latest`. A push to `main` that touches `backend/` or `frontend/` is a
deploy: the workflow runs the backend tests and starts both images before pushing them.

## Runtime contract

| Container | Port | Probes | Writable paths | Notes |
|---|---|---|---|---|
| backend | 8000 | liveness `GET /health`, readiness `GET /ready` (PostgreSQL answers) | `/tmp` | run `alembic upgrade head` with the same image first (initContainer); logs on stderr |
| frontend | 3000 | `GET /` | `/tmp`, `/app/.next/cache` | `BACKEND_URL` at runtime; no domain or key in the image |
| embedding | 11434 | `GET /` | `/tmp` | embeds search queries and posted listings; model baked in; stays loaded |

All three run as user and group `10001` with a read-only root filesystem and no capabilities. The
backend starts without Neo4j (search falls back to PostgreSQL), without MinIO (leave
`MINIO_END_POINT` empty; the frontend shows an illustration) and without the embedding service
(keyword search only).

## Changing the embedding model

The backend embeds each search query and, in the background, each listing users post. A query is
compared only with listing vectors from the same model, so the deployed embedding tag must stay on the
model and Ollama version the stored vectors were made with. To change either, edit
`deploy/embedding/Dockerfile`, deploy the new embedding tag, then re-embed every stored listing with
the backend image:

```bash
python scripts/build_search_index.py --skip-catalog-import --skip-graph-metadata --force
```

## Embedding a backlog on another machine

The embedding service embeds one listing at a time; on a small CPU share a listing takes about a
minute, so thousands of listings without a vector take days. An administrator can embed them on a
faster machine instead, with the same Ollama version and model (for example the `embedding` service of
`docker-compose.yml`), and upload the vectors through the site:

```bash
# once, in the deployment's PostgreSQL: allow an account to use /api/embeddings
UPDATE users SET is_admin = true WHERE username = '<account>';

# on the faster machine, from the repository root
python3 backend/scripts/transfer_embeddings.py --site https://cs2307.reais.codes --username <account>
```

Before uploading, the script checks the local Ollama version and model digest against
`deploy/embedding/Dockerfile` and compares its vectors for a few listings with the ones the server
stored (cosine similarity at least 0.999). The site stores a vector only while its listing has none
and still has the text that was embedded. Running the script again continues where it stopped.

## Listing photos

Listings, and so their photos, come only from users: the posting form and zip uploads. The browser
shrinks every photo to a gallery copy (longest side 1,280 px) and a thumbnail (480 px), and the
backend stores both in the photo store (an S3-compatible bucket; MinIO locally) under
`images/user-listings/<listing id>/{gallery,thumbnails}/`. Nothing else uploads photos.
