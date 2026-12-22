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
 * data set with source=haven and gate=<token contract>, and capture.mjs
 * aggregates bytes per gate address. That address is the same 0x that
 * keys GATES, so no payer guessing and no Arkiv dependency are involved.
 * Sets uploaded before the tag shipped carry no gate and are absent
 * here — unattributed, never assigned by hash.
 */
export interface DaoStorageRecord {
  /** Gate token contract address (lowercase 0x). */
  gate: string
  bytes: string
  dataSets: number
  uploaders: number
  providers: number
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
