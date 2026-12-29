import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/lib/AuthContext";
import SettingsGeneral from "@/components/settings/SettingsGeneral";
import SettingsProviders from "@/components/settings/SettingsProviders";
import SettingsDefaults from "@/components/settings/SettingsDefaults";
import SettingsAccount from "@/components/settings/SettingsAccount";
import SettingsSecurity from "@/components/settings/SettingsSecurity";

export const Route = createFileRoute("/_authed/settings")({
  head: () => ({ meta: [{ title: "Settings · builder.wajeehcode.com" }] }),
  component: SettingsPage,
});

const SECTIONS = [
  { id: "general", label: "General" },
  { id: "providers", label: "AI providers" },
  { id: "defaults", label: "Project defaults" },
  { id: "security", label: "Security" },
  { id: "account", label: "Account" },
];

function SettingsPage() {
  const { user, refresh } = useAuth();

  return (
    <div className="space-y-5">
      <div>
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground">Settings</p>
        <h1 className="mt-1 text-[22px] font-semibold tracking-tight text-foreground">Workspace settings</h1>
        <p className="mt-1 text-[12.5px] text-muted-foreground">
          Appearance, AI providers, project defaults and your account.
        </p>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[180px_minmax(0,1fr)]">
        <nav className="hidden lg:block">
          <div className="sticky top-20 space-y-1">
            {SECTIONS.map((section) => (
              <a
                key={section.id}
                href={`#${section.id}`}
                className="block rounded-md px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                {section.label}
              </a>
            ))}
          </div>
        </nav>

        <div className="space-y-4">
          <SettingsGeneral user={user} onSaved={refresh} />
          <SettingsProviders />
          <SettingsDefaults user={user} onSaved={refresh} />
          <SettingsSecurity />
          <SettingsAccount user={user} />
        </div>
      </div>
    </div>
  );
}