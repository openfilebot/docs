/**
 * HAVEN — LIVE FILECOIN STORAGE
 *
 * Progressive browser-side replacement for `storage-ledger.json`.
 *
 * Why this runs in ~300–500 ms instead of 90 seconds:
 *   1. Data-set metadata tags (`source=haven` and `gate=<token contract>`) are
 *      immutable at creation on Filecoin Warm Storage. Every set ID below
 *      `HAVEN_TAG_GENESIS_SET_ID` predates the `gate=` tag, so re-scanning
 *      64,500 historical non-Haven sets on every browser load is pure waste.
 *   2. For any publisher wallets discovered on Arkiv, `clientDataSets(payer)`
 *      also queries their owned set IDs directly in one multicall.
 *   3. New set IDs above the cached high-water mark are scanned newest-first in
 *      non-blocking chunks and persisted to IndexedDB, while `dataSetLive` and
 *      `getDataSetLeafCount` are ALWAYS read live on every matched Haven set so
 *      added pieces update byte totals immediately.
 */

import { parseAbi, type Address } from 'viem'
import type { DaoStorageRecord } from './attribution.ts'
import { CHAINS, STORAGE } from './chains.ts'
import { BYTES_PER_LEAF, client, pdpAbi, type StorageNetwork } from './fevm.ts'
import { cacheGet, cacheSet } from './runtime-cache.ts'

export interface LiveHavenStorageSnapshot {
  network: StorageNetwork
  chainId: number
  blockNumber: string
  capturedAt: string
  dataSetsCreated: number
  daos: DaoStorageRecord[]
  scanning: boolean
}

interface HavenSetMeta {
  gate: string
  payer: string
  provider: string
}

interface StoredHavenIndex {
  /** Highest sequential dataSetId already classified for `source=haven`. */
  scannedThroughId: number
  /** Matched Haven sets keyed by decimal setId (tags & payer are immutable). */
  havenSets: Record<string, HavenSetMeta>
  lastSnapshot?: LiveHavenStorageSnapshot
}

/**
 * Verified pre-tag set floors: no data set below these IDs carries
 * `source=haven` + `gate=<0x…>`, and WarmStorage metadata is immutable after
 * set creation. Publisher wallets discovered on Arkiv are additionally queried
 * via `clientDataSets(wallet)` regardless of set ID.
 */
export const HAVEN_TAG_GENESIS_SET_ID: Record<StorageNetwork, number> = {
  mainnet: 2_197,
  calibration: 64_500,
}

const ZERO = '0x0000000000000000000000000000000000000000'
const SCAN_CHUNK = 500

const warmLiveAbi = parseAbi([
  'function clientDataSets(address payer) view returns (uint256[])',
  'function getDataSet(uint256 id) view returns (uint256 pdpRailId, uint256 cacheMissRailId, uint256 cdnRailId, address payer, address serviceProvider, address payee, uint256 w6, uint256 clientDataSetId, uint256 w8, address w9, uint256 w10, uint256 w11, uint256 w12)',
  'function getAllDataSetMetadata(uint256 dataSetId) view returns (string[] keys, string[] values)',
])

function extractHavenGate(keys: readonly string[] | undefined, values: readonly string[] | undefined): string | null {
  if (!keys || !values) return null
  const meta: Record<string, string> = {}
  keys.forEach((k, i) => {
    meta[String(k).toLowerCase()] = String(values[i] ?? '')
  })
  if (meta.source !== 'haven') return null
  const gate = String(meta.gate ?? '').toLowerCase()
  return /^0x[0-9a-f]{40}$/.test(gate) ? gate : null
}

function aggregateDaos(
  havenSets: Record<string, HavenSetMeta>,
  liveLeavesById: Map<string, bigint>,
): DaoStorageRecord[] {
  const byGate = new Map<
    string,
    {
      leaves: bigint
      dataSets: number
      uploaders: Set<string>
      providers: Set<string>
      byPayer: Map<string, { payer: string; leaves: bigint; dataSets: number }>
    }
  >()

  for (const [id, meta] of Object.entries(havenSets)) {
    const leaves = liveLeavesById.get(id)
    if (leaves === undefined) continue
    const dao = byGate.get(meta.gate) ?? {
      leaves: 0n,
      dataSets: 0,
      uploaders: new Set<string>(),
      providers: new Set<string>(),
      byPayer: new Map(),
    }
    dao.leaves += leaves
    dao.dataSets += 1
    const payerKey = meta.payer.toLowerCase()
    dao.uploaders.add(payerKey)
    if (meta.provider && meta.provider !== 'unknown') {
      dao.providers.add(meta.provider.toLowerCase())
    }
    const payerAgg = dao.byPayer.get(payerKey) ?? { payer: meta.payer, leaves: 0n, dataSets: 0 }
    payerAgg.leaves += leaves
    payerAgg.dataSets += 1
    dao.byPayer.set(payerKey, payerAgg)
    byGate.set(meta.gate, dao)
  }

  return [...byGate.entries()]
    .map(([gate, entry]) => ({
      gate,
      bytes: (entry.leaves * BYTES_PER_LEAF).toString(),
      dataSets: entry.dataSets,
      uploaders: entry.uploaders.size,
      providers: entry.providers.size,
      payers: [...entry.byPayer.values()]
        .map((p) => ({
          payer: p.payer,
          bytes: (p.leaves * BYTES_PER_LEAF).toString(),
          dataSets: p.dataSets,
        }))
        .filter((p) => BigInt(p.bytes) > 0n)
        .sort((a, b) => (BigInt(b.bytes) > BigInt(a.bytes) ? 1 : -1)),
    }))
    .sort((a, b) => (BigInt(b.bytes) > BigInt(a.bytes) ? 1 : -1))
}

export async function loadLiveHavenStorage(
  network: StorageNetwork,
  opts?: {
    publishers?: string[]
    signal?: AbortSignal
    onUpdate?: (snapshot: LiveHavenStorageSnapshot) => void
  },
): Promise<LiveHavenStorageSnapshot | null> {
  const cacheKey = `storage:haven:v1:${network}`
  const cached = await cacheGet<StoredHavenIndex>(cacheKey)
  const index: StoredHavenIndex = cached?.value
    ? {
        scannedThroughId: cached.value.scannedThroughId,
        havenSets: { ...cached.value.havenSets },
        lastSnapshot: cached.value.lastSnapshot,
      }
    : {
        scannedThroughId: HAVEN_TAG_GENESIS_SET_ID[network] - 1,
        havenSets: {},
      }

  if (index.lastSnapshot && !opts?.signal?.aborted) {
    opts?.onUpdate?.({ ...index.lastSnapshot, scanning: true })
  }

  const d = network === 'mainnet' ? STORAGE.mainnet : STORAGE.calibration
  const chainId = CHAINS[d.chain].id
  const c = client(d.chain, 30_000)

  try {
    const publishers = [
      ...new Set(
        (opts?.publishers ?? []).filter((a) => /^0x[0-9a-fA-F]{40}$/.test(a)),
      ),
    ]

    const [nextIdRaw, blockNumber, publisherSetResults] = await Promise.all([
      c.readContract({
        address: d.pdpVerifier as Address,
        abi: pdpAbi,
        functionName: 'getNextDataSetId',
      }),
      c.getBlockNumber(),
      publishers.length > 0
        ? c.multicall({
            contracts: publishers.map((addr) => ({
              address: d.warmStorageView as Address,
              abi: warmLiveAbi,
              functionName: 'clientDataSets' as const,
              args: [addr as Address],
            })),
            allowFailure: true,
          })
        : Promise.resolve([]),
    ])

    if (opts?.signal?.aborted) return index.lastSnapshot ?? null

    const dataSetsCreated = Number(nextIdRaw)
    const maxId = Math.max(0, dataSetsCreated - 1)
    const startFloor = Math.max(
      HAVEN_TAG_GENESIS_SET_ID[network],
      index.scannedThroughId + 1,
    )

    // Candidate set IDs to classify, newest-first so recent uploads appear first.
    const toClassify: bigint[] = []
    const seen = new Set<string>(Object.keys(index.havenSets))

    for (const res of publisherSetResults) {
      if (res?.status !== 'success' || !Array.isArray(res.result)) continue
      for (const rawId of res.result as readonly bigint[]) {
        const key = rawId.toString()
        const num = Number(rawId)
        if (!seen.has(key) && (num > index.scannedThroughId || num >= HAVEN_TAG_GENESIS_SET_ID[network])) {
          seen.add(key)
          toClassify.push(rawId)
        }
      }
    }

    for (let id = maxId; id >= startFloor; id -= 1) {
      const key = String(id)
      if (!seen.has(key)) {
        seen.add(key)
        toClassify.push(BigInt(id))
      }
    }

    const liveLeavesById = new Map<string, bigint>()

    const refreshKnownSets = async () => {
      const knownIds = Object.keys(index.havenSets)
      if (knownIds.length === 0) return
      const res = await c.multicall({
        contracts: knownIds.flatMap((id) => [
          {
            address: d.pdpVerifier as Address,
            abi: pdpAbi,
            functionName: 'dataSetLive' as const,
            args: [BigInt(id)],
          },
          {
            address: d.pdpVerifier as Address,
            abi: pdpAbi,
            functionName: 'getDataSetLeafCount' as const,
            args: [BigInt(id)],
          },
        ]),
        allowFailure: true,
      })
      knownIds.forEach((id, idx) => {
        const live = res[idx * 2]
        const leaf = res[idx * 2 + 1]
        if (live?.status === 'success' && live.result === true && leaf?.status === 'success') {
          liveLeavesById.set(id, leaf.result as bigint)
        } else {
          liveLeavesById.delete(id)
        }
      })
    }

    // Refresh any already-cached Haven sets right away before scanning new chunks.
    if (Object.keys(index.havenSets).length > 0) {
      await refreshKnownSets()
      if (!opts?.signal?.aborted) {
        opts?.onUpdate?.({
          network,
          chainId,
          blockNumber: blockNumber.toString(),
          capturedAt: new Date().toISOString(),
          dataSetsCreated,
          daos: aggregateDaos(index.havenSets, liveLeavesById),
          scanning: toClassify.length > 0,
        })
      }
    }

    // Classify any newly created set IDs in bounded newest-first chunks.
    for (let off = 0; off < toClassify.length; off += SCAN_CHUNK) {
      if (opts?.signal?.aborted) return index.lastSnapshot ?? null
      const chunk = toClassify.slice(off, off + SCAN_CHUNK)
      const metaCalls = await c.multicall({
        contracts: chunk.map((id) => ({
          address: d.warmStorageView as Address,
          abi: warmLiveAbi,
          functionName: 'getAllDataSetMetadata' as const,
          args: [id],
        })),
        allowFailure: true,
      })

      const matchedIds: Array<{ id: bigint; gate: string }> = []
      chunk.forEach((id, idx) => {
        const m = metaCalls[idx]
        if (m?.status !== 'success') return
        const [keys, values] = m.result as readonly [readonly string[], readonly string[]]
        const gate = extractHavenGate(keys, values)
        if (gate) matchedIds.push({ id, gate })
      })

      if (matchedIds.length > 0) {
        const details = await c.multicall({
          contracts: matchedIds.flatMap(({ id }) => [
            { address: d.pdpVerifier as Address, abi: pdpAbi, functionName: 'dataSetLive' as const, args: [id] },
            { address: d.pdpVerifier as Address, abi: pdpAbi, functionName: 'getDataSetLeafCount' as const, args: [id] },
            { address: d.warmStorageView as Address, abi: warmLiveAbi, functionName: 'getDataSet' as const, args: [id] },
          ]),
          allowFailure: true,
        })

        matchedIds.forEach(({ id, gate }, idx) => {
          const live = details[idx * 3]
          const leaf = details[idx * 3 + 1]
          const rec = details[idx * 3 + 2]
          if (rec?.status !== 'success') return
          const tuple = rec.result as readonly unknown[]
          const payer = String(tuple[3] ?? ZERO)
          const provider = String(tuple[4] ?? 'unknown')
          if (!payer || payer === ZERO) return
          const key = id.toString()
          index.havenSets[key] = { gate, payer, provider }
          if (live?.status === 'success' && live.result === true && leaf?.status === 'success') {
            liveLeavesById.set(key, leaf.result as bigint)
          }
        })

        if (!opts?.signal?.aborted) {
          opts?.onUpdate?.({
            network,
            chainId,
            blockNumber: blockNumber.toString(),
            capturedAt: new Date().toISOString(),
            dataSetsCreated,
            daos: aggregateDaos(index.havenSets, liveLeavesById),
            scanning: off + SCAN_CHUNK < toClassify.length,
          })
        }
      }
    }

    if (opts?.signal?.aborted) return index.lastSnapshot ?? null

    // Only advance the high-water mark when the full sweep completed cleanly.
    index.scannedThroughId = Math.max(index.scannedThroughId, maxId)
    const finalSnapshot: LiveHavenStorageSnapshot = {
      network,
      chainId,
      blockNumber: blockNumber.toString(),
      capturedAt: new Date().toISOString(),
      dataSetsCreated,
      daos: aggregateDaos(index.havenSets, liveLeavesById),
      scanning: false,
    }
    index.lastSnapshot = finalSnapshot
    await cacheSet(cacheKey, index)
    opts?.onUpdate?.(finalSnapshot)
    return finalSnapshot
  } catch {
    return index.lastSnapshot ? { ...index.lastSnapshot, scanning: false } : null
  }
}
