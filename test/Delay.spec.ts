import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, describe, it } from "node:test";

import {
  decodeAbiParameters,
  encodeFunctionData,
  parseAbiParameters,
  toHex,
  zeroAddress,
  zeroHash,
  type ContractFunctionArgs,
  type ContractFunctionName,
  type EncodeFunctionDataParameters,
  type Hex,
} from "viem";

import { Delay } from "../build/contracts.ts";
import { network } from "./network.ts";
import { AddressOne } from "./setup.ts";

const connection = await network.create();
const { viem, networkHelpers } = connection;
const { loadFixture, time } = networkHelpers;

type DelayAbi = typeof Delay.abi;

/** Calldata for `functionName` on Delay. */
function encode<
  const F extends ContractFunctionName<DelayAbi, "nonpayable" | "payable">,
>(
  functionName: F,
  args: ContractFunctionArgs<DelayAbi, "nonpayable" | "payable", F>,
): Hex {
  return encodeFunctionData({
    abi: Delay.abi,
    functionName,
    args,
  } as EncodeFunctionDataParameters);
}

describe("DelayModifier", () => {
  const cooldown = 180n;
  const expiration = 180n * 1000n;

  after(async () => {
    await connection.close();
  });

  async function setup() {
    const [user1] = await viem.getWalletClients();
    const avatar = await viem.deployContract("TestAvatar");
    const modifier = await viem.deployContract("Delay", [
      avatar.address,
      avatar.address,
      avatar.address,
      cooldown,
      expiration,
    ]);
    /** Calls the modifier from the avatar, its owner. */
    const asAvatar = (data: Hex) =>
      avatar.write.exec([modifier.address, 0n, data]);

    return { avatar, modifier, asAvatar, user1: user1.account.address };
  }

  /** `setup`, with user1 enabled as a module and the avatar wired to Delay. */
  async function setupWithModule() {
    const ctx = await setup();
    await ctx.asAvatar(encode("enableModule", [ctx.user1]));
    await ctx.avatar.write.setModule([ctx.modifier.address]);
    return ctx;
  }

  describe("setUp()", () => {
    it("throws if not enough time between txCooldown and txExpiration", async () => {
      await viem.assertions.revertWith(
        viem.deployContract("Delay", [
          zeroAddress,
          AddressOne,
          AddressOne,
          1n,
          59n,
        ]),
        "Expiration must be 0 or at least 60 seconds",
      );
    });

    it("throws if avatar is zero address", async () => {
      await viem.assertions.revertWith(
        viem.deployContract("Delay", [
          zeroAddress,
          zeroAddress,
          AddressOne,
          1n,
          0n,
        ]),
        "Avatar can not be zero address",
      );
    });

    it("throws if target is zero address", async () => {
      await viem.assertions.revertWith(
        viem.deployContract("Delay", [
          zeroAddress,
          AddressOne,
          zeroAddress,
          1n,
          0n,
        ]),
        "Target can not be zero address",
      );
    });

    it("txExpiration can be 0", async () => {
      const [user1] = await viem.getWalletClients();
      const address = user1.account.address;
      await viem.deployContract("Delay", [address, address, address, 1n, 0n]);
    });

    it("should emit event because of successful set up", async () => {
      const [user1] = await viem.getWalletClients();
      const address = user1.account.address;
      const { contract, deploymentTransaction } =
        await viem.sendDeploymentTransaction("Delay", [
          address,
          address,
          address,
          1n,
          0n,
        ]);
      await viem.assertions.emitWithArgs(
        deploymentTransaction.hash,
        contract,
        "DelaySetup",
        [address, address, address, address],
      );
    });
  });

  describe("disableModule()", () => {
    it("throws if not authorized", async () => {
      const { modifier, user1 } = await loadFixture(setup);
      await viem.assertions.revertWithCustomErrorWithArgs(
        modifier.write.disableModule([AddressOne, user1]),
        modifier,
        "OwnableUnauthorizedAccount",
        [user1],
      );
    });

    it("throws if module is null or sentinel", async () => {
      const { modifier, asAvatar } = await loadFixture(setup);
      await viem.assertions.revertWithCustomError(
        asAvatar(encode("disableModule", [AddressOne, AddressOne])),
        modifier,
        "InvalidModule",
      );
    });

    it("throws if module is not added ", async () => {
      const { modifier, asAvatar, user1 } = await loadFixture(setup);
      await viem.assertions.revertWithCustomError(
        asAvatar(encode("disableModule", [zeroAddress, user1])),
        modifier,
        "AlreadyDisabledModule",
      );
    });

    it("disables a module()", async () => {
      const { modifier, asAvatar, user1 } = await loadFixture(setup);

      await asAvatar(encode("enableModule", [user1]));
      assert.equal(await modifier.read.isModuleEnabled([user1]), true);
      await asAvatar(encode("disableModule", [AddressOne, user1]));
      assert.equal(await modifier.read.isModuleEnabled([user1]), false);
    });
  });

  describe("enableModule()", () => {
    it("throws if not authorized", async () => {
      const { modifier, user1 } = await loadFixture(setup);
      await viem.assertions.revertWithCustomErrorWithArgs(
        modifier.write.enableModule([user1]),
        modifier,
        "OwnableUnauthorizedAccount",
        [user1],
      );
    });

    it("throws because module is already enabled", async () => {
      const { modifier, asAvatar, user1 } = await loadFixture(setup);
      await asAvatar(encode("enableModule", [user1]));

      await viem.assertions.revertWithCustomErrorWithArgs(
        asAvatar(encode("enableModule", [user1])),
        modifier,
        "AlreadyEnabledModule",
        [user1],
      );
    });

    it("throws because module is invalid ", async () => {
      const { modifier, asAvatar } = await loadFixture(setup);
      await viem.assertions.revertWithCustomError(
        asAvatar(encode("enableModule", [AddressOne])),
        modifier,
        "InvalidModule",
      );
    });

    it("enables a module", async () => {
      const { modifier, asAvatar, user1 } = await loadFixture(setup);

      await asAvatar(encode("enableModule", [user1]));
      assert.equal(await modifier.read.isModuleEnabled([user1]), true);
      assert.deepEqual(
        await modifier.read.getModulesPaginated([AddressOne, 10n]),
        [[user1], AddressOne],
      );
    });
  });

  describe("setTxCooldown()", () => {
    it("throws if not authorized", async () => {
      const { modifier } = await loadFixture(setup);
      await viem.assertions.revertWithCustomError(
        modifier.write.setTxCooldown([42n]),
        modifier,
        "OwnableUnauthorizedAccount",
      );
    });

    it("sets cooldown", async () => {
      const { modifier, asAvatar } = await loadFixture(setup);

      assert.equal(await modifier.read.txCooldown(), 180n);
      await asAvatar(encode("setTxCooldown", [43n]));
      assert.equal(await modifier.read.txCooldown(), 43n);
    });

    it("emits event SetTxCooldown", async () => {
      const { modifier, asAvatar } = await loadFixture(setup);
      await viem.assertions.emitWithArgs(
        asAvatar(encode("setTxCooldown", [43n])),
        modifier,
        "TxCooldownSet",
        [43n],
      );
    });
  });

  describe("setTxExpiration()", () => {
    it("throws if not authorized", async () => {
      const { modifier } = await loadFixture(setup);
      await viem.assertions.revertWithCustomError(
        modifier.write.setTxExpiration([42n]),
        modifier,
        "OwnableUnauthorizedAccount",
      );
    });

    it("throws if expiration is less than 60 seconds.", async () => {
      const { asAvatar } = await loadFixture(setup);
      await viem.assertions.revertWith(
        asAvatar(encode("setTxExpiration", [59n])),
        "Expiration must be 0 or at least 60 seconds",
      );
    });

    it("sets expiration", async () => {
      const { modifier, asAvatar } = await loadFixture(setup);

      assert.equal(await modifier.read.txExpiration(), expiration);
      await asAvatar(encode("setTxExpiration", [180000n]));
      assert.equal(await modifier.read.txExpiration(), 180000n);
    });

    it("it emits event TxExpirationSet", async () => {
      const { modifier, asAvatar } = await loadFixture(setup);
      await viem.assertions.emitWithArgs(
        asAvatar(encode("setTxExpiration", [180000n])),
        modifier,
        "TxExpirationSet",
        [180000n],
      );
    });
  });

  describe("setTxNonce()", () => {
    it("throws if not authorized", async () => {
      const { modifier } = await loadFixture(setup);
      await viem.assertions.revertWithCustomError(
        modifier.write.setTxNonce([42n]),
        modifier,
        "NotAuthorized",
      );
    });

    it("throws if nonce is less than current nonce.", async () => {
      const { asAvatar } = await loadFixture(setup);
      await asAvatar(encode("setTxExpiration", [60n]));

      await viem.assertions.revertWith(
        asAvatar(encode("setTxNonce", [0n])),
        "New nonce must be higher than current txNonce",
      );
    });

    it("throws if nonce is more than queueNonce + 1.", async () => {
      const { modifier, asAvatar, user1 } = await loadFixture(setup);
      await asAvatar(encode("enableModule", [user1]));
      await modifier.write.execTransactionFromModule([user1, 0n, "0x", 0]);

      await viem.assertions.revertWith(
        asAvatar(encode("setTxNonce", [42n])),
        "Cannot be higher than queueNonce",
      );
    });

    it("sets nonce", async () => {
      const { modifier, asAvatar, user1 } = await loadFixture(setup);

      assert.equal(await modifier.read.txNonce(), 0n);
      await asAvatar(encode("enableModule", [user1]));
      await modifier.write.execTransactionFromModule([user1, 0n, "0x", 0]);
      await asAvatar(encode("setTxNonce", [1n]));
      assert.equal(await modifier.read.txNonce(), 1n);
    });

    it("it emits TxNonceSet", async () => {
      const { modifier, asAvatar, user1 } = await loadFixture(setup);

      assert.equal(await modifier.read.txNonce(), 0n);
      await asAvatar(encode("enableModule", [user1]));
      await modifier.write.execTransactionFromModule([user1, 0n, "0x", 0]);

      await viem.assertions.emitWithArgs(
        asAvatar(encode("setTxNonce", [1n])),
        modifier,
        "TxNonceSet",
        [1n],
      );
    });
  });

  describe("execTransactionFromModule()", () => {
    it("throws if not authorized", async () => {
      const { modifier, user1 } = await loadFixture(setup);
      await viem.assertions.revertWithCustomError(
        modifier.write.execTransactionFromModule([user1, 0n, "0x", 0]),
        modifier,
        "NotAuthorized",
      );
    });

    it("increments queueNonce", async () => {
      const { modifier, asAvatar, user1 } = await loadFixture(setup);
      await asAvatar(encode("enableModule", [user1]));

      assert.equal(await modifier.read.queueNonce(), 0n);
      await modifier.write.execTransactionFromModule([user1, 0n, "0x", 0]);
      assert.equal(await modifier.read.queueNonce(), 1n);
    });

    it("sets txHash", async () => {
      const { modifier, asAvatar, user1 } = await loadFixture(setup);
      await asAvatar(encode("enableModule", [user1]));

      const txHash = await modifier.read.getTransactionHash([
        user1,
        0n,
        "0x",
        0,
      ]);

      assert.equal(await modifier.read.getTxHash([0n]), zeroHash);
      await modifier.write.execTransactionFromModule([user1, 0n, "0x", 0]);
      assert.equal(await modifier.read.getTxHash([0n]), txHash);
    });

    it("sets txCreatedAt", async () => {
      const { modifier, asAvatar, user1 } = await loadFixture(setup);
      await asAvatar(encode("enableModule", [user1]));

      assert.equal(await modifier.read.getTxCreatedAt([0n]), 0n);
      await modifier.write.execTransactionFromModule([user1, 0n, "0x", 0]);

      assert.equal(
        await modifier.read.getTxCreatedAt([0n]),
        BigInt(await time.latest()),
      );
    });

    it("emits transaction details", async () => {
      const { modifier, asAvatar, user1 } = await loadFixture(setup);
      await asAvatar(encode("enableModule", [user1]));
      const expectedQueueNonce = await modifier.read.queueNonce();

      const txHash = await modifier.read.getTransactionHash([
        user1,
        42n,
        "0x",
        0,
      ]);

      await viem.assertions.emitWithArgs(
        modifier.write.execTransactionFromModule([user1, 42n, "0x", 0]),
        modifier,
        "TransactionAdded",
        [expectedQueueNonce, txHash, user1, 42n, "0x", 0],
      );
    });
  });

  describe("execTransactionWithSignature()", () => {
    it("allows any relayer with an enabled module signature", async () => {
      const [module, relayer, to] = await viem.getWalletClients();
      const { modifier, asAvatar } = await loadFixture(setup);
      await asAvatar(encode("enableModule", [module.account.address]));

      const moduleTx = {
        to: to.account.address,
        value: 42n,
        data: "0x",
        operation: 0,
      } as const;
      const salt = toHex(randomBytes(32));
      const publicClient = await viem.getPublicClient();
      const signature = await module.signTypedData({
        domain: {
          chainId: await publicClient.getChainId(),
          verifyingContract: modifier.address,
        },
        types: {
          ModuleTx: [
            { name: "to", type: "address" },
            { name: "value", type: "uint256" },
            { name: "data", type: "bytes" },
            { name: "operation", type: "uint8" },
            { name: "salt", type: "bytes32" },
          ],
        },
        primaryType: "ModuleTx",
        message: { ...moduleTx, salt },
      });
      const expectedQueueNonce = await modifier.read.queueNonce();
      const expectedHash = await modifier.read.getTransactionHash([
        moduleTx.to,
        moduleTx.value,
        moduleTx.data,
        moduleTx.operation,
      ]);

      await viem.assertions.emitWithArgs(
        modifier.write.execTransactionWithSignature(
          [
            moduleTx.to,
            moduleTx.value,
            moduleTx.data,
            moduleTx.operation,
            salt,
            signature,
          ],
          { account: relayer.account },
        ),
        modifier,
        "TransactionAdded",
        [
          expectedQueueNonce,
          expectedHash,
          moduleTx.to,
          moduleTx.value,
          moduleTx.data,
          moduleTx.operation,
        ],
      );

      assert.equal(await modifier.read.queueNonce(), 1n);
      assert.equal(await modifier.read.getTxHash([0n]), expectedHash);
    });
  });

  describe("execTransactionFromModuleReturnData()", () => {
    it("throws if not authorized", async () => {
      const { modifier, user1 } = await loadFixture(setup);
      await viem.assertions.revertWithCustomError(
        modifier.write.execTransactionFromModuleReturnData([
          user1,
          0n,
          "0x",
          0,
        ]),
        modifier,
        "NotAuthorized",
      );
    });

    it("increments queueNonce", async () => {
      const { modifier, asAvatar, user1 } = await loadFixture(setup);
      await asAvatar(encode("enableModule", [user1]));

      assert.equal(await modifier.read.queueNonce(), 0n);
      await modifier.write.execTransactionFromModuleReturnData([
        user1,
        0n,
        "0x",
        0,
      ]);
      assert.equal(await modifier.read.queueNonce(), 1n);
    });

    it("sets txHash", async () => {
      const { modifier, asAvatar, user1 } = await loadFixture(setup);
      await asAvatar(encode("enableModule", [user1]));

      const txHash = await modifier.read.getTransactionHash([
        user1,
        0n,
        "0x",
        0,
      ]);

      assert.equal(await modifier.read.getTxHash([0n]), zeroHash);
      await modifier.write.execTransactionFromModuleReturnData([
        user1,
        0n,
        "0x",
        0,
      ]);
      assert.equal(await modifier.read.getTxHash([0n]), txHash);
    });

    it("sets txCreatedAt", async () => {
      const { modifier, asAvatar, user1 } = await loadFixture(setup);
      await asAvatar(encode("enableModule", [user1]));

      assert.equal(await modifier.read.getTxCreatedAt([0n]), 0n);
      await modifier.write.execTransactionFromModuleReturnData([
        user1,
        0n,
        "0x",
        0,
      ]);

      assert.equal(
        await modifier.read.getTxCreatedAt([0n]),
        BigInt(await time.latest()),
      );
    });

    it("emits transaction details", async () => {
      const { modifier, asAvatar, user1 } = await loadFixture(setup);
      await asAvatar(encode("enableModule", [user1]));

      const expectedQueueNonce = await modifier.read.queueNonce();
      const transactionHash = await modifier.read.getTransactionHash([
        user1,
        42n,
        "0x",
        0,
      ]);

      await viem.assertions.emitWithArgs(
        modifier.write.execTransactionFromModuleReturnData([
          user1,
          42n,
          "0x",
          0,
        ]),
        modifier,
        "TransactionAdded",
        [expectedQueueNonce, transactionHash, user1, 42n, "0x", 0],
      );
    });

    it("returns ABI encoded nonce, hash, and timestamp", async () => {
      const [user1Client] = await viem.getWalletClients();
      const { modifier, asAvatar, user1 } = await loadFixture(setup);
      await asAvatar(encode("enableModule", [user1]));
      const expectedQueueNonce = await modifier.read.queueNonce();
      const expectedHash = await modifier.read.getTransactionHash([
        user1,
        42n,
        "0xbadfed",
        0,
      ]);

      const {
        result: [, returnData],
      } = await modifier.simulate.execTransactionFromModuleReturnData(
        [user1, 42n, "0xbadfed", 0],
        { account: user1Client.account },
      );

      const [queueNonce, hash, timestamp] = decodeAbiParameters(
        parseAbiParameters("uint256, bytes32, uint256"),
        returnData,
      );
      assert.equal(queueNonce, expectedQueueNonce);
      assert.equal(hash, expectedHash);
      assert.equal(timestamp, BigInt(await time.latest()));
    });
  });

  describe("executeNextTx()", () => {
    it("throws if there is nothing in queue", async () => {
      const { modifier, asAvatar, user1 } = await loadFixture(setup);
      await asAvatar(encode("enableModule", [user1]));

      await viem.assertions.revertWith(
        modifier.write.executeNextTx([user1, 42n, "0x", 0]),
        "Transaction queue is empty",
      );
    });

    it("throws if cooldown has not passed", async () => {
      const { modifier, asAvatar, user1 } = await loadFixture(setup);
      await asAvatar(encode("setTxCooldown", [42n]));
      await asAvatar(encode("enableModule", [user1]));

      await modifier.write.execTransactionFromModule([user1, 42n, "0x", 0]);
      await viem.assertions.revertWith(
        modifier.write.executeNextTx([user1, 42n, "0x", 0]),
        "Transaction is still in cooldown",
      );
    });

    it("throws if transaction has expired", async () => {
      const { modifier, user1 } = await loadFixture(setupWithModule);

      await modifier.write.execTransactionFromModule([user1, 0n, "0x", 0]);
      await time.setNextBlockTimestamp(4242424242);
      await viem.assertions.revertWith(
        modifier.write.executeNextTx([user1, 0n, "0x", 0]),
        "Transaction expired",
      );
    });

    it("throws if transaction hashes do not match", async () => {
      const { modifier, user1 } = await loadFixture(setupWithModule);

      await modifier.write.execTransactionFromModule([user1, 0n, "0x", 0]);
      await time.setNextBlockTimestamp(
        (await time.latest()) + Number(cooldown),
      );
      await viem.assertions.revertWith(
        modifier.write.executeNextTx([user1, 1n, "0x", 0]),
        "Transaction hashes do not match",
      );
    });

    it("throws if transaction module transaction throws", async () => {
      const { modifier, user1 } = await loadFixture(setupWithModule);

      await modifier.write.execTransactionFromModule([user1, 1n, "0x", 0]);
      await time.setNextBlockTimestamp(
        (await time.latest()) + Number(cooldown),
      );
      await viem.assertions.revertWith(
        modifier.write.executeNextTx([user1, 1n, "0x", 0]),
        "Module transaction failed",
      );
    });

    it("executes transaction", async () => {
      const { modifier, user1 } = await loadFixture(setupWithModule);

      await modifier.write.execTransactionFromModule([user1, 0n, "0x", 0]);
      await time.setNextBlockTimestamp(
        (await time.latest()) + Number(cooldown),
      );
      await modifier.write.executeNextTx([user1, 0n, "0x", 0]);
      assert.equal(await modifier.read.txNonce(), 1n);
    });
  });

  describe("skipExpired()", () => {
    it("should skip to the next nonce that has not yet expired", async () => {
      const { modifier, user1 } = await loadFixture(setupWithModule);

      for (let i = 0; i < 3; i++) {
        await modifier.write.execTransactionFromModule([user1, 0n, "0x", 0]);
      }
      await time.setNextBlockTimestamp((await time.latest()) + 424242);

      await viem.assertions.revertWith(
        modifier.write.executeNextTx([user1, 0n, "0x", 0]),
        "Transaction expired",
      );

      for (let i = 0; i < 2; i++) {
        await modifier.write.execTransactionFromModule([user1, 0n, "0x", 0]);
      }
      await modifier.write.skipExpired();
      assert.equal(await modifier.read.txNonce(), 3n);
      assert.equal(await modifier.read.queueNonce(), 5n);

      await viem.assertions.revert(
        modifier.write.executeNextTx([user1, 0n, "0x", 0]),
      );

      await time.setNextBlockTimestamp(
        (await time.latest()) + Number(cooldown),
      );
      await modifier.write.executeNextTx([user1, 0n, "0x", 0]);
    });
  });
});
