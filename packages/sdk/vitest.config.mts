import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    server: {
      deps: {
        inline: ["@pm-amm/sdk"],
      },
    },
  },
});
