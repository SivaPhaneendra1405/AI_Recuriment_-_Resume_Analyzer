# AI Recruitment Analyzer

FastAPI and React application for recruiter accounts, PDF resume extraction, job management, candidate matching, and recruitment reports.

## Run the backend

```powershell
cd "C:\Siva_workspace\AI Recruitment & Resume Analyzer\backend"
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload
```

The API runs at `http://localhost:8000`; interactive API docs are at `http://localhost:8000/docs`. Register or sign in in the UI; the API issues a signed session token that expires after 12 hours.

## Use Supabase PostgreSQL

1. Create a Supabase project and set its database password.
2. In the project dashboard, open **Connect** and copy the **Session pooler** connection string. It is suitable for an IPv4-only local network; Supabase documents the available connection modes [here](https://supabase.com/docs/guides/database/connecting-to-postgres).
3. Copy the example settings and edit them:

   ```powershell
   cd "C:\Siva_workspace\AI Recruitment & Resume Analyzer\backend"
   Copy-Item .env.example .env
   notepad .env
   ```

   Replace the sample `DATABASE_URL` with the full URL from Supabase. Use the host, port, and username exactly as shown there. If the password contains URL-reserved characters, URL-encode them. Replace the sample `SESSION_SECRET` with a long random value too. Keep `.env` private.

4. Start or restart the backend. On startup, the application creates its tables and indexes in Supabase PostgreSQL.

The app connects directly from its FastAPI backend using SQLAlchemy; it does not currently use Supabase Auth or Supabase Storage. Existing records in `recruitment.db` are not copied automatically. Keep that file as a backup until you decide whether to migrate its data.

## Run the frontend

Open a second PowerShell terminal:

```powershell
cd "C:\Siva_workspace\AI Recruitment & Resume Analyzer\frontend"
npm.cmd install
npm.cmd run dev
```

Open the Vite URL printed in the terminal, usually `http://localhost:5173`. Keep both terminals running while using the app. Create a recruiter account on the sign-in page to enter the workspace.

## Data storage

Without `backend/.env`, the API uses `backend/recruitment.db` (SQLite). Once configured, extracted candidate details, positions, and recruiter accounts are stored in Supabase PostgreSQL. Uploaded PDF files remain in `backend/uploads/`. Set `SESSION_SECRET` to a long random value when deploying; the built-in fallback is for local development only.

The workspace supports PDF uploads up to 10 MB, candidate search, position create/edit/delete, per-position skill matching, and a summary report.
