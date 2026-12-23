import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import {
  encodeAbiParameters,
  parseAbiParameters,
  zeroAddress,
  type Address,
} from "viem";

import { network } from "./network.ts";
import { AddressOne, createSetup, type DelayContract } from "./setup.ts";

const connection = await network.create();
const { viem, networkHelpers } = connection;
const { loadFixture, time } = networkHelpers;
const { deployMastercopy, deployProxy } = createSetup(connection);

const LegacyParams = "address, address, address, uint256, uint256";
const ExtendedParams = `${LegacyParams}, address, address`;

/** Sets the timestamp of the next block `seconds` after the latest one. */
async function increaseTime(seconds: bigint) {
  await time.setNextBlockTimestamp((await time.latest()) + Number(seconds));
}

describe("Canceller and executor", () => {
  const cooldown = 180n;
  const expiration = 0n;

  after(async () => {
    await connection.close();
  });

  async function setup() {
    const [owner, canceller, executor, module, other] =
      await viem.getWalletClients();

    const avatar = await viem.deployContract("TestAvatar");
    const factory = await viem.deployContract("TestFactory");
    const mastercopy = await deployMastercopy();

    let salt = 0n;
    const deploy = (types: string, values: readonly unknown[]) =>
      deployProxy({ factory, mastercopy, types, values, salt: salt++ });

    const legacyValues = [
      owner.account.address,
      avatar.address,
      avatar.address,
      cooldown,
      expiration,
    ] as const;

    return {
      owner,
      canceller,
      executor,
      module,
      other,
      avatar,
      factory,
      legacyValues,
      deployProxy: deploy,
    };
  }

  type Setup = Awaited<ReturnType<typeof setup>>;

  async function withModule(
    ctx: Setup,
    types: string,
    values: readonly unknown[],
  ) {
    const { delay } = await ctx.deployProxy(types, values);
    await ctx.avatar.write.setModule([delay.address]);
    await delay.write.enableModule([ctx.module.account.address], {
      account: ctx.owner.account,
    });
    return { ...ctx, delay };
  }

  async function setupLegacy() {
    const ctx = await setup();
    return withModule(ctx, LegacyParams, ctx.legacyValues);
  }

  async function setupExtended() {
    const ctx = await setup();
    return withModule(ctx, ExtendedParams, [
      ...ctx.legacyValues,
      ctx.canceller.account.address,
      ctx.executor.account.address,
    ]);
  }

  type Ctx = Setup & { delay: DelayContract };

  async function enqueue({ delay, module }: Ctx, count: number) {
    for (let i = 0; i < count; i++) {
      await delay.write.execTransactionFromModule([AddressOne, 0n, "0x", 0], {
        account: module.account,
      });
    }
  }

  const address = (client: { account: { address: Address } }) =>
    client.account.address;

  describe("setUp()", () => {
    it("legacy 5-field encoding leaves canceller and executor unset", async () => {
      const { delay, owner, avatar } = await loadFixture(setupLegacy);
      assert.equal(await delay.read.owner(), address(owner));
      assert.equal(await delay.read.avatar(), avatar.address);
      assert.equal(await delay.read.target(), avatar.address);
      assert.equal(await delay.read.txCooldown(), cooldown);
      assert.equal(await delay.read.txExpiration(), expiration);
      assert.equal(await delay.read.canceller(), zeroAddress);
      assert.equal(await delay.read.executor(), zeroAddress);
    });

    it("legacy encoding emits the same events as before", async () => {
      const ctx = await loadFixture(setup);
      const { delay, tx } = await ctx.deployProxy(
        LegacyParams,
        ctx.legacyValues,
      );
      await viem.assertions.emitWithArgs(tx, delay, "DelaySetup", [
        ctx.factory.address,
        address(ctx.owner),
        ctx.avatar.address,
        ctx.avatar.address,
      ]);
      await viem.assertions.notEmit(tx, delay, "CancellerSet");
      await viem.assertions.notEmit(tx, delay, "ExecutorSet");
    });

    it("constructor still uses the legacy encoding", async () => {
      const [user] = await viem.getWalletClients();
      const delay = await viem.deployContract("Delay", [
        address(user),
        address(user),
        address(user),
        1n,
        0n,
      ]);
      assert.equal(await delay.read.owner(), address(user));
      assert.equal(await delay.read.canceller(), zeroAddress);
      assert.equal(await delay.read.executor(), zeroAddress);
    });

    it("extended 7-field encoding sets canceller and executor", async () => {
      const { delay, owner, canceller, executor, avatar } =
        await loadFixture(setupExtended);
      assert.equal(await delay.read.owner(), address(owner));
      assert.equal(await delay.read.avatar(), avatar.address);
      assert.equal(await delay.read.target(), avatar.address);
      assert.equal(await delay.read.txCooldown(), cooldown);
      assert.equal(await delay.read.txExpiration(), expiration);
      assert.equal(await delay.read.canceller(), address(canceller));
      assert.equal(await delay.read.executor(), address(executor));
    });

    it("extended encoding emits DelaySetup, CancellerSet and ExecutorSet", async () => {
      const ctx = await loadFixture(setup);
      const { delay, tx } = await ctx.deployProxy(ExtendedParams, [
        ...ctx.legacyValues,
        address(ctx.canceller),
        address(ctx.executor),
      ]);
      await viem.assertions.emitWithArgs(tx, delay, "DelaySetup", [
        ctx.factory.address,
        address(ctx.owner),
        ctx.avatar.address,
        ctx.avatar.address,
      ]);
      await viem.assertions.emitWithArgs(tx, delay, "CancellerSet", [
        zeroAddress,
        address(ctx.canceller),
      ]);
      await viem.assertions.emitWithArgs(tx, delay, "ExecutorSet", [
        zeroAddress,
        address(ctx.executor),
      ]);
    });

    it("extended encoding with zero addresses behaves like legacy", async () => {
      const ctx = await loadFixture(setup);
      const { delay, tx } = await ctx.deployProxy(ExtendedParams, [
        ...ctx.legacyValues,
        zeroAddress,
        zeroAddress,
      ]);
      await viem.assertions.notEmit(tx, delay, "CancellerSet");
      await viem.assertions.notEmit(tx, delay, "ExecutorSet");
      assert.equal(await delay.read.canceller(), zeroAddress);
      assert.equal(await delay.read.executor(), zeroAddress);
    });

    it("a 6-field payload is decoded as the legacy encoding", async () => {
      const ctx = await loadFixture(setup);
      const { delay } = await ctx.deployProxy(`${LegacyParams}, address`, [
        ...ctx.legacyValues,
        address(ctx.canceller),
      ]);
      assert.equal(await delay.read.owner(), address(ctx.owner));
      assert.equal(await delay.read.canceller(), zeroAddress);
      assert.equal(await delay.read.executor(), zeroAddress);
    });

    it("extended encoding keeps the existing validations", async () => {
      const ctx = await loadFixture(setup);
      const [owner, avatar, target] = ctx.legacyValues;
      const extra = [address(ctx.canceller), address(ctx.executor)];
      // the factory wraps the setUp revert in its own FailedInitialization
      for (const values of [
        [owner, zeroAddress, target, cooldown, 0n, ...extra],
        [owner, avatar, zeroAddress, cooldown, 0n, ...extra],
        [owner, avatar, target, cooldown, 59n, ...extra],
      ]) {
        await viem.assertions.revertWithCustomError(
          ctx.deployProxy(ExtendedParams, values),
          ctx.factory,
          "FailedInitialization",
        );
      }
    });

    it("cannot be initialized twice with the extended encoding", async () => {
      const { delay, legacyValues, other } = await loadFixture(setupExtended);
      const params = encodeAbiParameters(parseAbiParameters(ExtendedParams), [
        ...legacyValues,
        address(other),
        address(other),
      ]);
      await viem.assertions.revertWithCustomError(
        delay.write.setUp([params]),
        delay,
        "AlreadyInitialized",
      );
    });
  });

  describe("setCanceller()", () => {
    it("throws if not owner", async () => {
      const { delay, canceller, executor, other } =
        await loadFixture(setupExtended);
      for (const signer of [other, canceller, executor]) {
        await viem.assertions.revertWithCustomErrorWithArgs(
          delay.write.setCanceller([address(other)], {
            account: signer.account,
          }),
          delay,
          "OwnableUnauthorizedAccount",
          [address(signer)],
        );
      }
    });

    it("sets canceller and emits CancellerSet", async () => {
      const { delay, owner, canceller } = await loadFixture(setupLegacy);
      await viem.assertions.emitWithArgs(
        delay.write.setCanceller([address(canceller)], {
          account: owner.account,
        }),
        delay,
        "CancellerSet",
        [zeroAddress, address(canceller)],
      );
      assert.equal(await delay.read.canceller(), address(canceller));
    });

    it("can unset canceller", async () => {
      const { delay, owner, canceller } = await loadFixture(setupExtended);
      await viem.assertions.emitWithArgs(
        delay.write.setCanceller([zeroAddress], { account: owner.account }),
        delay,
        "CancellerSet",
        [address(canceller), zeroAddress],
      );
      assert.equal(await delay.read.canceller(), zeroAddress);
    });
  });

  describe("setExecutor()", () => {
    it("throws if not owner", async () => {
      const { delay, executor, canceller, other } =
        await loadFixture(setupExtended);
      for (const signer of [other, executor, canceller]) {
        await viem.assertions.revertWithCustomErrorWithArgs(
          delay.write.setExecutor([address(other)], {
            account: signer.account,
          }),
          delay,
          "OwnableUnauthorizedAccount",
          [address(signer)],
        );
      }
    });

    it("sets executor and emits ExecutorSet", async () => {
      const { delay, owner, executor } = await loadFixture(setupLegacy);
      await viem.assertions.emitWithArgs(
        delay.write.setExecutor([address(executor)], {
          account: owner.account,
        }),
        delay,
        "ExecutorSet",
        [zeroAddress, address(executor)],
      );
      assert.equal(await delay.read.executor(), address(executor));
    });

    it("can unset executor", async () => {
      const { delay, owner, executor } = await loadFixture(setupExtended);
      await viem.assertions.emitWithArgs(
        delay.write.setExecutor([zeroAddress], { account: owner.account }),
        delay,
        "ExecutorSet",
        [address(executor), zeroAddress],
      );
      assert.equal(await delay.read.executor(), zeroAddress);
    });
  });

  describe("cancelling with setTxNonce()", () => {
    it("unset canceller: only the owner can cancel, as before", async () => {
      const ctx = await loadFixture(setupLegacy);
      const { delay, owner, other } = ctx;
      await enqueue(ctx, 2);
      await viem.assertions.revertWithCustomErrorWithArgs(
        delay.write.setTxNonce([1n], { account: other.account }),
        delay,
        "NotAuthorized",
        [address(other)],
      );
      await viem.assertions.emitWithArgs(
        delay.write.setTxNonce([1n], { account: owner.account }),
        delay,
        "TxNonceSet",
        [1n],
      );
    });

    it("canceller can cancel queued transactions", async () => {
      const ctx = await loadFixture(setupExtended);
      const { delay, canceller } = ctx;
      await enqueue(ctx, 3);
      await viem.assertions.emitWithArgs(
        delay.write.setTxNonce([2n], { account: canceller.account }),
        delay,
        "TxNonceSet",
        [2n],
      );
      assert.equal(await delay.read.txNonce(), 2n);
    });

    it("owner can still cancel when a canceller is set", async () => {
      const ctx = await loadFixture(setupExtended);
      await enqueue(ctx, 2);
      await ctx.delay.write.setTxNonce([1n], { account: ctx.owner.account });
      assert.equal(await ctx.delay.read.txNonce(), 1n);
    });

    it("others still cannot cancel when a canceller is set", async () => {
      const ctx = await loadFixture(setupExtended);
      const { delay, other, executor, module } = ctx;
      await enqueue(ctx, 2);
      for (const signer of [other, executor, module]) {
        await viem.assertions.revertWithCustomErrorWithArgs(
          delay.write.setTxNonce([1n], { account: signer.account }),
          delay,
          "NotAuthorized",
          [address(signer)],
        );
      }
    });

    it("canceller has the same nonce limits as the owner", async () => {
      const ctx = await loadFixture(setupExtended);
      const { delay, canceller } = ctx;
      const setTxNonce = (nonce: bigint) =>
        delay.write.setTxNonce([nonce], { account: canceller.account });
      await enqueue(ctx, 2);
      await viem.assertions.revertWith(
        setTxNonce(3n),
        "Cannot be higher than queueNonce",
      );
      await setTxNonce(1n);
      await viem.assertions.revertWith(
        setTxNonce(1n),
        "New nonce must be higher than current txNonce",
      );
      await viem.assertions.revertWith(
        setTxNonce(0n),
        "New nonce must be higher than current txNonce",
      );
    });

    it("canceller loses the right once unset", async () => {
      const ctx = await loadFixture(setupExtended);
      const { delay, owner, canceller } = ctx;
      await enqueue(ctx, 2);
      await delay.write.setCanceller([zeroAddress], { account: owner.account });
      await viem.assertions.revertWithCustomErrorWithArgs(
        delay.write.setTxNonce([1n], { account: canceller.account }),
        delay,
        "NotAuthorized",
        [address(canceller)],
      );
    });

    it("canceller can do nothing else", async () => {
      const ctx = await loadFixture(setupExtended);
      const { delay, canceller, other, module } = ctx;
      await enqueue(ctx, 1);
      const as = { account: canceller.account };
      const ownerOnly = [
        () => delay.write.setTxCooldown([1n], as),
        () => delay.write.setTxExpiration([0n], as),
        () => delay.write.setCanceller([address(other)], as),
        () => delay.write.setExecutor([address(other)], as),
        () => delay.write.enableModule([address(other)], as),
        () => delay.write.disableModule([AddressOne, address(module)], as),
        () => delay.write.setAvatar([address(other)], as),
        () => delay.write.setTarget([address(other)], as),
        () => delay.write.transferOwnership([address(other)], as),
      ];
      for (const call of ownerOnly) {
        await viem.assertions.revertWithCustomErrorWithArgs(
          call(),
          delay,
          "OwnableUnauthorizedAccount",
          [address(canceller)],
        );
      }
      await viem.assertions.revertWithCustomErrorWithArgs(
        delay.write.execTransactionFromModule([AddressOne, 0n, "0x", 0], as),
        delay,
        "NotAuthorized",
        [address(canceller)],
      );
      await increaseTime(cooldown);
      await viem.assertions.revertWithCustomErrorWithArgs(
        delay.write.executeNextTx([AddressOne, 0n, "0x", 0], as),
        delay,
        "NotAuthorized",
        [address(canceller)],
      );
    });
  });

  describe("executeNextTx() with an executor", () => {
    it("unset executor: anybody can execute, as before", async () => {
      const ctx = await loadFixture(setupLegacy);
      await enqueue(ctx, 1);
      await increaseTime(cooldown);
      await ctx.delay.write.executeNextTx([AddressOne, 0n, "0x", 0], {
        account: ctx.other.account,
      });
      assert.equal(await ctx.delay.read.txNonce(), 1n);
    });

    it("only the executor can execute when set", async () => {
      const ctx = await loadFixture(setupExtended);
      const { delay, owner, canceller, other, executor, module } = ctx;
      await enqueue(ctx, 1);
      await increaseTime(cooldown);
      for (const signer of [other, owner, canceller, module]) {
        await viem.assertions.revertWithCustomErrorWithArgs(
          delay.write.executeNextTx([AddressOne, 0n, "0x", 0], {
            account: signer.account,
          }),
          delay,
          "NotAuthorized",
          [address(signer)],
        );
      }
      await delay.write.executeNextTx([AddressOne, 0n, "0x", 0], {
        account: executor.account,
      });
      assert.equal(await delay.read.txNonce(), 1n);
    });

    it("executor is still bound by cooldown and hash checks", async () => {
      const ctx = await loadFixture(setupExtended);
      const { delay, executor } = ctx;
      const execute = (value: bigint) =>
        delay.write.executeNextTx([AddressOne, value, "0x", 0], {
          account: executor.account,
        });
      await enqueue(ctx, 1);
      await viem.assertions.revertWith(
        execute(0n),
        "Transaction is still in cooldown",
      );
      await increaseTime(cooldown);
      await viem.assertions.revertWith(
        execute(1n),
        "Transaction hashes do not match",
      );
    });

    it("anybody can execute again once the executor is unset", async () => {
      const ctx = await loadFixture(setupExtended);
      await enqueue(ctx, 1);
      await ctx.delay.write.setExecutor([zeroAddress], {
        account: ctx.owner.account,
      });
      await increaseTime(cooldown);
      await ctx.delay.write.executeNextTx([AddressOne, 0n, "0x", 0], {
        account: ctx.other.account,
      });
      assert.equal(await ctx.delay.read.txNonce(), 1n);
    });

    it("does not restrict enqueueing or skipExpired", async () => {
      const ctx = await loadFixture(setupExtended);
      await ctx.delay.write.setTxExpiration([60n], {
        account: ctx.owner.account,
      });
      await enqueue(ctx, 2);
      await increaseTime(cooldown + 61n);
      await ctx.delay.write.skipExpired({ account: ctx.other.account });
      assert.equal(await ctx.delay.read.txNonce(), 2n);
    });
  });
});
