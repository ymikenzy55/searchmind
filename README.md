# SearchMind — AI Research Assistant

A full-stack AI research assistant with real-time web search, JWT authentication, and persistent per-user conversation memory.

> Built with **Next.js 14 + FastAPI + LangChain + Groq + Tavily + SQLite**.

---

## Problem being solved

Most AI chat assistants are stateless: they forget past conversations, cannot look up current information, and require no login. SearchMind solves three problems:

1. **No memory** — conversations are lost on refresh. SearchMind persists every message per user/session in SQLite.
2. **Stale knowledge** — LLMs are trained on old data. SearchMind augments answers with live web search via Tavily.
3. **No identity / access control** — anyone can use the chat anonymously. SearchMind requires registration and JWT-authenticated sessions.

---

## What it does

| Area | Capability |
|------|------------|
| **🔐 Authentication** | Register, login, bcrypt password hashing, JWT sessions |
| **💬 Chat** | Streamed AI responses with per-user conversation history |
| **🔍 Web search** | Real-time lookup for current events, prices, and facts via Tavily |
| **🧠 Memory** | Persistent context across sessions; resume past conversations |
| **🌓 Theme** | Dark/light mode with system preference detection |
| **📱 Responsive** | Mobile-friendly Next.js frontend |

---

## How it works

### Architecture

```mermaid
flowchart TD
    User[User Browser] <-->|HTTP / WebSocket| Frontend[Next.js Frontend<br/>localhost:3000]
    Frontend <-->|REST API| Backend[FastAPI Backend<br/>localhost:8001]
    Backend <-->|JWT verify| DB[(SQLite<br/>users.db / conversation_history.db)]
    Backend -->|LangChain Agent| LLM[Groq LLM<br/>ChatGroq]
    Backend -->|Search tool| Search[Tavily Search API]
    Backend -->|Verify answer| Verify[Verify Response Agent<br/>Groq LLM]
    Backend -->|Store messages| DB
```

### Request flow

```mermaid
sequenceDiagram
    participant U as User
    participant F as Frontend (Next.js)
    participant B as Backend (FastAPI)
    participant A as LangChain Agent
    participant G as Groq LLM
    participant T as Tavily Search
    participant V as Verify Agent
    participant D as SQLite

    U->>F: Type message + send
    F->>B: POST /api/chat/query (Bearer token)
    B->>D: Load recent conversation context
    B->>A: invoke agent with context
    A->>G: generate plan / answer
    alt needs current info
        A->>T: web search
        T-->>A: search results
    end
    A-->>B: raw answer
    B->>V: verify accuracy (Groq)
    V-->>B: final answer
    B->>D: save user + assistant messages
    B-->>F: streamed response
    F-->>U: render message
```

### Stack

**Frontend**
- Next.js 14 (App Router), React, TypeScript
- Tailwind CSS, `next-themes` (dark/light), Lucide icons

**Backend**
- FastAPI, Uvicorn
- LangChain + `langchain-groq` (Groq LLM)
- Tavily Search (web search)
- SQLite (users + conversations)
- JWT (PyJWT) + bcrypt (password hashing)

---

## Project structure

```
searchmind/
├── README.md
├── QUICKSTART.md          # 5-minute setup guide
├── DEPLOYMENT.md          # Production deployment guide
├── PROJECT_SUMMARY.md     # Streamlit → Next.js/FastAPI migration notes
├── start-dev.ps1          # Windows one-command dev startup
├── .gitignore
├── backend/
│   ├── api.py             # FastAPI app, auth & chat routes
│   ├── agent.py           # LangChain agent (Groq + Tavily + verify)
│   ├── memory.py          # SQLite conversation memory
│   ├── database.py        # User management (register/login)
│   ├── requirements.txt   # Python dependencies
│   ├── .env.example       # Backend env template
│   ├── vercel.json        # Vercel config
│   ├── runtime.txt
│   └── test_agent.py      # Agent smoke test
└── frontend/
    ├── app/               # Next.js App Router
    │   ├── page.tsx       # Chat page
    │   ├── layout.tsx     # Root layout
    │   └── auth/          # login & register pages
    ├── components/        # Chat, ThemeProvider, LoadingSpinner
    ├── context/           # AuthContext
    ├── package.json
    ├── tailwind.config.ts
    ├── tsconfig.json
    └── .env.local.example # Frontend env template
```

---

## Prerequisites

- Python 3.11+
- Node.js 18+
- [Groq API key](https://console.groq.com)
- [Tavily API key](https://tavily.com)

---

## Quick start

### 1. Clone

```bash
git clone https://github.com/ymikenzy55/searchmind.git
cd searchmind
```

### 2. Backend

```bash
cd backend
python -m venv .venv
# Windows:
.venv\Scripts\activate
# Mac/Linux:
# source .venv/bin/activate
pip install -r requirements.txt
copy .env.example .env   # Windows (cp .env.example .env on Mac/Linux)
```

Edit `backend/.env`:

```env
GROQ_API_KEY=gsk_your_groq_key
TAVILY_API_KEY=tvly_your_tavily_key
CREATOR_NAME=YourName
JWT_SECRET_KEY=change-me-to-a-strong-random-string
```

Generate a strong JWT secret:

```bash
python -c "import secrets; print(secrets.token_urlsafe(32))"
```

Run the backend:

```bash
python api.py   # http://localhost:8001
```

### 3. Frontend

Open a new terminal:

```bash
cd frontend
npm install
npm run dev     # http://localhost:3000
```

Create `frontend/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:8001
```

### 4. Use it

Open [http://localhost:3000](http://localhost:3000), register an account, and start chatting. Ask about current events to see live web search in action.

> Windows users can run `.\\start-dev.ps1` to start both servers at once.

---

## API reference

Base URL: `http://localhost:8001`

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| `GET` | `/` | API status | No |
| `GET` | `/api/health` | Health check | No |
| `POST` | `/api/auth/register` | Register a user | No |
| `POST` | `/api/auth/login` | Login (returns JWT) | No |
| `GET` | `/api/auth/me` | Current user info | Yes |
| `POST` | `/api/chat/query` | Send a message (streamed) | Yes |
| `GET` | `/api/chat/history` | Conversation history | Yes |
| `DELETE` | `/api/chat/history` | Clear history | Yes |
| `GET` | `/api/chat/sessions` | User's sessions | Yes |

Interactive docs: [http://localhost:8001/docs](http://localhost:8001/docs)

---

## Environment variables

### Backend (`backend/.env`)

| Variable | Required | Description |
|----------|----------|-------------|
| `GROQ_API_KEY` | Yes | Groq API key |
| `TAVILY_API_KEY` | Yes | Tavily search API key |
| `CREATOR_NAME` | No | Assistant creator name (default: Mike) |
| `JWT_SECRET_KEY` | Yes | Secret for signing JWTs |

### Frontend (`frontend/.env.local`)

| Variable | Required | Description |
|----------|----------|-------------|
| `NEXT_PUBLIC_API_URL` | Yes | Backend base URL |

---

## Deployment

| Service | Role | Notes |
|---------|------|-------|
| Vercel | Frontend | Set root dir to `frontend`; add `NEXT_PUBLIC_API_URL` |
| Railway / Render / Fly.io | Backend | Set root dir to `backend`; add all `.env` vars |

See **DEPLOYMENT.md** for step-by-step instructions.

After deploying the backend, update CORS origins in `backend/api.py` and `NEXT_PUBLIC_API_URL` on the frontend, then redeploy.

---

## License

MIT
