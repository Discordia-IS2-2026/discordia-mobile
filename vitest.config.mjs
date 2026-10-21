import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { defineConfig } from "vitest/config";

const webRequire = createRequire(
  new URL("../discordia-web/package.json", import.meta.url),
);

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  esbuild: { jsx: "automatic" },
  resolve: {
    alias: [
      {
        find: "@testing-library/react",
        replacement: webRequire.resolve("@testing-library/react"),
      },
      // Use the same React instance as the DOM renderer used by these hook tests.
      { find: /^react$/, replacement: webRequire.resolve("react") },
    ],
  },
  test: {
    include: [
      'scripts/useServerOrder.test.ts',
      'scripts/voice/*.test.ts*',
      'scripts/channelScreen.test.tsx',
      'scripts/directMessages.test.tsx',
      'scripts/messageSearch.test.tsx',
    ],
    environment: 'jsdom',
    globals: true,
  },
});
