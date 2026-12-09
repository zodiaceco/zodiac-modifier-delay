import { expect } from 'chai'
import { readFile } from 'node:fs/promises'
import hre from 'hardhat'

// New variables must come after every existing slot, inherited ones included.
// storageLayout is requested in hardhat.config.ts (doesn't change bytecode).
const ExpectedLayout = [
  { slot: '0', offset: 0, label: '_initialized', type: 't_bool' },
  { slot: '0', offset: 1, label: 'owner', type: 't_address' },
  { slot: '1', offset: 0, label: 'avatar', type: 't_address' },
  { slot: '2', offset: 0, label: 'target', type: 't_address' },
  {
    slot: '3',
    offset: 0,
    label: 'consumed',
    type: 't_mapping(t_address,t_mapping(t_bytes32,t_bool))',
  },
  {
    slot: '4',
    offset: 0,
    label: 'modules',
    type: 't_mapping(t_address,t_address)',
  },
  { slot: '5', offset: 0, label: 'txCooldown', type: 't_uint256' },
  { slot: '6', offset: 0, label: 'txExpiration', type: 't_uint256' },
  { slot: '7', offset: 0, label: 'txNonce', type: 't_uint256' },
  { slot: '8', offset: 0, label: 'queueNonce', type: 't_uint256' },
  {
    slot: '9',
    offset: 0,
    label: 'txHash',
    type: 't_mapping(t_uint256,t_bytes32)',
  },
  {
    slot: '10',
    offset: 0,
    label: 'txCreatedAt',
    type: 't_mapping(t_uint256,t_uint256)',
  },
  { slot: '11', offset: 0, label: 'canceller', type: 't_address' },
  { slot: '12', offset: 0, label: 'executor', type: 't_address' },
]

type StorageEntry = {
  slot: string
  offset: number
  label: string
  type: string
}

describe('Storage layout', () => {
  it('keeps every existing slot and appends canceller and executor', async () => {
    const buildInfoId = await hre.artifacts.getBuildInfoId('Delay')
    const outputPath = await hre.artifacts.getBuildInfoOutputPath(
      buildInfoId as string
    )
    const { output } = JSON.parse(await readFile(outputPath as string, 'utf8'))
    const delay = output.contracts['project/contracts/Delay.sol'].Delay
    expect(delay.storageLayout, 'storageLayout missing from build output').to
      .exist

    const actual = (delay.storageLayout.storage as StorageEntry[]).map(
      ({ slot, offset, label, type }) => ({ slot, offset, label, type })
    )
    expect(actual).to.deep.equal(ExpectedLayout)
  })
})
