# Academic Project Management (APM) — React + Python Flask + MySQL

Full-stack Academic Project Management system with a **Python Flask** backend (`server_flask/`), **React (Vite)** frontend (`client/`), **MySQL 8.0** (`apm_db`), **Firebase Phone Authentication**, and **Chart.js**.

---

## Architecture

- **`server_flask/`** — Python Flask REST API (`http://localhost:5000`) using Flask-SQLAlchemy, Flask-Login, Flask-WTF (CSRF), Flask-CORS, Firebase Admin SDK, `bcrypt` + `Werkzeug`, and 15-minute inactivity auto-logout.
- **`client/`** — React 18 + React Router + Chart.js + Firebase Web SDK (`http://localhost:5173`, proxying `/api/*` to Flask `:5000`).
- **`server/sql/schema.sql`** — MySQL 15-table schema (`users`, `projects`, `project_members`, `tasks`, `progress_updates`, `feedback`, `uploaded_files`, `project_stages`, `student_stage_progress`, `stage_submissions`, `stage_submission_files`, `stage_status_history`, `update_challenges`, `password_reset_tokens`, `audit_logs`).
- **`server/` & `backups/`** — Original Node.js backend and pre-migration database/source backup preserved intact.

---

## Quick Setup (Windows PowerShell)

### 1. Python Virtual Environment & Dependencies
```powershell
python -m venv server_flask\.venv
server_flask\.venv\Scripts\pip.exe install -r server_flask\requirements.txt
```

### 2. Configure Environment
- Copy `server_flask\.env.example` to `server_flask\.env` (if `server_flask\.env` is absent, Flask automatically falls back to `server\.env`).
- Set `DATABASE_URL` (`mysql+pymysql://root:your-password@127.0.0.1:3306/apm_db`) and optional SMTP settings.
- Ensure `server\firebase-service-account.json` exists and `client\.env` holds your `VITE_FIREBASE_*` keys.

### 3. Start the Application
Run Flask backend + React Vite dev server together:
```powershell
npm run dev
```
Or build React once (`npm run build`) and serve everything directly from Flask:
```powershell
npm run dev:flask
```
Open **`http://localhost:5173`** (Vite dev) or **`http://localhost:5000`** (Flask single-server).

---

## Available Commands

- `npm run dev` — Starts Python Flask API (`http://localhost:5000`) and React Vite (`http://localhost:5173`) concurrently.
- `npm run dev:flask` — Starts only the Python Flask backend (`server_flask\run.py`).
- `npm test` — Runs the `pytest` suite in `server_flask\tests\`.
- `npm run build` — Builds the production React bundle into `client\dist\`.
- `npm run db:init` — Initializes the MySQL schema from `server\sql\schema.sql`.
- `npm run create-admin` — One-time CLI to create the Administrator account.
- `npm run create-teacher` — CLI to create an approved teacher/faculty account.
