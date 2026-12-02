"""Listing vector transfer for administrators: download listings without a vector, upload vectors.

Used by scripts/transfer_embeddings.py to embed a large backlog on a faster machine
(src/services/listing_submission/embedding_transfer.py explains why). Every route needs an account
with users.is_admin: 401 without a valid token, 403 for other accounts.
"""

from typing import List

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse
from loguru import logger
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.exc import SQLAlchemyError
from starlette.concurrency import run_in_threadpool

from src.services.auth.dependencies import get_current_admin
from src.services.listing_submission import embedding_transfer

router = APIRouter()


class UploadedVector(BaseModel):
    """One listing's vector, as the client embedded it."""

    model_config = ConfigDict(extra="forbid")

    id: int
    text_hash: str = Field(min_length=32, max_length=32)
    embedding: List[float]


class VectorUpload(BaseModel):
    """A batch of vectors and the model that made them."""

    model_config = ConfigDict(extra="forbid")

    model: str = Field(min_length=1, max_length=255)
    vectors: List[UploadedVector] = Field(min_length=1, max_length=embedding_transfer.UPLOAD_LIMIT)


def error_response(status_code: int, location: str, code: str, detail: str) -> JSONResponse:
    """An error in the API envelope.

    Args:
        status_code: HTTP status.
        location: What failed, e.g. "postgres".
        code: Machine-readable code, e.g. "MODEL_MISMATCH".
        detail: Message for the operator.

    Returns:
        JSONResponse: {"data": None, "errors": [{"loc", "msg", "detail"}], "status": "error"}.
    """
    return JSONResponse(status_code=status_code,
                        content={"data": None, "status": "error", "errors": [{"loc": location, "msg": code, "detail": detail}]})


def database_unavailable() -> JSONResponse:
    """The 503 answer for a database failure, without the driver's message (it names hosts and users)."""
    return error_response(503, "postgres", "DATABASE_UNAVAILABLE", "Cơ sở dữ liệu chưa sẵn sàng.")


@router.get("/pending", summary="Listings without a vector (administrators)")
async def view_pending_listings(after_id: int = Query(0, ge=0),
                                limit: int = Query(200, ge=1, le=embedding_transfer.PENDING_PAGE_LIMIT),
                                user: dict = Depends(get_current_admin)):
    """One page of listings to embed elsewhere.

    Args:
        after_id: Return listings with a larger id; 0 for the first page.
        limit: Page size.
        user: The signed-in administrator.

    Returns:
        dict | JSONResponse: Envelope whose data is {"model", "passage_prefix", "dimension",
        "listings": [{id, search_text, text_hash}], "next_after_id", "remaining"}; 503 when the
        database is unavailable.
    """
    try:
        page = await run_in_threadpool(embedding_transfer.list_pending, after_id, limit)
    except SQLAlchemyError:
        logger.exception("Listing pending embeddings failed")
        return database_unavailable()
    return {"data": page, "errors": [], "status": "success"}


@router.get("/reference", summary="Listings with a server-made vector, to compare with (administrators)")
async def view_reference_listings(limit: int = Query(5, ge=1, le=embedding_transfer.REFERENCE_LIMIT),
                                  user: dict = Depends(get_current_admin)):
    """Listings whose stored vector came from the server's model, so a client can check its own.

    Args:
        limit: How many listings.
        user: The signed-in administrator.

    Returns:
        dict | JSONResponse: Envelope whose data is {"model", "passage_prefix", "dimension",
        "listings": [{id, search_text, embedding}]}; 503 when the database is unavailable.
    """
    try:
        reference = await run_in_threadpool(embedding_transfer.list_reference, limit)
    except SQLAlchemyError:
        logger.exception("Listing reference embeddings failed")
        return database_unavailable()
    return {"data": reference, "errors": [], "status": "success"}


@router.put("", summary="Store vectors made elsewhere (administrators)")
async def view_store_vectors(upload: VectorUpload, user: dict = Depends(get_current_admin)):
    """Store uploaded vectors for listings that still have none and still have the embedded text.

    Args:
        upload: The model name and up to UPLOAD_LIMIT vectors.
        user: The signed-in administrator.

    Returns:
        dict | JSONResponse: Envelope whose data is {"stored", "skipped_ids"}; 409 MODEL_MISMATCH
        when the vectors come from another model; 400 INVALID_VECTOR (nothing stored) when a vector
        has the wrong size, a non-finite component or zero length; 503 when the database is unavailable.
    """
    vectors = [vector.model_dump() for vector in upload.vectors]
    try:
        result = await run_in_threadpool(embedding_transfer.store_uploaded_vectors, upload.model, vectors)
    except embedding_transfer.ModelMismatchError as error:
        return error_response(409, "model", "MODEL_MISMATCH", str(error))
    except embedding_transfer.InvalidVectorError as error:
        return error_response(400, "vectors", "INVALID_VECTOR", str(error))
    except SQLAlchemyError:
        logger.exception("Storing uploaded embeddings failed")
        return database_unavailable()
    logger.info("Administrator {} uploaded {} vectors, stored {}", user["id"], len(vectors), result["stored"])
    return {"data": result, "errors": [], "status": "success"}
