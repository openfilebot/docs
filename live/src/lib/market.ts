/**
 * HAVEN — MARKET (RUNTIME SWR)
 *
 * The second axis of the index. Storage answers "how much is kept here"; market
 * capitalisation answers "how much is this community worth".
 *
 * Provenance & rate-limit safety:
 *   - Fungible governance assets: one batched request, SWR-cached in the
 *     browser for 15 minutes.
 *   - Active live-gate market caps: SWR-cached per contract/symbol for 30 min.
 *   - Candidate NFT collections: SWR-cached for 2 hours and fetched lazily
 *     with spacing; a 429 stops background prefetching cleanly without throwing
 *     or blanking cached figures.
 */

import { cacheGet, cacheSet, swrRead } from './runtime-cache.ts'

export interface MarketQuote {
  /** Gate slug from chains.ts. */
  slug: string
  priceUsd: number | null
  marketCapUsd: number | null
  /** Collections only: lowest listed price, in USD. */
  floorUsd: number | null
  change24h: number | null
  /** Remote logo, served from the market source's CDN. */
  image: string | null
  owners?: number | null
  totalSupply?: number | null
  source: 'coingecko-token' | 'coingecko-nft'
  asOf: string
}

/** Gate slug → CoinGecko coin id. */
export const TOKEN_MARKET_IDS: Record<string, string> = {
  fwb: 'friends-with-benefits-pro',
  whale: 'whale',
  superrare: 'superrare',
  rally: 'rally-2',
  juicebox: 'juicebox',
  kleros: 'kleros',
  radicle: 'radicle',
  audius: 'audius',
}

/** Gate slug → CoinGecko NFT collection id. */
export const NFT_MARKET_IDS: Record<string, string> = {
  'forgotten-runes': 'forgotten-runes-wizards-cult',
  'chain-runners': 'chain-runners',
  mfers: 'mfers',
  opepen: 'opepen-edition',
  autoglyphs: 'autoglyphs',
  blitmap: 'blitmap',
  terraforms: 'terraforms-by-mathcastles',
  nouns: 'nouns',
}

const COIN_IDS_BY_SYMBOL: Record<string, string> = {
  USDC: 'usd-coin',
  USDT: 'tether',
  DAI: 'dai',
  WETH: 'weth',
  GLM: 'golem',
}

const COINGECKO = 'https://api.coingecko.com/api/v3'
const TOKEN_TTL_MS = 15 * 60 * 1000
const GATE_CAP_TTL_MS = 30 * 60 * 1000
const NFT_TTL_MS = 2 * 60 * 60 * 1000
const NFT_SPACING_MS = 1_800

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Live, batched quote for every fungible gate, SWR-cached for 15 minutes.
 * Returns an empty array rather than throwing — the index must still draw.
 */
export async function fetchTokenQuotes(): Promise<MarketQuote[]> {
  const result = await swrRead<MarketQuote[]>({
    key: 'market:tokens:v1',
    ttlMs: TOKEN_TTL_MS,
    fetcher: async () => {
      const bySlug = Object.entries(TOKEN_MARKET_IDS)
      const ids = bySlug.map(([, id]) => id).join(',')
      const url = `${COINGECKO}/coins/markets?vs_currency=usd&ids=${ids}&order=market_cap_desc&per_page=60&page=1&sparkline=false&price_change_percentage=24h`

      const response = await fetch(url, { signal: AbortSignal.timeout(9_000) })
      if (!response.ok) return null
      const rows = (await response.json()) as Array<{
        id: string
        current_price?: number | null
        market_cap?: number | null
        price_change_percentage_24h?: number | null
        image?: string | null
      }>
      if (!Array.isArray(rows)) return null

      const asOf = new Date().toISOString()
      const out: MarketQuote[] = []
      for (const [slug, id] of bySlug) {
        const row = rows.find((r) => r.id === id)
        if (!row) continue
        out.push({
          slug,
          priceUsd: row.current_price ?? null,
          marketCapUsd: row.market_cap && row.market_cap > 0 ? row.market_cap : null,
          floorUsd: null,
          change24h: row.price_change_percentage_24h ?? null,
          image: row.image ?? null,
          source: 'coingecko-token',
          asOf,
        })
      }
      return out
    },
  })
  return result ?? []
}

/**
 * Market capitalisation for a live gate contract (SWR-cached for 30 minutes).
 * Checks contract address first, then falls back to major token symbol (e.g. Sepolia USDC).
 */
export async function fetchGateMarketCap(
  gate: string,
  chain: number,
  symbol: string | null,
): Promise<number | null> {
  const symUpper = String(symbol ?? '').toUpperCase()
  const key = `market:gate-cap:v1:${chain}:${gate.toLowerCase()}:${symUpper}`
  const boxed = await swrRead<{ cap: number | null }>({
    key,
    ttlMs: GATE_CAP_TTL_MS,
    fetcher: async () => {
      const platform: Record<number, string> = {
        1: 'ethereum',
        8453: 'base',
        10: 'optimistic-ethereum',
      }
      const plat = platform[chain]
      if (plat) {
        try {
          const r = await fetch(`${COINGECKO}/coins/${plat}/contract/${gate.toLowerCase()}`, {
            signal: AbortSignal.timeout(10_000),
          })
          if (r.status === 429) return null
          if (r.ok) {
            const body = (await r.json()) as { market_data?: { market_cap?: { usd?: number } } }
            const cap = body?.market_data?.market_cap?.usd
            if (typeof cap === 'number' && cap > 0) return { cap }
          }
        } catch {
          /* fall through to symbol */
        }
      }

      const coinId = COIN_IDS_BY_SYMBOL[symUpper]
      if (coinId) {
        try {
          const r = await fetch(
            `${COINGECKO}/simple/price?ids=${coinId}&vs_currencies=usd&include_market_cap=true`,
            { signal: AbortSignal.timeout(10_000) },
          )
          if (r.status === 429) return null
          if (r.ok) {
            const body = (await r.json()) as Record<string, { usd_market_cap?: number }>
            const cap = body?.[coinId]?.usd_market_cap
            if (typeof cap === 'number' && cap > 0) return { cap }
          }
        } catch {
          /* no market */
        }
      }

      return { cap: null }
    },
  })
  return boxed?.cap ?? null
}

/** Fetch one NFT collection quote; returns `'rate-limited'` on HTTP 429 so callers back off. */
export async function fetchCollectionQuote(
  slug: string,
  id: string,
  signal?: AbortSignal,
): Promise<MarketQuote | 'rate-limited' | null> {
  try {
    const response = await fetch(`${COINGECKO}/nfts/${id}`, {
      signal: signal ?? AbortSignal.timeout(10_000),
    })
    if (response.status === 429) return 'rate-limited'
    if (!response.ok) return null
    const body = (await response.json()) as {
      market_cap?: { usd?: number | null }
      floor_price?: { usd?: number | null }
      floor_price_24h_percentage_change?: { usd?: number | null }
      number_of_unique_addresses?: number | null
      total_supply?: number | null
      image?: { small?: string | null }
      status?: { error_code?: number }
    }
    if (body.status?.error_code) return null
    return {
      slug,
      priceUsd: body.floor_price?.usd ?? null,
      marketCapUsd: body.market_cap?.usd && body.market_cap.usd > 0 ? body.market_cap.usd : null,
      floorUsd: body.floor_price?.usd ?? null,
      change24h: body.floor_price_24h_percentage_change?.usd ?? null,
      image: body.image?.small ?? null,
      owners: body.number_of_unique_addresses ?? null,
      totalSupply: body.total_supply ?? null,
      source: 'coingecko-nft',
      asOf: new Date().toISOString(),
    }
  } catch {
    return null
  }
}

/**
 * Lazy-load NFT collection quotes with 2-hour SWR caching and polite spacing.
 * Cached entries emit immediately (0 ms); uncached entries stream in gently and
 * pause cleanly if rate-limited.
 */
export async function lazyLoadCollectionQuotes(opts?: {
  slugs?: string[]
  signal?: AbortSignal
  onQuote?: (quote: MarketQuote) => void
}): Promise<MarketQuote[]> {
  const entries = Object.entries(NFT_MARKET_IDS).filter(
    ([slug]) => !opts?.slugs || opts.slugs.includes(slug),
  )
  const collected = new Map<string, MarketQuote>()
  const staleQueue: Array<[string, string]> = []
  const now = Date.now()

  for (const [slug, id] of entries) {
    const cached = await cacheGet<MarketQuote>(`market:nft:v1:${slug}`)
    if (cached?.value) {
      collected.set(slug, cached.value)
      if (!opts?.signal?.aborted) opts?.onQuote?.(cached.value)
      if (now - cached.updatedAt > NFT_TTL_MS) {
        staleQueue.push([slug, id])
      }
    } else {
      staleQueue.push([slug, id])
    }
  }

  for (let i = 0; i < staleQueue.length; i += 1) {
    if (opts?.signal?.aborted) break
    if (i > 0) await sleep(NFT_SPACING_MS)
    if (opts?.signal?.aborted) break

    const [slug, id] = staleQueue[i]!
    const res = await fetchCollectionQuote(slug, id, opts?.signal)
    if (res === 'rate-limited') break
    if (res) {
      await cacheSet(`market:nft:v1:${slug}`, res)
      collected.set(slug, res)
      if (!opts?.signal?.aborted) opts?.onQuote?.(res)
    }
  }

  return [...collected.values()]
}

export function indexQuotes(quotes: MarketQuote[]): Map<string, MarketQuote> {
  return new Map(quotes.map((quote) => [quote.slug, quote]))
}
