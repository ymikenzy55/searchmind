"use client";

import { useState, useEffect, useRef } from "react";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "next-themes";
import axios from "axios";
import { Send, Moon, Sun, LogOut, Menu, Plus, User, X, MessageSquare, Trash2 } from "lucide-react";
import AuthModal from "./AuthModal";
import InstallPrompt from "./InstallPrompt";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8001";

interface Message {
  role: "user" | "assistant";
  content: string;
  timestamp?: string;
}

interface Session {
  session_id: string;
  title: string;
  created_at: string;
}

function stripMarkdown(text: string): string {
  return text
    .replace(/#{1,6}\s+/g, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\*(.+?)\*/g, "$1")
    .replace(/`{1,3}[^`]*`{1,3}/g, (m) => m.replace(/`/g, ""))
    .replace(/_{1,2}(.+?)_{1,2}/g, "$1")
    .replace(/\[(.+?)\]\(.+?\)/g, "$1")
    .trim();
}

export default function Chat() {
  const { user, token, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const [messages, setMessages] = useState<Message[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [statusText, setStatusText] = useState("");
  const [sessionId, setSessionId] = useState(`chat_${Date.now()}`);
  const [sidebarOpen, setSidebarOpen] = useState(typeof window !== "undefined" && window.innerWidth >= 768);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setIsMobile(window.innerWidth < 768);
      const handleResize = () => setIsMobile(window.innerWidth < 768);
      window.addEventListener("resize", handleResize);
      return () => window.removeEventListener("resize", handleResize);
    }
  }, []);

  useEffect(() => {
    if (user && token) {
      loadSessions();
    }
  }, [user, token]);

  useEffect(() => {
    if (user && token) {
      loadHistory();
    }
  }, [token, sessionId, user]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = "auto";
      textarea.style.height = Math.min(textarea.scrollHeight, 200) + "px";
    }
  }, [input]);

  const loadSessions = async () => {
    if (!token) return;
    try {
      const res = await axios.get(`${API_URL}/api/chat/sessions`, { params: { token } });
      setSessions(res.data);
    } catch (e) {
      console.error("Failed to load sessions:", e);
    }
  };

  const loadHistory = async () => {
    if (!token) return;
    try {
      const res = await axios.get(`${API_URL}/api/chat/history`, {
        params: { session_id: sessionId, token },
      });
      setMessages(res.data);
    } catch (e) {
      console.error("Failed to load history:", e);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || loading) return;
    if (!user || !token) { setShowAuthModal(true); return; }

    const userMessage: Message = { role: "user", content: input };
    setMessages((prev) => [...prev, userMessage]);
    const currentInput = input;
    setInput("");
    setLoading(true);
    setStatusText("Connecting...");

    try {
      const res = await fetch(
        `${API_URL}/api/chat/query?token=${encodeURIComponent(token)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: currentInput, session_id: sessionId }),
        }
      );

      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          try {
            const event = JSON.parse(line.slice(6));
            if (event.type === "status") {
              setStatusText(event.data);
            } else if (event.type === "done") {
              setMessages((prev) => [...prev, { role: "assistant", content: stripMarkdown(event.data) }]);
              setStatusText("");
              loadSessions();
            } else if (event.type === "error") {
              setMessages((prev) => [...prev, { role: "assistant", content: `Error: ${event.data}` }]);
              setStatusText("");
            }
          } catch {}
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Connection failed. Is the backend running?";
      setMessages((prev) => [...prev, { role: "assistant", content: `Error: ${msg}` }]);
      setStatusText("");
    } finally {
      setLoading(false);
      setStatusText("");
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage(e);
    }
  };

  const startNewChat = () => {
    if (!user || !token) { setShowAuthModal(true); return; }
    setMessages([]);
    setSessionId(`chat_${Date.now()}`);
  };

  const openSession = (sid: string) => {
    const parts = sid.split("_");
    const rawId = parts.slice(1).join("_");
    setMessages([]);
    setSessionId(rawId);
    if (isMobile) setSidebarOpen(false);
  };

  const deleteSession = async (sid: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!token) return;
    try {
      const parts = sid.split("_");
      const rawId = parts.slice(1).join("_");
      await axios.delete(`${API_URL}/api/chat/history`, { params: { session_id: rawId, token } });
      setSessions((prev) => prev.filter((s) => s.session_id !== sid));
      if (sessionId === rawId) startNewChat();
    } catch (e) {
      console.error("Failed to delete session:", e);
    }
  };

  return (
    <div className="flex h-screen bg-white dark:bg-black">
      {showAuthModal && <AuthModal onClose={() => setShowAuthModal(false)} />}
      <InstallPrompt onDismiss={() => {}} />

      {/* Sidebar - hidden by default on mobile */}
      <div className={`fixed inset-y-0 left-0 z-30 bg-white dark:bg-black border-r border-gray-200 dark:border-zinc-800 flex flex-col w-64 overflow-hidden transition-all duration-300 transform ${sidebarOpen ? "translate-x-0" : "-translate-x-full"} sm:relative sm:translate-x-0 sm:static sm:z-auto sm:border-r-0 sm:flex-col sm:inset-0 sm:z-0`}>
        <div className="p-3 sm:p-4">
          <button
            onClick={startNewChat}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg border border-gray-200 dark:border-zinc-800 hover:bg-gray-50 dark:hover:bg-zinc-900 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span className="text-sm font-medium">New chat</span>
          </button>
        </div>

        {/* Session list */}
        <div className="flex-1 overflow-y-auto px-2 space-y-0.5">
          {sessions.length > 0 && (
            <p className="text-xs text-gray-400 dark:text-zinc-600 px-3 py-2 font-medium uppercase tracking-wide">Recent</p>
          )}
          {sessions.map((s) => {
            const parts = s.session_id.split("_");
            const rawId = parts.slice(1).join("_");
            const isActive = sessionId === rawId;
            return (
              <div
                key={s.session_id}
                onClick={() => openSession(s.session_id)}
                className={`group flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer transition-colors ${
                  isActive
                    ? "bg-gray-100 dark:bg-zinc-800"
                    : "hover:bg-gray-50 dark:hover:bg-zinc-900"
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5 flex-shrink-0 text-gray-400 dark:text-zinc-500" />
                <span className="text-sm truncate flex-1">{s.title}</span>
                <button
                  onClick={(e) => deleteSession(s.session_id, e)}
                  className="opacity-0 group-hover:opacity-100 p-0.5 hover:text-red-500 transition-all"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>

        {/* User section */}
        {user ? (
          <div className="p-3 border-t border-gray-200 dark:border-zinc-800 space-y-1">
            <div className="flex items-center gap-3 px-3 py-2 text-sm">
              <User className="w-4 h-4" />
              <span className="truncate">{user.name}</span>
            </div>
            <button
              onClick={logout}
              className="w-full flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-gray-100 dark:hover:bg-zinc-900 transition-colors text-sm"
            >
              <LogOut className="w-4 h-4" />
              <span>Log out</span>
            </button>
          </div>
        ) : (
          <div className="p-3 border-t border-gray-200 dark:border-zinc-800">
            <button
              onClick={() => setShowAuthModal(true)}
              className="w-full px-3 py-2.5 bg-black dark:bg-white text-white dark:text-black rounded-lg font-medium hover:bg-gray-800 dark:hover:bg-gray-100 transition-colors text-sm"
            >
              Sign in
            </button>
          </div>
        )}
      </div>

      {/* Sidebar overlay on mobile */}
      {sidebarOpen && isMobile && (
        <div
          className="fixed inset-0 bg-black/40 z-20 sm:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Main area */}
      <div className="flex-1 flex flex-col min-w-0 sm:ml-0">
        <header className="h-14 border-b border-gray-200 dark:border-zinc-800 flex items-center justify-between px-4 flex-shrink-0 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="p-2 hover:bg-gray-100 dark:hover:bg-zinc-900 rounded-lg transition-colors sm:hidden"
            >
              {sidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 bg-black dark:bg-white rounded-lg flex items-center justify-center">
                <div className="w-4 h-4 border-2 border-white dark:border-black rounded-full" />
              </div>
              <span className="font-semibold text-lg">SearchMind</span>
            </div>
          </div>
          {mounted && (
            <button
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              className="p-2 hover:bg-gray-100 dark:hover:bg-zinc-900 rounded-lg transition-colors"
            >
              {theme === "dark" ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
          )}
        </header>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 sm:py-8">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center px-6 text-center">
              <div className="w-20 h-20 bg-black dark:bg-white rounded-2xl flex items-center justify-center mb-8">
                <div className="w-10 h-10 border-2 border-white dark:border-black rounded-full" />
              </div>
              {user ? (
                <>
                  <h2 className="text-2xl font-semibold mb-2">Welcome back, {user.name}!</h2>
                  <p className="text-gray-600 dark:text-zinc-400 text-center max-w-md">
                    Ask me anything or let me help with your research
                  </p>
                </>
              ) : (
                <>
                  <h2 className="text-2xl font-semibold mb-2">How can I help you today?</h2>
                  <p className="text-gray-600 dark:text-zinc-400 text-center max-w-md">
                    Sign in to start your conversation and save your history
                  </p>
                </>
              )}
            </div>
          ) : (
            <div className="max-w-3xl mx-auto px-4 py-8 space-y-8">
              {messages.map((msg, idx) => (
                <div key={idx} className="flex gap-4">
                  {msg.role === "assistant" && (
                    <div className="w-8 h-8 bg-black dark:bg-white rounded-lg flex items-center justify-center flex-shrink-0 mt-1">
                      <div className="w-4 h-4 border-2 border-white dark:border-black rounded-full" />
                    </div>
                  )}
                  <div className="flex-1 space-y-1">
                    <div className="font-medium text-sm text-gray-900 dark:text-white">
                      {msg.role === "assistant" ? "SearchMind" : user?.name || "You"}
                    </div>
                    <p className="text-gray-800 dark:text-zinc-200 whitespace-pre-wrap leading-relaxed text-sm">
                      {msg.content}
                    </p>
                  </div>
                  {msg.role === "user" && (
                    <div className="w-8 h-8 bg-gray-200 dark:bg-zinc-800 rounded-lg flex items-center justify-center flex-shrink-0 mt-1">
                      <User className="w-4 h-4" />
                    </div>
                  )}
                </div>
              ))}

              {loading && (
                <div className="flex gap-4">
                  <div className="w-8 h-8 bg-black dark:bg-white rounded-lg flex items-center justify-center flex-shrink-0 mt-1">
                    <div className="w-4 h-4 border-2 border-white dark:border-black rounded-full" />
                  </div>
                  <div className="flex-1">
                    <div className="font-medium text-sm mb-2">SearchMind</div>
                    <div className="flex items-center gap-2">
                      <div className="flex gap-1">
                        <div className="w-1.5 h-1.5 bg-gray-400 dark:bg-zinc-500 rounded-full animate-bounce" />
                        <div className="w-1.5 h-1.5 bg-gray-400 dark:bg-zinc-500 rounded-full animate-bounce" style={{ animationDelay: "0.15s" }} />
                        <div className="w-1.5 h-1.5 bg-gray-400 dark:bg-zinc-500 rounded-full animate-bounce" style={{ animationDelay: "0.3s" }} />
                      </div>
                      {statusText && (
                        <span className="text-xs text-gray-500 dark:text-zinc-400 italic">{statusText}</span>
                      )}
                    </div>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* Input */}
        <div className="border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-black flex-shrink-0">
          <div className="max-w-3xl mx-auto px-4 py-4 sm:px-6">
            <form onSubmit={handleSendMessage} className="relative">
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Message SearchMind..."
                disabled={loading}
                rows={1}
                className="w-full resize-none bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl pl-4 pr-12 py-3 focus:outline-none focus:ring-2 focus:ring-black dark:focus:ring-white focus:border-transparent text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-zinc-600 disabled:opacity-50 overflow-y-auto text-sm"
                style={{ minHeight: "48px", maxHeight: "200px" }}
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="absolute right-2 bottom-2 w-8 h-8 flex items-center justify-center bg-black dark:bg-white hover:bg-gray-800 dark:hover:bg-gray-100 disabled:bg-gray-200 dark:disabled:bg-zinc-800 disabled:cursor-not-allowed rounded-lg transition-colors"
              >
                <Send className="w-4 h-4 text-white dark:text-black" />
              </button>
            </form>
            <p className="text-xs text-center text-gray-500 dark:text-zinc-600 mt-2">
              SearchMind can make mistakes. Check important info.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
