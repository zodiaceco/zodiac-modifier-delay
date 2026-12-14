import type { HardhatRuntimeEnvironment } from 'hardhat/types/hre'

import { verifyMastercopy } from '@zodiaceco/core-contracts/tooling'

import { getBlockExplorerApiUrl } from './block-explorers.js'
import { readMastercopies } from './mastercopies.js'

interface VerifyMastercopyTaskArguments {
  contractVersion: string
}

export default async function (
  { contractVersion }: VerifyMastercopyTaskArguments,
  hre: HardhatRuntimeEnvironment
) {
  const apiKey = process.env.ETHERSCAN_API_KEY ?? ''
  const { ethers, networkName } = await hre.network.create()
  const { chainId } = await ethers.provider.getNetwork()

  for (const artifact of readMastercopies({ contractVersion })) {
    const { noop } = await verifyMastercopy({
      artifact,
      chainId: Number(chainId),
      apiKey,
      apiUrl: getBlockExplorerApiUrl(networkName),
    })

    const { contractName, contractVersion, address } = artifact

    if (noop) {
      console.log(
        `🔄 ${contractName}@${contractVersion}: Already verified at ${address}`
      )
    } else {
      console.log(
        `🚀 ${contractName}@${contractVersion}: Successfully verified at ${address}`
      )
    }
  }
}
