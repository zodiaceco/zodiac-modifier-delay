import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { AbiArgs } from '@zodiaceco/core-contracts'

type Address = `0x${string}`
type Hex = `0x${string}`

export type MastercopyArtifact = {
  contractName: string
  sourceName: string
  contractVersion: string
  compilerVersion: string
  factory: Address
  address: Address
  bytecode: Hex
  constructorArgs: AbiArgs
  salt: Hex
  abi: unknown[]
  compilerInput: unknown
}

type Mastercopies = Record<string, Record<string, MastercopyArtifact>>

const mastercopiesFile = () => join(process.cwd(), 'mastercopies.json')

/**
 * The mastercopies recorded in `mastercopies.json`: every version, the
 * highest one (`latest`), or the one given.
 */
export function readMastercopies({
  contractVersion,
}: { contractVersion?: string } = {}): MastercopyArtifact[] {
  const path = mastercopiesFile()
  if (!existsSync(path)) {
    throw new Error(`MastercopyArtifacts file not found at ${path}`)
  }
  const mastercopies: Mastercopies = JSON.parse(readFileSync(path, 'utf8'))

  return Object.values(mastercopies).flatMap((versions) => {
    const all = Object.keys(versions).sort(compareVersions)
    const selected =
      contractVersion === undefined
        ? all
        : contractVersion === 'latest'
          ? all.slice(-1)
          : all.filter((version) => version === contractVersion)
    return selected.map((version) => versions[version])
  })
}

/** Records `artifact` in `mastercopies.json`, keeping versions sorted. */
export function writeMastercopy(artifact: MastercopyArtifact) {
  const path = mastercopiesFile()
  const mastercopies: Mastercopies = existsSync(path)
    ? JSON.parse(readFileSync(path, 'utf8'))
    : {}
  const { contractName, contractVersion } = artifact
  const versions = { ...mastercopies[contractName] }
  if (versions[contractVersion]) {
    console.warn(`Warning: overriding artifact for ${contractVersion}`)
  }
  versions[contractVersion] = artifact
  mastercopies[contractName] = Object.fromEntries(
    Object.entries(versions).sort(([a], [b]) => compareVersions(a, b))
  )
  writeFileSync(path, JSON.stringify(mastercopies, null, 2), 'utf8')
}

function compareVersions(a: string, b: string) {
  const [x, y] = [a, b].map((version) => version.split('.').map(Number))
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}
