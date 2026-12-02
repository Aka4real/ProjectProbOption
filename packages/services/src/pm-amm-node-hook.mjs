import { createRequire, registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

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
