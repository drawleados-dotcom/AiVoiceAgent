import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app.api import api_router
from app.auth.bootstrap import bootstrap
from app.core.config import settings, validate_settings
from app.core.errors import register_exception_handlers
from app.services.ai import AIProviderError, AIProviderNotConfigured

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("aios")


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    for warning in validate_settings(settings):
        log.warning(warning)
    bootstrap()
    yield


def create_app() -> FastAPI:
    app = FastAPI(
        title="Ai Voice Vision API",
        version=settings.app_version,
        lifespan=lifespan,
        docs_url=None if settings.is_production else "/api/docs",
        redoc_url=None,
        openapi_url=None if settings.is_production else "/api/openapi.json",
    )

    if settings.trusted_host_list:
        app.add_middleware(TrustedHostMiddleware, allowed_hosts=settings.trusted_host_list)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "X-CSRF-Token"],
        max_age=600,
    )

    @app.middleware("http")
    async def security_headers(request: Request, call_next):  # type: ignore[no-untyped-def]
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        if request.url.path.startswith("/api/") and "cache-control" not in response.headers:
            response.headers["Cache-Control"] = "no-store"
        return response

    register_exception_handlers(app)

    @app.exception_handler(AIProviderError)
    async def _ai_error(_: Request, exc: AIProviderError) -> JSONResponse:
        status = 503 if isinstance(exc, AIProviderNotConfigured) else 502
        return JSONResponse(status_code=status, content={"error": {"code": exc.code, "message": exc.message}})

    app.include_router(api_router, prefix="/api")
    return app


app = create_app()
