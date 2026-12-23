/**
 * OPENFILEBOT — CHAINS
 *
 * Verified live constants. Every address in this file was read back from a
 * public node before being committed: each ERC-20 or ERC-721 below answered
 * name(), symbol() and totalSupply(), and every RPC below answered a
 * cross-origin POST with `access-control-allow-origin: *` so the browser can
 * read it directly with no proxy and no API key.
 *
 * ── Operational status ──────────────────────────────────────────────────────
 * Arkiv Network runs on the Rabdi DB-Chain public testnet
 * (`rpc.rabdi.db-chain.testnet.arkiv.network`, chain ID 7794095) and answers
 * live JSON-RPC calls (`arkiv_getEntityCount`, `arkiv_query`). Every network
 * is read live, at runtime, in the browser.
 */

/**
 * Read configuration from the environment, in either runtime.
 *
 * This module is imported by Astro (where Vite injects `import.meta.env`) and by
 * the build-time capture script running under plain Node (where it does not
 * exist, and reading it throws). Supporting both is what lets the capture script
 * share this file instead of keeping a second copy of every contract address —
 * which is how the two drift apart.
 */
declare const process: { env?: Record<string, string | undefined> } | undefined

function env(key: string): string | undefined {
  const viteEnv = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env
  const fromVite = viteEnv?.[key]
  if (fromVite) return fromVite
  // `@types/node` is not a dependency of this project, so `process` is declared
  // locally rather than pulled in wholesale for one lookup.
  if (typeof process !== 'undefined') return process?.env?.[key]
  return undefined
}

export type ChainKey = 'ethereum' | 'base' | 'optimism' | 'filecoin' | 'filecoinCalibration'

export interface ChainSpec {
  key: ChainKey
  id: number
  name: string
  short: string
  /** CORS-open public RPC, verified. */
  rpc: string
  /** Secondary, used only if the first fails. Also CORS-verified. */
  rpcFallback?: string
  explorer: string
  explorerAddress: (address: string) => string
  nativeSymbol: string
  /** Which of Haven's four roles this chain plays. */
  role: 'gate' | 'vault'
}

export const CHAINS: Record<ChainKey, ChainSpec> = {
  ethereum: {
    key: 'ethereum',
    id: 1,
    name: 'Ethereum',
    short: 'ETH',
    rpc: env('PUBLIC_RPC_ETHEREUM') ?? 'https://ethereum-rpc.publicnode.com',
    rpcFallback: 'https://cloudflare-eth.com',
    explorer: 'https://etherscan.io',
    explorerAddress: (a) => `https://etherscan.io/address/${a}`,
    nativeSymbol: 'ETH',
    role: 'gate',
  },
  base: {
    key: 'base',
    id: 8453,
    name: 'Base',
    short: 'BASE',
    rpc: env('PUBLIC_RPC_BASE') ?? 'https://mainnet.base.org',
    explorer: 'https://basescan.org',
    explorerAddress: (a) => `https://basescan.org/address/${a}`,
    nativeSymbol: 'ETH',
    role: 'gate',
  },
  optimism: {
    key: 'optimism',
    id: 10,
    name: 'OP Mainnet',
    short: 'OP',
    rpc: env('PUBLIC_RPC_OPTIMISM') ?? 'https://optimism.publicnode.com',
    explorer: 'https://optimistic.etherscan.io',
    explorerAddress: (a) => `https://optimistic.etherscan.io/address/${a}`,
    nativeSymbol: 'ETH',
    role: 'gate',
  },
  filecoin: {
    key: 'filecoin',
    id: 314,
    name: 'Filecoin',
    short: 'FIL',
    rpc: env('PUBLIC_RPC_FILECOIN') ?? 'https://api.node.glif.io/rpc/v1',
    explorer: 'https://filfox.info',
    explorerAddress: (a) => `https://filfox.info/en/address/${a}`,
    nativeSymbol: 'FIL',
    role: 'vault',
  },
  filecoinCalibration: {
    key: 'filecoinCalibration',
    id: 314159,
    name: 'Filecoin Calibration',
    short: 'tFIL',
    rpc: env('PUBLIC_RPC_FILECOIN_CALIBRATION') ?? 'https://api.calibration.node.glif.io/rpc/v1',
    explorer: 'https://calibration.filfox.info',
    explorerAddress: (a) => `https://calibration.filfox.info/en/address/${a}`,
    nativeSymbol: 'tFIL',
    role: 'vault',
  },
}

/** The Internet Computer gateway. Answers CORS `*` on /api/v2/status. */
export const ICP = {
  gateway: 'https://icp0.io',
  status: 'https://icp0.io/api/v2/status',
  canister: '3gzy3-kaaaa-aaaan-q6y6q-cai',
  dashboard: 'https://dashboard.internetcomputer.org/canister/3gzy3-kaaaa-aaaan-q6y6q-cai',
} as const

/** Arkiv. Present in the design, not currently answering. */
/**
 * Arkiv's gas token. Writing an entity to the index is a transaction on an
 * OP-stack L3, and its gas is paid in GLM — Golem's token, since Arkiv is
 * Golem's chain. Reading the index costs nothing, so this concerns publishers and
 * founders only; a reader never needs it.
 *
 * The address is the mainnet ERC-20, verified by reading the contract: it reports
 * name "Golem Network Token", symbol GLM, 18 decimals. It is what a publisher
 * holds and bridges; the balance on the L3 itself cannot be read while the devnet
 * is offline.
 */
export const ARKIV_GAS = {
  symbol: 'GLM',
  name: 'Golem Network Token',
  chain: 'ethereum' as ChainKey,
  address: '0x7DD9c5Cba05E151C895FDe1CF355C9A1D5DA6429',
  decimals: 18,
} as const

/**
 * ARKIV — the metadata index, parameterised
 *
 * Arkiv's public networks are short-lived by design: Braga was retired at 23:59
 * CET on 12 August 2026, and the next public testnet is expected in September
 * 2026 under a new name. Every previous devnet has served its RPC, faucet and
 * explorer from one host on the same path convention, so this describes the host
 * once and derives the rest — when the next network lands, one string changes.
 *
 * `PUBLIC_ARKIV_HOST` overrides the host at build time, so a new devnet can be
 * pointed at without touching code, and `PUBLIC_ARKIV_STATUS` can mark it live
 * once it answers. The probe measures reality regardless of what is declared
 * here — this only decides what the interface CLAIMS, never what it reports.
 */
const ARKIV_HOST = env('PUBLIC_ARKIV_HOST') ?? 'rpc.rabdi.db-chain.testnet.arkiv.network'

/** 'live' once a public network answers; 'retired' while none does. */
const ARKIV_STATUS = (env('PUBLIC_ARKIV_STATUS') ?? 'live') as
  | 'live'
  | 'retired'

export const ARKIV = {
  host: ARKIV_HOST,
  /** The network this host belonged to, for prose that needs to name it. */
  codename: env('PUBLIC_ARKIV_CODENAME') ?? 'Rabdi',

  rpc: `https://${ARKIV_HOST}`,
  faucet: 'https://hub.arkiv.network/faucet',
  explorer: 'https://hub.arkiv.network/',

  /** The entity precompile. Chain-level, so it survives a host change. */
  precompile: '0x4400000000000000000000000000000000000044',

  status: ARKIV_STATUS,
  operational: ARKIV_STATUS === 'live',
  retiredOn: env('PUBLIC_ARKIV_RETIRED_ON') ?? '12 August 2026',
  nextPublicTestnet: env('PUBLIC_ARKIV_NEXT') ?? 'September 2026',

  /** Short enough for a badge. */
  get statusShort(): string {
    return this.status === 'live' ? 'Online (Rabdi)' : 'No public network'
  },

  /** One sentence, so every surface says the same thing. */
  get statusNote(): string {
    return this.status === 'live'
      ? `Arkiv Network (${this.codename} testnet) is online and answering JSON-RPC queries.`
      : `${this.codename} was retired on ${this.retiredOn}. No public endpoint is available; the next public testnet is expected ${this.nextPublicTestnet}.`
  },
} as const

/**
 * Kept as an alias so nothing has to change twice. `ARKIV` is the descriptor to
 * reach for; this exists because the endpoint used to be all there was.
 */
export const ARKIV_ENDPOINT = ARKIV

/**
 * Filecoin Onchain Cloud — the storage economy Haven pays into.
 * Addresses from FilOzone/synapse-sdk `chains.ts` + generated deployments,
 * confirmed against both live nodes.
 */
export const STORAGE = {
  mainnet: {
    chain: 'filecoin' as ChainKey,
    usdfc: env('PUBLIC_FIL_USDFC') ?? '0x80B98d3aa09ffff255c3ba4A241111Ff1262F045',
    filecoinPay: env('PUBLIC_FIL_PAY') ?? '0x23b1e018F08BB982348b15a86ee926eEBf7F4DAa',
    warmStorage: env('PUBLIC_FIL_WARM') ?? '0x8408502033C418E1bbC97cE9ac48E5528F371A9f',
    warmStorageView: env('PUBLIC_FIL_WARM_VIEW') ?? '0xdDd8F083a3fe9C66547D46bee24e5AaF56BCa0ab',
    pdpVerifier: env('PUBLIC_FIL_PDP') ?? '0xBADd0B92C1c71d02E7d520f64c0876538fa2557F',
    providerRegistry: env('PUBLIC_FIL_REGISTRY') ?? '0xf55dDbf63F1b55c3F1D4FA7e339a68AB7b64A5eB',
    sessionKeyRegistry: env('PUBLIC_FIL_SESSION') ?? '0x74FD50525A958aF5d484601E252271f9625231aB',
  },
  calibration: {
    chain: 'filecoinCalibration' as ChainKey,
    usdfc: env('PUBLIC_CAL_USDFC') ?? '0xb3042734b608a1B16e9e86B374A3f3e389B4cDf0',
    filecoinPay: env('PUBLIC_CAL_PAY') ?? '0x09a0fDc2723fAd1A7b8e3e00eE5DF73841df55a0',
    warmStorage: env('PUBLIC_CAL_WARM') ?? '0x02925630df557F957f70E112bA06e50965417CA0',
    warmStorageView: env('PUBLIC_CAL_WARM_VIEW') ?? '0x9BF9e67e83EC8613883FDdDec4D3b38AEE937177',
    pdpVerifier: env('PUBLIC_CAL_PDP') ?? '0x85e366Cf9DD2c0aE37E963d9556F5f4718d6417C',
    providerRegistry: env('PUBLIC_CAL_REGISTRY') ?? '0x839e5c9988e4e9977d40708d0094103c0839Ac9D',
    sessionKeyRegistry: env('PUBLIC_CAL_SESSION') ?? '0x518411c2062E119Aaf7A8B12A2eDf9a939347655',
  },
} as const

/**
 * ERC-8004 Identity Registry — mutable on-chain agent identity.
 *
 * Filecoin data sets carry no `agent=` tag: identity mutates (re-registration,
 * card updates, NFT transfer) while data-set metadata is immutable. Capture
 * joins WarmStorage `payer` addresses against `ownerOf(tokenId)` here instead.
 */
export const ERC8004 = {
  chainId: 11155111,
  chainName: 'Ethereum Sepolia',
  rpc: env('PUBLIC_RPC_SEPOLIA') ?? 'https://ethereum-sepolia-rpc.publicnode.com',
  explorer: 'https://sepolia.etherscan.io',
  identityRegistry: (env('PUBLIC_ERC8004_REGISTRY') ?? '0x8004A818BFB912233c491871b3d84c89A494BD9e') as `0x${string}`,
  tokenExplorer: (tokenId: string | number) =>
    `https://sepolia.etherscan.io/nft/${env('PUBLIC_ERC8004_REGISTRY') ?? '0x8004A818BFB912233c491871b3d84c89A494BD9e'}/${tokenId}`,
  addressExplorer: (address: string) => `https://sepolia.etherscan.io/address/${address}`,
} as const

export interface GateSpec {
  /** Derived slug: `<chainId>-<lowercase address>`. Never hand-curated. */
  slug: string
  address: string
  chain: ChainKey
  chainId: number
  kind: 'collection' | 'token'
  /** Units of the asset a reader must hold, as reported on-chain / on Arkiv entities. */
  threshold: number
}

export function gateSlug(chainId: number, address: string): string {
  return `${chainId}-${address.toLowerCase()}`
}

export function chainKeyForChainId(chainId: number): ChainKey | null {
  const entry = Object.values(CHAINS).find((c) => c.id === chainId)
  return entry ? entry.key : null
}

/** Build a gate spec from a live gate (Arkiv entity + contract reads). No static roster. */
export function gateSpecFromLive(input: {
  gate: string; chain: number; threshold?: number | string | null; kind?: 'collection' | 'token' | null
}): GateSpec | null {
  const chain = chainKeyForChainId(input.chain)
  if (!chain) return null
  const raw = typeof input.threshold === 'string' && input.threshold.startsWith('0x')
    ? Number(BigInt(input.threshold)) : Number(input.threshold ?? 1)
  return {
    slug: gateSlug(input.chain, input.gate),
    address: input.gate.toLowerCase(),
    chain, chainId: input.chain,
    kind: input.kind ?? 'token',
    threshold: Number.isFinite(raw) && raw > 0 ? raw : 1,
  }
}

/** Common ERC-20 / ERC-721 selectors. No ABI, no dependency, no bundle cost. */
export const SELECTOR = {
  name: '0x06fdde03',
  symbol: '0x95d89b41',
  decimals: '0x313ce567',
  totalSupply: '0x18160ddd',
  balanceOf: '0x70a08231',
  contractURI: '0xe8a3d485',
  tokenURI: '0xc87b56dd',
} as const
