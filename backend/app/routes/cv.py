import json
from datetime import datetime, timezone
from typing import Annotated, Any
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from supabase import Client

from app.config import Settings, get_settings
from app.document_loader import extract_cv_text
from app.graphs.cv_evaluation import build_cv_evaluation_graph
from app.schemas import CvAnalysis, CvEvaluationInput
from app.supabase_client import create_supabase

router = APIRouter(prefix="/api/cv", tags=["cv"])


def get_supabase(settings: Annotated[Settings, Depends(get_settings)]) -> Client:
    return create_supabase(settings)


@router.post("/evaluate")
async def evaluate_cv(
    settings: Annotated[Settings, Depends(get_settings)],
    supabase: Annotated[Client, Depends(get_supabase)],
    data: Annotated[str, Form()] = "",
    cv_file: Annotated[UploadFile | None, File()] = None,
) -> dict[str, Any]:
    if not data:
        raise HTTPException(status_code=400, detail="Missing evaluation payload.")

    try:
        payload = CvEvaluationInput.model_validate(json.loads(data))
    except Exception as error:
        raise HTTPException(status_code=400, detail=f"Invalid evaluation payload: {error}") from error

    cv_text = ""
    original_filename = payload.file_info.get("file_name") or "existing-candidate"
    cv_file_url = payload.candidate.cv_file_url if payload.candidate else None

    if cv_file is not None:
        file_bytes = await cv_file.read()
        original_filename = cv_file.filename or original_filename
        try:
            cv_text = extract_cv_text(file_bytes, original_filename, cv_file.content_type)
        except Exception as error:
            raise HTTPException(status_code=400, detail=f"Could not read CV file: {error}") from error

    if not cv_text and not payload.candidate:
        raise HTTPException(status_code=400, detail="Provide a CV file or existing candidate context.")

    graph = build_cv_evaluation_graph(settings)
    result = graph.invoke({"request": payload, "cv_text": cv_text})
    analysis = result["analysis"]

    candidate_id = upsert_candidate(supabase, payload, analysis)
    evaluation_id = insert_evaluation(
        supabase=supabase,
        payload=payload,
        analysis=analysis,
        candidate_id=candidate_id,
        cv_text=cv_text,
        cv_file_url=cv_file_url,
    )

    response_data = {
        "candidate_id": candidate_id,
        "cv_evaluation_id": evaluation_id,
        "job_post_id": None,
        "job_title": payload.project.title,
        "original_filename": original_filename,
        "cv_file_url": cv_file_url,
        "total_score": analysis.total_score,
        "status": analysis.status,
        "shortlisted": analysis.shortlisted,
        "processing_status": "completed",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }

    return {"success": True, "message": "CV evaluation completed", "data": response_data}


def upsert_candidate(supabase: Client, payload: CvEvaluationInput, analysis: CvAnalysis) -> str:
    if payload.candidate and payload.candidate.id:
        return payload.candidate.id

    candidate = analysis.candidate
    email = candidate.email or f"unknown-{uuid4()}@candidate.local"
    row = {
        "full_name": candidate.full_name or "Unknown Candidate",
        "email": str(email),
        "phone": candidate.phone,
        "linkedin_url": candidate.linkedin_url,
        "location": candidate.location,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }

    existing = supabase.table("candidates").select("id").eq("email", row["email"]).limit(1).execute()
    if existing.data:
        candidate_id = existing.data[0]["id"]
        supabase.table("candidates").update(row).eq("id", candidate_id).execute()
        return candidate_id

    created = supabase.table("candidates").insert(row).execute()
    if not created.data:
        raise HTTPException(status_code=502, detail="Candidate insert did not return a row.")
    return created.data[0]["id"]


def insert_evaluation(
    supabase: Client,
    payload: CvEvaluationInput,
    analysis: CvAnalysis,
    candidate_id: str,
    cv_text: str,
    cv_file_url: str | None,
) -> str:
    now = datetime.now(timezone.utc).isoformat()
    row = {
        "candidate_id": candidate_id,
        "hiring_project_id": payload.project.id,
        "source_platform": payload.metadata.source_platform or "Manual",
        "cv_file_url": cv_file_url,
        "raw_cv_text": cv_text or None,
        "parsed_name": analysis.candidate.full_name,
        "parsed_email": str(analysis.candidate.email) if analysis.candidate.email else None,
        "parsed_phone": analysis.candidate.phone,
        "parsed_location": analysis.candidate.location,
        "parsed_skills": analysis.candidate.skills,
        "parsed_experience_years": analysis.candidate.experience_years,
        "parsed_education": analysis.candidate.education,
        "parsed_companies": analysis.candidate.companies,
        "parsed_projects": analysis.candidate.projects,
        "parsed_summary": analysis.candidate.summary,
        "skills_match_score": analysis.skills_match_score,
        "experience_score": analysis.experience_score,
        "education_score": analysis.education_score,
        "additional_score": analysis.additional_score,
        "total_score": analysis.total_score,
        "status": analysis.status,
        "shortlisted": analysis.shortlisted,
        "shortlist_reason": analysis.shortlist_reason,
        "reject_reason": analysis.reject_reason,
        "applied_at": now,
        "screened_at": now,
        "updated_at": now,
    }

    if payload.metadata.criteria_set_id:
        row["criteria_set_id"] = payload.metadata.criteria_set_id

    created = supabase.table("cv_evaluations").insert(row).execute()
    if not created.data:
        raise HTTPException(status_code=502, detail="CV evaluation insert did not return a row.")
    return created.data[0]["id"]
