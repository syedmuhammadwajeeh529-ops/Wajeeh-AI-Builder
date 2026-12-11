import { ArrowLeft, Eye, EyeOff, Lock } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { GoogleIcon } from "@/components/auth/GoogleIcon";
import { AuthError } from "@/components/auth/parts";
import { authClient } from "@/api/authClient";
import { useAuth } from "@/lib/AuthContext";
import { safeReturnTo } from "@/lib/authReturnTo";

const LAST_PROVIDER_KEY = "wajeeh:last-login-provider";
const validEmailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function AppleIcon({ className = "" }) {
  return <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true"><path d="M16.37 12.25c.02 2.18 1.91 2.9 1.93 2.91-.02.05-.3 1.03-.99 2.04-.6.88-1.22 1.75-2.2 1.77-.96.02-1.27-.57-2.37-.57-1.1 0-1.45.55-2.36.59-.95.04-1.67-.95-2.28-1.83-1.24-1.8-2.19-5.08-.92-7.3.63-1.1 1.76-1.8 2.98-1.82.93-.02 1.8.63 2.37.63.56 0 1.62-.78 2.73-.67.46.02 1.76.19 2.6 1.43-.07.04-1.55.9-1.53 2.82ZM14.57 5.9c.5-.6.84-1.43.75-2.26-.72.03-1.6.48-2.12 1.08-.47.54-.88 1.38-.77 2.19.8.06 1.64-.41 2.14-1.01Z"/></svg>;
}
function GitHubIcon({ className = "" }) {
  return <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true"><path fillRule="evenodd" clipRule="evenodd" d="M12 .9a11.1 11.1 0 0 0-3.51 21.63c.55.1.76-.24.76-.53v-2.08c-3.1.67-3.76-1.32-3.76-1.32-.5-1.28-1.23-1.62-1.23-1.62-1.01-.69.08-.68.08-.68 1.12.08 1.7 1.15 1.7 1.15.99 1.69 2.6 1.2 3.23.92.1-.72.39-1.2.7-1.48-2.48-.28-5.09-1.24-5.09-5.52 0-1.22.44-2.22 1.15-3-.12-.28-.5-1.42.11-2.96 0 0 .94-.3 3.05 1.14a10.6 10.6 0 0 1 5.55 0c2.12-1.44 3.05-1.14 3.05-1.14.61 1.54.23 2.68.11 2.96.72.78 1.15 1.78 1.15 3 0 4.29-2.61 5.24-5.1 5.52.4.35.75 1.03.75 2.08V22c0 .29.2.63.77.52A11.1 11.1 0 0 0 12 .9Z"/></svg>;
}
function ProviderButton({ label, icon: Icon, lastUsed, onClick }) {
  return <button type="button" onClick={onClick} className="relative flex h-12 w-full items-center justify-center gap-3 rounded-lg border border-[#dedede] bg-white px-4 text-sm font-semibold text-[#202124] transition hover:bg-[#f7f7f7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2">
    <Icon className="h-5 w-5"/><span>{label}</span>
    {lastUsed && <span className="absolute right-2 top-2 rounded-sm bg-blue-600 px-2 py-1 text-[9px] font-bold tracking-wide text-white">LAST USED</span>}
  </button>;
}

export function LoginPage() {
  const returnTo = safeReturnTo();
  const { isAuthenticated, isLoadingAuth } = useAuth();
  const [step, setStep] = useState("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lastUsed, setLastUsed] = useState(() => {
    try { return window.localStorage.getItem(LAST_PROVIDER_KEY) || ""; } catch { return ""; }
  });
  const validEmail = useMemo(() => validEmailPattern.test(email.trim()), [email]);

  useEffect(() => {
    if (!isLoadingAuth && isAuthenticated) window.location.replace(returnTo);
  }, [isAuthenticated, isLoadingAuth, returnTo]);
  const oauthError = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("oauthError") : null;

  function rememberProvider(provider) {
    try { window.localStorage.setItem(LAST_PROVIDER_KEY, provider); } catch { /* storage can be unavailable */ }
    setLastUsed(provider);
  }
  function googleLogin() {
    rememberProvider("google");
    authClient.loginWithGoogle(returnTo);
  }
  async function submitPassword(event) {
    event.preventDefault();
    if (!validEmail || !password || busy) return;
    setBusy(true); setError("");
    try {
      await authClient.login({ email: email.trim(), password });
      window.location.assign(returnTo);
    } catch (err) {
      setError(err.message || "Unable to log in. Check your email and password.");
      setBusy(false);
    }
  }
  function unavailableProvider(provider) {
    setError(`${provider} sign-in is not configured yet. Use email and password for now.`);
  }

  return <main className="flex min-h-screen items-center justify-center bg-[#f7f7f8] px-4 py-10 text-[#171717]">
    <section className="w-full max-w-[420px]">
      <header className="mb-8 flex flex-col items-center text-center">
        <img src="/brand-mark.svg" alt="Wajeeh AI Builder" className="mb-3 h-12 w-12"/>
        <h1 className="text-xl font-bold tracking-tight">Wajeeh AI Builder</h1>
        <p className="mt-1 text-sm text-[#737373]">{step === "email" ? "Sign in to continue to your workspace" : "Enter your password to continue"}</p>
      </header>
      <div className="rounded-2xl border border-[#e8e8e8] bg-white p-6 shadow-[0_12px_40px_rgba(0,0,0,0.06)] sm:p-8">
        {step === "email" ? <>
          <div className="space-y-3">
            <ProviderButton label="Continue with Google" icon={GoogleIcon} lastUsed={lastUsed === "google"} onClick={googleLogin}/>
            <ProviderButton label="Continue with Apple" icon={AppleIcon} lastUsed={lastUsed === "apple"} onClick={() => unavailableProvider("Apple")}/>
            <ProviderButton label="Continue with GitHub" icon={GitHubIcon} lastUsed={lastUsed === "github"} onClick={() => unavailableProvider("GitHub")}/>
          </div>
          <div className="my-6 flex items-center gap-3"><div className="h-px flex-1 bg-[#e5e5e5]"/><span className="text-xs font-medium uppercase tracking-wider text-[#858585]">OR</span><div className="h-px flex-1 bg-[#e5e5e5]"/></div>
          <AuthError>{error || (oauthError ? "Google sign-in could not be completed. Please try again or use email." : "")}</AuthError>
          <form onSubmit={(event) => { event.preventDefault(); if (validEmail) { setError(""); setStep("password"); } }} className="space-y-3">
            <label htmlFor="login-email" className="block text-sm font-semibold text-[#252525]">Email</label>
            <input id="login-email" type="email" autoComplete="email" autoFocus required placeholder="Enter your email" value={email} onChange={(event) => setEmail(event.target.value)} className="h-12 w-full rounded-lg border border-[#dedede] bg-white px-3 text-sm text-[#171717] outline-none placeholder:text-[#a0a0a0] focus:border-[#777] focus:ring-2 focus:ring-black/5"/>
            <button type="submit" disabled={!validEmail} className="h-12 w-full rounded-lg bg-black text-sm font-semibold text-white transition hover:bg-[#252525] disabled:cursor-not-allowed disabled:bg-[#e5e5e5] disabled:text-[#555]">Continue</button>
          </form>
        </> : <>
          <button type="button" onClick={() => { setPassword(""); setError(""); setStep("email"); }} className="mb-5 inline-flex items-center gap-2 text-sm font-medium text-[#666] hover:text-black"><ArrowLeft className="h-4 w-4"/>Back</button>
          <AuthError>{error}</AuthError>
          <form onSubmit={submitPassword} className="space-y-3">
            <div className="flex items-center justify-between">
              <label htmlFor="login-password" className="text-sm font-semibold text-[#252525]">Password</label>
              <Link to="/forgot-password" search={{ returnTo }} className="text-xs font-medium text-[#333] underline-offset-4 hover:underline">Forgot password?</Link>
            </div>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#929292]"/>
              <input id="login-password" type={showPassword ? "text" : "password"} autoComplete="current-password" autoFocus required placeholder="Enter password" value={password} onChange={(event) => setPassword(event.target.value)} className="h-12 w-full rounded-lg border border-[#dedede] bg-white pl-10 pr-11 text-sm text-[#171717] outline-none placeholder:text-[#a0a0a0] focus:border-[#777] focus:ring-2 focus:ring-black/5"/>
              <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Hide password" : "Show password"} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#888] hover:text-black">{showPassword ? <EyeOff className="h-4 w-4"/> : <Eye className="h-4 w-4"/>}</button>
            </div>
            <p className="truncate text-xs text-[#777]">{email}</p>
            <button type="submit" disabled={!password || busy} className="flex h-12 w-full items-center justify-center rounded-lg bg-black text-sm font-semibold text-white transition hover:bg-[#252525] disabled:cursor-not-allowed disabled:bg-[#e5e5e5] disabled:text-[#555]">{busy ? "Logging in..." : "Login"}</button>
          </form>
        </>}
        <p className="mt-6 text-center text-sm text-[#777]">Don't have an account?{" "}<Link to="/register" search={{ returnTo }} className="font-semibold text-[#171717] underline underline-offset-4 hover:text-[#555]">Create account</Link></p>
      </div>
      <p className="mt-5 text-center text-xs text-[#999]">Wajeeh AI Builder</p>
    </section>
  </main>;
}
