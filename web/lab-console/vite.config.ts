/**
 * Bundles the Lab Console into the lab agent, which embeds and serves it:
 * npm run build:console
 */
import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

const shipped = [
  "@xterm/xterm",
  "@xterm/addon-fit",
  "react",
  "react-dom",
  "scheduler",
  "@fontsource-variable/hanken-grotesk",
  "@fontsource-variable/jetbrains-mono",
  "tailwindcss",
];

const licenses: Plugin = {
  name: "licenses",
  generateBundle() {
    const read = (name: string) =>
      `${name}\n\n${readFileSync(new URL(`../node_modules/${name}/LICENSE`, import.meta.url), "utf8")}`;
    this.emitFile({ type: "asset", fileName: "assets/licenses.txt", source: shipped.map(read).join("\n---\n\n") });
  },
};

export default defineConfig({
  root: import.meta.dirname,
  plugins: [licenses],
  // tsconfig.json keeps JSX for Next.js to compile.
  oxc: { jsx: { runtime: "automatic" } },
  build: { outDir: "../../lab-agent/static/ui", emptyOutDir: true, chunkSizeWarningLimit: 800 },
});
