/**
 * THE ATLAS — MODEL
 *
 * Turns live readings into a system of bodies.
 *
 * The map has two populations, and the axis control genuinely swaps which one
 * you are looking at rather than rescaling the same one:
 *
 *   CAPITALISATION   The DataDAOs. Sixteen real communities, each sized by the
 *                    real market capitalisation of the asset that gates it.
 *
 *   STORAGE          The storage providers. Every provider currently holding a
 *                    live data set on the Filecoin pin contracts, sized by the
 *                    real bytes it holds under proof.
 *
 * Those are separate measures of separate things, so the design refuses to merge
 * them into one score. What would join them — which community's archive sits on
 * which provider — is metadata, and metadata is Arkiv's job. Arkiv is not
 * operational, so those edges are drawn unlit. The gap is the honest centre of
 * the picture rather than something to paper over.
 *
 * Infrastructure (Ethereum, Base, Optimism, Filecoin, ICP, Arkiv) appears as
 * fixed stations, never sized. Their asset prices are irrelevant to whether an
 * archive holds, so the map reports only their operational state.
 */

import { CHAINS, ERC8004, GATES, type GateSpec } from './chains.ts'
import type { GateFacts } from './live.ts'
import type { MarketQuote } from './market.ts'
import {
  AGENT_ATTRIBUTION_CAVEAT,
  ATTRIBUTION_CAVEAT,
  agentsByGate,
  attributeByGate,
  type AgentRecord,
  type DaoStorageRecord,
  type GateAgentSatellite,
  type UploaderRecord,
} from './attribution.ts'
import { acquireLink, thresholdLink } from './threshold.ts'

export type Axis = 'capitalisation' | 'storage'

export type Constellation = GateSpec['constellation']

export const CONSTELLATIONS: readonly Constellation[] = ['Lore', 'Art', 'Culture', 'Governance']

/** Orbital lane per constellation, in scene units. */
const LANE: Record<Constellation, number> = {
  Lore: 11.5,
  Art: 15.5,
  Culture: 19.5,
  Governance: 23.5,
}

/** Where the infrastructure stations sit. Fixed, cardinal, never resized. */
export const STATION_RADIUS = 33

export interface Body {
  id: string
  kind: 'dao' | 'uploader' | 'robot'
  /** Lowercase 0x gate contract address for DAO planets and robot satellites. */
  gate?: string
  /** Parent DAO `Body.id` when `kind === 'robot'`. */
  parentId?: string
  /** Parent DAO hue used as an accent on neutral steel robot satellites. */
  accentHue?: [number, number, number]
  /** Explicit orbital inclination (radians) when overriding phase-derived tilt. */
  inclination?: number
  /** Secondary plane roll (radians) so co-orbiting satellites separate in 3D. */
  roll?: number
  label: string
  sublabel: string
  /** Radius in scene units, derived from the active axis (or pinned bytes for robots). */
  radius: number
  /** Orbital lane radius (around the centre for planets, around parent for robots). */
  orbit: number
  /** Angle at t=0, radians. */
  phase: number
  /** Radians per second. Slower for larger orbits, as in an actual orrery. */
  speed: number
  /** Vertical offset so lanes do not read as a flat disc. */
  elevation: number
  /** Emissive hue as an RGB triplet, 0–1. */
  hue: [number, number, number]
  /** Remote logo, or null for a body that has no image of its own. */
  image: string | null
  /** Everything the inspector shows. */
  detail: BodyDetail
}

export interface BodyDetail {
  heading: string
  /** Optional eyebrow label shown above heading (overrides constellation badge). */
  eyebrow?: string
  /** Ordered rows of label / value / provenance. */
  rows: Array<{ label: string; value: string; note?: string; mono?: boolean }>
  premise?: string
  explorer?: string
  explorerLabel?: string
  /** Additional outbound verification links (e.g. resolved ERC-8004 agent card). */
  links?: Array<{ label: string; href: string }>
  /** Parent planet link shown when inspecting a robot satellite. */
  parent?: { id: string; label: string }
  /** Orbiting ERC-8004 agent satellites shown when inspecting a DAO planet. */
  satellites?: Array<{ id: string; label: string; tokenId: string; bytesLabel: string }>
  constellation?: Constellation
  /** Fields that require the metadata index and are therefore unavailable. */
  pending?: string[]
  /** Where a reader acquires the gating asset. */
  acquire?: { href: string; venue: string }
  /** Deep link into the enrolment surface, focused on this community. */
  enrol?: string
}

/* ── Colour ─────────────────────────────────────────────────────────────────
   Constellations are tinted, but within a narrow range: the map should read as
   one instrument lit from one source, not a bag of coloured marbles. */
const CONSTELLATION_HUE: Record<Constellation, [number, number, number]> = {
  Lore: [1.0, 0.83, 0.0],
  Art: [1.0, 0.18, 0.58],
  Culture: [0.0, 0.9, 1.0],
  Governance: [0.47, 0.86, 0.0],
}

/** Neutral machined steel hue for ERC-8004 agent robots (built, not grown). */
export const ROBOT_STEEL_HUE: [number, number, number] = [0.58, 0.66, 0.76]

/* ── Scaling ────────────────────────────────────────────────────────────────
   Radius is proportional to the cube root of the measure, so a sphere's VOLUME
   tracks the value. Area-proportional scaling (sqrt) is correct for flat
   circles; using it on a sphere overstates large bodies badly. */
function volumetric(value: number, max: number, min = 0.62, span = 2.35): number {
  if (!Number.isFinite(value) || value <= 0 || max <= 0) return min
  return min + Math.cbrt(value / max) * span
}

function formatUsd(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'Not tracked'
  if (value >= 1e9) return `$${(value / 1e9).toFixed(2)}B`
  if (value >= 1e6) return `$${(value / 1e6).toFixed(value >= 1e7 ? 1 : 2)}M`
  if (value >= 1e3) return `$${(value / 1e3).toFixed(1)}K`
  return `$${value.toFixed(2)}`
}

function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  const exp = Math.min(units.length - 1, Math.floor(Math.log10(value) / 3))
  const scaled = value / 1000 ** exp
  return `${scaled.toFixed(scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2)} ${units[exp]}`
}

function formatSupply(supply: bigint | null, decimals: number | null): string {
  if (supply === null) return '—'
  const d = decimals ?? 0
  const whole = d > 0 ? supply / 10n ** BigInt(d) : supply
  return whole.toLocaleString('en-US')
}


/**
 * Contract names are frequently written as one CamelCase run
 * ("ForgottenRunesWizardsCult"). The name still comes live from the contract —
 * this only decides how it is typeset.
 */
function humanise(name: string): string {
  if (/\s/.test(name)) return name
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .trim()
}

/* ── DataDAO bodies ─────────────────────────────────────────────────────── */

export interface DaoInput {
  facts: Map<string, GateFacts>
  quotes: Map<string, MarketQuote>
  /** Real payer records from the Filecoin pin contracts. */
  uploaders: UploaderRecord[]
  /** Per-gate storage aggregates from Haven-tagged data sets. */
  daos?: DaoStorageRecord[]
  /** Cross-referenced ERC-8004 agents with Haven-tagged uploads. */
  agents?: AgentRecord[]
  /** Which measure sets the size of every body. */
  axis: Axis
}

function agentAttributionRow(
  totalBytes: number,
  totalUploaders: number,
  sats: GateAgentSatellite[],
): BodyDetail['rows'][number] {
  const agentBytes = sats.reduce((sum, s) => sum + s.bytes, 0)
  if (sats.length === 0) {
    return {
      label: 'ERC-8004 agents',
      value: `0 registered · ${totalUploaders} unregistered ${totalUploaders === 1 ? 'payer' : 'payers'} (${formatBytes(totalBytes)})`,
      note: 'All pinned bytes under this gate were paid by wallets without an ERC-8004 registration; counted in the DAO total with no robot.',
    }
  }
  const unregBytes = Math.max(0, totalBytes - agentBytes)
  const unregPayers = Math.max(0, totalUploaders - sats.length)
  const unregPart =
    unregPayers > 0 || unregBytes > 0
      ? ` · ${unregPayers} unregistered ${unregPayers === 1 ? 'payer' : 'payers'} (${formatBytes(unregBytes)})`
      : ' · 0 unregistered payers'
  return {
    label: 'ERC-8004 agents',
    value: `${sats.length} ${sats.length === 1 ? 'robot' : 'robots'} (${formatBytes(agentBytes)})${unregPart}`,
    note: `Breakdown of this community's pinned figure, not an addition to it. ${AGENT_ATTRIBUTION_CAVEAT}`,
  }
}

/**
 * Build robot satellite bodies for every DAO planet whose gate has uploads
 * paid by a registered ERC-8004 agent wallet.
 *
 * Sizing uses the same cube-root volumetric rule as planets: radius tracks
 * `cbrt(bytes)` so volume is proportional to bytes pinned for that DAO.
 */
export function buildRobotBodies(
  planets: Body[],
  satellitesByGate: Map<string, GateAgentSatellite[]>,
  maxDaoBytes: number,
): Body[] {
  const allSats = [...satellitesByGate.values()].flat()
  if (allSats.length === 0) return []
  const referenceMax = Math.max(1, maxDaoBytes, ...allSats.map((s) => s.bytes))
  const robots: Body[] = []

  for (const planet of planets) {
    if (planet.kind !== 'dao' || !planet.gate) continue
    const gate = planet.gate.toLowerCase()
    const sats = satellitesByGate.get(gate)
    if (!sats || sats.length === 0) continue

    const daoAgentBytes = sats.reduce((sum, s) => sum + s.bytes, 0)
    const planetRefs: NonNullable<BodyDetail['satellites']> = []

    sats.forEach((sat, slot) => {
      const id = `robot:${gate}:${sat.tokenId}`
      const label = sat.name ?? `Agent #${sat.tokenId}`
      const bytesLabel = formatBytes(sat.bytes)
      const radius = volumetric(sat.bytes, referenceMax, 0.17, 0.3)
      // Orbit clears the planet's surface, atmosphere, and pick target on both axes.
      const orbit = Math.max(planet.radius + 1.45, 2.25) + slot * 0.55
      const tokenSeed = (() => {
        try {
          return Number(BigInt(sat.tokenId) % 97n) * 0.064
        } catch {
          return slot * 0.9
        }
      })()

      const rows: BodyDetail['rows'] = [
        {
          label: 'ERC-8004 token',
          value: `#${sat.tokenId}`,
          mono: true,
          note: `Identity Registry ${ERC8004.identityRegistry} on ${ERC8004.chainName}`,
        },
        {
          label: 'Owner wallet',
          value: sat.owner,
          mono: true,
          note: "Uploads paid for by this agent's registered wallet",
        },
        {
          label: `Pinned for ${planet.label}`,
          value: bytesLabel,
          note: 'Breakdown of this community’s pinned storage — never added to Haven totals',
        },
        {
          label: 'Data sets',
          value: sat.dataSets.toLocaleString('en-US'),
          note: `Live Filecoin sets tagged source=haven and gate=${gate} where payer matches ownerOf(#${sat.tokenId})`,
        },
      ]

      if (sat.tokenURI) {
        rows.push({
          label: 'Agent card URI',
          value: sat.tokenURI,
          mono: true,
          note: sat.supportedTrust.length > 0
            ? `Trust models: ${sat.supportedTrust.join(', ')}`
            : 'Read from tokenURI(tokenId) on the ERC-8004 Identity Registry',
        })
      }

      if (sat.capabilities.length > 0 || sat.endpoints.length > 0) {
        const capValue =
          sat.capabilities.length > 0
            ? sat.capabilities.join(' · ')
            : sat.endpoints.map((e) => e.name).join(' · ')
        const endpointSummary = sat.endpoints
          .map((e) => (e.version ? `${e.name} v${e.version}` : e.name))
          .join(', ')
        rows.push({
          label: 'Card capabilities',
          value: capValue,
          mono: sat.capabilities.length > 0,
          note: endpointSummary ? `Endpoints: ${endpointSummary}` : 'Resolved from tokenURI card',
        })
      }

      rows.push({
        label: 'Attribution boundary',
        value: 'Paying wallet × mutable registry',
        note: AGENT_ATTRIBUTION_CAVEAT,
      })

      const links: NonNullable<BodyDetail['links']> = []
      if (sat.cardUrl) {
        links.push({ label: 'Inspect resolved agent card', href: sat.cardUrl })
      }
      links.push({ label: 'Owner wallet on Sepolia', href: ERC8004.addressExplorer(sat.owner) })

      planetRefs.push({ id, label, tokenId: sat.tokenId, bytesLabel })

      robots.push({
        id,
        kind: 'robot',
        gate,
        parentId: planet.id,
        accentHue: planet.hue,
        inclination: 0.46 + (slot % 2 === 0 ? 1 : -1) * 0.12,
        roll: slot * 0.62 - 0.22,
        label,
        sublabel: bytesLabel,
        radius,
        orbit,
        phase: (slot / Math.max(1, sats.length)) * Math.PI * 2 + 0.85 + tokenSeed,
        // Strictly slower than the parent planet's own orbital lane.
        speed: planet.speed * (0.68 / (1 + slot * 0.18)),
        elevation: 0,
        hue: ROBOT_STEEL_HUE,
        image: null,
        detail: {
          heading: label,
          eyebrow: `ERC-8004 Agent · #${sat.tokenId}`,
          rows,
          premise:
            sat.description ??
            `Registered ERC-8004 agent orbiting ${planet.label}. On-chain Filecoin Warm Storage payer records match this agent's owner wallet (${daoAgentBytes > 0 ? bytesLabel : '0 B'}).`,
          explorer: ERC8004.tokenExplorer(sat.tokenId),
          explorerLabel: `Verify ERC-8004 token #${sat.tokenId}`,
          links,
          parent: { id: planet.id, label: planet.label },
          constellation: planet.detail.constellation,
        },
      })
    })

    planet.detail.satellites = planetRefs
  }

  return robots
}

/**
 * THE COMMUNITIES
 *
 * One population, measured two ways. The axis control does not swap what is on
 * the map — it re-measures it, and the bodies spring to their new size in place.
 * That is the honest shape for this comparison: capitalisation and storage are
 * two facts about the same sixteen communities, and putting different populations
 * on the two axes would have implied they were alternatives rather than a pair.
 *
 * Storage providers deliberately do not appear. They supply the capacity; they do
 * not publish the archive, so sizing anything by provider would answer a question
 * about Filecoin rather than about the communities Haven serves.
 */
export function buildDaoBodies({ facts, quotes, uploaders: _uploaders, daos, agents, axis }: DaoInput): Body[] {
  const caps = GATES.map((gate) => quotes.get(gate.slug)?.marketCapUsd ?? 0)
  const maxCap = Math.max(1, ...caps)

  const storage = attributeByGate(daos ?? [])
  const satellitesByGate = agentsByGate(agents)
  const maxBytes = Math.max(1, ...GATES.map((gate) => storage.get(gate.slug)?.bytes ?? 0))

  // Distribute each constellation's members evenly around their own lane so no
  // two bodies in a lane ever occlude one another.
  const laneCounts = new Map<Constellation, number>()
  for (const gate of GATES) {
    laneCounts.set(gate.constellation, (laneCounts.get(gate.constellation) ?? 0) + 1)
  }
  const laneCursor = new Map<Constellation, number>()

  const planets: Body[] = GATES.map((gate) => {
    const fact = facts.get(gate.slug)
    const quote = quotes.get(gate.slug)
    const cap = quote?.marketCapUsd ?? null

    const count = laneCounts.get(gate.constellation) ?? 1
    const index = laneCursor.get(gate.constellation) ?? 0
    laneCursor.set(gate.constellation, index + 1)

    const orbit = LANE[gate.constellation]
    const chain = CHAINS[gate.chain]

    const rows: BodyDetail['rows'] = [
      {
        label: 'Gate',
        value: `Hold at least ${gate.threshold.toLocaleString('en-US')} ${fact?.symbol ?? gate.slug.toUpperCase()}`,
        note: 'The entire authorisation model',
      },
      { label: 'Contract', value: gate.address, mono: true, note: chain.name },
      {
        label: 'Capitalisation',
        value: formatUsd(cap),
        note: cap === null ? 'No market quote available' : 'Market source · price is not an on-chain fact',
      },
    ]

    if (quote?.floorUsd) {
      rows.push({ label: 'Floor', value: formatUsd(quote.floorUsd), note: 'Lowest listed' })
    } else if (quote?.priceUsd) {
      rows.push({ label: 'Price', value: formatUsd(quote.priceUsd), note: 'Per unit' })
    }

    rows.push({
      label: 'Supply',
      value: formatSupply(fact?.totalSupply ?? null, fact?.decimals ?? null),
      mono: true,
      note: 'Read live from the contract',
    })

    // ── The storage side ──
    const held = storage.get(gate.slug)
    const gateLower = gate.address.toLowerCase()
    const sats = satellitesByGate.get(gateLower) ?? []
    if (held) {
      rows.push({
        label: 'Pinned under proof',
        value: formatBytes(held.bytes),
        note: `Real sum over ${held.uploaders} uploader ${
          held.uploaders === 1 ? 'address' : 'addresses'
        } on data sets tagged gate=<this contract> — leaf count × 32 bytes from the pin contracts. ${ATTRIBUTION_CAVEAT}`,
      })
      rows.push({
        label: 'Data sets',
        value: held.dataSets.toLocaleString('en-US'),
        note: 'Live and proven on Filecoin',
      })
      rows.push(agentAttributionRow(held.bytes, held.uploaders, sats))
      rows.push({
        label: 'Provider relationships',
        value: held.providers.toLocaleString('en-US'),
        note: 'Distinct providers holding those sets. Providers supply capacity; they do not publish.',
      })
    } else {
      rows.push({
        label: 'Pinned under proof',
        value: '—',
        note: 'No uploader attributed to this community',
      })
    }

    return {
      id: gate.slug,
      kind: 'dao' as const,
      gate: gateLower,
      label: humanise(fact?.name ?? gate.slug),
      sublabel:
        axis === 'capitalisation' ? formatUsd(cap) : held ? formatBytes(held.bytes) : '—',
      radius:
        axis === 'capitalisation'
          ? volumetric(cap ?? 0, maxCap, 0.66, 2.5)
          : volumetric(held?.bytes ?? 0, maxBytes, 0.66, 2.5),
      orbit,
      phase: (index / count) * Math.PI * 2 + orbit * 0.21,
      // Kepler-ish: outer lanes turn more slowly. Not physics, but the eye reads
      // uniform angular speed across lanes as a carousel rather than a system.
      speed: 0.055 / Math.pow(orbit / LANE.Lore, 1.4),
      elevation: Math.sin(index * 1.7 + orbit) * 1.15,
      hue: CONSTELLATION_HUE[gate.constellation],
      image: quote?.image ?? null,
      detail: {
        heading: humanise(fact?.name ?? gate.slug),
        rows,
        premise: gate.premise,
        explorer: chain.explorerAddress(gate.address),
        constellation: gate.constellation,
        // The map should not be a dead end. A reader who has just found a
        // community here needs the two things the index cannot give them: where
        // to acquire the asset, and where to check whether they already qualify.
        acquire: acquireLink(gate),
        enrol: thresholdLink(gate),
        pending: ['The piece CIDs bound to its archive'],
      },
    }
  }).sort((a, b) => b.radius - a.radius)
  const robots = buildRobotBodies(planets, satellitesByGate, maxBytes)
  return [...planets, ...robots]
}

/* ── Provider bodies ────────────────────────────────────────────────────── */

/* ────────────────────────────────────────────────────────────────────────────
   STATIONS
   The four public networks Haven runs on, fixed at the outer edge and arranged
   like the blades of the mark.

   Stations are never sized. Their assets have prices, and those prices have no
   bearing on whether an archive holds — sizing them would make the map say
   something it has no business saying. A station is lit or unlit: it answers, or
   it does not.

   Each `id` matches a key returned by `pulseAll`, so liveness is measured in the
   reader's own browser rather than declared here. Arkiv is the only one that
   currently comes back dark.
   ──────────────────────────────────────────────────────────────────────────── */
export interface Station {
  /** Matches a ChainPulse key so the station is lit by a live probe. */
  id: string
  label: string
  role: string
  /** Angle on the outer ring, radians. */
  angle: number
  elevation: number
  hue: [number, number, number]
  /** Only used before the first probe returns. */
  operational: boolean
}

export const STATIONS: readonly Station[] = [
  {
    id: 'arkiv',
    label: 'Arkiv Network',
    role: 'Metadata Index',
    angle: Math.PI * 0.75,
    elevation: 2.4,
    hue: [0.36, 0.95, 0.55],
    operational: true,
  },
  {
    id: 'icp',
    label: 'DFINITY ICP',
    role: 'VetKD Keys',
    angle: Math.PI * 0.25,
    elevation: 3.1,
    hue: [0.58, 0.6, 0.98],
    operational: true,
  },
  {
    id: 'ethereum',
    label: 'Any EVM L2',
    role: 'Token Gates',
    angle: Math.PI * 1.75,
    elevation: -2.6,
    hue: [0.99, 0.75, 0.3],
    operational: true,
  },
  {
    id: 'filecoin',
    label: 'Filecoin',
    role: 'Encrypted Storage',
    angle: Math.PI * 1.25,
    elevation: -3.2,
    hue: [0.44, 0.86, 0.98],
    operational: true,
  },
]

/**
 * A body's position on its lane at time `t`, in seconds.
 *
 * Kept as a pure function of time rather than an accumulated rotation so that a
 * dropped frame, a backgrounded tab, or a camera that needs to know where a body
 * is *right now* all agree on the same answer.
 */
/**
 * Orbital inclination (radians) for a body, derived from its phase so it
 * is stable per body. Flat coplanar circles read as a diagram, not a
 * system; each orbit is tipped a little out of the plane.
 */
export function inclinationOf(body: Body): number {
  return body.inclination ?? Math.sin(body.phase * 2.7) * 0.3
}

/** Position at an absolute orbital angle, on the body's inclined plane. */
export function positionAtAngle(body: Body, angle: number): [number, number, number] {
  const incl = inclinationOf(body)
  const roll = body.roll ?? 0
  const xFlat = Math.cos(angle) * body.orbit
  const zFlat = Math.sin(angle) * body.orbit
  // Rotate the flat circle around the X axis by the inclination.
  const y1 = -zFlat * Math.sin(incl) + body.elevation * Math.cos(incl)
  const z1 = zFlat * Math.cos(incl) + body.elevation * Math.sin(incl)
  if (roll === 0) return [xFlat, y1, z1]
  const x = xFlat * Math.cos(roll) - y1 * Math.sin(roll)
  const y = xFlat * Math.sin(roll) + y1 * Math.cos(roll)
  return [x, y, z1]
}

export function positionAt(body: Body, t: number): [number, number, number] {
  return positionAtAngle(body, body.phase + t * body.speed)
}

export function axisLabel(axis: Axis): { title: string; measure: string; note: string } {
  return axis === 'capitalisation'
    ? {
        title: 'Capitalisation',
        measure: 'Sixteen candidate communities, sized by the market value of the asset that gates them',
        note: 'Supply from the contract, price from the market. Infrastructure assets are excluded — their price has no bearing on whether an archive holds.',
      }
    : {
        title: 'Storage on Filecoin',
        measure: 'Communities sized by the bytes pinned under proof for them on Filecoin Onchain Cloud',
        note: `Read live from the Filecoin Warm Storage contracts on FEVM: data sets stamped with each community's gate contract, leaf by leaf — what a community has stored, not what a provider holds. ${ATTRIBUTION_CAVEAT}`,
      }
}

/* ── Live Arkiv gate bodies ─────────────────────────────────────────────── */

export interface LiveGate {
  gate: string
  chain: number
  entities: number
  groups: Record<string, number>
  threshold: number | string | null
  name: string | null
  symbol: string | null
  /** Icon resolved from the token contract at capture time, or null. */
  image?: string | null
  /** Market capitalisation (USD) at capture time; null when not trading. */
  marketCapUsd?: number | null
}

const CHAIN_NAME: Record<number, string> = {
  1: 'Ethereum', 8453: 'Base', 10: 'OP Mainnet', 11155111: 'Ethereum Sepolia',
}
const CHAIN_EXPLORER: Record<number, string> = {
  1: 'https://etherscan.io/address/', 8453: 'https://basescan.org/address/',
  10: 'https://optimistic.etherscan.io/address/', 11155111: 'https://sepolia.etherscan.io/address/',
}

/**
 * The map's real population: contracts actually posting Haven entities on
 * Arkiv right now (lazy-loaded in the browser by src/lib/arkiv-live.ts). Storage sizing
 * joins the Filecoin per-gate aggregates by contract address; the
 * capitalisation axis sizes by entities posted, since a testnet gate token
 * has no market to capitalise — the panel says so.
 */
export function buildLiveGateBodies(
  liveGates: LiveGate[],
  daos: DaoStorageRecord[] | undefined,
  axis: Axis,
  agents?: AgentRecord[],
  quotes?: Map<string, MarketQuote>,
): Body[] {
  const storageByGate = new Map((daos ?? []).map((d) => [d.gate.toLowerCase(), d]))
  const satellitesByGate = agentsByGate(agents)
  // Union: a gate with Haven-tagged Filecoin sets but no Arkiv entities yet
  // is still part of the protocol's storage reality, so it gets a body too.
  const known = new Set(liveGates.map((g) => g.gate.toLowerCase()))
  const filecoinOnly: LiveGate[] = (daos ?? [])
    .filter((d) => !known.has(d.gate.toLowerCase()))
    .map((d) => {
      const sample = GATES.find((g) => g.address.toLowerCase() === d.gate.toLowerCase())
      const quote = sample ? quotes?.get(sample.slug) : undefined
      return {
        gate: d.gate.toLowerCase(),
        chain: sample ? CHAINS[sample.chain].id : 0,
        entities: 0,
        groups: {},
        threshold: sample?.threshold ?? null,
        name: sample
          ? sample.slug
              .split('-')
              .map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : ''))
              .join(' ')
          : null,
        symbol: null,
        image: quote?.image ?? null,
        marketCapUsd: quote?.marketCapUsd ?? null,
      }
    })
  liveGates = [...liveGates, ...filecoinOnly]
  const maxBytes = Math.max(1, ...liveGates.map((g) => Number(storageByGate.get(g.gate.toLowerCase())?.bytes ?? 0)))
  const maxCap = Math.max(1, ...liveGates.map((g) => g.marketCapUsd ?? 0))
  const LIVE_LANES = [LANE.Lore, LANE.Art, LANE.Culture, LANE.Governance]
  const planets: Body[] = liveGates.map((g, index) => {
    const gateLower = g.gate.toLowerCase()
    const held = storageByGate.get(gateLower)
    const sats = satellitesByGate.get(gateLower) ?? []
    const orbit = LIVE_LANES[index % LIVE_LANES.length]!
    const groupLabel = (k: string) =>
      k.includes('.video') ? 'videos' : k.includes('.audio') ? 'audio files' : k.includes('.file') ? 'files' : k
    const groups = Object.entries(g.groups).map(([k, v]) => `${v} ${groupLabel(k)}`).join(' · ')
    const rows: BodyDetail['rows'] = [
      { label: 'Contract', value: g.gate, mono: true, note: CHAIN_NAME[g.chain] ?? `Chain ${g.chain}` },
      { label: 'Capitalisation', value: formatUsd(g.marketCapUsd ?? 0), note: g.marketCapUsd ? 'Market source · price is not an on-chain fact' : 'Not trading — capitalisation is zero' },
      { label: 'Posted on Arkiv', value: g.entities.toLocaleString('en-US'), note: groups || 'Stored on Filecoin; nothing posted on Arkiv yet' },
      { label: 'Gate threshold', value: String(g.threshold ?? '—'), note: 'Read from the entities themselves' },
      held
        ? { label: 'Pinned under proof', value: formatBytes(Number(held.bytes)), note: `Across ${held.dataSets} stored ${held.dataSets === 1 ? 'data set' : 'data sets'} on Filecoin, each marked with this contract as its community tag` }
        : { label: 'Pinned under proof', value: '—', note: 'Nothing stored under this contract on Filecoin yet' },
    ]
    if (held) {
      rows.push(agentAttributionRow(Number(held.bytes), held.uploaders, sats))
    }
    return {
      id: g.gate,
      kind: 'dao' as const,
      gate: gateLower,
      label: g.name ?? g.gate.slice(0, 10) + '…',
      sublabel: axis === 'storage' ? (held ? formatBytes(Number(held.bytes)) : '—') : formatUsd(g.marketCapUsd ?? 0),
      radius: axis === 'storage'
        ? volumetric(Number(held?.bytes ?? 0), maxBytes, 0.66, 2.5)
        : volumetric(g.marketCapUsd ?? 0, maxCap, 0.66, 2.5),
      orbit,
      phase: (index / Math.max(1, liveGates.length)) * Math.PI * 2 + 1.1,
      speed: 0.055 / Math.pow(orbit / LANE.Lore, 1.4),
      elevation: Math.sin(index * 1.7) * 1.15,
      hue: CONSTELLATION_HUE.Culture,
      image: g.image ?? null,
      detail: {
        heading: g.name ?? g.gate,
        rows,
        explorer: g.chain ? (CHAIN_EXPLORER[g.chain] ?? 'https://etherscan.io/address/') + g.gate : undefined,
      },
    }
  }).sort((a, b) => b.radius - a.radius)
  const robots = buildRobotBodies(planets, satellitesByGate, maxBytes)
  return [...planets, ...robots]
}
