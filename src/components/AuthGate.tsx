"use client";

import { useEffect, useState } from "react";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from "firebase/auth";
import { Gamepad2, KeyRound, Loader2, Mail, Sparkles, Star } from "lucide-react";
import {
  getFirebaseAuth,
  isEmailAllowed,
  isFirebaseConfigured,
} from "@/lib/firebase";
import { BookTrackerApp } from "@/components/BookTrackerApp";

export function AuthGate() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(isFirebaseConfigured);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isFirebaseConfigured) return;

    const auth = getFirebaseAuth();
    if (!auth) return;

    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        if (!isEmailAllowed(firebaseUser.email)) {
          await signOut(auth);
          setUser(null);
          setError(
            "Oops! This email is not on the secret player list for BookTracker."
          );
          setChecking(false);
          return;
        }
        setUser(firebaseUser);
        setError(null);
      } else {
        setUser(null);
      }
      setChecking(false);
    });

    return () => unsub();
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const auth = getFirebaseAuth();
    if (!auth) {
      setError("Firebase Authentication is not configured.");
      return;
    }

    setError(null);
    setSubmitting(true);

    try {
      const cred = await signInWithEmailAndPassword(
        auth,
        email.trim(),
        password
      );
      if (!isEmailAllowed(cred.user.email)) {
        await signOut(auth);
        setError(
          "Oops! This email is not on the secret player list for BookTracker."
        );
        return;
      }
      setPassword("");
    } catch (err: unknown) {
      const code =
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code?: string }).code)
          : "";
      if (
        code === "auth/invalid-credential" ||
        code === "auth/wrong-password" ||
        code === "auth/user-not-found" ||
        code === "auth/invalid-email"
      ) {
        setError("Wrong email or password! Ask a grown-up if you need help.");
      } else if (code === "auth/too-many-requests") {
        setError("Too many tries! Wait a little bit and try again.");
      } else {
        setError("Could not sign in. Check your internet and try again!");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    const auth = getFirebaseAuth();
    if (!auth) return;
    await signOut(auth);
  };

  if (!isFirebaseConfigured) {
    return <BookTrackerApp />;
  }

  if (!checking && user) {
    return (
      <BookTrackerApp
        userEmail={user.email || undefined}
        onSignOut={handleSignOut}
      />
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-sm game-card rounded-[2rem] overflow-hidden">
        {/* Nintendo Red Console Top Header */}
        <div className="bg-[#e60012] px-6 py-6 text-center border-b-[3px] border-slate-900 relative overflow-hidden">
          <div className="flex items-center justify-center gap-1.5 mb-2">
            <span className="inline-flex items-center gap-1 px-3 py-0.5 rounded-full bg-[#ffd43b] text-slate-900 text-[11px] font-black uppercase tracking-wider game-pill">
              <Star className="w-3 h-3 fill-slate-900" />
              Press Start
            </span>
          </div>
          <div className="w-16 h-16 mx-auto rounded-2xl bg-[#ffd43b] border-[3px] border-slate-900 shadow-[0_4px_0_#1e293b] flex items-center justify-center text-slate-900 mb-3 animate-game-float">
            <Gamepad2 className="w-9 h-9 stroke-[2.5]" />
          </div>
          <h1 className="text-2xl font-black tracking-tight text-white drop-shadow-[0_2px_0_#1e293b]">
            BookTracker!
          </h1>
          <p className="text-xs font-bold text-red-100 mt-1">
            Super Book Scanner &amp; Home Library Quest
          </p>
        </div>

        <div className="p-6 sm:p-7 bg-white">
          {checking ? (
            <div className="py-6 flex flex-col items-center justify-center gap-3 text-sm font-bold text-slate-600">
              <Loader2 className="w-8 h-8 animate-spin text-[#00a3ff]" />
              <span>Loading your adventure...</span>
            </div>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label
                  htmlFor="loginEmail"
                  className="block text-xs font-black uppercase tracking-wide text-slate-700 mb-1.5"
                >
                  Player Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="loginEmail"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="player@example.com"
                    className="w-full pl-10 pr-4 py-3 rounded-2xl bg-[#f0f9ff] border-[2.5px] border-slate-900 text-sm font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#00a3ff]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="loginPassword"
                  className="block text-xs font-black uppercase tracking-wide text-slate-700 mb-1.5"
                >
                  Secret Password
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="loginPassword"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-10 pr-4 py-3 rounded-2xl bg-[#f0f9ff] border-[2.5px] border-slate-900 text-sm font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#00a3ff]"
                  />
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-2xl bg-rose-100 border-2 border-slate-900 text-xs font-extrabold text-rose-700">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3.5 rounded-2xl bg-[#22c55e] text-white text-base font-black tracking-wide game-btn flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <Sparkles className="w-5 h-5" />
                {submitting ? "Entering World..." : "Start Adventure!"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
