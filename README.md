# Theadal — Complete Project (Frontend + Backend)

This project contains the complete **Theadal** job-search and employer workspace application with pre-seeded sample data, Gemini AI Career Assistant, live voice frequency visualizer, and 24-hour female voice interview reminders.

## Structure

- `frontend/` — React + Vite frontend (`http://localhost:5174`)
- `backend/` — Django REST Framework backend with JWT auth, OTP verification, Gemini AI Career Assistant, 24h interview reminders, and pre-seeded `db.sqlite3` (`http://127.0.0.1:8000`)

## Highlights

- Two-tier frosted glass navigation bar with smooth sliding active highlight pill and mild mix page transitions
- Aesthetic espresso-and-champagne User Dashboard and Employer Portal
- **Gemini AI Career Assistant** (`/assistant` + floating popup) with real job grounding, black high-contrast chat typography, voice input with live 18-bar frequency visualizer, and read-aloud support
- **24-hour interview reminder** with automatic female English voice synthesis, gentle chime, animated wave bars, Snooze 1h, Dismiss, and desktop notifications (+ **Test 24h voice reminder** button on Interview Schedule)

## Quick Start

### 1. Start the Backend (Terminal 1)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Edit .env and add your GEMINI_API_KEY (never commit .env!)
python manage.py runserver 127.0.0.1:8000
```

> `db.sqlite3` is already migrated and seeded with demo data. To re-seed safely at any time:
> ```powershell
> python manage.py migrate
> python manage.py seed_data
> ```

### 2. Start the Frontend (Terminal 2)

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5174` in your browser. The frontend defaults to `http://127.0.0.1:8000/api` (see `frontend/.env.example`).

## Demo Accounts (Pre-Verified)

| Role | Email | Password |
| --- | --- | --- |
| Job Seeker | `ananya.rao@example.com` | `Theadal@2026` |
| Job Seeker | `karthik.menon@example.com` | `Theadal@2026` |
| Employer (Kaveri Systems) | `hr@kaveritech.example` | `Theadal@2026` |
| Employer (Velan Cloud Labs) | `talent@velancloud.example` | `Theadal@2026` |
| Django Admin (`/admin/`) | `admin@theadal.example` | `Admin@2026` |

## Tests

```powershell
cd backend
python manage.py test api
```
