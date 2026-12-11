import React, { useEffect, useState } from 'react';
import { AlertCircle, Check, Eye, EyeOff, KeyRound, Loader2, X } from 'lucide-react';
import { getStoredApiKey, saveStoredApiKey } from '../lib/apiKey';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose }) => {
  const [keyInput, setKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [saved, setSaved] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [testOk, setTestOk] = useState(false);

  useEffect(() => {
    if (open) {
      setKeyInput(getStoredApiKey());
      setSaved(false);
      setTestError(null);
      setTestOk(false);
      setShowKey(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSave = () => {
    saveStoredApiKey(keyInput);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const handleRemove = () => {
    setKeyInput('');
    saveStoredApiKey('');
    setTestOk(false);
    setTestError(null);
  };

  const handleTest = async () => {
    setTestError(null);
    setTestOk(false);
    saveStoredApiKey(keyInput);
    setTesting(true);
    try {
      const res = await fetch('/api/verify-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-gemini-api-key': keyInput.trim() },
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Key check failed.');
      }
      setTestOk(true);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Key check failed.');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
    >
      <div
        className="w-full max-w-md bg-[#13151C] border border-zinc-800 rounded-2xl shadow-2xl flex flex-col gap-5 p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <h2 className="font-display text-lg font-semibold text-zinc-100">Settings</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="gemini-key" className="text-xs font-medium text-zinc-400">
            Gemini API Key
          </label>
          <div className="relative">
            <input
              id="gemini-key"
              type={showKey ? 'text' : 'password'}
              value={keyInput}
              onChange={(e) => {
                setKeyInput(e.target.value);
                setTestOk(false);
                setTestError(null);
              }}
              placeholder="Paste your Gemini API key (AIza...)"
              autoComplete="off"
              spellCheck={false}
              className="w-full bg-[#0B0C10] border border-zinc-800 focus:border-amber-500/70 focus:outline-none rounded-xl pl-3.5 pr-10 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 font-mono"
            />
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              aria-label={showKey ? 'Hide key' : 'Show key'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-500 hover:text-zinc-300 transition-colors"
            >
              {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <p className="text-[11px] text-zinc-500 leading-relaxed">
            Your key is stored only in this browser and sent directly with each AI request. It is
            never saved to any database. Get a free key at{' '}
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noopener noreferrer"
              className="text-amber-400 hover:text-amber-300 underline underline-offset-2"
            >
              aistudio.google.com/apikey
            </a>
            .
          </p>
        </div>

        {testOk && (
          <div className="flex items-center gap-2 p-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs text-emerald-200">
            <Check className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Key works — AI features are ready.</span>
          </div>
        )}
        {testError && (
          <div className="flex items-start gap-2 p-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-200">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{testError}</span>
          </div>
        )}

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleSave}
            disabled={testing}
            className="flex-1 h-10 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-xs flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            {saved ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Saved</span>
              </>
            ) : (
              <span>Save Key</span>
            )}
          </button>
          <button
            type="button"
            onClick={handleTest}
            disabled={testing || !keyInput.trim()}
            className="h-10 px-4 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-200 flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
            <span>{testing ? 'Checking...' : 'Test Key'}</span>
          </button>
          {getStoredApiKey() && (
            <button
              type="button"
              onClick={handleRemove}
              disabled={testing}
              className="h-10 px-4 rounded-xl border border-zinc-800 text-xs font-medium text-zinc-400 hover:text-rose-300 hover:border-rose-500/50 transition-colors disabled:opacity-50"
            >
              Remove
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
