import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import "./index.css";

const root = createRoot(document.getElementById("root")!);
const isPlayer = window.location.pathname.startsWith("/player");

// Carrega só o código necessário: a TV nunca baixa o painel, e vice-versa.
if (isPlayer) {
  void import("./app/player-entry").then(({ playerRouter }) => {
    root.render(<RouterProvider router={playerRouter} />);
  });
} else {
  void import("./app/router").then(({ router }) => {
    root.render(
      <StrictMode>
        <RouterProvider router={router} />
      </StrictMode>,
    );
  });
}
