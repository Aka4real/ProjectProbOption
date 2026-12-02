import { existsSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Auto-load gitignored repo-root .env using Node 22 native process.loadEnvFile
// without overwriting any explicitly set shell environment variables.
const hookDir = path.dirname(fileURLToPath(import.meta.url));
const repoRootEnv = path.resolve(hookDir, "../../../.env");
if (existsSync(repoRootEnv) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(repoRootEnv);
}

const req = createRequire(import.meta.url);
const pmAmmCjsUrl = pathToFileURL(req.resolve("@pm-amm/sdk")).href;

/**
 * Node 22 ESM hook: routes `@pm-amm/sdk` to its official CJS entrypoint (`dist/index.cjs`)
 * because `@pm-amm/sdk@0.2.0` ESM uses named `import { BN } from "@anchor-lang/core"` which
 * Node's static CJS export lexer does not detect on `@anchor-lang/core@1.2.2`.
 */
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@pm-amm/sdk") {
      return { url: pmAmmCjsUrl, format: "commonjs", shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
