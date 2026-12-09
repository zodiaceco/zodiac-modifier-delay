import { expect } from 'chai'
import { AbiCoder, keccak256, toUtf8Bytes } from 'ethers'
import hre from 'hardhat'

const { ethers, provider, networkHelpers } = await hre.network.create()
const { loadFixture } = networkHelpers

const ZeroAddress = '0x0000000000000000000000000000000000000000'
const AddressOne = '0x0000000000000000000000000000000000000001'

const LegacyParams = ['address', 'address', 'address', 'uint256', 'uint256']
const ExtendedParams = [...LegacyParams, 'address', 'address']

type RpcBlock = { timestamp: string }

async function increaseTime(seconds: number) {
  const block = (await provider.request({
    method: 'eth_getBlockByNumber',
    params: ['latest', false],
  })) as RpcBlock
  await provider.request({
    method: 'evm_setNextBlockTimestamp',
    params: [parseInt(block.timestamp) + seconds],
  })
}

describe('Canceller and executor', () => {
  const cooldown = 180
  const expiration = 0

  async function setup() {
    const [owner, canceller, executor, module, other] =
      await ethers.getSigners()

    const Avatar = await ethers.getContractFactory('TestAvatar')
    const avatar = await Avatar.deploy()
    const avatarAddress = await avatar.getAddress()

    const Factory = await ethers.getContractFactory('TestFactory')
    const factory = await Factory.deploy()

    const Delay = await ethers.getContractFactory('Delay')
    const masterCopy = await Delay.deploy(
      AddressOne,
      AddressOne,
      AddressOne,
      0,
      0
    )

    let salt = 0
    async function deployProxy(types: string[], values: unknown[]) {
      const initializer = masterCopy.interface.encodeFunctionData('setUp', [
        AbiCoder.defaultAbiCoder().encode(types, values),
      ])
      const tx = await factory.deployModule(masterCopy, initializer, salt++)
      const receipt = await tx.wait()
      const topic = keccak256(
        toUtf8Bytes('ModuleProxyCreation(address,address)')
      )
      const log = receipt?.logs.find(
        (entry: { topics: readonly string[] }) => entry.topics[0] == topic
      )
      const [address] = AbiCoder.defaultAbiCoder().decode(
        ['address'],
        log?.topics[1] as string
      )
      const delay = await ethers.getContractAt('Delay', address)
      return { delay, tx }
    }

    const legacyValues = [
      owner.address,
      avatarAddress,
      avatarAddress,
      cooldown,
      expiration,
    ]

    return {
      owner,
      canceller,
      executor,
      module,
      other,
      avatar,
      avatarAddress,
      factory,
      legacyValues,
      deployProxy,
    }
  }

  async function withModule(
    ctx: Awaited<ReturnType<typeof setup>>,
    types: string[],
    values: unknown[]
  ) {
    const { delay } = await ctx.deployProxy(types, values)
    await ctx.avatar.setModule(await delay.getAddress())
    await delay.connect(ctx.owner).enableModule(ctx.module.address)
    return { ...ctx, delay }
  }

  async function setupLegacy() {
    const ctx = await setup()
    return withModule(ctx, LegacyParams, ctx.legacyValues)
  }

  async function setupExtended() {
    const ctx = await setup()
    return withModule(ctx, ExtendedParams, [
      ...ctx.legacyValues,
      ctx.canceller.address,
      ctx.executor.address,
    ])
  }

  type Ctx = Awaited<ReturnType<typeof setupLegacy>>

  async function enqueue({ delay, module }: Ctx, count: number) {
    for (let i = 0; i < count; i++) {
      await delay
        .connect(module)
        .execTransactionFromModule(AddressOne, 0, '0x', 0)
    }
  }

  describe('setUp()', () => {
    it('legacy 5-field encoding leaves canceller and executor unset', async () => {
      const { delay, owner, avatarAddress } = await loadFixture(setupLegacy)
      expect(await delay.owner()).to.equal(owner.address)
      expect(await delay.avatar()).to.equal(avatarAddress)
      expect(await delay.getFunction('target')()).to.equal(avatarAddress)
      expect(await delay.txCooldown()).to.equal(cooldown)
      expect(await delay.txExpiration()).to.equal(expiration)
      expect(await delay.canceller()).to.equal(ZeroAddress)
      expect(await delay.executor()).to.equal(ZeroAddress)
    })

    it('legacy encoding emits the same events as before', async () => {
      const ctx = await loadFixture(setup)
      const { delay, tx } = await ctx.deployProxy(
        LegacyParams,
        ctx.legacyValues
      )
      await expect(tx)
        .to.emit(delay, 'DelaySetup')
        .withArgs(
          await ctx.factory.getAddress(),
          ctx.owner.address,
          ctx.avatarAddress,
          ctx.avatarAddress
        )
      await expect(tx).to.not.emit(delay, 'CancellerSet')
      await expect(tx).to.not.emit(delay, 'ExecutorSet')
    })

    it('constructor still uses the legacy encoding', async () => {
      const [user] = await ethers.getSigners()
      const Delay = await ethers.getContractFactory('Delay')
      const delay = await Delay.deploy(
        user.address,
        user.address,
        user.address,
        1,
        0
      )
      expect(await delay.owner()).to.equal(user.address)
      expect(await delay.canceller()).to.equal(ZeroAddress)
      expect(await delay.executor()).to.equal(ZeroAddress)
    })

    it('extended 7-field encoding sets canceller and executor', async () => {
      const { delay, owner, canceller, executor, avatarAddress } =
        await loadFixture(setupExtended)
      expect(await delay.owner()).to.equal(owner.address)
      expect(await delay.avatar()).to.equal(avatarAddress)
      expect(await delay.getFunction('target')()).to.equal(avatarAddress)
      expect(await delay.txCooldown()).to.equal(cooldown)
      expect(await delay.txExpiration()).to.equal(expiration)
      expect(await delay.canceller()).to.equal(canceller.address)
      expect(await delay.executor()).to.equal(executor.address)
    })

    it('extended encoding emits DelaySetup, CancellerSet and ExecutorSet', async () => {
      const ctx = await loadFixture(setup)
      const { delay, tx } = await ctx.deployProxy(ExtendedParams, [
        ...ctx.legacyValues,
        ctx.canceller.address,
        ctx.executor.address,
      ])
      await expect(tx)
        .to.emit(delay, 'DelaySetup')
        .withArgs(
          await ctx.factory.getAddress(),
          ctx.owner.address,
          ctx.avatarAddress,
          ctx.avatarAddress
        )
      await expect(tx)
        .to.emit(delay, 'CancellerSet')
        .withArgs(ZeroAddress, ctx.canceller.address)
      await expect(tx)
        .to.emit(delay, 'ExecutorSet')
        .withArgs(ZeroAddress, ctx.executor.address)
    })

    it('extended encoding with zero addresses behaves like legacy', async () => {
      const ctx = await loadFixture(setup)
      const { delay, tx } = await ctx.deployProxy(ExtendedParams, [
        ...ctx.legacyValues,
        ZeroAddress,
        ZeroAddress,
      ])
      await expect(tx).to.not.emit(delay, 'CancellerSet')
      await expect(tx).to.not.emit(delay, 'ExecutorSet')
      expect(await delay.canceller()).to.equal(ZeroAddress)
      expect(await delay.executor()).to.equal(ZeroAddress)
    })

    it('a 6-field payload is decoded as the legacy encoding', async () => {
      const ctx = await loadFixture(setup)
      const { delay } = await ctx.deployProxy(
        [...LegacyParams, 'address'],
        [...ctx.legacyValues, ctx.canceller.address]
      )
      expect(await delay.owner()).to.equal(ctx.owner.address)
      expect(await delay.canceller()).to.equal(ZeroAddress)
      expect(await delay.executor()).to.equal(ZeroAddress)
    })

    it('extended encoding keeps the existing validations', async () => {
      const ctx = await loadFixture(setup)
      const [owner, avatar, target] = ctx.legacyValues
      const extra = [ctx.canceller.address, ctx.executor.address]
      // the factory wraps the setUp revert in its own FailedInitialization
      for (const values of [
        [owner, ZeroAddress, target, cooldown, 0, ...extra],
        [owner, avatar, ZeroAddress, cooldown, 0, ...extra],
        [owner, avatar, target, cooldown, 59, ...extra],
      ]) {
        await expect(
          ctx.deployProxy(ExtendedParams, values)
        ).to.be.revertedWithCustomError(ctx.factory, 'FailedInitialization')
      }
    })

    it('cannot be initialized twice with the extended encoding', async () => {
      const { delay, legacyValues, other } = await loadFixture(setupExtended)
      const params = AbiCoder.defaultAbiCoder().encode(ExtendedParams, [
        ...legacyValues,
        other.address,
        other.address,
      ])
      await expect(delay.setUp(params)).to.be.revertedWithCustomError(
        delay,
        'AlreadyInitialized'
      )
    })
  })

  describe('setCanceller()', () => {
    it('throws if not owner', async () => {
      const { delay, canceller, executor, other } =
        await loadFixture(setupExtended)
      for (const signer of [other, canceller, executor]) {
        await expect(delay.connect(signer).setCanceller(other.address))
          .to.be.revertedWithCustomError(delay, 'OwnableUnauthorizedAccount')
          .withArgs(signer.address)
      }
    })

    it('sets canceller and emits CancellerSet', async () => {
      const { delay, owner, canceller } = await loadFixture(setupLegacy)
      await expect(delay.connect(owner).setCanceller(canceller.address))
        .to.emit(delay, 'CancellerSet')
        .withArgs(ZeroAddress, canceller.address)
      expect(await delay.canceller()).to.equal(canceller.address)
    })

    it('can unset canceller', async () => {
      const { delay, owner, canceller } = await loadFixture(setupExtended)
      await expect(delay.connect(owner).setCanceller(ZeroAddress))
        .to.emit(delay, 'CancellerSet')
        .withArgs(canceller.address, ZeroAddress)
      expect(await delay.canceller()).to.equal(ZeroAddress)
    })
  })

  describe('setExecutor()', () => {
    it('throws if not owner', async () => {
      const { delay, executor, canceller, other } =
        await loadFixture(setupExtended)
      for (const signer of [other, executor, canceller]) {
        await expect(delay.connect(signer).setExecutor(other.address))
          .to.be.revertedWithCustomError(delay, 'OwnableUnauthorizedAccount')
          .withArgs(signer.address)
      }
    })

    it('sets executor and emits ExecutorSet', async () => {
      const { delay, owner, executor } = await loadFixture(setupLegacy)
      await expect(delay.connect(owner).setExecutor(executor.address))
        .to.emit(delay, 'ExecutorSet')
        .withArgs(ZeroAddress, executor.address)
      expect(await delay.executor()).to.equal(executor.address)
    })

    it('can unset executor', async () => {
      const { delay, owner, executor } = await loadFixture(setupExtended)
      await expect(delay.connect(owner).setExecutor(ZeroAddress))
        .to.emit(delay, 'ExecutorSet')
        .withArgs(executor.address, ZeroAddress)
      expect(await delay.executor()).to.equal(ZeroAddress)
    })
  })

  describe('cancelling with setTxNonce()', () => {
    it('unset canceller: only the owner can cancel, as before', async () => {
      const ctx = await loadFixture(setupLegacy)
      const { delay, owner, other } = ctx
      await enqueue(ctx, 2)
      await expect(delay.connect(other).setTxNonce(1))
        .to.be.revertedWithCustomError(delay, 'NotAuthorized')
        .withArgs(other.address)
      await expect(delay.connect(owner).setTxNonce(1))
        .to.emit(delay, 'TxNonceSet')
        .withArgs(1)
    })

    it('canceller can cancel queued transactions', async () => {
      const ctx = await loadFixture(setupExtended)
      const { delay, canceller } = ctx
      await enqueue(ctx, 3)
      await expect(delay.connect(canceller).setTxNonce(2))
        .to.emit(delay, 'TxNonceSet')
        .withArgs(2)
      expect(await delay.txNonce()).to.equal(2)
    })

    it('owner can still cancel when a canceller is set', async () => {
      const ctx = await loadFixture(setupExtended)
      await enqueue(ctx, 2)
      await ctx.delay.connect(ctx.owner).setTxNonce(1)
      expect(await ctx.delay.txNonce()).to.equal(1)
    })

    it('others still cannot cancel when a canceller is set', async () => {
      const ctx = await loadFixture(setupExtended)
      const { delay, other, executor, module } = ctx
      await enqueue(ctx, 2)
      for (const signer of [other, executor, module]) {
        await expect(delay.connect(signer).setTxNonce(1))
          .to.be.revertedWithCustomError(delay, 'NotAuthorized')
          .withArgs(signer.address)
      }
    })

    it('canceller has the same nonce limits as the owner', async () => {
      const ctx = await loadFixture(setupExtended)
      const c = ctx.delay.connect(ctx.canceller)
      await enqueue(ctx, 2)
      await expect(c.setTxNonce(3)).to.be.revertedWith(
        'Cannot be higher than queueNonce'
      )
      await c.setTxNonce(1)
      await expect(c.setTxNonce(1)).to.be.revertedWith(
        'New nonce must be higher than current txNonce'
      )
      await expect(c.setTxNonce(0)).to.be.revertedWith(
        'New nonce must be higher than current txNonce'
      )
    })

    it('canceller loses the right once unset', async () => {
      const ctx = await loadFixture(setupExtended)
      const { delay, owner, canceller } = ctx
      await enqueue(ctx, 2)
      await delay.connect(owner).setCanceller(ZeroAddress)
      await expect(delay.connect(canceller).setTxNonce(1))
        .to.be.revertedWithCustomError(delay, 'NotAuthorized')
        .withArgs(canceller.address)
    })

    it('canceller can do nothing else', async () => {
      const ctx = await loadFixture(setupExtended)
      const { delay, canceller, other, module } = ctx
      await enqueue(ctx, 1)
      const c = delay.connect(canceller)
      const ownerOnly = [
        () => c.setTxCooldown(1),
        () => c.setTxExpiration(0),
        () => c.setCanceller(other.address),
        () => c.setExecutor(other.address),
        () => c.enableModule(other.address),
        () => c.disableModule(AddressOne, module.address),
        () => c.setAvatar(other.address),
        () => c.setTarget(other.address),
        () => c.transferOwnership(other.address),
      ]
      for (const call of ownerOnly) {
        await expect(call())
          .to.be.revertedWithCustomError(delay, 'OwnableUnauthorizedAccount')
          .withArgs(canceller.address)
      }
      await expect(c.execTransactionFromModule(AddressOne, 0, '0x', 0))
        .to.be.revertedWithCustomError(delay, 'NotAuthorized')
        .withArgs(canceller.address)
      await increaseTime(cooldown)
      await expect(c.executeNextTx(AddressOne, 0, '0x', 0))
        .to.be.revertedWithCustomError(delay, 'NotAuthorized')
        .withArgs(canceller.address)
    })
  })

  describe('executeNextTx() with an executor', () => {
    it('unset executor: anybody can execute, as before', async () => {
      const ctx = await loadFixture(setupLegacy)
      await enqueue(ctx, 1)
      await increaseTime(cooldown)
      await ctx.delay.connect(ctx.other).executeNextTx(AddressOne, 0, '0x', 0)
      expect(await ctx.delay.txNonce()).to.equal(1)
    })

    it('only the executor can execute when set', async () => {
      const ctx = await loadFixture(setupExtended)
      const { delay, owner, canceller, other, executor, module } = ctx
      await enqueue(ctx, 1)
      await increaseTime(cooldown)
      for (const signer of [other, owner, canceller, module]) {
        await expect(
          delay.connect(signer).executeNextTx(AddressOne, 0, '0x', 0)
        )
          .to.be.revertedWithCustomError(delay, 'NotAuthorized')
          .withArgs(signer.address)
      }
      await delay.connect(executor).executeNextTx(AddressOne, 0, '0x', 0)
      expect(await delay.txNonce()).to.equal(1)
    })

    it('executor is still bound by cooldown and hash checks', async () => {
      const ctx = await loadFixture(setupExtended)
      const e = ctx.delay.connect(ctx.executor)
      await enqueue(ctx, 1)
      await expect(e.executeNextTx(AddressOne, 0, '0x', 0)).to.be.revertedWith(
        'Transaction is still in cooldown'
      )
      await increaseTime(cooldown)
      await expect(e.executeNextTx(AddressOne, 1, '0x', 0)).to.be.revertedWith(
        'Transaction hashes do not match'
      )
    })

    it('anybody can execute again once the executor is unset', async () => {
      const ctx = await loadFixture(setupExtended)
      await enqueue(ctx, 1)
      await ctx.delay.connect(ctx.owner).setExecutor(ZeroAddress)
      await increaseTime(cooldown)
      await ctx.delay.connect(ctx.other).executeNextTx(AddressOne, 0, '0x', 0)
      expect(await ctx.delay.txNonce()).to.equal(1)
    })

    it('does not restrict enqueueing or skipExpired', async () => {
      const ctx = await loadFixture(setupExtended)
      await ctx.delay.connect(ctx.owner).setTxExpiration(60)
      await enqueue(ctx, 2)
      await increaseTime(cooldown + 61)
      await ctx.delay.connect(ctx.other).skipExpired()
      expect(await ctx.delay.txNonce()).to.equal(2)
    })
  })
})
