/**
 * Deploys the Delay mastercopy of the current build through the ERC-2470
 * singleton factory. A deployment that already exists is skipped.
 *
 * Usage: bun run deploy:mastercopy <network | rpc url>
 */
import {
  deployFactories,
  deployMastercopy,
} from "@zodiaceco/core-contracts/tooling";

import { buildMastercopyDeployment } from "./mastercopies.ts";
import { createProvider, rpcUrlFromArgs } from "./network.ts";

const provider = createProvider(rpcUrlFromArgs());
const { contractName, bytecode, constructorArgs, salt } =
  buildMastercopyDeployment();

await deployFactories({ provider });

const { address, noop } = await deployMastercopy({
  bytecode,
  constructorArgs,
  salt,
  provider,
  onStart: () => console.log(`Deploying ${contractName}...`),
});

const code = await provider.request({
  method: "eth_getCode",
  params: [address, "latest"],
});
if (code === "0x") {
  throw new Error(`${contractName}: deployment left no code at ${address}`);
}
console.log(
  noop
    ? `${contractName} already deployed at ${address}`
    : `${contractName} deployed at ${address}`,
);
