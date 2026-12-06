"use client";

import { useEffect, useState, useCallback } from "react";
import { Download, X, ChevronRight } from "lucide-react";

interface InstallPromptProps {
  onDismiss: () => void;
}

const INSTALL_PROMPT_SEEN_KEY = "searchmind_install_prompt_seen";
const FIRST_VISIT_KEY = "searchmind_first_visit";

export default function InstallPrompt({ onDismiss }: InstallPromptProps) {
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [showPrompt, setShowPrompt] = useState(false);
  const [isInstallable, setIsInstallable] = useState(false);
  const [mounted, setMounted] = useState(false);

  const isIOS = mounted && /iPad|iPhone|iPod/.test(navigator.userAgent);
  const isStandalone =
    mounted && window.matchMedia("(display-mode: standalone)").matches;

  const shouldShowPrompt = useCallback(() => {
    if (!mounted || isStandalone) return false;
    const seen = localStorage.getItem(INSTALL_PROMPT_SEEN_KEY);
    const firstVisit = localStorage.getItem(FIRST_VISIT_KEY);
    return !seen && !!firstVisit;
  }, [mounted, isStandalone]);

  useEffect(() => {
    setMounted(true);

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as any);
      setIsInstallable(true);

      if (shouldShowPrompt()) {
        setShowPrompt(true);
      }
    };

    const handleAppInstalled = () => {
      setIsInstallable(false);
      setShowPrompt(false);
      localStorage.setItem(INSTALL_PROMPT_SEEN_KEY, "true");
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, [shouldShowPrompt]);

  const installApp = async () => {
    if (!deferredPrompt) return;

    try {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === "accepted") {
        localStorage.setItem(INSTALL_PROMPT_SEEN_KEY, "true");
      }
    } catch {
      // install dismissed or failed
    } finally {
      setDeferredPrompt(null);
      setShowPrompt(false);
      setIsInstallable(false);
    }
  };

  const dismissPrompt = () => {
    localStorage.setItem(INSTALL_PROMPT_SEEN_KEY, "true");
    setShowPrompt(false);
    onDismiss();
  };

  if (!mounted) return null;

  if (!showPrompt && !isInstallable) return null;

  return (
    <div className="fixed bottom-4 left-4 right-4 z-40 flex flex-col gap-2 sm:max-w-md sm:left-1/2 sm:right-1/2 sm:-translate-x-1/2">
      {showPrompt && (
        <div className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-2xl shadow-2xl p-4 flex items-center gap-3 animate-in fade-in slide-in-from-bottom-4 duration-300">
          <div className="w-10 h-10 bg-black dark:bg-white rounded-lg flex items-center justify-center flex-shrink-0">
            <Download className="w-5 h-5 text-white dark:text-black" />
          </div>
          <div className="flex-1">
            <h3 className="font-semibold text-gray-900 dark:text-white">Install SearchMind</h3>
            <p className="text-sm text-gray-600 dark:text-zinc-400">
              Add SearchMind to your home screen for quick access
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={installApp}
              className="px-4 py-2 bg-black dark:bg-white text-white dark:text-black rounded-lg text-sm font-medium hover:bg-gray-800 dark:hover:bg-gray-100 transition-colors"
            >
              Install <ChevronRight className="w-3 h-3 ml-1" />
            </button>
            <button
              onClick={dismissPrompt}
              className="px-3 py-2 text-gray-500 dark:text-zinc-500 rounded-lg hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors text-sm"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {!showPrompt && isInstallable && !isIOS && (
        <div className="bg-black dark:bg-white text-white dark:text-black rounded-lg px-4 py-2 flex items-center gap-2 cursor-pointer hover:opacity-80 transition-opacity animate-in fade-in slide-in-from-bottom-4 duration-300" onClick={installApp}>
          <Download className="w-4 h-4" />
          <span className="text-sm">Install SearchMind app</span>
        </div>
      )}
    </div>
  );
}
