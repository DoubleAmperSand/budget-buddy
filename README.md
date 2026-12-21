# Budget Manager

A self-hosted household budget app: plan a budget per bank account, pull in
transactions (NZ banks via Akahu, or statement files), and reconcile them against the plan.
Each install keeps its data in its own SQLite database; nothing about a household lives in the code.

## Tech Stack

- **Frontend:** React 18 + TypeScript + Vite + Tailwind CSS + Recharts
- **Backend:** Node.js + Express + TypeScript + Prisma ORM + SQLite
- **Banking:** Akahu NZ open-banking integration

## Features

- 🧭 First-run setup wizard: household, accounts, bank connection, starter budget
- 📊 Budget planning by account (you choose the accounts)
- 👥 Several people can sign in to the same household
- 🏦 Automatic daily bank sync via Akahu API
- 📥 Manual CSV/OFX/XLSX import with duplicate detection
- ✅ Transaction reconciliation with auto-match rules
- 📈 Insights — spending by category and vendor
- 📉 Profit & Loss — monthly income vs expenses
- 💰 Savings & Investments — compound interest simulator (10/20/30yr)
- 🔄 Subscriptions tracker
- 🌙 Dark / light mode

## Getting Started

### Prerequisites

- Node.js 18+
- An [Akahu](https://akahu.nz) account (optional — for automatic bank sync)

### Backend

```bash
cd backend
cp .env.example .env
npm install
npx prisma db push
npm run dev
```

### Frontend

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173

### First-time setup

1. Start the backend. On an empty database it prints a **setup code** in its log.
2. Open the app, enter the code and create your account. The code shows you're the
   person who installed it, so nobody else who can reach the URL can claim the app.
3. The setup wizard asks for a household name and your accounts, connects your bank
   (Akahu) or explains file import, and starts a budget.
4. Use **Reconcile** to match transactions to budget lines. Rules you create there apply
   automatically to future imports.

Add other people under **Settings → Household**. Open sign-up is disabled.

## Environment Variables

See `backend/.env.example` for all available options. Akahu tokens are entered in the setup wizard or Settings and stored in the database, so `.env` only needs server settings.

## Deploying (Unraid / Docker)

Every push to `main` builds a Docker image and publishes it to
`ghcr.io/doubleampersand/budget-buddy` via GitHub Actions. See **[DEPLOY.md](DEPLOY.md)**
for the Unraid setup and the update/rollback flow.

## Data

In development, data is stored in a local SQLite database at `backend/prisma/prisma/dev.db`.
In the container it lives in `/data/budget.db`, with automatic backups in `/data/backups/`
before each update. The database is excluded from git because it holds the household's financial data.
