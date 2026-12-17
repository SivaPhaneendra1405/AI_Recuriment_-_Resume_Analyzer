import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  BarChart3, BriefcaseBusiness, CheckCircle2, FileText, LogOut, Pencil,
  Plus, Search, Trash2, UploadCloud, Users, X,
} from 'lucide-react';
import './styles.css';

const API = (import.meta.env.VITE_API_URL || 'http://localhost:8000') + '/api';
const MAX_RESUME_BYTES = 10 * 1024 * 1024;

type Recruiter = { id: number; name: string; email: string; access_token: string; token_type: 'bearer' };
type Candidate = {
  id: number; name: string; email?: string; phone?: string; skills: string[];
  education: string[]; resume_filename: string;
};
type Job = { id: number; title: string; description: string; required_skills: string[] };
type Match = Candidate & { score: number; matched_skills: string[]; missing_skills: string[] };
type Report = { candidates: number; jobs: number; average_match: number; top_skills: string[] };

async function readError(response: Response): Promise<string> {
  const body = await response.json().catch(() => null);
  const detail = body?.detail;
  if (Array.isArray(detail)) return detail.map((item: { msg?: string }) => item.msg).filter(Boolean).join(', ') || 'Request failed.';
  return typeof detail === 'string' ? detail : 'Request failed. Please try again.';
}

function authFetch(recruiter: Recruiter, input: RequestInfo | URL, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${recruiter.access_token}`);
  return fetch(input, { ...init, headers });
}

function App() {
  const [recruiter, setRecruiter] = useState<Recruiter | null>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('resumeai-recruiter') || 'null');
      return stored?.access_token ? stored : null;
    } catch { return null; }
  });
  const [tab, setTab] = useState<'Overview' | 'Candidates' | 'Job descriptions' | 'Reports'>('Overview');
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [query, setQuery] = useState('');
  const [pageError, setPageError] = useState('');
  const [uploadMessage, setUploadMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [showJob, setShowJob] = useState(false);
  const [editingJob, setEditingJob] = useState<Job | null>(null);
  const [jobTitle, setJobTitle] = useState('');
  const [description, setDescription] = useState('');
  const [skills, setSkills] = useState('');
  const [jobError, setJobError] = useState('');
  const [activeJobId, setActiveJobId] = useState<number | null>(null);
  const [matches, setMatches] = useState<Match[]>([]);
  const [matchError, setMatchError] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!recruiter) return;
    setPageError('');
    try {
      const [candidateResponse, jobResponse, reportResponse] = await Promise.all([
        authFetch(recruiter, `${API}/candidates`),
        authFetch(recruiter, `${API}/jobs`),
        authFetch(recruiter, `${API}/reports/summary`),
      ]);
      for (const response of [candidateResponse, jobResponse, reportResponse]) {
        if (!response.ok) throw new Error(await readError(response));
      }
      setCandidates(await candidateResponse.json());
      setJobs(await jobResponse.json());
      setReport(await reportResponse.json());
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Could not load recruitment data.');
    }
  }, [recruiter]);

  useEffect(() => { void load(); }, [load]);

  const filteredCandidates = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return candidates;
    return candidates.filter(candidate =>
      [candidate.name, candidate.email || '', candidate.skills.join(' '), candidate.education.join(' ')]
        .join(' ').toLowerCase().includes(term),
    );
  }, [candidates, query]);

  const handleAuthenticated = (account: Recruiter) => {
    localStorage.setItem('resumeai-recruiter', JSON.stringify(account));
    setRecruiter(account);
  };

  const logout = () => {
    localStorage.removeItem('resumeai-recruiter');
    setRecruiter(null);
    setCandidates([]);
    setJobs([]);
    setReport(null);
  };

  const uploadResume = async (file?: File) => {
    if (!file || !recruiter) return;
    setUploadMessage('');
    if (!file.name.toLowerCase().endsWith('.pdf') || (file.type && file.type !== 'application/pdf')) {
      setUploadMessage('Please choose a PDF resume.');
      return;
    }
    if (file.size > MAX_RESUME_BYTES) {
      setUploadMessage('The PDF must be 10 MB or smaller.');
      return;
    }
    const form = new FormData();
    form.append('file', file);
    setBusy(true);
    try {
      const response = await authFetch(recruiter, `${API}/candidates/upload`, { method: 'POST', body: form });
      if (!response.ok) throw new Error(await readError(response));
      const candidate: Candidate = await response.json();
      setUploadMessage(`Resume analyzed for ${candidate.name}.`);
      await load();
    } catch (error) {
      setUploadMessage(error instanceof Error ? error.message : 'Resume upload failed.');
    } finally {
      setBusy(false);
    }
  };

  const openNewJob = () => {
    setEditingJob(null); setJobTitle(''); setDescription(''); setSkills(''); setJobError(''); setShowJob(true);
  };

  const openEditJob = (job: Job) => {
    setEditingJob(job); setJobTitle(job.title); setDescription(job.description);
    setSkills(job.required_skills.join(', ')); setJobError(''); setShowJob(true);
  };

  const saveJob = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!recruiter) return;
    setJobError('');
    const form = new FormData();
    form.append('title', jobTitle.trim());
    form.append('description', description.trim());
    form.append('required_skills', skills);
    try {
      const response = await authFetch(recruiter,
        `${API}/jobs${editingJob ? `/${editingJob.id}` : ''}`,
        { method: editingJob ? 'PUT' : 'POST', body: form },
      );
      if (!response.ok) throw new Error(await readError(response));
      setShowJob(false); setEditingJob(null);
      await load();
    } catch (error) {
      setJobError(error instanceof Error ? error.message : 'Unable to save position.');
    }
  };

  const deleteJob = async (job: Job) => {
    if (!recruiter || !window.confirm(`Delete position “${job.title}”?`)) return;
    setPageError('');
    try {
      const response = await authFetch(recruiter, `${API}/jobs/${job.id}`, { method: 'DELETE' });
      if (!response.ok) throw new Error(await readError(response));
      if (activeJobId === job.id) { setActiveJobId(null); setMatches([]); }
      await load();
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Unable to delete position.');
    }
  };

  const toggleMatches = async (job: Job) => {
    if (activeJobId === job.id) { setActiveJobId(null); setMatches([]); return; }
    setActiveJobId(job.id); setMatches([]); setMatchError('');
    try {
      if (!recruiter) return;
      const response = await authFetch(recruiter, `${API}/jobs/${job.id}/matches`);
      if (!response.ok) throw new Error(await readError(response));
      setMatches(await response.json());
    } catch (error) {
      setMatchError(error instanceof Error ? error.message : 'Could not load matches.');
    }
  };

  const focusSearch = () => {
    setTab('Candidates');
    window.setTimeout(() => searchRef.current?.focus(), 0);
  };

  if (!recruiter) return <AuthPage onAuthenticated={handleAuthenticated} />;

  return (
    <div className="app">
      <aside>
        <div className="brand"><span>RA</span><div><b>ResumeAI</b><small>RECRUITMENT INTELLIGENCE</small></div></div>
        <nav>
          {([['Overview', BarChart3], ['Candidates', Users], ['Job descriptions', BriefcaseBusiness], ['Reports', FileText]] as const).map(([name, Icon]) => (
            <button key={name} className={tab === name ? 'active' : ''} onClick={() => setTab(name)}><Icon size={18}/>{name}</button>
          ))}
        </nav>
        <div className="aside-bottom">
          <div className="help">Recruitment workspace<br/><span>Manage candidates and positions</span></div>
          <div className="profile"><div className="avatar">{recruiter.name.slice(0, 2).toUpperCase()}</div><div className="profile-info"><b>{recruiter.name}</b><small>{recruiter.email}</small></div><button className="logout-btn" onClick={logout} title="Sign out" aria-label="Sign out"><LogOut size={16}/></button></div>
        </div>
      </aside>

      <main>
        <header>
          <div><p className="eyebrow">RECRUITMENT WORKSPACE</p><h1>{tab === 'Overview' ? `Welcome, ${recruiter.name.split(' ')[0]}.` : tab}</h1><p className="sub">Review resumes, positions, and candidate fit.</p></div>
          <div className="header-actions"><button className="icon-btn" onClick={focusSearch} title="Search candidates"><Search size={19}/></button><button className="primary" onClick={openNewJob}><Plus size={18}/> New job</button></div>
        </header>

        {pageError && <div className="notice error-notice" role="alert">{pageError}<button onClick={() => setPageError('')} aria-label="Dismiss"><X size={16}/></button></div>}

        {tab === 'Overview' && <>
          <section className="metric-grid">
            <Metric label="Total candidates" value={candidates.length} detail="Resumes in your talent pool" icon={Users} color="purple"/>
            <Metric label="Open positions" value={jobs.length} detail="Active roles you’re hiring for" icon={BriefcaseBusiness} color="orange"/>
            <Metric label="Avg. skill match" value={report && candidates.length && jobs.length ? `${report.average_match}%` : '—'} detail="Across candidate and position pairs" icon={BarChart3} color="green"/>
          </section>
          <div className="content-grid">
            <section className="panel upload-panel">
              <div className="panel-title"><div><h2>Upload resumes</h2><p>Add a candidate PDF to extract their profile.</p></div><UploadCloud size={22}/></div>
              <label className="dropzone" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); void uploadResume(event.dataTransfer.files[0]); }}>
                <input type="file" accept="application/pdf,.pdf" onChange={event => { void uploadResume(event.target.files?.[0]); event.target.value = ''; }}/>
                <UploadCloud size={28}/><b>{busy ? 'Analyzing resume…' : 'Drop a PDF resume here'}</b><span>or click to browse · Max 10 MB</span>
              </label>
              {uploadMessage && <p className={uploadMessage.startsWith('Resume analyzed') ? 'form-success' : 'form-error'} role="status">{uploadMessage}</p>}
              <div className="tip"><span>✦</span><div><b>Resume extraction</b><p>Contact details, education, and catalog skills are extracted from the PDF.</p></div></div>
            </section>
            <section className="panel activity"><div className="panel-title"><div><h2>Recent candidates</h2><p>Latest resumes in your talent pool.</p></div><button className="text-btn" onClick={() => setTab('Candidates')}>View all →</button></div>
              {candidates.slice(0, 4).map(candidate => <CandidateRow key={candidate.id} candidate={candidate}/>)}
              {!candidates.length && <Empty text="No candidates yet. Upload a PDF to get started."/>}
            </section>
          </div>
        </>}

        {tab === 'Candidates' && <section className="panel full">
          <div className="toolbar"><div><h2>Candidate talent pool</h2><p>Search extracted candidate profiles and resume details.</p></div><label className="primary upload-btn"><UploadCloud size={17}/> Upload PDF<input type="file" accept="application/pdf,.pdf" onChange={event => { void uploadResume(event.target.files?.[0]); event.target.value = ''; }}/></label></div>
          <div className="search"><Search size={17}/><input ref={searchRef} placeholder="Search by name, email, skill, or education…" value={query} onChange={event => setQuery(event.target.value)}/>{query && <button onClick={() => setQuery('')} aria-label="Clear search"><X size={15}/></button>}</div>
          {filteredCandidates.map(candidate => <CandidateRow key={candidate.id} candidate={candidate} detailed/>)}
          {!filteredCandidates.length && <Empty text={query ? 'No matching candidates found.' : 'No candidates yet. Upload a PDF to get started.'}/>}
        </section>}

        {tab === 'Job descriptions' && <section className="panel full">
          <div className="toolbar"><div><h2>Job positions</h2><p>Create, edit, remove, and match positions against candidates.</p></div><button className="primary" onClick={openNewJob}><Plus size={17}/> Add position</button></div>
          {jobs.map(job => <div className="job-entry" key={job.id}>
            <div className="job-card"><div className="job-icon"><BriefcaseBusiness size={19}/></div><div className="job-details"><h3>{job.title}</h3><p>{job.description}</p><p><b>Required skills:</b> {job.required_skills.join(' · ') || 'No skills added yet'}</p></div><span className="status">ACTIVE</span></div>
            <div className="job-controls"><button className="job-action" onClick={() => void toggleMatches(job)}>{activeJobId === job.id ? 'Hide matches' : 'View matches'}</button><button className="job-action" onClick={() => openEditJob(job)}><Pencil size={14}/> Edit</button><button className="job-action delete" onClick={() => void deleteJob(job)}><Trash2 size={14}/> Delete</button></div>
            {activeJobId === job.id && <div className="match-panel"><h3>Candidate matches</h3>{matchError && <p className="form-error">{matchError}</p>}{matches.map(match => <div className="match-row" key={match.id}><div><b>{match.name}</b><small>Matched: {match.matched_skills.join(', ') || 'None'}{match.missing_skills.length ? ` · Missing: ${match.missing_skills.join(', ')}` : ' · No missing skills'}</small></div><strong>{match.score}%</strong></div>)}{!matches.length && !matchError && <p className="muted">No candidates available to match yet.</p>}</div>}
          </div>)}
          {!jobs.length && <Empty text="Create your first position to start matching candidates."/>}
        </section>}

        {tab === 'Reports' && <section className="panel full">
          <div className="toolbar"><div><h2>Recruitment report</h2><p>Summary across your current candidates and positions.</p></div><button className="text-btn" onClick={() => void load()}>Refresh report</button></div>
          <section className="metric-grid report-grid"><Metric label="Candidates" value={report?.candidates ?? candidates.length} detail="Profiles saved" icon={Users} color="purple"/><Metric label="Positions" value={report?.jobs ?? jobs.length} detail="Roles being hired for" icon={BriefcaseBusiness} color="orange"/><Metric label="Average match" value={report && candidates.length && jobs.length ? `${report.average_match}%` : '—'} detail="Across candidate and position pairs" icon={BarChart3} color="green"/></section>
          <h3 className="report-heading">Most common extracted skills</h3>
          {report?.top_skills.length ? <div className="tags report-tags">{report.top_skills.map(skill => <i key={skill}>{skill}</i>)}</div> : <Empty text="Skill insights will appear after resumes are uploaded."/>}
        </section>}

        {showJob && <div className="modal-bg" onMouseDown={event => { if (event.target === event.currentTarget) setShowJob(false); }}><form className="modal" onSubmit={saveJob}>
          <button type="button" className="modal-close" onClick={() => setShowJob(false)} aria-label="Close"><X size={18}/></button>
          <h2>{editingJob ? 'Edit job position' : 'New job position'}</h2><p>Enter the role details and comma-separated required skills.</p>
          <label>Position title<input required maxLength={180} placeholder="e.g. Senior Python Engineer" value={jobTitle} onChange={event => setJobTitle(event.target.value)}/></label>
          <label>Job description<textarea required placeholder="Describe the role and responsibilities" value={description} onChange={event => setDescription(event.target.value)}/></label>
          <label>Required skills<input placeholder="Python, FastAPI, PostgreSQL" value={skills} onChange={event => setSkills(event.target.value)}/></label>
          {jobError && <p className="form-error" role="alert">{jobError}</p>}
          <div className="modal-actions"><button type="button" onClick={() => setShowJob(false)}>Cancel</button><button className="primary" disabled={busy}>{editingJob ? 'Save changes' : 'Create position'}</button></div>
        </form></div>}
      </main>
    </div>
  );
}

function AuthPage({ onAuthenticated }: { onAuthenticated: (recruiter: Recruiter) => void }) {
  const [registerMode, setRegisterMode] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setError(''); setBusy(true);
    const form = new FormData();
    if (registerMode) form.append('name', name.trim());
    form.append('email', email.trim()); form.append('password', password);
    try {
      const response = await fetch(`${API}/auth/${registerMode ? 'register' : 'login'}`, { method: 'POST', body: form });
      if (!response.ok) throw new Error(await readError(response));
      onAuthenticated(await response.json());
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not sign in.');
    } finally { setBusy(false); }
  };
  return <div className="auth-screen"><form className="auth-card" onSubmit={submit}>
    <div className="brand auth-brand"><span>RA</span><div><b>ResumeAI</b><small>RECRUITMENT INTELLIGENCE</small></div></div>
    <h1>{registerMode ? 'Create recruiter account' : 'Welcome back'}</h1><p>{registerMode ? 'Register to manage your recruiting workspace.' : 'Sign in to continue to your recruiting workspace.'}</p>
    {registerMode && <label>Your name<input required maxLength={120} autoComplete="name" value={name} onChange={event => setName(event.target.value)}/></label>}
    <label>Email address<input type="email" required autoComplete="email" value={email} onChange={event => setEmail(event.target.value)}/></label>
    <label>Password<input type="password" required minLength={8} autoComplete={registerMode ? 'new-password' : 'current-password'} value={password} onChange={event => setPassword(event.target.value)}/></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="primary auth-submit" disabled={busy}>{busy ? 'Please wait…' : registerMode ? 'Create account' : 'Sign in'}</button>
    <p className="auth-switch">{registerMode ? 'Already registered?' : 'New recruiter?'} <button type="button" onClick={() => { setRegisterMode(!registerMode); setError(''); }}>{registerMode ? 'Sign in' : 'Create an account'}</button></p>
  </form></div>;
}

function Metric({ label, value, detail, icon: Icon, color }: { label: string; value: React.ReactNode; detail: string; icon: React.ElementType; color: string }) {
  return <div className="metric"><div className={`metric-icon ${color}`}><Icon size={19}/></div><p>{label}</p><strong>{value}</strong><small>{detail}</small></div>;
}

function CandidateRow({ candidate, detailed = false }: { candidate: Candidate; detailed?: boolean }) {
  return <div className="candidate-row"><div className="candidate-avatar">{candidate.name.slice(0, 2).toUpperCase()}</div><div className="candidate-info"><b>{candidate.name}</b><span>{[candidate.email, candidate.phone].filter(Boolean).join(' · ') || 'No contact details found'}</span>{detailed && <><div className="tags">{candidate.skills.map(skill => <i key={skill}>{skill}</i>)}</div>{candidate.education.map((item, index) => <small className="education" key={`${candidate.id}-education-${index}`}>{item}</small>)}</>}</div><span className="candidate-skills">{candidate.skills.slice(0, 3).join(' · ') || 'Skills pending'}</span><CheckCircle2 className="check" size={18}/></div>;
}

function Empty({ text }: { text: string }) { return <div className="empty"><FileText size={25}/><span>{text}</span></div>; }

createRoot(document.getElementById('root')!).render(<App/>);
