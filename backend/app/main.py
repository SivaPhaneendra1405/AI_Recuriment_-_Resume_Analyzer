import base64
import hashlib
import hmac
import os
import time
from pathlib import Path
from collections import Counter
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from passlib.context import CryptContext
from sqlalchemy import Index
from sqlalchemy.orm import Session
from .database import Base, engine, get_db
from .models import Candidate, JobDescription, Recruiter
from .services.parser import extract_resume, match_resume

Base.metadata.create_all(bind=engine)
Index("ix_candidates_recruiter_created", Candidate.recruiter_id, Candidate.created_at).create(bind=engine, checkfirst=True)
Index("ix_jobs_recruiter_created", JobDescription.recruiter_id, JobDescription.created_at).create(bind=engine, checkfirst=True)
app = FastAPI(title="AI Recruitment Analyzer", version="1.0.0")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:3000"], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])
pwd = CryptContext(schemes=["bcrypt"], deprecated="auto")
MAX_RESUME_BYTES = 10 * 1024 * 1024
SESSION_SECRET = os.getenv("SESSION_SECRET", "local-development-secret-change-before-deployment").encode()
SESSION_TTL_SECONDS = 12 * 60 * 60

def require_recruiter(db: Session, recruiter_id: int):
    recruiter = db.get(Recruiter, recruiter_id)
    if not recruiter: raise HTTPException(401, "Register or sign in before using the workspace")
    return recruiter

def issue_token(recruiter_id: int) -> str:
    payload = f"{recruiter_id}:{int(time.time()) + SESSION_TTL_SECONDS}".encode()
    encoded = base64.urlsafe_b64encode(payload).rstrip(b"=").decode()
    signature = hmac.new(SESSION_SECRET, encoded.encode(), hashlib.sha256).digest()
    return f"{encoded}.{base64.urlsafe_b64encode(signature).rstrip(b'=').decode()}"

def get_current_recruiter(authorization: str | None = Header(default=None), db: Session = Depends(get_db)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Please sign in to continue")
    try:
        encoded, supplied_signature = authorization[7:].split(".", 1)
        expected = base64.urlsafe_b64encode(hmac.new(SESSION_SECRET, encoded.encode(), hashlib.sha256).digest()).rstrip(b"=").decode()
        if not hmac.compare_digest(supplied_signature, expected): raise ValueError("Bad signature")
        payload = base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)).decode()
        recruiter_id, expires_at = map(int, payload.split(":", 1))
        if expires_at <= int(time.time()): raise ValueError("Expired token")
    except (ValueError, TypeError, UnicodeDecodeError):
        raise HTTPException(401, "Your sign-in has expired. Please sign in again")
    return require_recruiter(db, recruiter_id)

def auth_view(user: Recruiter):
    return {"id": user.id, "name": user.name, "email": user.email, "access_token": issue_token(user.id), "token_type": "bearer"}

@app.get("/")
def home(): return {"message": "AI Recruitment Analyzer API", "status": "running"}

@app.post("/api/auth/register")
def register(name: str = Form(...), email: str = Form(...), password: str = Form(...), db: Session = Depends(get_db)):
    name = name.strip(); email = email.strip().lower()
    if not name or not email: raise HTTPException(400, "Name and email are required")
    if len(password) < 8: raise HTTPException(400, "Password must be at least 8 characters")
    if db.query(Recruiter).filter_by(email=email).first(): raise HTTPException(409, "Email already registered")
    user = Recruiter(name=name, email=email, password_hash=pwd.hash(password)); db.add(user); db.commit(); db.refresh(user)
    return auth_view(user)

@app.post("/api/auth/login")
def login(email: str = Form(...), password: str = Form(...), db: Session = Depends(get_db)):
    user = db.query(Recruiter).filter_by(email=email.strip().lower()).first()
    if not user or not pwd.verify(password, user.password_hash): raise HTTPException(401, "Invalid email or password")
    return auth_view(user)

@app.post("/api/candidates/upload")
def upload_resume(file: UploadFile = File(...), recruiter: Recruiter = Depends(get_current_recruiter), db: Session = Depends(get_db)):
    if not file.filename or not file.filename.lower().endswith(".pdf"): raise HTTPException(400, "Only PDF resumes are supported")
    content = file.file.read(MAX_RESUME_BYTES + 1)
    if len(content) > MAX_RESUME_BYTES: raise HTTPException(413, "Resume PDF must be 10 MB or smaller")
    if not content.startswith(b"%PDF-"): raise HTTPException(400, "The uploaded file is not a valid PDF")
    safe_filename = file.filename.replace("\\", "/").rsplit("/", 1)[-1]
    candidate = Candidate(recruiter_id=recruiter.id, resume_filename=safe_filename, **extract_resume(content, safe_filename))
    db.add(candidate); db.flush()
    upload_dir = Path(__file__).resolve().parents[1] / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)
    stored_path = upload_dir / f"candidate_{candidate.id}.pdf"
    stored_path.write_bytes(content)
    try:
        db.commit(); db.refresh(candidate)
    except Exception:
        db.rollback()
        stored_path.unlink(missing_ok=True)
        raise
    return candidate_view(candidate)

@app.get("/api/candidates")
def candidates(recruiter: Recruiter = Depends(get_current_recruiter), db: Session = Depends(get_db)):
    return [candidate_view(c) for c in db.query(Candidate).filter_by(recruiter_id=recruiter.id).order_by(Candidate.created_at.desc()).all()]

@app.post("/api/jobs")
def create_job(title: str = Form(...), description: str = Form(...), required_skills: str = Form(""), recruiter: Recruiter = Depends(get_current_recruiter), db: Session = Depends(get_db)):
    title = title.strip(); description = description.strip()
    if not title or not description: raise HTTPException(400, "Position title and description are required")
    skills = [s.strip().lower() for s in required_skills.split(",") if s.strip()]; job = JobDescription(recruiter_id=recruiter.id, title=title, description=description, required_skills=skills)
    db.add(job); db.commit(); db.refresh(job); return job_view(job)

@app.get("/api/jobs")
def jobs(recruiter: Recruiter = Depends(get_current_recruiter), db: Session = Depends(get_db)):
    return [job_view(j) for j in db.query(JobDescription).filter_by(recruiter_id=recruiter.id).order_by(JobDescription.created_at.desc()).all()]

@app.put("/api/jobs/{job_id}")
def update_job(job_id: int, title: str = Form(...), description: str = Form(...), required_skills: str = Form(""), recruiter: Recruiter = Depends(get_current_recruiter), db: Session = Depends(get_db)):
    job = db.query(JobDescription).filter_by(id=job_id, recruiter_id=recruiter.id).first()
    if not job: raise HTTPException(404, "Job not found")
    title = title.strip(); description = description.strip()
    if not title or not description: raise HTTPException(400, "Position title and description are required")
    job.title = title; job.description = description
    job.required_skills = [s.strip().lower() for s in required_skills.split(",") if s.strip()]
    db.commit(); db.refresh(job)
    return job_view(job)

@app.delete("/api/jobs/{job_id}")
def delete_job(job_id: int, recruiter: Recruiter = Depends(get_current_recruiter), db: Session = Depends(get_db)):
    job = db.query(JobDescription).filter_by(id=job_id, recruiter_id=recruiter.id).first()
    if not job: raise HTTPException(404, "Job not found")
    db.delete(job); db.commit()
    return {"deleted": True, "id": job_id}

@app.get("/api/jobs/{job_id}/matches")
def matches(job_id: int, recruiter: Recruiter = Depends(get_current_recruiter), db: Session = Depends(get_db)):
    job = db.query(JobDescription).filter_by(id=job_id, recruiter_id=recruiter.id).first()
    if not job: raise HTTPException(404, "Job not found")
    return [{**candidate_view(c), **match_resume(c.skills or [], job.required_skills or [])} for c in db.query(Candidate).filter_by(recruiter_id=job.recruiter_id).all()]

@app.get("/api/reports/summary")
def report(recruiter: Recruiter = Depends(get_current_recruiter), db: Session = Depends(get_db)):
    cs = db.query(Candidate).filter_by(recruiter_id=recruiter.id).all(); js = db.query(JobDescription).filter_by(recruiter_id=recruiter.id).all()
    scores = [match_resume(c.skills or [], j.required_skills or [])["score"] for c in cs for j in js]
    skill_counts = Counter(s for c in cs for s in (c.skills or []))
    top_skills = [skill for skill, _ in sorted(skill_counts.items(), key=lambda item: (-item[1], item[0]))[:10]]
    return {"candidates": len(cs), "jobs": len(js), "average_match": round(sum(scores)/len(scores)) if scores else 0, "top_skills": top_skills}

def candidate_view(c): return {"id": c.id, "name": c.name, "email": c.email, "phone": c.phone, "education": c.education or [], "skills": c.skills or [], "resume_filename": c.resume_filename, "created_at": c.created_at.isoformat() if c.created_at else None}
def job_view(j): return {"id": j.id, "title": j.title, "description": j.description, "required_skills": j.required_skills or [], "created_at": j.created_at.isoformat() if j.created_at else None}
