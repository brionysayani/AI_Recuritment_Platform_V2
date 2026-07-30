from typing import Any, Literal

from pydantic import BaseModel, EmailStr, Field


EvaluationStatus = Literal["New", "Screened", "Shortlisted", "Under Review", "Rejected"]


class ProjectPayload(BaseModel):
    id: str
    title: str
    department: str | None = None
    location: str | None = None
    job_type: str | None = None
    required_skills: list[str] | None = None
    required_experience_years: int | float | None = None
    required_education: str | None = None
    description: str | None = None
    status: str | None = None


class CandidatePayload(BaseModel):
    id: str | None = None
    full_name: str | None = None
    email: str | None = None
    phone: str | None = None
    linkedin_url: str | None = None
    location: str | None = None
    cv_file_url: str | None = None


class CriteriaItemPayload(BaseModel):
    criterion_name: str
    criterion_description: str | None = None
    weight: float | None = None
    criterion_type: str | None = None
    expected_value: str | None = None


class CriteriaPayload(BaseModel):
    id: str | None = None
    name: str | None = None
    description: str | None = None
    status: str | None = None
    items: list[CriteriaItemPayload] = Field(default_factory=list)


class EvaluationMetadata(BaseModel):
    source_platform: str = "Manual"
    criteria_set_id: str | None = None
    evaluation_type: str | None = None
    uploaded_at: str | None = None


class CvEvaluationInput(BaseModel):
    project: ProjectPayload
    candidate: CandidatePayload | None = None
    evaluation_criteria: CriteriaPayload | None = None
    metadata: EvaluationMetadata = Field(default_factory=EvaluationMetadata)
    file_info: dict[str, Any] = Field(default_factory=dict)


class CandidateProfile(BaseModel):
    full_name: str = Field(description="Candidate's full name. Use Unknown Candidate if unavailable.")
    email: EmailStr | None = Field(default=None, description="Candidate email if present in the CV.")
    phone: str | None = None
    location: str | None = None
    linkedin_url: str | None = None
    skills: list[str] = Field(default_factory=list)
    experience_years: float | None = None
    education: str | None = None
    companies: list[str] = Field(default_factory=list)
    projects: list[str] = Field(default_factory=list)
    summary: str


class CvAnalysis(BaseModel):
    candidate: CandidateProfile
    skills_match_score: float = Field(ge=0, le=100)
    experience_score: float = Field(ge=0, le=100)
    education_score: float = Field(ge=0, le=100)
    additional_score: float = Field(ge=0, le=100)
    total_score: float = Field(ge=0, le=100)
    status: EvaluationStatus
    shortlisted: bool
    shortlist_reason: str | None = None
    reject_reason: str | None = None
    evidence: list[str] = Field(default_factory=list)
