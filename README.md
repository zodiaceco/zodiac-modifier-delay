# Zodiac Delay Modifier

[![Build Status](https://github.com/gnosis/zodiac-modifier-delay/actions/workflows/ci.yml/badge.svg)](https://github.com/gnosis/zodiac-modifier-delay/actions/workflows/ci.yml)
[![Contributor Covenant](https://img.shields.io/badge/Contributor%20Covenant-2.1-4baaaa.svg)](https://github.com/gnosis/CODE_OF_CONDUCT)

The Delay Modifier belongs to the [Zodiac](https://github.com/gnosis/zodiac) collection of tools, which can be accessed through the Zodiac App available on [Gnosis Safe](https://gnosis-safe.io/), as well as in this repository.

If you have any questions about Zodiac, join the [Gnosis Guild Discord](https://discord.gg/wwmBWTgyEq). Follow [@GnosisGuild](https://twitter.com/gnosisguild) on Twitter for updates.

### About the Delay Modifier

This modifier allows avatars to enforce a time delay between when a module initiates a transaction and when it can be executed by an avatar.

This means an approved address can execute transactions only after a cooldown period and, optionally, before an expiration time.

The interface mirrors the relevant parts of the Gnosis Safe's interface, so this contract can be placed between Gnosis Safe modules and a Gnosis Safe to enforce a time delay between transaction creation and execution.

Transactions are executed in order. The `owner` can skip transactions by advancing the transaction nonce.

The owner can optionally set a `canceller`, which can also skip transactions, and an `executor`, the only address that can then execute them (`setCanceller`, `setExecutor`).

The owner can opt into a security council with `setSecurityCouncil`. While paused, Delay rejects new transactions and blocks execution of queued transactions. Cooldown and expiration clocks keep running, and cancellation remains available.

### Features

- Enqueue transactions
- Enable and disable modules
- Public function to execute the next transaction in queue
- Skip transactions by advancing the nonce
- Optional canceller and executor
- Set cooldown and expiration periods

### Flow

- An enabled module queues a transaction with `execTransactionFromModule()` or `execTransactionFromModuleReturnData()`.
- Wait for the cooldown ⏱️
- Anyone can call `executeNextTx()` unless the owner has set an `executor`. In that case, only the executor can call it.

Delay checks that the caller (`msg.sender`) is an enabled module. To relay a
transaction, enable a smart account such as a Safe as a module and have it
call Delay. The account handles signatures and replay protection. The cooldown
starts when Delay queues the transaction.

### Solidity Compiler

The contracts are compiled with [Solidity 0.8.39](https://github.com/ethereum/solidity/releases/tag/v0.8.39), via IR, targeting evm version cancun.

### Development

Requires [Bun](https://bun.sh) 1.5.0 and [Anvil](https://getfoundry.sh) (`foundryup`).
Delay uses `file:../core-contracts`. Install dependencies and run `bun run build` in that sibling checkout before installing Delay.

```bash
bun install
bun run build         # Compile contracts with solc-js into build/
bun run test          # Run tests in parallel, each file on its own Anvil chain
bun run check:types   # Typecheck scripts and tests with Bun
bun run fmt:check     # Check formatting with Bun and Prettier's Solidity plugin
bun run fmt           # Format the project
```

Both `bun run test` and `bun run check:types` run the Solidity build first.
Unchanged contracts reuse the cached build.

Contracts compile with solc-js (`scripts/compile.ts`), which writes typed
artifacts for the tests (`build/contracts.ts`) and the compiler input and
output the mastercopy scripts use (`build/build-info.json`).

#### Mastercopies

Copy `.env.sample` to `.env` and fill in your keys, then deploy and verify the
mastercopy of the current build:

```bash
bun run deploy:mastercopy <network | rpc url>
bun run verify:mastercopy <network | rpc url>
```

Use `arbitrum`, `base`, `gnosis`, `mainnet`, `optimism`, `sepolia`, or an HTTP(S)
RPC URL. The deploy command sets up any missing factories before deploying
Delay and checks that the mastercopy has code at the predicted address.

Bun loads the keys from the environment or `.env`. Set `PK` or `MNEMONIC` to
choose the deployer. With a mnemonic, the first account signs transactions.
The `mainnet` and `sepolia` aliases require `INFURA_KEY`. Verification requires
`ETHERSCAN_API_KEY`.

### Setup Guide

Follow our [Delay Modifier Setup Guide](./docs/setup_guide.md).

### Audits

An audit has been performed by the [G0 group](https://github.com/g0-group).

All issues and notes of the audit have been addressed in commit [95c75547edf075d3c7a0f23e93ff856dedd17507](https://github.com/gnosis/zodiac-modifier-delay/commit/95c75547edf075d3c7a0f23e93ff856dedd17507).

The audit results are available as a pdf in [this repo](audits/ZodiacDelayModuleSep2021.pdf) or on the [g0-group repo](https://github.com/g0-group/Audits/blob/e11752abb010f74e32a6fc61142032a10deed578/ZodiacDelayModuleSep2021.pdf).

### Security and Liability

All contracts are WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.

### License

Created under the [LGPL-3.0+ license](LICENSE).
