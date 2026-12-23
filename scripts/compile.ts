/**
 * Compiles every contract under `contracts/` with solc-js and writes:
 *  - `build/contracts.ts`: one `{ abi, bytecode }` export per contract, with
 *    the ABI `as const` so viem infers typed helpers from it. Used by the
 *    tests.
 *  - `build/build-info.json`: the compiler input, plus bytecode, storage
 *    layout and source dependencies of the non-test contracts. Used to deploy
 *    and verify the mastercopy, and to check the storage layout.
 *
 * The outputs record a hash of the sources and compiler settings. When neither
 * changed, compilation is skipped.
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";

import solc from "solc";

const root = join(import.meta.dirname, "..");
const buildDir = join(root, "build");
const require = createRequire(import.meta.url);

const SOLC_VERSION = "0.8.39";

const settings = {
  evmVersion: "cancun",
  viaIR: true,
  optimizer: { enabled: true, runs: 100 },
  outputSelection: {
    "*": {
      "*": [
        "abi",
        "evm.bytecode.object",
        "evm.bytecode.linkReferences",
        "metadata",
        "storageLayout",
      ],
    },
  },
};

if (solc.version().split("+")[0] !== SOLC_VERSION) {
  throw new Error(
    `Expected solc ${SOLC_VERSION}, found ${solc.version()}: reinstall dependencies`,
  );
}

const sources: Record<string, { content: string }> = {};
const files = readdirSync(join(root, "contracts"), { recursive: true })
  .map(String)
  .filter((entry) => entry.endsWith(".sol"))
  .sort();
for (const entry of files) {
  const path = join(root, "contracts", entry);
  sources[relative(root, path).replaceAll("\\", "/")] = {
    content: readFileSync(path, "utf8"),
  };
}

/** Reads `@scope/pkg/path/File.sol` from the installed package. */
function readPackageFile(sourceName: string) {
  const [scope, name, ...rest] = sourceName.split("/");
  const pkg = dirname(require.resolve(`${scope}/${name}/package.json`));
  return readFileSync(join(pkg, ...rest), "utf8");
}

/**
 * Every Solidity source of an installed package. Imports are resolved while
 * compiling, so they are not in `sources` yet: hashing the whole package is
 * what lets a change in it, with or without a version bump, recompile.
 */
function readPackageSources(name: string) {
  const dir = join(
    dirname(require.resolve(`${name}/package.json`)),
    "contracts",
  );
  return readdirSync(dir, { recursive: true })
    .map(String)
    .filter((entry) => entry.endsWith(".sol"))
    .sort()
    .map((entry) => [
      entry.replaceAll("\\", "/"),
      readFileSync(join(dir, entry), "utf8"),
    ]);
}

const hash = createHash("sha256")
  .update(solc.version())
  .update(JSON.stringify(readPackageSources("@zodiaceco/core-contracts")))
  .update(readFileSync(import.meta.filename))
  .update(JSON.stringify({ settings, sources }))
  .digest("hex");
const hashLine = `// sources: ${hash}`;

const contractsFile = join(buildDir, "contracts.ts");
if (
  existsSync(contractsFile) &&
  existsSync(join(buildDir, "build-info.json")) &&
  readFileSync(contractsFile, "utf8").split("\n")[1] === hashLine
) {
  process.exit(0);
}

const input = { language: "Solidity", sources, settings };
const output = JSON.parse(
  solc.compile(JSON.stringify(input), {
    import: (path: string) => {
      if (!path.startsWith("@")) return { error: `File not found: ${path}` };
      try {
        const content = readPackageFile(path);
        // Recorded so the input written to build-info.json is complete.
        sources[path] = { content };
        return { contents: content };
      } catch {
        return { error: `File not found: ${path}` };
      }
    },
  }),
);

const diagnostics: { severity: string; formattedMessage: string }[] =
  output.errors ?? [];
for (const { formattedMessage } of diagnostics) console.error(formattedMessage);
if (diagnostics.some(({ severity }) => severity === "error")) process.exit(1);

type Compiled = {
  abi: unknown[];
  bytecode: string;
  metadata: string;
  storageLayout: unknown;
};
const compiled = new Map<string, Compiled>();
for (const [file, contracts] of Object.entries<any>(output.contracts)) {
  for (const [
    name,
    { abi, evm, metadata, storageLayout },
  ] of Object.entries<any>(contracts)) {
    if (Object.keys(evm.bytecode.linkReferences).length > 0) {
      throw new Error(
        `${file}:${name} links a library, which is not supported`,
      );
    }
    compiled.set(`${file}:${name}`, {
      abi,
      bytecode: `0x${evm.bytecode.object}`,
      metadata,
      storageLayout,
    });
  }
}

// build/contracts.ts
const exported = new Map<string, string>();
const tsExports: string[] = [];
for (const [id, { abi, bytecode }] of compiled) {
  const name = id.split(":")[1];
  if (exported.has(name)) {
    throw new Error(
      `Contract name ${name} is used by ${exported.get(name)} and ${id}`,
    );
  }
  exported.set(name, id);
  tsExports.push(
    `/** ${id} */\n` +
      `export const ${name} = {\n` +
      `  abi: ${JSON.stringify(abi)} as const,\n` +
      `  bytecode: "${bytecode}" as const,\n` +
      `};`,
  );
}

// build/build-info.json
const buildInfo = {
  // As explorers name compiler builds: solc-js appends the platform.
  solcLongVersion: solc.version().replace(/\.Emscripten\.clang$/, ""),
  input: {
    ...input,
    settings: {
      ...settings,
      outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
    },
  },
  contracts: Object.fromEntries(
    [...compiled]
      .filter(([id]) => id.startsWith("contracts/") && !id.includes("/test/"))
      .map(([id, { bytecode, metadata, storageLayout }]) => [
        id,
        {
          bytecode,
          storageLayout,
          sources: Object.keys(JSON.parse(metadata).sources),
        },
      ]),
  ),
};

mkdirSync(buildDir, { recursive: true });
writeFileSync(
  contractsFile,
  [
    `// Generated by scripts/compile.ts (solc ${solc.version()}). Do not edit.`,
    hashLine,
    "",
    ...tsExports,
    "",
  ].join("\n"),
);
writeFileSync(join(buildDir, "build-info.json"), JSON.stringify(buildInfo));
console.log(`Compiled ${compiled.size} contracts`);
