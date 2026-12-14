import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import { encodeAbiParameters, parseAbiParameters } from "viem";

import { network } from "./network.ts";
import { AddressOne, createSetup } from "./setup.ts";

const connection = await network.create();
const { viem, networkHelpers } = connection;
const { loadFixture } = networkHelpers;
const { deployMastercopy, deployProxy } = createSetup(connection);

const SetupParams = "address, address, address, uint256, uint256";

describe("Module works with factory", () => {
  const cooldown = 100n;
  const expiration = 180n;

  after(async () => {
    await connection.close();
  });

  async function setup() {
    const factory = await viem.deployContract("TestFactory");
    const mastercopy = await deployMastercopy();
    return { factory, mastercopy };
  }

  it("should throw because master copy is already initialized", async () => {
    const { mastercopy } = await loadFixture(setup);
    const params = encodeAbiParameters(parseAbiParameters(SetupParams), [
      AddressOne,
      AddressOne,
      AddressOne,
      cooldown,
      expiration,
    ]);

    await viem.assertions.revertWithCustomError(
      mastercopy.write.setUp([params]),
      mastercopy,
      "AlreadyInitialized",
    );
  });

  it("should deploy new delay module proxy", async () => {
    const { factory, mastercopy } = await loadFixture(setup);
    const [owner, avatar, target] = await viem.getWalletClients();

    const { delay } = await deployProxy({
      factory,
      mastercopy,
      types: SetupParams,
      values: [
        owner.account.address,
        avatar.account.address,
        target.account.address,
        cooldown,
        expiration,
      ],
    });

    assert.equal(await delay.read.txCooldown(), cooldown);
    assert.equal(await delay.read.txExpiration(), expiration);
  });
});
