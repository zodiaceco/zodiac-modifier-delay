import {
  encodeAbiParameters,
  encodeFunctionData,
  parseAbiParameters,
  parseEventLogs,
  type Hash,
} from "viem";

import { Delay } from "../build/contracts.ts";
import type { Connection, ContractOf } from "./network.ts";

export const AddressOne = "0x0000000000000000000000000000000000000001";

export type DelayContract = ContractOf<"Delay">;

export function createSetup({ viem }: Connection) {
  /** A Delay mastercopy, initialized with placeholder values. */
  async function deployMastercopy() {
    return viem.deployContract("Delay", [
      AddressOne,
      AddressOne,
      AddressOne,
      0n,
      0n,
    ]);
  }

  /**
   * Deploys a proxy of `mastercopy` through `factory`, set up with `values`
   * ABI-encoded as `types` (e.g. `"address, address, address, uint256,
   * uint256"`).
   */
  async function deployProxy({
    factory,
    mastercopy,
    types,
    values,
    salt = 0n,
  }: {
    factory: ContractOf<"TestFactory">;
    mastercopy: DelayContract;
    types: string;
    values: readonly unknown[];
    salt?: bigint;
  }): Promise<{ delay: DelayContract; tx: Hash }> {
    const initializer = encodeFunctionData({
      abi: Delay.abi,
      functionName: "setUp",
      args: [encodeAbiParameters(parseAbiParameters(types), values)],
    });
    const tx = await factory.write.deployModule([
      mastercopy.address,
      initializer,
      salt,
    ]);
    const publicClient = await viem.getPublicClient();
    const { logs } = await publicClient.waitForTransactionReceipt({
      hash: tx,
    });
    const [creation] = parseEventLogs({
      abi: factory.abi,
      eventName: "ModuleProxyCreation",
      logs,
    });
    return { delay: viem.getContractAt("Delay", creation.args.proxy), tx };
  }

  return { deployMastercopy, deployProxy };
}
