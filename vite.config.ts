import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  root: resolve(__dirname, "ui"),
  publicDir: resolve(__dirname, "ui/public"),
  base: "./",
  build: {
    outDir: resolve(__dirname, "dist"),
    emptyOutDir: true,
    target: "es2022",
    rollupOptions: {
      input: {
        main: resolve(__dirname, "ui/index.html"),
        onboarding: resolve(__dirname, "ui/onboarding.html"),
      },
    },
  },
});
