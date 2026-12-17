from datetime import datetime
from sqlalchemy import Column, DateTime, ForeignKey, Integer, JSON, String, Text
from ..database import Base

class Recruiter(Base):
    __tablename__ = "recruiters"
    id = Column(Integer, primary_key=True); name = Column(String(120), nullable=False)
    email = Column(String(255), unique=True, nullable=False, index=True); password_hash = Column(String(255), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)

class Candidate(Base):
    __tablename__ = "candidates"
    id = Column(Integer, primary_key=True); recruiter_id = Column(Integer, ForeignKey("recruiters.id"), nullable=False)
    name = Column(String(160), nullable=False); email = Column(String(255)); phone = Column(String(80))
    education = Column(JSON, default=list); skills = Column(JSON, default=list); resume_filename = Column(String(255), nullable=False)
    resume_text = Column(Text, default=""); created_at = Column(DateTime, default=datetime.utcnow)

class JobDescription(Base):
    __tablename__ = "job_descriptions"
    id = Column(Integer, primary_key=True); recruiter_id = Column(Integer, ForeignKey("recruiters.id"), nullable=False)
    title = Column(String(180), nullable=False); description = Column(Text, nullable=False); required_skills = Column(JSON, default=list)
    created_at = Column(DateTime, default=datetime.utcnow)
