import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import type * as React from "react";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/features/auth/AuthProvider";
import { GymProvider } from "@/features/gym/GymProvider";
import { env } from "@/lib/env";

function MissingConfig() {
  return (
    <div className="grid min-h-dvh place-items-center p-6">
      <div className="max-w-md">
        <h1 className="text-[22px] font-bold">Configuração do Supabase ausente</h1>
        <p className="mt-2 text-muted-foreground">
          Crie o arquivo <code className="rounded bg-raised px-1">.env.local</code> com VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY
          (veja .env.example e docs/DEPLOYMENT.md) e reinicie o servidor.
        </p>
      </div>
    </div>
  );
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true },
          mutations: { retry: 0 },
        },
      }),
  );

  if (!env.isConfigured) return <MissingConfig />;

  return (
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <AuthProvider>
          <GymProvider>{children}</GymProvider>
        </AuthProvider>
      </TooltipProvider>
      <Toaster
        theme="dark"
        position="bottom-right"
        toastOptions={{
          style: { background: "var(--color-raised)", border: "1px solid var(--color-border)", color: "var(--color-foreground)" },
        }}
      />
    </QueryClientProvider>
  );
}
