/** Entry of the Lab Console page that the local agent serves. */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { LabConsole } from "../src/components/lab-console/LabConsole";
import "../src/app/globals.css";
import "./fonts.css";

// A lab page links here with ?unit=<id>. Out of the address bar, a reload keeps
// whatever lab is shown by then.
const unit = new URLSearchParams(location.search).get("unit") ?? undefined;
if (unit) history.replaceState(null, "", "/");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LabConsole agentUrl={location.origin} unit={unit} />
  </StrictMode>,
);
