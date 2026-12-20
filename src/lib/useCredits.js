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
