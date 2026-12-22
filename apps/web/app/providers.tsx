'use client';

import React, { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 4000,
            retry: 2, // TanStack Query retries GETs 2x per AppFlow.md §6.5
            refetchOnWindowFocus: true,
          },
          mutations: {
            retry: 0, // Mutations are NEVER auto-retried by the library per AppFlow.md §6.5; UI offers manual retry with stored key
          },
        },
      })
  );

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
