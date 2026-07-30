from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.routes.cv import router as cv_router

settings = get_settings()

app = FastAPI(title="AI Recruitment Platform Backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(cv_router)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
