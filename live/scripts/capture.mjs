/**
 * HAVEN — BUILD-TIME CAPTURE
 *
 * Two datasets are captured before the site is built, because both are too slow
 * or too rate-limited to fetch on page load:
 *
 *   1. THE STORAGE LEDGER — every data set on the FEVM pin contracts, with real
 *      leaf counts and real storage providers, aggregated into per-provider
 *      holdings. Roughly 4,400 `eth_call`s folded into a handful of multicalls.
 *
 *   2. COLLECTION QUOTES — market capitalisation and floor for each NFT gate.
 *      The public market endpoint allows about two calls a minute, so these are
 *      fetched with spacing here rather than in the reader's browser.
 *
 * Both are written with an explicit block number and timestamp, and the
 * interface prints that stamp next to the figures. Nothing here is invented: if
 * a read fails the field is omitted and the UI says the value is unavailable.
 *
 * This is a data pipeline, not a fallback. Live values that CAN be read cheaply
 * at runtime are read at runtime and supersede these.
 */

import { writeFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPublicClient, http, parseAbi } from 'viem'
import { CHAINS, STORAGE } from '../src/lib/chains.ts'

const here = dirname(fileURLToPath(import.meta.url))
const DATA_DIR = resolve(here, '../src/data')

const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11'
const BYTES_PER_LEAF = 32n

/**
 * Deployment config, derived from the site's own chain table.
 *
 * This used to be a second copy of every address and RPC. Two copies of the same
 * contract set is a drift waiting to happen: repointing the site would silently
 * leave the capture reading the old deployment, and the figures would be wrong
 * without anything failing. `chains.ts` now reads its environment in a way that
 * works under plain Node, so there is one table and this derives from it —
 * including any PUBLIC_* override, which means a captured ledger always describes
 * the deployment the site is configured for.
 *
 * Only the multicall deployment blocks live here, because they are a property of
 * this script's batching rather than of the protocol.
 */
const MULTICALL_BLOCK = { mainnet: 3_328_594, calibration: 1_446_201 }

const DEPLOYMENTS = Object.fromEntries(
  ['mainnet', 'calibration'].map((name) => {
    const store = STORAGE[name]
    const chain = CHAINS[store.chain]
    return [
      name,
      {
        chainId: chain.id,
        rpc: chain.rpc,
        multicallBlock: MULTICALL_BLOCK[name],
        pdpVerifier: store.pdpVerifier,
        warmStorageView: store.warmStorageView,
        providerRegistry: store.providerRegistry,
        filecoinPay: store.filecoinPay,
        usdfc: store.usdfc,
      },
    ]
  }),
)

const pdpAbi = parseAbi([
  'function getNextDataSetId() view returns (uint64)',
  'function getDataSetLeafCount(uint256 setId) view returns (uint256)',
  'function dataSetLive(uint256 setId) view returns (bool)',
  'function getDataSetStorageProvider(uint256 setId) view returns (address)',
])
/**
 * FilecoinWarmStorageStateView.getDataSet returns a thirteen-word record. Only
 * the first six fields are named here because only those are needed and only
 * those have been verified against live data; the remainder are declared
 * positionally so the decode stays aligned without inventing meanings.
 *
 * Field 3 — `payer` — is the uploader: the address that paid to pin the set. It
 * was identified by taking the address in that slot and confirming the contract's
 * own `getClientDataSets(payer)` returns the set back, rather than by assuming a
 * struct layout. Field 4 matches `PDPVerifier.getDataSetStorageProvider`.
 */
const warmStorageViewAbi = parseAbi([
  'function getDataSet(uint256 id) view returns (uint256 pdpRailId, uint256 cacheMissRailId, uint256 cdnRailId, address payer, address serviceProvider, address payee, uint256 w6, uint256 clientDataSetId, uint256 w8, address w9, uint256 w10, uint256 w11, uint256 w12)',
  'function getAllDataSetMetadata(uint256 dataSetId) view returns (string[] keys, string[] values)',
])

/**
 * Per-DAO storage: Haven data sets carry source=haven plus a dynamic
 * gate=<token contract> tag (see haven-cli). A set counts toward a DAO
 * only when both are present and the gate is a well-formed address; the
 * docs Atlas joins that address to its gate table. Sets without the tag
 * (everything uploaded before it shipped) stay unattributed — never
 * guessed from the payer.
 */
function metadataGate(result) {
  if (result?.status !== 'success') return null
  const [keys, values] = result.result ?? []
  if (!keys || !values) return null
  const meta = {}
  keys.forEach((k, i) => { meta[String(k).toLowerCase()] = values[i] })
  if (meta.source !== 'haven') return null
  const gate = String(meta.gate ?? '').toLowerCase()
  return /^0x[0-9a-f]{40}$/.test(gate) ? gate : null
}

const registryAbi = parseAbi(['function activeProviderCount() view returns (uint256)'])
const erc20Abi = parseAbi([
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function totalSupply() view returns (uint256)',
  'function balanceOf(address) view returns (uint256)',
])

function makeClient(d) {
  return createPublicClient({
    chain: {
      id: d.chainId,
      name: `filecoin-${d.chainId}`,
      nativeCurrency: { name: 'FIL', symbol: 'FIL', decimals: 18 },
      rpcUrls: { default: { http: [d.rpc] } },
      contracts: { multicall3: { address: MULTICALL3, blockCreated: d.multicallBlock } },
    },
    transport: http(d.rpc, { timeout: 90_000, retryCount: 2 }),
    batch: { multicall: { batchSize: 2_048, wait: 16 } },
  })
}

async function captureLedger(network) {
  const d = DEPLOYMENTS[network]
  const client = makeClient(d)
  const started = Date.now()

  const [nextId, activeProviders, symbol, decimals, supply, escrowed, blockNumber] = await Promise.all([
    client.readContract({ address: d.pdpVerifier, abi: pdpAbi, functionName: 'getNextDataSetId' }),
    client
      .readContract({ address: d.providerRegistry, abi: registryAbi, functionName: 'activeProviderCount' })
      .catch(() => null),
    client.readContract({ address: d.usdfc, abi: erc20Abi, functionName: 'symbol' }),
    client.readContract({ address: d.usdfc, abi: erc20Abi, functionName: 'decimals' }),
    client.readContract({ address: d.usdfc, abi: erc20Abi, functionName: 'totalSupply' }),
    client.readContract({ address: d.usdfc, abi: erc20Abi, functionName: 'balanceOf', args: [d.filecoinPay] }),
    client.getBlockNumber(),
  ])

  const created = Number(nextId)
  const ids = Array.from({ length: Math.max(0, created - 1) }, (_, i) => BigInt(i + 1))

  const STRIDE = 4
  console.log(`[capture:${network}] ${created - 1} data sets → ${ids.length * STRIDE} reads`)

  const ZERO = '0x0000000000000000000000000000000000000000'

  let liveDataSets = 0
  let totalLeaves = 0n
  // Bytes with no payer on record: sets registered straight against the verifier
  // rather than through WarmStorage, so no address can be charged with them.
  let unattributedLeaves = 0n
  let unattributedSets = 0
  const byProvider = new Map()
  const byUploader = new Map()
  const byGate = new Map()
  const liveRows = []

  // Chunked: holding every result for tens of thousands of sets at once
  // OOMs the capture, so process and discard one chunk at a time.
  const SET_CHUNK = 1500
  for (let off = 0; off < ids.length; off += SET_CHUNK) {
    const chunkIds = ids.slice(off, off + SET_CHUNK)
    const contracts = chunkIds.flatMap((id) => [
      { address: d.pdpVerifier, abi: pdpAbi, functionName: 'dataSetLive', args: [id] },
      { address: d.pdpVerifier, abi: pdpAbi, functionName: 'getDataSetLeafCount', args: [id] },
      { address: d.pdpVerifier, abi: pdpAbi, functionName: 'getDataSetStorageProvider', args: [id] },
      { address: d.warmStorageView, abi: warmStorageViewAbi, functionName: 'getDataSet', args: [id] },
    ])
    const results = await client.multicall({ contracts, allowFailure: true, batchSize: 3_072 })
    for (let i = 0; i < chunkIds.length; i += 1) {
      const live = results[i * STRIDE]
      const leaf = results[i * STRIDE + 1]
      const provider = results[i * STRIDE + 2]
      const record = results[i * STRIDE + 3]
      if (live?.status !== 'success' || live.result !== true) continue
      if (leaf?.status !== 'success') continue

      const leaves = leaf.result
      liveDataSets += 1
      totalLeaves += leaves

      const providerKey = provider?.status === 'success' ? provider.result : 'unknown'
      const entry = byProvider.get(providerKey) ?? { leaves: 0n, dataSets: 0 }
      entry.leaves += leaves
      entry.dataSets += 1
      byProvider.set(providerKey, entry)

      // ── The demand side ──
      const payer = record?.status === 'success' ? record.result[3] : ZERO
      if (!payer || payer === ZERO) {
        unattributedLeaves += leaves
        unattributedSets += 1
        continue
      }
      const up = byUploader.get(payer) ?? { leaves: 0n, dataSets: 0, providers: new Set() }
      up.leaves += leaves
      up.dataSets += 1
      if (providerKey !== 'unknown') up.providers.add(providerKey)
      byUploader.set(payer, up)

      liveRows.push({ id: chunkIds[i], leaves, payer, providerKey })
    }
  }

  // Phase 2: metadata only for live sets, in bounded chunks — reading it
  // for every created set (tens of thousands, most dead) OOMs the capture.
  const META_CHUNK = 1500
  for (let off = 0; off < liveRows.length; off += META_CHUNK) {
    const rows = liveRows.slice(off, off + META_CHUNK)
    const metaResults = await client.multicall({
      contracts: rows.map((row) => ({
        address: d.warmStorageView, abi: warmStorageViewAbi,
        functionName: 'getAllDataSetMetadata', args: [row.id],
      })),
      allowFailure: true, batchSize: 3_072,
    })
    rows.forEach((row, j) => {
      const gate = metadataGate(metaResults[j])
      if (!gate) return
      const dao = byGate.get(gate) ?? { leaves: 0n, dataSets: 0, uploaders: new Set(), providers: new Set() }
      dao.leaves += row.leaves
      dao.dataSets += 1
      dao.uploaders.add(row.payer)
      if (row.providerKey !== 'unknown') dao.providers.add(row.providerKey)
      byGate.set(gate, dao)
    })
  }

  const totalBytes = totalLeaves * BYTES_PER_LEAF
  const providers = [...byProvider.entries()]
    .map(([provider, entry]) => ({
      provider,
      bytes: (entry.leaves * BYTES_PER_LEAF).toString(),
      dataSets: entry.dataSets,
      share: totalLeaves > 0n ? Number((entry.leaves * 100_000n) / totalLeaves) / 100_000 : 0,
    }))
    .sort((a, b) => (BigInt(b.bytes) > BigInt(a.bytes) ? 1 : -1))

  // Attributed bytes are the ones an uploader can be named for. Shares are taken
  // against that figure, not the network total — dividing by a total that includes
  // unattributed bytes would understate every uploader on the map.
  const attributedLeaves = totalLeaves - unattributedLeaves
  const uploaders = [...byUploader.entries()]
    .map(([uploader, entry]) => ({
      uploader,
      bytes: (entry.leaves * BYTES_PER_LEAF).toString(),
      dataSets: entry.dataSets,
      providers: entry.providers.size,
      share:
        attributedLeaves > 0n ? Number((entry.leaves * 100_000n) / attributedLeaves) / 100_000 : 0,
    }))
    .filter((entry) => BigInt(entry.bytes) > 0n)
    .sort((a, b) => (BigInt(b.bytes) > BigInt(a.bytes) ? 1 : -1))

  const elapsed = ((Date.now() - started) / 1000).toFixed(1)
  console.log(
    `[capture:${network}] ${liveDataSets} live sets · ${(Number(totalBytes) / 1e12).toFixed(2)} TB · ` +
      `${providers.length} providers · ${uploaders.length} uploaders · ` +
      `${(Number(unattributedLeaves * BYTES_PER_LEAF) / 1e12).toFixed(2)} TB unattributed · ${elapsed}s`,
  )

  const daos = [...byGate.entries()]
    .map(([gate, entry]) => ({
      gate,
      bytes: (entry.leaves * BYTES_PER_LEAF).toString(),
      dataSets: entry.dataSets,
      uploaders: entry.uploaders.size,
      providers: entry.providers.size,
    }))
    .sort((a, b) => (BigInt(b.bytes) > BigInt(a.bytes) ? 1 : -1))

  return {
    network,
    chainId: d.chainId,
    daos,
    blockNumber: blockNumber.toString(),
    capturedAt: new Date().toISOString(),
    dataSetsCreated: created,
    liveDataSets,
    totalLeaves: totalLeaves.toString(),
    totalBytes: totalBytes.toString(),
    activeProviders: activeProviders === null ? null : Number(activeProviders),
    providers,
    uploaders,
    attributedBytes: (attributedLeaves * BYTES_PER_LEAF).toString(),
    unattributedBytes: (unattributedLeaves * BYTES_PER_LEAF).toString(),
    unattributedDataSets: unattributedSets,
    usdfc: {
      address: d.usdfc,
      payRails: d.filecoinPay,
      symbol,
      decimals: Number(decimals),
      supply: supply.toString(),
      escrowed: escrowed.toString(),
    },
  }
}


/* ── Arkiv live gates ──────────────────────────────────────────────────── */

/**
 * The actual contracts posting Haven data on Arkiv, enumerated live from
 * the Rabdi RPC (arkiv_query, 100-row pages — the node maximum). A DAO on
 * the map is a gate_token that real entities carry, not a sample list:
 * grouped by (gate_token, gate_chain) with per-group entity counts, and
 * the token's name/symbol read from its own chain.
 */
const ARKIV_RPC = 'https://rpc.rabdi.db-chain.testnet.arkiv.network'
const GATE_CHAIN_RPC = { 11155111: 'https://ethereum-sepolia-rpc.publicnode.com', 1: 'https://ethereum-rpc.publicnode.com', 8453: 'https://mainnet.base.org', 10: 'https://optimism.publicnode.com' }

async function arkivQueryAll(query) {
  const rows = []
  for (let offset = 0; ; offset += 100) {
    const resp = await fetch(ARKIV_RPC, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'arkiv_query',
        params: [query, { select: { key: true, attributes: true }, limit: 100, offset }] }),
      signal: AbortSignal.timeout(30_000),
    })
    const json = await resp.json()
    if (json.error) throw new Error(`arkiv_query: ${json.error.message}`)
    const data = json.result?.data ?? []
    rows.push(...data)
    if (data.length < 100) break
  }
  return rows
}

async function erc20Read(rpc, token, signature) {
  const resp = await fetch(rpc, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to: token, data: signature }, 'latest'] }),
    signal: AbortSignal.timeout(15_000),
  })
  const json = await resp.json()
  return json.result ?? null
}

function decodeString(hex) {
  if (!hex || hex === '0x' || hex.length < 130) return null
  const len = Number(BigInt(`0x${hex.slice(66, 130)}`))
  const bytes = hex.slice(130, 130 + len * 2)
  return Buffer.from(bytes, 'hex').toString('utf8') || null
}

const toHttp = (uri) => uri.startsWith('ipfs://') ? `https://ipfs.io/ipfs/${uri.slice(7)}` : uri

/**
 * A community's icon, from the token contract itself: contractURI
 * (0xe8a3d485) points at metadata JSON whose `image` is the icon, the
 * same route docs/lib/protocol.ts specifies. Fallback is the public
 * TrustWallet asset path. Null when neither exists — the planet then
 * renders its plain material, never a guessed logo.
 */
async function gateIcon(rpc, token) {
  try {
    const uri = decodeString(await erc20Read(rpc, token, '0xe8a3d485'))
    if (uri) {
      const meta = await (await fetch(toHttp(uri), { signal: AbortSignal.timeout(10_000) })).json()
      if (meta?.image) return toHttp(String(meta.image))
      if (meta?.image_url) return toHttp(String(meta.image_url))
    }
  } catch { /* no contractURI — try the asset path */ }
  try {
    const url = `https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/ethereum/assets/${token}/logo.png`
    const head = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10_000) })
    if (head.ok) return url
  } catch { /* no logo on file */ }
  return null
}

const COIN_IDS_BY_SYMBOL = { USDC: 'usd-coin', USDT: 'tether', DAI: 'dai', WETH: 'weth', GLM: 'golem' }

/**
 * Market capitalisation for a gate token, from CoinGecko (no key):
 * first by contract address on its chain, then by symbol for majors
 * (a Sepolia USDC is the same asset class as mainnet USDC for sizing).
 * Not trading anywhere -> null, which the Atlas renders as $0.
 */
async function gateMarketCap(g) {
  try {
    const platform = { 1: 'ethereum', 8453: 'base', 10: 'optimistic-ethereum', 11155111: 'ethereum' }[g.chain]
    if (platform) {
      const r = await fetch(`https://api.coingecko.com/api/v3/coins/${platform}/contract/${g.gate}`, { signal: AbortSignal.timeout(15_000) })
      if (r.ok) {
        const body = await r.json()
        const cap = body?.market_data?.market_cap?.usd
        if (typeof cap === 'number') return cap
      }
    }
  } catch { /* fall through to symbol */ }
  try {
    const id = COIN_IDS_BY_SYMBOL[String(g.symbol ?? '').toUpperCase()]
    if (id) {
      const r = await fetch(`https://api.coingecko.com/api/v3/simple/price?ids=${id}&vs_currencies=usd&include_market_cap=true`, { signal: AbortSignal.timeout(15_000) })
      if (r.ok) {
        const body = await r.json()
        const cap = body?.[id]?.usd_market_cap
        if (typeof cap === 'number') return cap
      }
    }
  } catch { /* no market */ }
  return null
}

async function captureArkivGates() {
  const rows = await arkivQueryAll("grp >= str('haven.')")
  const byGate = new Map()
  for (const row of rows) {
    const a = Object.fromEntries((row.attributes ?? []).map((x) => [x.name, x.value]))
    if (!a.gate_token) continue
    const gate = String(a.gate_token).toLowerCase()
    const chain = Number(a.gate_chain ?? 0)
    const key = `${gate}|${chain}`
    const e = byGate.get(key) ?? { gate, chain, entities: 0, groups: {}, threshold: a.gate_threshold ?? null, gateType: a.gate_type ?? null }
    e.entities += 1
    e.groups[a.grp ?? 'unknown'] = (e.groups[a.grp ?? 'unknown'] ?? 0) + 1
    byGate.set(key, e)
  }
  const gates = [...byGate.values()].sort((x, y) => y.entities - x.entities)
  for (const g of gates) {
    const rpc = GATE_CHAIN_RPC[g.chain]
    g.name = rpc ? decodeString(await erc20Read(rpc, g.gate, '0x06fdde03').catch(() => null)) : null
    g.symbol = rpc ? decodeString(await erc20Read(rpc, g.gate, '0x95d89b41').catch(() => null)) : null
    g.image = rpc ? await gateIcon(rpc, g.gate) : null
    g.marketCapUsd = await gateMarketCap(g)
  }
  console.log(`[capture:arkiv] ${rows.length} Haven entities · ${gates.length} live gate contracts`)
  return { capturedAt: new Date().toISOString(), rpc: ARKIV_RPC, totalEntities: rows.length, gates }
}

/* ── Collection quotes ──────────────────────────────────────────────────── */

const NFT_MARKET_IDS = {
  'forgotten-runes': 'forgotten-runes-wizards-cult',
  'chain-runners': 'chain-runners',
  mfers: 'mfers',
  opepen: 'opepen-edition',
  autoglyphs: 'autoglyphs',
  blitmap: 'blitmap',
  terraforms: 'terraforms-by-mathcastles',
  nouns: 'nouns',
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function captureCollections() {
  const quotes = []
  const missing = []
  const entries = Object.entries(NFT_MARKET_IDS)

  for (const [slug, id] of entries) {
    let attempt = 0
    let quote = null
    while (attempt < 3 && !quote) {
      attempt += 1
      try {
        const response = await fetch(`https://api.coingecko.com/api/v3/nfts/${id}`, {
          signal: AbortSignal.timeout(15_000),
        })
        if (response.status === 429) {
          await sleep(20_000 * attempt)
          continue
        }
        if (!response.ok) break
        const body = await response.json()
        if (body?.status?.error_code) break
        quote = {
          slug,
          marketId: id,
          priceUsd: body.floor_price?.usd ?? null,
          marketCapUsd: body.market_cap?.usd ?? null,
          floorUsd: body.floor_price?.usd ?? null,
          floorEth: body.floor_price?.native_currency ?? null,
          change24h: body.floor_price_24h_percentage_change?.usd ?? null,
          owners: body.number_of_unique_addresses ?? null,
          totalSupply: body.total_supply ?? null,
          image: body.image?.small ?? null,
          source: 'coingecko-nft',
          asOf: new Date().toISOString(),
        }
      } catch {
        await sleep(4_000)
      }
    }

    if (quote) {
      quotes.push(quote)
      console.log(
        `[capture:market] ${slug.padEnd(16)} mcap=${quote.marketCapUsd ?? '—'} floor=${quote.floorUsd ?? '—'}`,
      )
    } else {
      missing.push(slug)
      console.warn(`[capture:market] ${slug.padEnd(16)} unavailable`)
    }
    await sleep(14_000)
  }

  return { capturedAt: new Date().toISOString(), source: 'coingecko-nft', quotes, missing }
}

/* ── Runner ─────────────────────────────────────────────────────────────── */

async function write(name, value) {
  await mkdir(DATA_DIR, { recursive: true })
  const path = resolve(DATA_DIR, name)
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  console.log(`[capture] wrote ${name}`)
}

async function main() {
  const args = new Set(process.argv.slice(2))
  const only = args.has('--storage') ? 'storage' : args.has('--market') ? 'market' : args.has('--arkiv') ? 'arkiv' : 'all'

  if (only === 'all' || only === 'arkiv') {
    const arkiv = await captureArkivGates().catch((error) => {
      console.error('[capture:arkiv] failed:', String(error).slice(0, 200))
      return null
    })
    if (arkiv) await write('arkiv-gates.json', arkiv)
  }

  if (only === 'all' || only === 'storage') {
    const [mainnet, calibration] = await Promise.all([
      captureLedger('mainnet').catch((error) => {
        console.error('[capture:mainnet] failed:', String(error).slice(0, 200))
        return null
      }),
      captureLedger('calibration').catch((error) => {
        console.error('[capture:calibration] failed:', String(error).slice(0, 200))
        return null
      }),
    ])
    if (mainnet || calibration) {
      await write('storage-ledger.json', { mainnet, calibration })
    }
  }

  if (only === 'all' || only === 'market') {
    const collections = await captureCollections()
    await write('collection-quotes.json', collections)
  }
}

main().catch((error) => {
  console.error('[capture] unexpected failure:', error)
  process.exitCode = 1
})
