/**
 * Tipos mínimos do Deno para checar as edge functions com o tsc do projeto
 * (npm run typecheck:functions). No Supabase elas rodam no Deno de verdade.
 */
declare namespace Deno {
  const env: { get(name: string): string | undefined };
  function serve(handler: (req: Request) => Response | Promise<Response>): void;
}
