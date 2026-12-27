import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { configDefaults, defineConfig } from "vitest/config";

// The scripts' tests that spawn ffmpeg, read files or listen on a port, which workerd can't do.
const CLI_TESTS = "test/cli/**/*.test.ts";

export default defineConfig(async () => {
  const migrations = await readD1Migrations("./migrations");

  return {
    test: {
      projects: [
        {
          plugins: [
            cloudflareTest({
              wrangler: { configPath: "./wrangler.jsonc" },
              miniflare: {
                bindings: {
                  TEST_MIGRATIONS: migrations,
                  SECRET_KEY_BASE: "test-secret-key-base",
                  FIELD_ENCRYPTION_KEY: btoa(String.fromCharCode(...new Uint8Array(32).fill(5))),
                },
              },
            }),
          ],
          test: {
            name: "worker",
            exclude: [...configDefaults.exclude, CLI_TESTS],
            setupFiles: ["./test/apply-migrations.ts"],
          },
        },
        { test: { name: "cli", environment: "node", include: [CLI_TESTS], testTimeout: 30_000 } },
      ],
    },
  };
});
