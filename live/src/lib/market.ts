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
  /** Live gate slug (`<chainId>-<address>`). */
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

export function indexQuotes(quotes: MarketQuote[]): Map<string, MarketQuote> {
  return new Map(quotes.map((quote) => [quote.slug, quote]))
}
