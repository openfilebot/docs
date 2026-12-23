/**
 * ATTRIBUTION — uploader address → community
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * Per-DAO grouping is read from the data sets' own gate=<token contract>
 * metadata tag (stamped by haven-cli alongside source=haven).
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * What is real here: every byte, every data set, every uploader address. Those
 * are summed from live reads of the Filecoin pin contracts on FEVM —
 * `WarmStorageStateView.getDataSet(id).payer` for the uploader,
 * `PDPVerifier.getDataSetLeafCount(id) × 32` for the size. Nothing about the
 * quantities is invented.
 *
 * What is mocked: WHICH COMMUNITY EACH UPLOADER PUBLISHES FOR. No Filecoin
 * contract records that, and it cannot be derived from chain state — an address
 * paying to pin bytes looks identical whether it is publishing for one community
 * or another. That mapping is an Arkiv entity, and Arkiv is not operational, so
 * the assignment below is a deterministic placeholder.
 *
 * In production this function disappears. The Arkiv entity for an uploader
 * carries the community it contributes to alongside the piece CIDs, and the
 * uploader's address is the join key — the same `0x…` appears in the Arkiv
 * entity, in the community's token or NFT contract on its own chain, and as the
 * payer on the Filecoin data set. Three chains, one address, and the archive
 * resolves end to end. The shape of what this module returns is exactly what
 * that lookup will return, so only the body of `attributeUploaders` changes.
 *
 * The placeholder is a hash, not a hand-picked table, for two reasons: it is
 * stable across reloads so the map does not reshuffle under the reader, and it
 * is obviously arbitrary rather than quietly plausible — nobody can mistake it
 * for a measurement.
 */

import { GATES } from './chains.ts'

export interface UploaderRecord {
  uploader: string
  /** Decimal string of real pinned bytes. */
  bytes: string
  dataSets: number
  providers: number
}

export interface CommunityStorage {
  /** Real bytes, summed over the uploaders assigned to this community. */
  bytes: number
  /** How many uploader addresses were assigned here. */
  uploaders: number
  /** Real live data sets across those uploaders. */
  dataSets: number
  /** Distinct provider relationships across those uploaders. */
  providers: number
}

/**
 * Group Haven-tagged data sets under their community.
 *
 * The join key is the gate token contract: haven-cli stamps every new
 * data set with source=haven and gate=<token contract>, and storage-live.ts
 * aggregates bytes per gate address live in the browser. That address is the same 0x that
 * keys GATES, so no payer guessing and no Arkiv dependency are involved.
 * Sets uploaded before the tag shipped carry no gate and are absent
 * here — unattributed, never assigned by hash.
 */
export interface GatePayerRecord {
  /** Checksummed or lowercase payer address from Filecoin Warm Storage. */
  payer: string
  /** Decimal string of pinned bytes under this gate paid for by `payer`. */
  bytes: string
  /** Live data sets under this gate paid for by `payer`. */
  dataSets: number
}

export interface DaoStorageRecord {
  /** Gate token contract address (lowercase 0x). */
  gate: string
  bytes: string
  dataSets: number
  uploaders: number
  providers: number
  /** Per-payer breakdown under this gate, used for read-only ERC-8004 joins. */
  payers?: GatePayerRecord[]
}

export interface AgentEndpointSummary {
  name: string
  endpoint: string
  version?: string
  tools?: string[]
}

export interface AgentGateRecord {
  /** Gate token contract address (lowercase 0x). */
  gate: string
  /** Decimal string of bytes pinned under this gate by the agent's owner wallet. */
  bytes: string
  /** Live data sets under this gate paid for by the agent's owner wallet. */
  dataSets: number
}

export interface AgentRecord {
  /** ERC-8004 NFT tokenId (decimal string). */
  tokenId: string
  /** Agent name from resolved `tokenURI` card, or null when unreachable. */
  name: string | null
  description: string | null
  image: string | null
  /** Current `ownerOf(tokenId)` wallet on the ERC-8004 Identity Registry. */
  owner: string
  /** Raw `tokenURI(tokenId)` read from the registry contract. */
  tokenURI: string
  /** Browser-resolvable HTTPS URL for the agent card JSON, when available. */
  cardUrl: string | null
  endpoints: AgentEndpointSummary[]
  capabilities: string[]
  supportedTrust: string[]
  /** Per-DAO storage aggregates paid for by `owner`. */
  gates: AgentGateRecord[]
}

export interface GateAgentSatellite {
  tokenId: string
  name: string | null
  description: string | null
  image: string | null
  owner: string
  tokenURI: string
  cardUrl: string | null
  endpoints: AgentEndpointSummary[]
  capabilities: string[]
  supportedTrust: string[]
  gate: string
  bytes: number
  dataSets: number
}

export interface RegisteredAgentIdentity {
  tokenId: string
  owner: string
  tokenURI: string
  cardUrl?: string | null
  name?: string | null
  description?: string | null
  image?: string | null
  endpoints?: AgentEndpointSummary[]
  capabilities?: string[]
  supportedTrust?: string[]
}

/**
 * Pure read-only join between Filecoin `(gate, payer)` aggregates and the
 * ERC-8004 Identity Registry (`wallet -> agent`).
 *
 * - If a wallet owns multiple ERC-8004 registrations (re-registration mints a
 *   higher `tokenId`), the highest `tokenId` wins so a wallet's bytes are
 *   never double-counted across two robots and re-registration updates the card.
 * - Registered agents with zero pinned Haven bytes are omitted (no upload, no robot).
 * - Unregistered payers produce no entry here and remain in the DAO total.
 */
export function crossReferenceAgents(
  daos: DaoStorageRecord[],
  registrations: RegisteredAgentIdentity[],
): AgentRecord[] {
  const byWallet = new Map<string, RegisteredAgentIdentity>()
  for (const reg of registrations ?? []) {
    if (!reg?.owner || reg.tokenId === undefined || reg.tokenId === null) continue
    const key = reg.owner.toLowerCase()
    const prev = byWallet.get(key)
    if (!prev || BigInt(reg.tokenId) >= BigInt(prev.tokenId)) {
      byWallet.set(key, reg)
    }
  }

  const gatesByWallet = new Map<string, Map<string, { bytes: bigint; dataSets: number }>>()
  for (const dao of daos ?? []) {
    const gate = String(dao.gate ?? '').toLowerCase()
    if (!gate) continue
    for (const p of dao.payers ?? []) {
      const wallet = String(p.payer ?? '').toLowerCase()
      if (!byWallet.has(wallet)) continue
      const b = BigInt(p.bytes ?? '0')
      if (b <= 0n || (p.dataSets ?? 0) <= 0) continue
      let perGate = gatesByWallet.get(wallet)
      if (!perGate) {
        perGate = new Map()
        gatesByWallet.set(wallet, perGate)
      }
      const cur = perGate.get(gate) ?? { bytes: 0n, dataSets: 0 }
      cur.bytes += b
      cur.dataSets += p.dataSets
      perGate.set(gate, cur)
    }
  }

  const out: AgentRecord[] = []
  for (const [wallet, perGate] of gatesByWallet.entries()) {
    const reg = byWallet.get(wallet)
    if (!reg || perGate.size === 0) continue
    const gates: AgentGateRecord[] = [...perGate.entries()]
      .map(([gate, agg]) => ({
        gate,
        bytes: agg.bytes.toString(),
        dataSets: agg.dataSets,
      }))
      .sort((a, b) => (BigInt(b.bytes) > BigInt(a.bytes) ? 1 : BigInt(b.bytes) < BigInt(a.bytes) ? -1 : a.gate.localeCompare(b.gate)))

    out.push({
      tokenId: String(reg.tokenId),
      name: reg.name ?? null,
      description: reg.description ?? null,
      image: reg.image ?? null,
      owner: reg.owner,
      tokenURI: reg.tokenURI,
      cardUrl: reg.cardUrl ?? null,
      endpoints: reg.endpoints ?? [],
      capabilities: reg.capabilities ?? [],
      supportedTrust: reg.supportedTrust ?? [],
      gates,
    })
  }

  return out.sort((a, b) => {
    const sumA = a.gates.reduce((acc, g) => acc + BigInt(g.bytes), 0n)
    const sumB = b.gates.reduce((acc, g) => acc + BigInt(g.bytes), 0n)
    if (sumB !== sumA) return sumB > sumA ? 1 : -1
    return BigInt(a.tokenId) > BigInt(b.tokenId) ? 1 : -1
  })
}

/** Index captured agents by lowercase gate address for satellite generation. */
export function agentsByGate(agents: AgentRecord[] | undefined): Map<string, GateAgentSatellite[]> {
  const out = new Map<string, GateAgentSatellite[]>()
  for (const agent of agents ?? []) {
    for (const g of agent.gates ?? []) {
      const bytes = Number(g.bytes)
      if (!Number.isFinite(bytes) || bytes <= 0 || g.dataSets <= 0) continue
      const gate = g.gate.toLowerCase()
      const list = out.get(gate) ?? []
      list.push({
        tokenId: agent.tokenId,
        name: agent.name,
        description: agent.description,
        image: agent.image,
        owner: agent.owner,
        tokenURI: agent.tokenURI,
        cardUrl: agent.cardUrl,
        endpoints: agent.endpoints ?? [],
        capabilities: agent.capabilities ?? [],
        supportedTrust: agent.supportedTrust ?? [],
        gate,
        bytes,
        dataSets: g.dataSets,
      })
      out.set(gate, list)
    }
  }
  for (const list of out.values()) {
    list.sort((a, b) => (b.bytes !== a.bytes ? b.bytes - a.bytes : Number(BigInt(a.tokenId) - BigInt(b.tokenId))))
  }
  return out
}

export function attributeByGate(records: DaoStorageRecord[]): Map<string, CommunityStorage> {
  const slugByGate = new Map(GATES.map((g) => [g.address.toLowerCase(), g.slug]))
  const out = new Map<string, CommunityStorage>()
  for (const record of records ?? []) {
    const slug = slugByGate.get(String(record.gate).toLowerCase())
    if (!slug) continue
    const entry = out.get(slug) ?? { bytes: 0, uploaders: 0, dataSets: 0, providers: 0 }
    entry.bytes += Number(record.bytes)
    entry.uploaders += record.uploaders
    entry.dataSets += record.dataSets
    entry.providers += record.providers
    out.set(slug, entry)
  }
  return out
}

/**
 * Every visible figure derived from the mock carries this, so the mock is never
 * presented as a reading. Kept as one exported string so the wording cannot
 * drift between the axis panel, the inspector and the brief.
 */
export const ATTRIBUTION_CAVEAT =
  'Storage per DataDAO is aggregated from data sets tagged source=haven with gate=<token contract> on Filecoin Warm Storage; sets uploaded before that tag shipped are shown as unattributed.'

/**
 * Stated boundary for ERC-8004 agent robot attribution — never hidden.
 */
export const AGENT_ATTRIBUTION_CAVEAT =
  'Agent attribution joins WarmStorage payer with ERC-8004 ownerOf on Ethereum Sepolia (no agent= metadata is stamped on Filecoin sets). Relayed or third-party-paid uploads do not attach; transferring the ERC-8004 NFT or re-registering re-attributes history on the next capture.'
