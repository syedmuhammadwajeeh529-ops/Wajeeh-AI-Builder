import { Link } from "@tanstack/react-router";
import { LogOut, ShieldCheck, UserRound } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";

export default function SettingsAccount({ user }) {
  const { logout } = useAuth();

  return (
    <section id="account" className="space-y-3 rounded-lg border border-border bg-card p-4 sm:p-5">
      <div>
        <h2 className="text-[14px] font-medium text-foreground">Account</h2>
        <p className="mt-1 text-[12px] text-muted-foreground">Your profile and session.</p>
      </div>

      <div className="flex items-center gap-3 rounded-md border border-border bg-background/50 p-3">
        <span className="grid h-10 w-10 place-items-center rounded-full border border-border bg-secondary font-mono text-[12px] text-foreground">
          {(user?.full_name || user?.email || "?").slice(0, 2).toUpperCase()}
        </span>
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 truncate text-[13px] text-foreground">
            <UserRound className="h-3.5 w-3.5 text-muted-foreground" />
            {user?.full_name || "Developer"}
          </p>
          <p className="truncate font-mono text-[10.5px] text-muted-foreground">{user?.email}</p>
        </div>
        <span className="ml-auto rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
          {user?.role ?? "user"}
        </span>
      </div>

      <div className="flex flex-wrap gap-2">
        <Link
          to="/mfa"
          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3 text-[12.5px] text-foreground hover:bg-secondary"
        >
          <ShieldCheck className="h-3.5 w-3.5" /> Two-factor authentication
        </Link>
        <button
          type="button"
          onClick={() => logout()}
          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3 text-[12.5px] text-muted-foreground hover:text-foreground"
        >
          <LogOut className="h-3.5 w-3.5" /> Sign out
        </button>
      </div>
    </section>
  );
}