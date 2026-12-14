import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { HardhatRuntimeEnvironment } from 'hardhat/types/hre'
import type { TaskArguments } from 'hardhat/types/tasks'

import { predictSingletonAddress } from '@zodiaceco/core-contracts'

import packageJson from '../package.json' with { type: 'json' }
import { writeMastercopy } from './mastercopies.js'

const AddressOne = '0x0000000000000000000000000000000000000001'
// ERC-2470 singleton factory.
const Factory = '0xce0042b868300000d44a59004da54a005ffdcf9f'
const Salt =
  '0x0000000000000000000000000000000000000000000000000000000000000000'

export default async function (
  _args: TaskArguments,
  _hre: HardhatRuntimeEnvironment
) {
  const artifactsDir = join(process.cwd(), 'build', 'artifacts')
  const {
    contractName,
    sourceName,
    abi,
    bytecode,
    linkReferences,
    buildInfoId,
  }: {
    contractName: string
    sourceName: string
    abi: unknown[]
    bytecode: `0x${string}`
    linkReferences: Record<string, unknown>
    buildInfoId: string
  } = JSON.parse(
    readFileSync(join(artifactsDir, 'contracts/Delay.sol/Delay.json'), 'utf8')
  )
  if (Object.keys(linkReferences).length > 0) {
    throw new Error(`${contractName} links a library, which is not supported`)
  }
  const { solcLongVersion, input } = JSON.parse(
    readFileSync(
      join(artifactsDir, 'build-info', `${buildInfoId}.json`),
      'utf8'
    )
  )

  const constructorArgs = {
    types: ['address', 'address', 'address', 'uint256', 'uint256'],
    values: [AddressOne, AddressOne, AddressOne, 0, 0],
  }
  writeMastercopy({
    contractName,
    sourceName,
    contractVersion: packageJson.version,
    compilerVersion: `v${solcLongVersion}`,
    factory: Factory,
    address: predictSingletonAddress({
      factory: Factory,
      bytecode,
      constructorArgs,
      salt: Salt,
    }),
    bytecode,
    constructorArgs,
    salt: Salt,
    abi,
    compilerInput: input,
  })
}
