from fastapi import APIRouter

from src.api.v1.endpoints.auth import view_auth
from src.api.v1.endpoints.chat import view_chat
from src.api.v1.endpoints.embeddings import view_embeddings
from src.api.v1.endpoints.evaluation import view_evaluation
from src.api.v1.endpoints.feedback import view_feedback
from src.api.v1.endpoints.listings import view_listings
from src.api.v1.endpoints.llm import view_llm
from src.api.v1.endpoints.models import view_models
from src.api.v1.endpoints.monitoring import view_monitoring
from src.api.v1.endpoints.properties.views import view_properties
from src.api.v1.endpoints.search import view_search

router = APIRouter()

router.include_router(router=view_auth.router, prefix="/auth", tags=["Auth"])
router.include_router(router=view_chat.router, prefix="/chat", tags=["Chat"])
router.include_router(router=view_embeddings.router, prefix="/embeddings", tags=["Embeddings"])
router.include_router(router=view_evaluation.router, prefix="/evaluation", tags=["Evaluation"])
router.include_router(router=view_feedback.router, prefix="/feedback", tags=["Feedback"])
router.include_router(router=view_listings.router, prefix="/listings", tags=["Listings"])
router.include_router(router=view_llm.router, prefix="/llm", tags=["LLM"])
router.include_router(router=view_models.router, prefix="/models", tags=["Models"])
router.include_router(router=view_monitoring.router, prefix="/monitoring", tags=["Monitoring"])
router.include_router(router=view_properties.router, prefix="/properties", tags=["Properties"],)
router.include_router(router=view_search.router, prefix="/search", tags=["Search"])
