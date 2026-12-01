import { isRouteErrorResponse, useRouteError } from "react-router-dom";
import { Button } from "@/components/ui/button";

export function RouteError() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : error instanceof Error ? error.message : "";
  return (
    <div className="grid min-h-dvh place-items-center p-6">
      <div className="max-w-md">
        <h1 className="text-[22px] font-bold">Esta página falhou ao carregar</h1>
        <p className="mt-2 text-muted-foreground">Recarregue a página. Se continuar, envie a mensagem abaixo para o suporte.</p>
        {message && <pre className="mt-4 overflow-auto rounded-md bg-raised p-3 text-[12px] text-muted-foreground">{message}</pre>}
        <Button className="mt-5" onClick={() => window.location.reload()}>
          Recarregar
        </Button>
      </div>
    </div>
  );
}
