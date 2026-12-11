# Academic Project Management (APM) — React + Express + MySQL

Full-stack Academic Project Management system built with **React (Vite)**, **Node.js / Express**, **MySQL 8.0**, **Firebase Phone Authentication**, and **Chart.js**.

---

## Architecture

- **`client/`** — React 18 + React Router + Chart.js + Firebase Web SDK (`http://localhost:5173`)
- **`server/`** — Node.js / Express REST API + `mysql2` + Firebase Admin SDK + Multer + Nodemailer (`http://localhost:5000`)
- **`server/sql/schema.sql`** — MySQL schema (users, projects, project_members, tasks, progress_updates, feedback, uploaded_files, update_challenges, password_reset_tokens, audit_logs)

---

## Quick Setup (Windows PowerShell)

### 1. Configure Environment
- Copy `server/.env.example` to `server/.env` and set your MySQL `DATABASE_URL` and optional SMTP credentials.
- Copy `client/.env.example` to `client/.env` and set your Firebase Web SDK keys (`VITE_FIREBASE_*`).
- Place your Firebase Admin SDK JSON at `server/firebase-service-account.json`.

### 2. Initialize Database & Create Admin / Teacher Accounts
```powershell
npm run db:init
npm run create-admin
npm run create-teacher
```

### 3. Start Both React Frontend & Express API
```powershell
npm run dev
```
Open **`http://localhost:5173`** in your browser.

---

## Available Scripts

- `npm run dev` — Starts Express API (`http://localhost:5000`) and React Vite (`http://localhost:5173`) concurrently.
- `npm test` — Runs the automated API, RBAC, OTP, group project, and password recovery test suites against MySQL.
- `npm run build` — Builds the production React bundle into `client/dist/`.
- `npm run db:init` — Applies `server/sql/schema.sql` to your MySQL database.
- `npm run create-admin` — One-time interactive CLI to create the Administrator account.
- `npm run create-teacher` — Interactive CLI to create an approved teacher/faculty account.
