# AI Recruitment Platform Backend

FastAPI backend for the CV intake workflow, powered by LangChain, LangGraph, OpenAI, and Supabase.

## Local Setup

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
uvicorn app.main:app --reload --port 8000
```

Set the frontend variable:

```env
VITE_AI_BACKEND_URL=http://localhost:8000
```

## Deployment Shape

- Frontend: deploy the Vite app as a static site.
- Backend: deploy this folder as a Python web service.
- Database/storage/auth: keep Supabase for now.

The frontend calls `POST /api/cv/evaluate`. The endpoint accepts the same multipart payload that the old n8n webhook received and returns the same `data.cv_evaluation_id` response shape expected by the React UI.

## Required Environment Variables

```env
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
OPENAI_API_KEY=
OPENAI_MODEL=gpt-4o-mini
BACKEND_CORS_ORIGINS=http://localhost:5173
```
