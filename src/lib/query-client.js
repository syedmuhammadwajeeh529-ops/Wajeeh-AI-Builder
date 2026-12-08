import { QueryClient } from "@tanstack/react-query";

// A single client-side QueryClient is shared by the SPA router and auth provider.
export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, refetchOnWindowFocus: false },
    },
  });
