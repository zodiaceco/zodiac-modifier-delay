/**
 * Verifies the Delay mastercopy of the current build on the network's
 * explorer, from the solc build in `build/build-info.json`.
 *
 * Usage: ETHERSCAN_API_KEY=… bun run verify:mastercopy <network | rpc url>
 */
import { verifyMastercopy } from "@zodiaceco/core-contracts/tooling";

import {
  buildMastercopyDeployment,
  buildVerificationArtifact,
  readBuildInfo,
} from "./mastercopies.ts";
import { createProvider, rpcUrlFromArgs } from "./network.ts";

const apiKey = process.env.ETHERSCAN_API_KEY;
if (!apiKey) throw new Error("ETHERSCAN_API_KEY is not set");

const provider = createProvider(rpcUrlFromArgs());
const chainId = Number(await provider.request({ method: "eth_chainId" }));

const buildInfo = readBuildInfo();
const deployment = buildMastercopyDeployment(buildInfo);
const { noop } = await verifyMastercopy({
  chainId,
  apiKey,
  artifact: buildVerificationArtifact(deployment, buildInfo),
});
console.log(
  noop
    ? `${deployment.contractName} already verified at ${deployment.address}`
    : `${deployment.contractName} verified at ${deployment.address}`,
);
