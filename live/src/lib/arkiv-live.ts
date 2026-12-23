/**
 * HAVEN — LIVE ARKIV GATES
 *
 * Lazy-loads the live contracts posting Haven entities on Arkiv directly in the
 * browser over CORS-open JSON-RPC (`arkiv_query`), replacing `arkiv-gates.json`.
 *
 * Two progressive phases:
 *   1. Fast entity query (~350 ms) — groups live `haven.*` entities by
 *      `(gate_token, gate_chain)` and extracts publisher wallet addresses so
 *      planets and Filecoin payer checks can start immediately.
 *   2. Token enrichment — batches `name()`, `symbol()`, and `contractURI()` via
 *      `viem` multicall per gate chain, plus SWR-cached icon and market cap.
 */

import { createPublicClient, http, parseAbi, type Address, type PublicClient } from 'viem'
import type { LiveGate } from './atlas.ts'
import { ARKIV, CHAINS, ERC8004 } from './chains.ts'
import { fetchGateMarketCap } from './market.ts'
import { cacheGet, cacheSet, swrRead } from './runtime-cache.ts'

export interface ArkivLiveSnapshot {
  capturedAt: string
  totalEntities: number
  gates: LiveGate[]
  /** Distinct `0x…` owner/creator addresses posting Haven entities on Arkiv. */
  publishers: string[]
}

interface ArkivRow {
  key?: string
  owner?: string
  creator?: string
  attributes?: Array<{ name: string; value: unknown }>
}

const MULTICALL3: Address = '0xcA11bde05977b3631167028862bE2a173976CA11'

const GATE_CHAIN_RPC: Record<number, { name: string; rpc: string }> = {
  1: { name: CHAINS.ethereum.name, rpc: CHAINS.ethereum.rpc },
  8453: { name: CHAINS.base.name, rpc: CHAINS.base.rpc },
  10: { name: CHAINS.optimism.name, rpc: CHAINS.optimism.rpc },
  11155111: { name: ERC8004.chainName, rpc: ERC8004.rpc },
}

const gateTokenAbi = parseAbi([
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function contractURI() view returns (string)',
  'function decimals() view returns (uint8)',
])

const CACHE_KEY = 'arkiv:gates:v1'
const ICON_TTL_MS = 24 * 60 * 60 * 1000
const MAX_PAGES = 40

const toHttp = (uri: string): string =>
  uri.startsWith('ipfs://') ? `https://ipfs.io/ipfs/${uri.slice(7)}` : uri

async function queryAllHavenEntities(signal?: AbortSignal): Promise<ArkivRow[]> {
  const rows: ArkivRow[] = []
  // ASCII '.' (0x2e) .. '/' (0x2f) bounds the prefix strictly to `haven.*`.
  const query = "grp >= str('haven.') && grp < str('haven/')"

  for (let page = 0; page < MAX_PAGES; page += 1) {
    if (signal?.aborted) throw new Error('aborted')
    const offset = page * 100
    const resp = await fetch(ARKIV.rpc, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: page + 1,
        method: 'arkiv_query',
        params: [
          query,
          {
            select: { key: true, owner: true, creator: true, attributes: true },
            limit: 100,
            offset,
          },
        ],
      }),
      signal: signal ?? AbortSignal.timeout(15_000),
    })
    if (!resp.ok) throw new Error(`arkiv HTTP ${resp.status}`)
    const json = (await resp.json()) as {
      result?: { data?: ArkivRow[] }
      error?: { message?: string }
    }
    if (json.error) throw new Error(json.error.message ?? 'arkiv_query error')
    const data = json.result?.data ?? []
    rows.push(...data)
    if (data.length < 100) break
  }
  return rows
}

async function resolveGateIcon(chain: number, token: string, contractUri: string | null): Promise<string | null> {
  return swrRead<string | null>({
    key: `gate:icon:${chain}:${token.toLowerCase()}`,
    ttlMs: ICON_TTL_MS,
    fetcher: async () => {
      if (contractUri) {
        try {
          const r = await fetch(toHttp(contractUri), { signal: AbortSignal.timeout(7_000) })
          if (r.ok) {
            const meta = (await r.json()) as { image?: unknown; image_url?: unknown }
            if (typeof meta?.image === 'string' && meta.image) return toHttp(meta.image)
            if (typeof meta?.image_url === 'string' && meta.image_url) return toHttp(meta.image_url)
          }
        } catch {
          /* fall through */
        }
      }
      if (chain === 1) {
        try {
          const url = `https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/${token}/logo.png`
          const head = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(6_000) })
          if (head.ok) return url
        } catch {
          /* no TrustWallet logo */
        }
      }
      return ''
    },
  }).then((v) => (v ? v : null))
}

async function enrichGates(gates: LiveGate[], signal?: AbortSignal): Promise<LiveGate[]> {
  const byChain = new Map<number, LiveGate[]>()
  for (const g of gates) {
    const list = byChain.get(g.chain) ?? []
    list.push(g)
    byChain.set(g.chain, list)
  }

  const contractUris = new Map<string, string | null>()

  await Promise.all(
    [...byChain.entries()].map(async ([chainId, list]) => {
      const cfg = GATE_CHAIN_RPC[chainId]
      if (!cfg || signal?.aborted) return
      const client = createPublicClient({
        chain: {
          id: chainId,
          name: cfg.name,
          nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
          rpcUrls: { default: { http: [cfg.rpc] } },
          contracts: { multicall3: { address: MULTICALL3 } },
        },
        transport: http(cfg.rpc, { timeout: 12_000, retryCount: 1 }),
      }) as PublicClient

      try {
        const results = await client.multicall({
          contracts: list.flatMap((g) => [
            { address: g.gate as Address, abi: gateTokenAbi, functionName: 'name' as const },
            { address: g.gate as Address, abi: gateTokenAbi, functionName: 'symbol' as const },
            { address: g.gate as Address, abi: gateTokenAbi, functionName: 'contractURI' as const },
            { address: g.gate as Address, abi: gateTokenAbi, functionName: 'decimals' as const },
          ]),
          allowFailure: true,
        })
        list.forEach((g, idx) => {
          const nameRes = results[idx * 4]
          const symRes = results[idx * 4 + 1]
          const uriRes = results[idx * 4 + 2]
          const decRes = results[idx * 4 + 3]
          g.kind = decRes?.status === 'success' ? 'token' : 'collection'
          if (nameRes?.status === 'success' && typeof nameRes.result === 'string') g.name = nameRes.result
          if (symRes?.status === 'success' && typeof symRes.result === 'string') g.symbol = symRes.result
          contractUris.set(
            `${g.gate}|${g.chain}`,
            uriRes?.status === 'success' && typeof uriRes.result === 'string' ? uriRes.result : null,
          )
        })
      } catch {
        /* chain node unreachable; keep address fallback */
      }
    }),
  )

  await Promise.all(
    gates.map(async (g) => {
      if (signal?.aborted) return
      const uri = contractUris.get(`${g.gate}|${g.chain}`) ?? null
      const [image, marketCapUsd] = await Promise.all([
        resolveGateIcon(g.chain, g.gate, uri),
        fetchGateMarketCap(g.gate, g.chain, g.symbol),
      ])
      g.image = image
      g.marketCapUsd = marketCapUsd
    }),
  )

  return gates
}

export async function loadLiveArkivGates(opts?: {
  signal?: AbortSignal
  onUpdate?: (snapshot: ArkivLiveSnapshot) => void
}): Promise<ArkivLiveSnapshot | null> {
  const cached = await cacheGet<ArkivLiveSnapshot>(CACHE_KEY)
  if (cached?.value && !opts?.signal?.aborted) {
    opts?.onUpdate?.(cached.value)
  }

  const prevByKey = new Map(
    (cached?.value?.gates ?? []).map((g) => [`${g.gate.toLowerCase()}|${g.chain}`, g]),
  )

  try {
    const rows = await queryAllHavenEntities(opts?.signal)
    if (opts?.signal?.aborted) return cached?.value ?? null

    const byGate = new Map<string, LiveGate>()
    const publishers = new Set<string>()
    let havenEntityCount = 0

    for (const row of rows) {
      for (const candidate of [row.owner, row.creator]) {
        if (typeof candidate === 'string' && /^0x[0-9a-fA-F]{40}$/.test(candidate)) {
          publishers.add(candidate.toLowerCase())
        }
      }
      const attrs = Object.fromEntries((row.attributes ?? []).map((x) => [x.name, x.value]))
      const grp = typeof attrs.grp === 'string' ? attrs.grp : ''
      if (!grp.startsWith('haven.')) continue
      havenEntityCount += 1
      if (!attrs.gate_token) continue

      const gate = String(attrs.gate_token).toLowerCase()
      if (!/^0x[0-9a-f]{40}$/.test(gate)) continue
      const chain = Number(attrs.gate_chain ?? 0)
      const key = `${gate}|${chain}`
      const prior = prevByKey.get(key)
      const entry: LiveGate = byGate.get(key) ?? {
        gate,
        chain,
        entities: 0,
        groups: {},
        threshold: (attrs.gate_threshold as number | string | null) ?? null,
        name: prior?.name ?? null,
        symbol: prior?.symbol ?? null,
        image: prior?.image ?? null,
        marketCapUsd: prior?.marketCapUsd ?? null,
      }
      entry.entities += 1
      entry.groups[grp] = (entry.groups[grp] ?? 0) + 1
      byGate.set(key, entry)
    }

    const initialGates = [...byGate.values()].sort((a, b) => b.entities - a.entities)
    const phase1: ArkivLiveSnapshot = {
      capturedAt: new Date().toISOString(),
      totalEntities: havenEntityCount,
      gates: initialGates.map((g) => ({ ...g })),
      publishers: [...publishers],
    }
    if (!opts?.signal?.aborted) {
      opts?.onUpdate?.(phase1)
    }

    const enriched = await enrichGates(initialGates, opts?.signal)
    if (opts?.signal?.aborted) return phase1

    const finalSnap: ArkivLiveSnapshot = {
      capturedAt: new Date().toISOString(),
      totalEntities: havenEntityCount,
      gates: enriched,
      publishers: [...publishers],
    }
    await cacheSet(CACHE_KEY, finalSnap)
    opts?.onUpdate?.(finalSnap)
    return finalSnap
  } catch {
    return cached?.value ?? null
  }
}

/**
 * Filecoin data-set tags carry the gate address but no chain. Probe each known
 * gate chain's contract for `name()`/`symbol()`; the chain that answers owns
 * the gate. Returns enriched copies (chain, kind, name, symbol, icon, cap).
 */
export async function resolveUnknownChainGates(gates: LiveGate[], signal?: AbortSignal): Promise<LiveGate[]> {
  const out: LiveGate[] = []
  for (const g of gates) {
    if (g.chain !== 0) { out.push(g); continue }
    let resolved: LiveGate | null = null
    for (const chainId of Object.keys(GATE_CHAIN_RPC).map(Number)) {
      if (signal?.aborted) break
      const candidate: LiveGate = { ...g, chain: chainId }
      const [enriched] = await enrichGates([candidate], signal)
      if (enriched && (enriched.name || enriched.symbol)) { resolved = enriched; break }
    }
    out.push(resolved ?? g)
  }
  return out
}
