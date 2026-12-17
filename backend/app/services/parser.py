import re
from io import BytesIO

SKILL_CATALOG = {
    "python", "java", "javascript", "typescript", "react", "node.js", "fastapi", "django",
    "sql", "postgresql", "mysql", "mongodb", "aws", "docker", "kubernetes", "git",
    "machine learning", "pandas", "excel", "communication", "leadership", "rest api",
    "manual testing", "automation testing", "test automation", "regression testing",
    "functional testing", "api testing", "selenium", "cypress", "playwright", "postman",
    "jira", "pytest", "junit", "ci/cd", "html", "css", "node.js", "express",
}

def extract_text(content: bytes) -> str:
    try:
        from pypdf import PdfReader
        return "\n".join(page.extract_text() or "" for page in PdfReader(BytesIO(content)).pages)
    except Exception: return content.decode("utf-8", errors="ignore")

def extract_resume(content: bytes, filename: str) -> dict:
    text = extract_text(content); lines = [x.strip() for x in text.splitlines() if x.strip()]
    email_match = re.search(r"[\w.+-]+@[\w-]+\.[\w.-]+", text); phone_match = re.search(r"(?:\+?\d[\d\s().-]{7,}\d)", text)
    found = sorted({s for s in SKILL_CATALOG if re.search(r"(?<!\w)" + re.escape(s) + r"(?!\w)", text, re.I)})
    education = [x for x in lines if re.search(r"bachelor|master|degree|university|college|b\.tech|m\.tech|mba|phd", x, re.I)][:5]
    name = next((x for x in lines[:6] if "@" not in x and not re.search(r"resume|curriculum|phone|\d{5,}", x, re.I)), filename.rsplit(".", 1)[0])
    return {"name": name[:160], "email": email_match.group(0) if email_match else None, "phone": phone_match.group(0) if phone_match else None, "education": education, "skills": found, "resume_text": text}

def match_resume(candidate_skills: list, required_skills: list) -> dict:
    candidate, required = {s.lower() for s in candidate_skills}, {s.lower() for s in required_skills}
    matched = sorted(candidate & required); missing = sorted(required - candidate)
    return {"score": round(len(matched) / len(required) * 100) if required else 0, "matched_skills": matched, "missing_skills": missing}
