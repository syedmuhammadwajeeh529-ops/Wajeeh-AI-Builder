import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Loader2, ShieldCheck, ShieldOff } from "lucide-react";
import { toast } from "sonner";
import { mfaClient } from "@/api/mfa";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function SettingsSecurity() {
  const [status, setStatus] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [nextStatus, nextSessions] = await Promise.all([mfaClient.status(), mfaClient.sessions()]);
      setStatus(nextStatus);
      setSessions(nextSessions);
    } catch (error) {
      toast.error(error?.message || "Could not load security settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function beginSetup() {
    setBusy(true);
    try {
      setSetup(await mfaClient.setup());
      setCode("");
    } catch (error) {
      toast.error(error?.message || "Could not start authenticator setup");
    } finally {
      setBusy(false);
    }
  }

  async function enable() {
    setBusy(true);
    try {
      const result = await mfaClient.enable(code);
      setRecoveryCodes(result.recoveryCodes || []);
      setSetup(null);
      setCode("");
      await load();
      toast.success("Authenticator-based MFA is enabled");
    } catch (error) {
      toast.error(error?.message || "Could not enable MFA");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    try {
      await mfaClient.disable({ password, code });
      setPassword("");
      setCode("");
      setRecoveryCodes([]);
      await load();
      toast.success("Authenticator-based MFA has been disabled");
    } catch (error) {
      toast.error(error?.message || "Could not disable MFA");
    } finally {
      setBusy(false);
    }
  }

  async function revokeSession(sessionId, isCurrent) {
    try {
      await mfaClient.revokeSession(sessionId);
      toast.success(isCurrent ? "This session has been signed out" : "Session revoked");
      if (isCurrent) {
        window.location.assign("/login");
        return;
      }
      await load();
    } catch (error) {
      toast.error(error?.message || "Could not revoke session");
    }
  }

  async function revokeOtherSessions() {
    setBusy(true);
    try {
      const result = await mfaClient.revokeOthers();
      toast.success(result.revokedCount + " other session(s) signed out");
      await load();
    } catch (error) {
      toast.error(error?.message || "Could not sign out other sessions");
    } finally {
      setBusy(false);
    }
  }

  function formatDate(value) {
    if (!value) return "Unknown";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Unknown" : date.toLocaleString();
  }

  async function copy(value, message) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(message);
    } catch {
      toast.error("Clipboard access is unavailable in this browser");
    }
  }

  return (
    <section id="security" className="space-y-4 rounded-lg border border-border bg-card p-4 sm:p-5">
      <div>
        <h2 className="text-[14px] font-medium text-foreground">Account security</h2>
        <p className="mt-1 text-[12px] leading-5 text-muted-foreground">
          Protect sign-in with an authenticator app and one-time recovery codes.
        </p>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-4 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span className="font-mono text-[11px]">Loading security status…</span>
        </div>
      ) : status?.totpEnabled ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 p-3">
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium text-foreground">Authenticator MFA is enabled</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {status.recoveryCodesRemaining} unused recovery codes remain.
              </p>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="mfa-disable-password">Confirm your password</Label>
            <Input id="mfa-disable-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Account password" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="mfa-disable-code">Current authenticator code</Label>
            <Input id="mfa-disable-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="6-digit code" maxLength={6} />
          </div>
          <Button type="button" variant="destructive" disabled={busy || password.length === 0 || code.length !== 6} onClick={disable}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldOff className="h-4 w-4" />}
            Disable authenticator MFA
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-[11.5px] leading-5 text-muted-foreground">
            Use an authenticator app that supports standard time-based one-time passwords (TOTP). You will receive ten recovery codes after confirming setup.
          </p>
          {!status?.encryptionAvailable && (
            <p role="status" className="rounded-md border border-border bg-background/60 p-3 text-[11px] leading-5 text-muted-foreground">
              MFA setup is unavailable until the server administrator configures AUTH_MFA_ENCRYPTION_KEY.
            </p>
          )}
          {!setup ? (
            <Button type="button" disabled={busy || !status?.encryptionAvailable} onClick={beginSetup}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              Set up authenticator
            </Button>
          ) : (
            <div className="space-y-3 rounded-md border border-border bg-background/50 p-3">
              <div>
                <p className="text-[12px] font-medium text-foreground">1. Add this key to your authenticator app</p>
                <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                  Choose manual setup in your authenticator app, then enter this account name and secret key.
                </p>
              </div>
              <div className="space-y-1">
                <Label>Account</Label>
                <p className="text-[12px] text-foreground">{setup.account}</p>
              </div>
              <div className="space-y-1">
                <Label>Secret key</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="min-w-0 flex-1 break-all rounded bg-muted px-2 py-2 font-mono text-[12px] tracking-wider">{setup.secret}</code>
                  <Button type="button" size="sm" variant="outline" onClick={() => copy(setup.secret, "Secret key copied")}>
                    <Copy className="h-3.5 w-3.5" /> Copy
                  </Button>
                </div>
              </div>
              <div className="space-y-1">
                <Label>Provisioning URI</Label>
                <p className="break-all font-mono text-[10px] leading-4 text-muted-foreground">{setup.provisioningUri}</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="mfa-enable-code">2. Enter the six-digit code from your app</Label>
                <Input id="mfa-enable-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="6-digit code" maxLength={6} />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" disabled={busy || code.length !== 6} onClick={enable}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  Confirm and enable
                </Button>
                <Button type="button" variant="outline" disabled={busy} onClick={() => { setSetup(null); setCode(""); }}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="space-y-3 border-t border-border pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[13px] font-medium text-foreground">Active sessions and devices</h3>
            <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
              Review where your account is signed in and revoke sessions you no longer recognize.
            </p>
          </div>
          {sessions.some((session) => !session.isCurrent) && (
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={revokeOtherSessions}>
              Sign out other devices
            </Button>
          )}
        </div>
        {sessions.length === 0 ? (
          <p className="rounded-md border border-border bg-background/50 p-3 text-[11px] text-muted-foreground">
            No active sessions were found. Refresh the page if this looks unexpected.
          </p>
        ) : (
          <div className="space-y-2">
            {sessions.map((session) => (
              <div key={session.id} className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-background/50 p-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[12px] font-medium text-foreground">
                      {session.userAgent ? session.userAgent.slice(0, 110) : "Unknown device"}
                    </p>
                    {session.isCurrent && (
                      <span className="rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 font-mono text-[9px] text-primary">This device</span>
                    )}
                  </div>
                  <p className="mt-1 text-[10.5px] leading-5 text-muted-foreground">
                    IP: {session.ipAddress || "Unavailable"} · Last active: {formatDate(session.lastUsedAt || session.createdAt)}
                  </p>
                  <p className="text-[10px] text-muted-foreground">Expires: {formatDate(session.expiresAt)}</p>
                </div>
                <Button type="button" size="sm" variant="outline" onClick={() => revokeSession(session.id, session.isCurrent)}>
                  {session.isCurrent ? "Sign out" : "Revoke"}
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>

      {recoveryCodes.length > 0 && (
        <div className="space-y-3 rounded-md border border-amber-500/30 bg-amber-500/5 p-3">
          <div>
            <p className="text-[12.5px] font-medium text-foreground">Save your recovery codes now</p>
            <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
              Each code works once. These codes are shown only now. Store them somewhere private and safe.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {recoveryCodes.map((item) => (
              <code key={item} className="rounded bg-background px-2 py-1.5 font-mono text-[11px] text-foreground">{item}</code>
            ))}
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => copy(recoveryCodes.join("\n"), "Recovery codes copied")}>
            <Copy className="h-3.5 w-3.5" /> Copy all recovery codes
          </Button>
          <p className="text-[10.5px] text-muted-foreground">Leaving this page will close this one-time display.</p>
        </div>
      )}
    </section>
  );
}
