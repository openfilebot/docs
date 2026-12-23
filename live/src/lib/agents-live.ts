/**
 * HAVEN — LIVE ERC-8004 AGENT CROSS-REFERENCE
 *
 * Lazy browser-side replacement for `agents.json`.
 *
 * Three steps, all CORS-open and read-only (zero `agent=` tags on Filecoin):
 *   1. Prefilter: one `balanceOf(payer)` multicall on the Ethereum Sepolia
 *      ERC-8004 Identity Registry (`0x8004…BD9e`) across the distinct wallets
 *      that paid for Haven-tagged Filecoin sets. Wallets with balance 0 stop
 *      immediately with zero further calls.
 *   2. Token lookup: for wallets with `balanceOf > 0`, scan `ownerOf`
 *      newest-first from the registry's highest `tokenId` and stop early as
 *      soon as every matched payer's highest (latest) `tokenId` is found —
 *      catching both re-registrations and NFT transfers live.
 *   3. Card resolution: read `tokenURI(tokenId)` and resolve the EIP-8004
 *      agent card JSON from approved Filecoin Curio PDP providers
 *      (`/public/<cid>/<file>` or `/ipfs/<cid>?format=raw`), IPFS gateways,
 *      `https://`, or inline `data:application/json`, cached in IndexedDB.
 */

import {
  createPublicClient,
  hexToBytes,
  http,
  parseAbi,
  toFunctionSelector,
  type Address,
  type PublicClient,
} from 'viem'
import {
  crossReferenceAgents,
  type AgentEndpointSummary,
  type AgentRecord,
  type DaoStorageRecord,
  type RegisteredAgentIdentity,
} from './attribution.ts'
import { CHAINS, ERC8004, STORAGE } from './chains.ts'
import { cacheGet, cacheSet, swrRead } from './runtime-cache.ts'

const MULTICALL3: Address = '0xcA11bde05977b3631167028862bE2a173976CA11'
const OWNER_CHUNK = 2_000
const WALLET_CACHE_KEY = 'erc8004:wallet-tokens:v1'
const PDP_URLS_TTL_MS = 60 * 60 * 1000
const HTTPS_CARD_TTL_MS = 15 * 60 * 1000
const IMMUTABLE_CARD_TTL_MS = 7 * 24 * 60 * 60 * 1000

const erc8004Abi = parseAbi([
  'function balanceOf(address owner) view returns (uint256)',
  'function ownerOf(uint256 tokenId) view returns (address)',
  'function tokenURI(uint256 tokenId) view returns (string)',
])

const approvedProvidersAbi = parseAbi([
  'function getApprovedProviders(uint256 offset, uint256 limit) view returns (uint256[])',
])

interface CachedWalletTable {
  /** Highest tokenId existing on the registry when last verified. */
  maxTokenId: number
  /** Lowercase wallet -> latest known tokenId decimal string. */
  latestByWallet: Record<string, string>
}

interface ParsedCard {
  name: string | null
  description: string | null
  image: string | null
  endpoints: AgentEndpointSummary[]
  capabilities: string[]
  supportedTrust: string[]
  cardUrl: string | null
}

function sepoliaClient(): PublicClient {
  return createPublicClient({
    chain: {
      id: ERC8004.chainId,
      name: ERC8004.chainName,
      nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
      rpcUrls: { default: { http: [ERC8004.rpc] } },
      contracts: { multicall3: { address: MULTICALL3, blockCreated: 751_532 } },
    },
    transport: http(ERC8004.rpc, { timeout: 25_000, retryCount: 1 }),
    batch: { multicall: { batchSize: 2_048, wait: 12 } },
  }) as PublicClient
}

async function tokenWindowHasOwner(c: PublicClient, baseId: number): Promise<boolean> {
  const results = await c.multicall({
    contracts: [0n, 1n, 2n].map((delta) => ({
      address: ERC8004.identityRegistry,
      abi: erc8004Abi,
      functionName: 'ownerOf' as const,
      args: [BigInt(baseId) + delta],
    })),
    allowFailure: true,
  })
  return results.some((r) => r.status === 'success' && Boolean(r.result))
}

async function findMaxTokenId(c: PublicClient, hint = 8_192): Promise<number> {
  if (!(await tokenWindowHasOwner(c, 0))) return -1
  let lo = 0
  let hi = Math.max(64, hint)
  while (await tokenWindowHasOwner(c, hi)) {
    lo = hi
    hi *= 2
  }
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (await tokenWindowHasOwner(c, mid)) lo = mid
    else hi = mid
  }
  let exact = lo
  for (const candidate of [lo + 1, lo + 2]) {
    if (await tokenWindowHasOwner(c, candidate)) exact = candidate
  }
  return exact
}

async function approvedPdpServiceUrls(): Promise<string[]> {
  const cached = await swrRead<string[]>({
    key: 'filecoin:approved-pdp-urls:v1',
    ttlMs: PDP_URLS_TTL_MS,
    fetcher: async () => {
      const selector = toFunctionSelector('getProviderWithProduct(uint256,uint8)')
      const urls = new Set<string>()
      const decoder = new TextDecoder()

      await Promise.all(
        (['calibration', 'mainnet'] as const).map(async (net) => {
          try {
            const d = STORAGE[net]
            const spec = CHAINS[d.chain]
            const fc = createPublicClient({
              transport: http(spec.rpc, { timeout: 12_000, retryCount: 1 }),
            })
            const ids = await fc.readContract({
              address: d.warmStorageView as Address,
              abi: approvedProvidersAbi,
              functionName: 'getApprovedProviders',
              args: [0n, 100n],
            })
            await Promise.all(
              ids.map(async (id) => {
                const data = `${selector}${id.toString(16).padStart(64, '0')}${'0'.padStart(64, '0')}` as `0x${string}`
                const hex = await fc.request({
                  method: 'eth_call',
                  params: [{ to: d.providerRegistry as Address, data }, 'latest'],
                })
                if (!hex || hex === '0x') return
                const ascii = decoder.decode(hexToBytes(hex))
                const matches = ascii.match(/https?:\/\/[a-zA-Z0-9._:/-]+/g)
                for (const u of matches ?? []) {
                  const clean = u.replace(/\/+$/, '')
                  if (!clean.includes('localhost') && !clean.includes('127.0.0.1')) {
                    urls.add(clean)
                  }
                }
              }),
            )
          } catch {
            /* best-effort; IPFS gateways remain as fallback */
          }
        }),
      )
      return [...urls]
    },
  })
  return cached ?? []
}

const toHttp = (uri: string): string =>
  uri.startsWith('ipfs://') ? `https://ipfs.io/ipfs/${uri.slice(7)}` : uri

function decodeDataJson(uri: string): unknown | null {
  const comma = uri.indexOf(',')
  if (comma === -1) return null
  const meta = uri.slice(0, comma)
  const payload = uri.slice(comma + 1)
  try {
    if (meta.includes(';base64')) {
      const bin = atob(payload)
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
      return JSON.parse(new TextDecoder().decode(bytes))
    }
    return JSON.parse(decodeURIComponent(payload))
  } catch {
    return null
  }
}

function summariseCard(raw: unknown, cardUrl: string | null): ParsedCard {
  if (!raw || typeof raw !== 'object') {
    return {
      name: null,
      description: null,
      image: null,
      endpoints: [],
      capabilities: [],
      supportedTrust: [],
      cardUrl,
    }
  }
  const obj = raw as Record<string, unknown>
  const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : null
  const description =
    typeof obj.description === 'string' && obj.description.trim() ? obj.description.trim() : null
  const image = typeof obj.image === 'string' && obj.image.trim() ? toHttp(obj.image.trim()) : null
  const capabilitySet = new Set<string>()

  const endpoints: AgentEndpointSummary[] = Array.isArray(obj.endpoints)
    ? obj.endpoints
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
        .map((e) => {
          const capObj = e.capabilities as { tools?: unknown[] } | unknown[] | undefined
          const rawTools =
            capObj && !Array.isArray(capObj) && Array.isArray(capObj.tools) ? capObj.tools : []
          const tools = rawTools
            .map((t) => {
              if (typeof t === 'string') return t
              if (t && typeof t === 'object' && typeof (t as { name?: unknown }).name === 'string') {
                return (t as { name: string }).name
              }
              return null
            })
            .filter((t): t is string => Boolean(t))
          for (const tool of tools) capabilitySet.add(tool)
          if (Array.isArray(capObj)) {
            for (const c of capObj) if (typeof c === 'string') capabilitySet.add(c)
          }
          return {
            name: typeof e.name === 'string' ? e.name : 'endpoint',
            endpoint: typeof e.endpoint === 'string' ? e.endpoint : '',
            ...(typeof e.version === 'string' ? { version: e.version } : {}),
            ...(tools.length > 0 ? { tools } : {}),
          }
        })
    : []

  const supportedTrust = Array.isArray(obj.supportedTrust)
    ? obj.supportedTrust.filter((x): x is string => typeof x === 'string')
    : []

  return {
    name,
    description,
    image,
    endpoints,
    capabilities: [...capabilitySet],
    supportedTrust,
    cardUrl,
  }
}

async function resolveAgentCard(tokenURI: string, pdpUrls: string[]): Promise<ParsedCard> {
  const trimmed = tokenURI.trim()
  if (!trimmed) return summariseCard(null, null)

  if (trimmed.startsWith('data:application/json')) {
    return summariseCard(decodeDataJson(trimmed), null)
  }

  const isImmutable = trimmed.startsWith('ipfs://')
  const cached = await swrRead<ParsedCard>({
    key: `erc8004:card:v1:${trimmed}`,
    ttlMs: isImmutable ? IMMUTABLE_CARD_TTL_MS : HTTPS_CARD_TTL_MS,
    fetcher: async () => {
      const candidates: string[] = []
      if (trimmed.startsWith('ipfs://')) {
        const rest = trimmed.slice('ipfs://'.length).replace(/^ipfs\//, '')
        const rootCid = rest.split('/')[0] ?? ''
        for (const base of pdpUrls) {
          // Curio serves UnixFS directory pins at /public/<cid>/<file>, and
          // single-block raw CARs (dsh-storage-synapse) at /ipfs/<cid>?format=raw.
          if (rest) candidates.push(`${base}/public/${rest}`)
          if (rootCid && rootCid !== rest) candidates.push(`${base}/public/${rootCid}`)
          if (rootCid) candidates.push(`${base}/ipfs/${rootCid}?format=raw`)
          if (rest && rest !== rootCid) candidates.push(`${base}/ipfs/${rest}`)
        }
        if (rest) {
          candidates.push(`https://ipfs.io/ipfs/${rest}`)
          candidates.push(`https://dweb.link/ipfs/${rest}`)
        }
        if (rootCid && rootCid !== rest) {
          candidates.push(`https://ipfs.io/ipfs/${rootCid}`)
          candidates.push(`https://dweb.link/ipfs/${rootCid}`)
        }
      } else if (/^https?:\/\//i.test(trimmed)) {
        candidates.push(trimmed)
      }

      for (const url of candidates) {
        try {
          const resp = await fetch(url, {
            headers: { accept: 'application/json, application/vnd.ipld.raw;q=0.9, */*;q=0.5' },
            signal: AbortSignal.timeout(7_000),
          })
          if (!resp.ok) continue
          const text = await resp.text()
          const start = text.indexOf('{')
          const end = text.lastIndexOf('}')
          if (start === -1 || end <= start) continue
          const parsed = JSON.parse(text.slice(start, end + 1)) as unknown
          if (parsed && typeof parsed === 'object') {
            return summariseCard(parsed, url)
          }
        } catch {
          /* try next gateway */
        }
      }
      return null
    },
  })

  if (cached) return cached
  const fallbackUrl = trimmed.startsWith('ipfs://')
    ? `https://ipfs.io/ipfs/${trimmed.slice('ipfs://'.length)}`
    : /^https?:\/\//i.test(trimmed)
      ? trimmed
      : null
  return summariseCard(null, fallbackUrl)
}

export async function loadLiveAgentsForDaos(
  daos: DaoStorageRecord[],
  opts?: {
    signal?: AbortSignal
    onUpdate?: (agents: AgentRecord[]) => void
  },
): Promise<AgentRecord[]> {
  const payerOriginals = new Map<string, string>()
  for (const dao of daos ?? []) {
    for (const p of dao.payers ?? []) {
      if (p.payer && /^0x[0-9a-fA-F]{40}$/.test(p.payer) && BigInt(p.bytes ?? '0') > 0n) {
        const lower = p.payer.toLowerCase()
        if (!payerOriginals.has(lower)) payerOriginals.set(lower, p.payer)
      }
    }
  }

  if (payerOriginals.size === 0) {
    opts?.onUpdate?.([])
    return []
  }

  const c = sepoliaClient()
  const wallets = [...payerOriginals.keys()]

  try {
    // Step 1: One multicall checks which Haven payers hold any ERC-8004 NFT at all.
    const balances = await c.multicall({
      contracts: wallets.map((w) => ({
        address: ERC8004.identityRegistry,
        abi: erc8004Abi,
        functionName: 'balanceOf' as const,
        args: [w as Address],
      })),
      allowFailure: true,
    })

    if (opts?.signal?.aborted) return []

    const registeredWallets = wallets.filter((_, idx) => {
      const res = balances[idx]
      return res?.status === 'success' && (res.result as bigint) > 0n
    })

    if (registeredWallets.length === 0) {
      opts?.onUpdate?.([])
      return []
    }

    // Step 2: Resolve each registered payer's highest currently-owned tokenId.
    const cachedTable = (await cacheGet<CachedWalletTable>(WALLET_CACHE_KEY))?.value ?? {
      maxTokenId: 0,
      latestByWallet: {},
    }
    const maxTokenId = await findMaxTokenId(c, Math.max(8_192, cachedTable.maxTokenId))
    if (opts?.signal?.aborted || maxTokenId < 0) return []

    const resolvedTokenByWallet = new Map<string, { tokenId: string; owner: string }>()
    const unresolved = new Set<string>(registeredWallets)

    // Verify any cached tokenId live via ownerOf first (handles transfers),
    // and only trust it as latest once any newly minted range (cachedMax+1..maxTokenId) is checked.
    if (cachedTable.maxTokenId > 0) {
      const cachedChecks = registeredWallets
        .map((w) => ({ wallet: w, tokenId: cachedTable.latestByWallet[w] }))
        .filter((x): x is { wallet: string; tokenId: string } => Boolean(x.tokenId))

      if (cachedChecks.length > 0) {
        const owners = await c.multicall({
          contracts: cachedChecks.map((x) => ({
            address: ERC8004.identityRegistry,
            abi: erc8004Abi,
            functionName: 'ownerOf' as const,
            args: [BigInt(x.tokenId)],
          })),
          allowFailure: true,
        })
        cachedChecks.forEach((x, idx) => {
          const r = owners[idx]
          if (r?.status === 'success' && String(r.result).toLowerCase() === x.wallet) {
            resolvedTokenByWallet.set(x.wallet, { tokenId: x.tokenId, owner: String(r.result) })
            if (maxTokenId <= cachedTable.maxTokenId) {
              unresolved.delete(x.wallet)
            }
          }
        })
      }
    }

    // Scan newest-first: the first tokenId matching a wallet from maxTokenId
    // downward is guaranteed to be that wallet's highest (latest) registration.
    const scanFloor =
      unresolved.size > 0 &&
      registeredWallets.every((w) => resolvedTokenByWallet.has(w)) &&
      maxTokenId > cachedTable.maxTokenId
        ? cachedTable.maxTokenId + 1
        : 0

    for (let hi = maxTokenId; hi >= scanFloor && unresolved.size > 0; hi -= OWNER_CHUNK) {
      if (opts?.signal?.aborted) return []
      const lo = Math.max(scanFloor, hi - OWNER_CHUNK + 1)
      const ids: bigint[] = []
      for (let id = hi; id >= lo; id -= 1) ids.push(BigInt(id))

      const results = await c.multicall({
        contracts: ids.map((id) => ({
          address: ERC8004.identityRegistry,
          abi: erc8004Abi,
          functionName: 'ownerOf' as const,
          args: [id],
        })),
        allowFailure: true,
        batchSize: 3_072,
      })

      results.forEach((res, idx) => {
        if (res.status !== 'success' || !res.result) return
        const owner = String(res.result)
        const lower = owner.toLowerCase()
        if (!unresolved.has(lower)) return
        const tokenId = ids[idx]!.toString()
        const prior = resolvedTokenByWallet.get(lower)
        if (!prior || BigInt(tokenId) >= BigInt(prior.tokenId)) {
          resolvedTokenByWallet.set(lower, { tokenId, owner })
        }
        unresolved.delete(lower)
      })
    }

    // Any wallet whose cached tokenId wasn't superseded in (cachedMax+1..maxTokenId) is now confirmed latest.
    const nextCache: CachedWalletTable = {
      maxTokenId,
      latestByWallet: { ...cachedTable.latestByWallet },
    }
    for (const [wallet, entry] of resolvedTokenByWallet.entries()) {
      nextCache.latestByWallet[wallet] = entry.tokenId
    }
    await cacheSet(WALLET_CACHE_KEY, nextCache)

    const matched = [...resolvedTokenByWallet.values()]
    if (matched.length === 0 || opts?.signal?.aborted) {
      opts?.onUpdate?.([])
      return []
    }

    // Step 3: Read tokenURI and resolve cards in parallel with PDP URL discovery.
    const [uriResults, pdpUrls] = await Promise.all([
      c.multicall({
        contracts: matched.map((m) => ({
          address: ERC8004.identityRegistry,
          abi: erc8004Abi,
          functionName: 'tokenURI' as const,
          args: [BigInt(m.tokenId)],
        })),
        allowFailure: true,
      }),
      approvedPdpServiceUrls(),
    ])

    if (opts?.signal?.aborted) return []

    const identities: RegisteredAgentIdentity[] = await Promise.all(
      matched.map(async (m, idx) => {
        const uriRes = uriResults[idx]
        const tokenURI = uriRes?.status === 'success' ? String(uriRes.result ?? '') : ''
        const card = await resolveAgentCard(tokenURI, pdpUrls)
        return {
          tokenId: m.tokenId,
          owner: m.owner,
          tokenURI,
          cardUrl: card.cardUrl,
          name: card.name,
          description: card.description,
          image: card.image,
          endpoints: card.endpoints,
          capabilities: card.capabilities,
          supportedTrust: card.supportedTrust,
        }
      }),
    )

    if (opts?.signal?.aborted) return []
    const agents = crossReferenceAgents(daos, identities)
    opts?.onUpdate?.(agents)
    return agents
  } catch {
    return []
  }
}
