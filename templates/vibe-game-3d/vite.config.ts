import { defineConfig } from "vite";
// Relative base so the build works on itch.io, GitHub Pages and inside the desktop (Electron) build.
export default defineConfig({ base: "./", build: { target: "es2020", chunkSizeWarningLimit: 1500 } });
