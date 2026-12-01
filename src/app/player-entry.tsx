import { createBrowserRouter } from "react-router-dom";
import PlayerApp from "@/player/PlayerApp";

export const playerRouter = createBrowserRouter([{ path: "*", element: <PlayerApp /> }]);
