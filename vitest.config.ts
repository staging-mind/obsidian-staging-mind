import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const pluginFolder = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^@stagingmind\/domain\/(.*)$/,
        replacement: path.join(pluginFolder, "src", "vendor", "domain", "$1.ts"),
      },
    ],
  },
  test: { include: ["src/**/*.test.ts"] },
});
