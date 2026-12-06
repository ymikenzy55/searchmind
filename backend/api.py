from fastapi import FastAPI, HTTPException, Header
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional, List
import os
from dotenv import load_dotenv
from datetime import datetime, timedelta
import jwt
import hashlib
import bcrypt

try:
    from backend.agent import create_agent, query_agent
    from backend.memory import ConversationMemory
    from backend.database import Database
except ImportError:
    from agent import create_agent, query_agent
    from memory import ConversationMemory
    from database import Database

_ENV_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), '.env')
load_dotenv(_ENV_PATH, override=True)

app = FastAPI(title="SearchMind API", version="2.0.0")

from fastapi.responses import StreamingResponse
import json as _json
import asyncio

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "https://*.vercel.app"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

SECRET_KEY = os.getenv("JWT_SECRET_KEY", "your-secret-key-change-this-in-production")
ALGORITHM = "HS256"

def hash_password(password: str) -> str:
    digest = hashlib.sha256(password.encode('utf-8')).digest()
    return bcrypt.hashpw(digest, bcrypt.gensalt()).decode('utf-8')

def verify_password(password: str, hashed: str) -> bool:
    digest = hashlib.sha256(password.encode('utf-8')).digest()
    return bcrypt.checkpw(digest, hashed.encode('utf-8'))

print("Initializing services...")
try:
    memory = ConversationMemory()
    db = Database()
    agent_instance = None
    print("✅ Services initialized")
except Exception as e:
    print(f"❌ Service initialization error: {e}")
    raise

class UserRegister(BaseModel):
    name: str
    email: str
    password: str

class UserLogin(BaseModel):
    email: str
    password: str

class QueryRequest(BaseModel):
    message: str
    session_id: Optional[str] = "default"

class ChatResponse(BaseModel):
    response: str
    session_id: str

def create_access_token(data: dict):
    to_encode = data.copy()
    expire = datetime.utcnow() + timedelta(days=7)
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

def verify_token(token: str):
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        return payload
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token has expired")
    except jwt.JWTError:
        raise HTTPException(status_code=401, detail="Invalid token")

@app.on_event("startup")
async def startup_event():
    global agent_instance
    print("Starting up...")
    try:
        agent_instance = create_agent()
        db.init_db()
        print("✅ Startup complete")
    except Exception as e:
        print(f"❌ Startup error: {e}")

@app.get("/")
async def root():
    return {"message": "SearchMind API is running", "version": "2.0.0", "status": "active"}

@app.get("/health")
async def health():
    return {"status": "healthy"}

@app.post("/api/auth/register")
async def register(user: UserRegister):
    try:
        if db.get_user_by_email(user.email):
            raise HTTPException(status_code=400, detail="Email already registered")
        hashed_password = hash_password(user.password)
        user_id = db.create_user(user.name, user.email, hashed_password)
        token = create_access_token({"user_id": user_id, "email": user.email, "name": user.name})
        return {"token": token, "user": {"id": user_id, "name": user.name, "email": user.email}}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/api/auth/login")
async def login(user: UserLogin):
    try:
        db_user = db.get_user_by_email(user.email)
        if not db_user or not verify_password(user.password, db_user["password"]):
            raise HTTPException(status_code=401, detail="Invalid credentials")
        token = create_access_token({"user_id": db_user["id"], "email": db_user["email"], "name": db_user["name"]})
        return {"token": token, "user": {"id": db_user["id"], "name": db_user["name"], "email": db_user["email"]}}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/auth/me")
async def get_current_user(authorization: Optional[str] = None):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authorization header missing or invalid")
    token = authorization.split(" ", 1)[1]
    payload = verify_token(token)
    return {"user": {"id": payload.get("user_id"), "name": payload.get("name"), "email": payload.get("email")}}

@app.post("/api/chat/query")
async def chat_query(request: QueryRequest, token: Optional[str] = None):
    user_id = "guest"
    if token:
        try:
            payload = verify_token(token)
            user_id = payload.get("user_id")
        except Exception:
            pass

    session_id = f"{user_id}_{request.session_id}"
    if user_id != "guest":
        memory.save_session(session_id, str(user_id), request.message)

    async def event_stream():
        loop = asyncio.get_event_loop()
        queue: asyncio.Queue = asyncio.Queue()

        def on_status(msg: str):
            loop.call_soon_threadsafe(queue.put_nowait, {"type": "status", "data": msg})

        import concurrent.futures
        executor = concurrent.futures.ThreadPoolExecutor(max_workers=1)

        def run_agent():
            try:
                result = query_agent(agent_instance, request.message, session_id, on_status)
                loop.call_soon_threadsafe(queue.put_nowait, {"type": "done", "data": result})
            except Exception as e:
                loop.call_soon_threadsafe(queue.put_nowait, {"type": "error", "data": str(e)})

        future = executor.submit(run_agent)

        while True:
            event = await queue.get()
            yield f"data: {_json.dumps(event)}\n\n"
            if event["type"] in ("done", "error"):
                break

        executor.shutdown(wait=False)

    return StreamingResponse(event_stream(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

@app.get("/api/chat/sessions")
async def get_sessions(token: Optional[str] = None):
    try:
        if not token:
            return []
        payload = verify_token(token)
        user_id = str(payload.get("user_id"))
        return memory.get_sessions(user_id)
    except Exception as e:
        print(f"❌ Sessions error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/chat/history")
async def get_history(session_id: str = "default", token: Optional[str] = None):
    try:
        user_id = "guest"
        if token:
            payload = verify_token(token)
            user_id = payload.get("user_id")
        full_session_id = f"{user_id}_{session_id}"
        return memory.get_conversation_history(full_session_id, limit=50)
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.delete("/api/chat/history")
async def clear_history(session_id: str = "default", token: Optional[str] = None):
    try:
        user_id = "guest"
        if token:
            payload = verify_token(token)
            user_id = payload.get("user_id")
        full_session_id = f"{user_id}_{session_id}"
        memory.clear_history(full_session_id)
        return {"message": "History cleared successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

if __name__ == "__main__":
    import uvicorn
    print("🚀 Starting SearchMind API...")
    uvicorn.run(app, host="0.0.0.0", port=8001)
