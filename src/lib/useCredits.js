import { useCallback, useEffect, useState } from "react";

export function useCredits() {
  const [credits, setCredits] = useState(null);
  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/credits/me", { credentials: "include" });
      if (response.ok) setCredits(await response.json());
    } catch {
      // Server-side enforcement remains authoritative if the summary is unavailable.
    }
  }, []);

  useEffect(() => {
    void refresh();
    window.addEventListener("wajeeh:credits-updated", refresh);
    return () => window.removeEventListener("wajeeh:credits-updated", refresh);
  }, [refresh]);

  return { credits, refresh };
}

export function hasNoMessageCredits(credits) {
  return Boolean(credits && (credits.daily.remaining <= 0 || credits.monthly.remaining <= 0));
}

export function formatResetCountdown(isoDate, now = Date.now()) {
  const resetAt = new Date(isoDate).getTime();
  if (!Number.isFinite(resetAt)) return "soon";
  const totalMinutes = Math.max(0, Math.ceil((resetAt - now) / 60000));
  if (totalMinutes <= 0) return "soon";
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days) return `in ${days}d ${hours}h`;
  if (hours) return `in ${hours}h ${minutes}m`;
  return `in ${minutes}m`;
}
