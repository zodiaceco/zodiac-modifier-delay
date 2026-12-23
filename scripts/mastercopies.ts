/**
 * The Delay mastercopy, as `scripts/compile.ts` built it into
 * `build/build-info.json`: what `deploy-mastercopy` deploys and
 * `verify-mastercopy` verifies.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { zeroHash, type Address, type Hex } from "viem";
import {
  predictSingletonAddress,
  type AbiArgs,
} from "@zodiaceco/core-contracts";

const CONTRACT = "contracts/Delay.sol:Delay";
const AddressOne = "0x0000000000000000000000000000000000000001";

export type MastercopyDeployment = {
  address: Address;
  bytecode: Hex;
  constructorArgs: AbiArgs;
  /** Fully qualified name, `sourceName:contractName`. */
  contract: string;
  contractName: string;
  salt: Hex;
};

type BuildInfo = {
  solcLongVersion: string;
  input: {
    language: string;
    sources: Record<string, { content: string }>;
    settings: Record<string, unknown>;
  };
  contracts: Record<string, { bytecode: Hex; sources: string[] }>;
};

const buildInfoPath = join(
  import.meta.dirname,
  "..",
  "build",
  "build-info.json",
);

export function readBuildInfo(): BuildInfo {
  if (!existsSync(buildInfoPath)) {
    throw new Error("No build/build-info.json: run `bun run build` first");
  }
  return JSON.parse(readFileSync(buildInfoPath, "utf8"));
}

/** The Delay mastercopy of the current build. */
export function buildMastercopyDeployment(
  buildInfo = readBuildInfo(),
): MastercopyDeployment {
  const compiled = buildInfo.contracts[CONTRACT];
  if (!compiled) throw new Error(`${CONTRACT} is not in the build`);
  const { bytecode } = compiled;
  const constructorArgs = {
    types: ["address", "address", "address", "uint256", "uint256"],
    values: [AddressOne, AddressOne, AddressOne, 0, 0],
  };
  const salt = zeroHash;
  return {
    address: predictSingletonAddress({ bytecode, constructorArgs, salt }),
    bytecode,
    constructorArgs,
    contract: CONTRACT,
    contractName: CONTRACT.split(":")[1],
    salt,
  };
}

/**
 * The contract as the explorer needs it: the compiler input it was built
 * with, cut down to the sources it imports.
 */
export function buildVerificationArtifact(
  deployment: MastercopyDeployment,
  buildInfo = readBuildInfo(),
) {
  const [sourceName] = deployment.contract.split(":");
  const { sources } = buildInfo.contracts[deployment.contract];

  const { input } = buildInfo;
  return {
    contractName: deployment.contractName,
    sourceName,
    compilerVersion: `v${buildInfo.solcLongVersion}`,
    compilerInput: {
      ...input,
      sources: Object.fromEntries(
        sources.map((source) => [source, input.sources[source]]),
      ),
    },
    address: deployment.address,
    constructorArgs: deployment.constructorArgs,
  };
}
