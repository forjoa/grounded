import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // The app imports the library from ../src and the corpus from ../docs.
  server: { fs: { allow: [".."] } },
});
