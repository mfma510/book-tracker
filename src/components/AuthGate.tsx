"use client";

import { useEffect, useState } from "react";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from "firebase/auth";
import { BookMarked, Loader2, Lock, Mail } from "lucide-react";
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
            "Access denied. This email is not authorized to access BookTracker."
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
          "Access denied. This email is not authorized to access BookTracker."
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
        setError(
          "Invalid email or password. Access is restricted to granted accounts only."
        );
      } else if (code === "auth/too-many-requests") {
        setError("Too many failed attempts. Please wait a moment and try again.");
      } else {
        setError("Sign in failed. Please check your credentials and connection.");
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

  // If Firebase env vars are not set at all, allow Local Mode directly
  if (!isFirebaseConfigured) {
    return <BookTrackerApp />;
  }

  // Authenticated & authorized
  if (!checking && user) {
    return (
      <BookTrackerApp
        userEmail={user.email || undefined}
        onSignOut={handleSignOut}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-3xl bg-slate-900/95 border border-slate-800 shadow-2xl p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-2">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400">
            <BookMarked className="w-7 h-7" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-100">
            BookTracker
          </h1>
          <p className="text-xs text-slate-400">
            Private library access — authorized accounts only
          </p>
        </div>

        {checking ? (
          <div className="py-6 flex flex-col items-center justify-center gap-3 text-xs text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
            <span>Checking your session...</span>
          </div>
        ) : (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label
                htmlFor="loginEmail"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Email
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
                  placeholder="you@example.com"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500 transition"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="loginPassword"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="loginPassword"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500 transition"
                />
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs font-medium text-rose-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-sky-500 hover:bg-sky-400 active:scale-[0.98] disabled:opacity-60 text-slate-950 text-sm font-semibold transition cursor-pointer"
            >
              {submitting ? "Signing in..." : "Sign In"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
