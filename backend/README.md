# Theadal Backend API

Django REST Framework backend with JWT authentication, email OTP verification, role-based employer & job seeker portals, skill-based job recommendations, resume uploads, Gemini AI Career Assistant, 24-hour interview reminders, career roadmaps, and pre-seeded sample data for the **Theadal** frontend.

## Quick Start

From this directory (`backend`):

```powershell
# 1. Create & activate the virtual environment (if not already present)
python -m venv .venv
.\.venv\Scripts\Activate.ps1

# 2. Install dependencies
pip install -r requirements.txt

# 3. Copy .env.example to .env and add your GEMINI_API_KEY
Copy-Item .env.example .env

# 4. Apply migrations (already applied for the included db.sqlite3)
python manage.py migrate

# 5. Seed demo data (idempotent — safe to re-run)
python manage.py seed_data

# 6. Start the API server on http://127.0.0.1:8000
python manage.py runserver 127.0.0.1:8000
```

Then run the frontend in a separate terminal:

```powershell
cd ..\frontend
npm install
npm run dev
```

The frontend runs on `http://localhost:5174` and connects to `http://127.0.0.1:8000/api` (CORS is pre-configured for ports `5174` and `5173`).

## Gemini AI Configuration

Set these variables in `backend/.env` (never commit `.env`):

```env
GEMINI_API_KEY=your_google_ai_studio_key
GEMINI_MODEL=gemini-3.5-flash-lite
```

The backend automatically falls back across `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, and `gemini-3.5-flash` if a model returns `404`, `503`, or times out. When `GEMINI_API_KEY` is blank, `/api/assistant/chat/` falls back gracefully to local job search.

## Demo Accounts

All seeded accounts are already email-verified:

| Role | Email | Password | Notes |
| --- | --- | --- | --- |
| Job Seeker | `ananya.rao@example.com` | `Theadal@2026` | Full profile, resume, 4 applications, 3 saved jobs, 2 upcoming interviews, roadmap progress |
| Job Seeker | `karthik.menon@example.com` | `Theadal@2026` | Data Analyst profile with applications visible inside employer portals |
| Employer | `hr@kaveritech.example` | `Theadal@2026` | Kaveri Systems (4 vacancies, live applicants with answers & resume content) |
| Employer | `talent@velancloud.example` | `Theadal@2026` | Velan Cloud Labs (3 vacancies including an international Dubai role) |
| Django Admin | `admin@theadal.example` | `Admin@2026` | Access `/admin/` to browse or edit all data |

## Seeded Data Overview

- **24 Jobs** across all three categories:
  - **10 Private Sector Jobs** (mix of live `Theadal employer listing` vacancies with screening questions & curated listings across Bengaluru, Chennai, Hyderabad, Mumbai, Pune, Delhi, and Remote)
  - **7 Foreign / International Jobs** (Berlin & Munich Germany, Singapore, Toronto Canada, London UK, Sydney Australia, Dubai UAE)
  - **7 Government Jobs** (SSC CGL 2026, IBPS Bank PO 2026, RRB NTPC, UPSC Administrative Officer, TNPSC Assistant Engineer, ISRO Scientist/Engineer SC, DRDO Research Associate)
- **4 Career Roadmaps** (5 milestones each = 20 milestones)
- **Companies, candidate profiles, resumes, applications with full status history, upcoming interviews, and notifications**

## Development Email & OTP Behavior

By default, `EMAIL_BACKEND` uses Django's console backend so OTP verification emails and password reset links are printed in the server terminal. When `DEBUG=True` and the console backend is active, `EXPOSE_DEV_OTP=True` also appends `(Dev OTP: 123456)` to the registration/resend message so you can verify new accounts immediately in the UI. Set `EXPOSE_DEV_OTP=False` and configure SMTP settings in `.env` for production.

## API Endpoints

- **Health**: `GET /api/health/`
- **Auth**: `POST /api/auth/login/`, `/refresh/`, `/logout/`, `/register/`, `/employer/register/`, `/verify-otp/`, `/resend-otp/`, `/password-reset/`, `/password-reset/confirm/`
- **Account & Profile**: `GET /api/account/me/`, `GET/PATCH /api/profile/me/`
- **Dashboard & Matching**: `GET /api/dashboard/`, `GET /api/recommendations/`
- **AI Career Assistant (Gemini)**: `GET /api/assistant/status/`, `POST /api/assistant/chat/`
- **Jobs**: `GET /api/jobs/`, `GET /api/jobs/<id>/`, `POST /api/jobs/<id>/save/`, `POST /api/jobs/<id>/apply/`
- **Applications**: `GET /api/applications/`, `PATCH /api/applications/<id>/`
- **Career Roadmaps**: `GET /api/career/roadmaps/`, `PATCH /api/career/progress/<milestone_id>/`
- **Resumes**: `GET/POST /api/resumes/`, `GET/PATCH/DELETE /api/resumes/<id>/`, `POST /api/resumes/upload/`
- **Interviews & Reminders**: `GET/POST /api/interviews/`, `GET/PATCH/DELETE /api/interviews/<id>/`, `GET /api/interviews/reminders/`
- **Notifications**: `GET /api/notifications/`, `PATCH/DELETE /api/notifications/<id>/`, `POST /api/notifications/mark-all-read/`
- **Settings**: `GET/PATCH /api/settings/`, `POST /api/settings/change-password/`
- **Employer Portal**: `GET /api/employer/dashboard/`, `GET/PATCH /api/employer/profile/`, `GET/POST/PATCH/DELETE /api/employer/jobs/`, `GET/PATCH /api/employer/applications/`
- **Admin UI**: `http://127.0.0.1:8000/admin/`

## Running Tests

```powershell
python manage.py test api
```
