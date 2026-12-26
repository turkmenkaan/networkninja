/** Entry of the Lab Console page that the local agent serves. */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { LabConsole } from "../src/components/lab-console/LabConsole";
import "../src/app/globals.css";
import "./fonts.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LabConsole agentUrl={location.origin} />
  </StrictMode>,
);
