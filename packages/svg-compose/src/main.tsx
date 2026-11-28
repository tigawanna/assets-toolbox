import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "@tigawanna/svg-compose/ui";
import "@tigawanna/svg-compose/ui/styles.css";

import { nodeCapabilities } from "./host/node-capabilities";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App capabilities={nodeCapabilities} />
  </StrictMode>,
);
