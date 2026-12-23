import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Scene from './Scene.tsx'
import {
  buildDaoBodies,
  buildLiveGateBodies,
  type LiveGate,
  CONSTELLATIONS,
  axisLabel,
  type Axis,
  type Body,
  type Constellation,
} from '../../../lib/atlas.ts'
import type { AgentRecord, DaoStorageRecord, GatePayerRecord } from '../../../lib/attribution.ts'
import { readGateFacts, pulseAll, pendingPulses, type ChainPulse, type GateFacts } from '../../../lib/live.ts'
import { loadLiveArkivGates, type ArkivLiveSnapshot } from '../../../lib/arkiv-live.ts'
import { loadLiveHavenStorage } from '../../../lib/storage-live.ts'
import { loadLiveAgentsForDaos } from '../../../lib/agents-live.ts'
import {
  fetchTokenQuotes,
  indexQuotes,
  lazyLoadCollectionQuotes,
  type MarketQuote,
} from '../../../lib/market.ts'
import { bytesInline, integer } from '../../../lib/format.ts'
import { currentNetwork, onNetworkChange, type Network } from '../../../lib/network.ts'

/**
 * THE ATLAS
 *
 * The consumer entry point. A reader who knows nothing about the protocol should
 * be able to arrive here, read three sentences, and understand what they are
 * looking at — and a reader who knows everything should be able to click through
 * to a block explorer and check it.
 *
 * The axis control does not rescale one population; it swaps which population is
 * on the map. That is the honest design, because storage and capitalisation
 * measure different things about different entities, and the thing that would
 * join them is the metadata index — which is not operational.
 */

interface UploaderRow {
  uploader: string
  bytes: string
  dataSets: number
  providers: number
  share: number
}

interface Deployment {
  uploaders: UploaderRow[]
  daos?: Array<{
    gate: string
    bytes: string
    dataSets: number
    uploaders: number
    providers: number
    payers?: GatePayerRecord[]
  }>
  agents?: AgentRecord[]
  chainLabel: string
  storage: {
    totalBytes: string
    liveDataSets: number
    providerCount: number
    blockNumber: string
    capturedAt: string
    usdfcEscrowed: string
    usdfcDecimals: number
    usdfcSymbol: string
    attributedBytes: string
    unattributedBytes: string
    unattributedDataSets: number
    uploaderCount: number
  }
}

interface Props {
  /** Optional preloaded deployments; omitted when lazy-loading everything live in the browser. */
  deployments?: Record<Network, Deployment>
  collectionQuotes?: MarketQuote[]
  /** Optional preloaded Arkiv gates; omitted when lazy-loading live from Arkiv JSON-RPC. */
  arkivGates?: LiveGate[]
}

const AXES: Array<{ id: Axis; label: string; key: string }> = [
  { id: 'capitalisation', label: 'Capitalisation', key: '1' },
  { id: 'storage', label: 'Storage', key: '2' },
]

function formatUnits(value: string, decimals: number): string {
  try {
    const raw = BigInt(value)
    return (raw / 10n ** BigInt(decimals)).toLocaleString('en-US')
  } catch {
    return '—'
  }
}

export default function Atlas({
  deployments: initialDeployments,
  collectionQuotes = [],
  arkivGates: initialArkivGates,
}: Props) {
  /* ── Which deployment is on screen ──────────────────────────────────────
     Switching re-queries or reads the IndexedDB-cached snapshot for the active
     Filecoin deployment without any build-time JSON bundle. */
  const [network, setNetwork] = useState<Network>('devnet')

  // Rabdi mainnet target: one year out (22 Dec 2027, UTC). A stated
  // target date, not a measured one — the label says "target" so nobody
  // reads it as a chain-reported launch.
  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  const rabdiMainnetAt = Date.UTC(2027, 11, 22)
  const countdown = (() => {
    const diff = Math.max(0, rabdiMainnetAt - nowMs)
    const d = Math.floor(diff / 86_400_000)
    const h = Math.floor((diff % 86_400_000) / 3_600_000)
    const m = Math.floor((diff % 3_600_000) / 60_000)
    const s = Math.floor((diff % 60_000) / 1000)
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${d}d ${pad(h)}:${pad(m)}:${pad(s)}`
  })()

  useEffect(() => {
    setNetwork(currentNetwork())
    return onNetworkChange(setNetwork)
  }, [])

  const [liveArkiv, setLiveArkiv] = useState<ArkivLiveSnapshot | null>(null)
  const [arkivSettled, setArkivSettled] = useState<boolean>(() => Boolean(initialArkivGates))
  const [liveStorage, setLiveStorage] = useState<
    Record<Network, { daos: DaoStorageRecord[]; scanning: boolean }>
  >(() => ({
    mainnet: { daos: initialDeployments?.mainnet?.daos ?? [], scanning: !initialDeployments },
    devnet: { daos: initialDeployments?.devnet?.daos ?? [], scanning: !initialDeployments },
  }))
  const [liveAgents, setLiveAgents] = useState<Record<Network, AgentRecord[]>>(() => ({
    mainnet: initialDeployments?.mainnet?.agents ?? [],
    devnet: initialDeployments?.devnet?.agents ?? [],
  }))

  const arkivGates = liveArkiv?.gates ?? initialArkivGates
  const havenDaos = liveStorage[network].daos
  const activeAgents = liveAgents[network]
  const storageScanning = liveStorage[network].scanning
  const havenBytes = havenDaos.reduce((sum, d) => sum + Number(d.bytes), 0)
  const havenSets = havenDaos.reduce((sum, d) => sum + d.dataSets, 0)
  const havenGateCount = new Set(havenDaos.map((d) => d.gate.toLowerCase())).size
  const arkivEntityCount =
    liveArkiv?.totalEntities ?? (arkivGates ?? []).reduce((sum, g) => sum + g.entities, 0)
  const uploaders: UploaderRow[] = initialDeployments?.[network]?.uploaders ?? []

  const [axis, setAxis] = useState<Axis>('capitalisation')
  const [facts, setFacts] = useState<Map<string, GateFacts>>(new Map())
  const [quotes, setQuotes] = useState<Map<string, MarketQuote>>(() => indexQuotes(collectionQuotes))
  const [pulses, setPulses] = useState<ChainPulse[]>(() => pendingPulses())
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [filter, setFilter] = useState<Constellation | null>(null)
  const [hover, setHover] = useState<{ body: Body; x: number; y: number } | null>(null)
  const [query, setQuery] = useState('')
  const [briefed, setBriefed] = useState(true)
  const [quality, setQuality] = useState<'high' | 'low'>('high')
  const [ready, setReady] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLOListElement>(null)

  /* ── First run: the brief ───────────────────────────────────────────────
     Shown once. A map like this is illegible without three sentences of
     orientation, and hiding that behind a help icon is a failure of nerve. */
  useEffect(() => {
    try {
      setBriefed(localStorage.getItem('haven:atlas-briefed') === 'true')
    } catch {
      setBriefed(false)
    }
    const saveData =
      (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData ?? false
    if (saveData || matchMedia('(prefers-reduced-motion: reduce)').matches) setQuality('low')
  }, [])

  const dismissBrief = () => {
    setBriefed(true)
    try {
      localStorage.setItem('haven:atlas-briefed', 'true')
    } catch {}
  }

  /* ── Runtime lazy-loading: Arkiv gates & SWR market quotes ──────────── */
  useEffect(() => {
    const ctrl = new AbortController()

    loadLiveArkivGates({
      signal: ctrl.signal,
      onUpdate: (snap) => {
        if (!ctrl.signal.aborted) {
          setLiveArkiv(snap)
          setArkivSettled(true)
          setReady(true)
        }
      },
    }).finally(() => {
      if (!ctrl.signal.aborted) setArkivSettled(true)
    })

    void lazyLoadCollectionQuotes({
      signal: ctrl.signal,
      onQuote: (quote) => {
        if (ctrl.signal.aborted) return
        setQuotes((current) => {
          const merged = new Map(current)
          merged.set(quote.slug, quote)
          return merged
        })
      },
    })

    return () => ctrl.abort()
  }, [])

  /* ── Runtime lazy-loading: Filecoin Warm Storage Haven sets ─────────── */
  const publishersKey = useMemo(
    () => (liveArkiv?.publishers ?? []).slice().sort().join(','),
    [liveArkiv?.publishers],
  )

  useEffect(() => {
    const ctrl = new AbortController()
    const storageNet = network === 'devnet' ? 'calibration' : 'mainnet'
    const publishers = publishersKey ? publishersKey.split(',') : []

    void loadLiveHavenStorage(storageNet, {
      publishers,
      signal: ctrl.signal,
      onUpdate: (snap) => {
        if (ctrl.signal.aborted) return
        setLiveStorage((prev) => ({
          ...prev,
          [network]: { daos: snap.daos, scanning: snap.scanning },
        }))
        setReady(true)
      },
    })

    return () => ctrl.abort()
  }, [network, publishersKey])

  /* ── Runtime lazy-loading: Sepolia ERC-8004 agent cross-reference ───── */
  const daosSignature = useMemo(
    () =>
      havenDaos
        .map(
          (d) =>
            `${d.gate}:${d.bytes}:${(d.payers ?? []).map((p) => `${p.payer}=${p.bytes}`).join('&')}`,
        )
        .join('|'),
    [havenDaos],
  )

  useEffect(() => {
    const ctrl = new AbortController()
    void loadLiveAgentsForDaos(havenDaos, {
      signal: ctrl.signal,
      onUpdate: (agents) => {
        if (!ctrl.signal.aborted) {
          setLiveAgents((prev) => ({ ...prev, [network]: agents }))
        }
      },
    })
    return () => ctrl.abort()
  }, [network, daosSignature])

  /* ── Live reads ─────────────────────────────────────────────────────────
     Gate facts and token quotes on mount; network pulses on an interval. */
  useEffect(() => {
    let cancelled = false

    readGateFacts().then((next) => {
      if (!cancelled) {
        setFacts(next)
        setReady(true)
      }
    })

    fetchTokenQuotes().then((tokenQuotes) => {
      if (cancelled || tokenQuotes.length === 0) return
      setQuotes((current) => {
        const merged = new Map(current)
        for (const quote of tokenQuotes) merged.set(quote.slug, quote)
        return merged
      })
    })

    const runPulses = async () => {
      const next = await pulseAll(network === 'devnet' ? 'filecoinCalibration' : 'filecoin')
      // The station is keyed 'filecoin' on the map whichever deployment answers,
      // so the probe's key is normalised rather than leaving the station unlit.
      if (!cancelled) {
        setPulses(next.map((pulse) => (pulse.key === 'filecoinCalibration' ? { ...pulse, key: 'filecoin' } : pulse)))
      }
    }
    runPulses()
    const interval = window.setInterval(runPulses, 20_000)

    // If gate facts are slow, reveal the scene anyway rather than holding a
    // blank stage — bodies fill in as data lands.
    const reveal = window.setTimeout(() => !cancelled && setReady(true), 2_400)

    return () => {
      cancelled = true
      clearInterval(interval)
      clearTimeout(reveal)
    }
  }, [network])

  // The selection survives an axis change — it is the same community either way,
  // and watching a body resize while its inspector updates is the whole point of
  // having two measures. The hover does NOT survive: the tooltip was captured
  // against the old measure and the pointer has not moved since, so leaving it up
  // shows a stale figure attached to a body that just changed size.
  useEffect(() => {
    setHover(null)
  }, [axis])

  /* ── Keep the index and the map in agreement ────────────────────────────
     Selecting a body on the map marks its row current, but the roster scrolls —
     so the row that just became current is often out of sight. Bringing it into
     view is what makes the two views read as one instrument rather than two
     panels that happen to share data. */
  useEffect(() => {
    if (!selectedId) return
    const row = listRef.current?.querySelector<HTMLElement>(`[data-body='${selectedId}']`)
    if (!row) return
    row.scrollIntoView({
      block: 'nearest',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }, [selectedId])

  // The same sixteen communities on both axes. Switching the axis re-measures
  // them rather than replacing them, so a body keeps its identity, its artwork
  // and its lane, and only its size changes.
  const bodies = useMemo(
    () =>
      arkivGates && arkivGates.length > 0
        ? buildLiveGateBodies(arkivGates, havenDaos, axis, activeAgents, quotes)
        : !arkivSettled && havenDaos.length === 0
          ? []
          : havenDaos.length > 0 && (!arkivGates || arkivGates.length === 0)
            ? buildLiveGateBodies([], havenDaos, axis, activeAgents, quotes)
            : buildDaoBodies({
                facts,
                quotes,
                uploaders,
                daos: havenDaos,
                agents: activeAgents,
                axis,
              }),
    [facts, quotes, uploaders, havenDaos, activeAgents, arkivGates, arkivSettled, axis],
  )

  const { visiblePlanets, visibleRobotsByParent, visible, visibleRobotCount } = useMemo(() => {
    const planets = bodies.filter((b) => b.kind !== 'robot')
    const allRobotsByParent = new Map<string, Body[]>()
    for (const b of bodies) {
      if (b.kind !== 'robot' || !b.parentId) continue
      const list = allRobotsByParent.get(b.parentId) ?? []
      list.push(b)
      allRobotsByParent.set(b.parentId, list)
    }

    const constellationFiltered = filter
      ? planets.filter((body) => body.detail.constellation === filter)
      : planets

    const q = query.trim().toLowerCase()
    const matchesQuery = (b: Body) =>
      b.label.toLowerCase().includes(q) ||
      b.sublabel.toLowerCase().includes(q) ||
      (b.gate?.toLowerCase().includes(q) ?? false) ||
      b.detail.rows.some((r) => r.value.toLowerCase().includes(q))

    const keptPlanets: Body[] = []
    const keptRobots = new Map<string, Body[]>()
    let robotTotal = 0

    for (const planet of constellationFiltered) {
      const sats = allRobotsByParent.get(planet.id) ?? []
      if (!q) {
        keptPlanets.push(planet)
        if (sats.length > 0) keptRobots.set(planet.id, sats)
        robotTotal += sats.length
        continue
      }
      const planetHit = matchesQuery(planet)
      const matchingSats = sats.filter(matchesQuery)
      if (planetHit || matchingSats.length > 0) {
        keptPlanets.push(planet)
        const chosenSats = planetHit ? sats : matchingSats
        if (chosenSats.length > 0) keptRobots.set(planet.id, chosenSats)
        robotTotal += chosenSats.length
      }
    }

    const flat = keptPlanets.flatMap((p) => [p, ...(keptRobots.get(p.id) ?? [])])
    return {
      visiblePlanets: keptPlanets,
      visibleRobotsByParent: keptRobots,
      visible: flat,
      visibleRobotCount: robotTotal,
    }
  }, [bodies, filter, query])

  const selected = useMemo(
    () => bodies.find((body) => body.id === selectedId) ?? null,
    [bodies, selectedId],
  )

  const operational = useMemo(() => {
    const map: Record<string, boolean> = {}
    for (const pulse of pulses) {
      map[pulse.key] = pulse.health === 'live' || pulse.health === 'slow'
    }
    return map
  }, [pulses])

  const arkiv = pulses.find((pulse) => pulse.key === 'arkiv')
  const answering = pulses.filter((p) => p.health === 'live' || p.health === 'slow').length

  /* ── Keyboard ───────────────────────────────────────────────────────────── */
  const cycle = useCallback(
    (direction: 1 | -1) => {
      if (visible.length === 0) return
      const index = visible.findIndex((body) => body.id === selectedId)
      const next = index === -1 ? 0 : (index + direction + visible.length) % visible.length
      setSelectedId(visible[next]?.id ?? null)
    },
    [visible, selectedId],
  )

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA'

      if (event.key === 'Escape') {
        if (typing) {
          setQuery('')
          searchRef.current?.blur()
        } else {
          setSelectedId(null)
        }
        return
      }
      if (typing) return

      if (event.key === '/') {
        event.preventDefault()
        searchRef.current?.focus()
        return
      }
      if (event.key === '1') setAxis('capitalisation')
      if (event.key === '2') setAxis('storage')
      if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
        event.preventDefault()
        cycle(1)
      }
      if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
        event.preventDefault()
        cycle(-1)
      }
    }

    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [cycle])

  /* ── Selection ───────────────────────────────────────────────────────────
     One handler for both routes in. Clicking a body on the map and clicking its
     row in the index are the same act and must behave identically, toggle
     included — otherwise the map and the list disagree about what a click means. */
  const select = useCallback((id: string | null) => {
    setSelectedId((current) => (id === null || current === id ? null : id))
  }, [])

  const meta = arkivGates && arkivGates.length > 0 && axis === 'capitalisation'
    ? { title: 'Capitalisation', measure: 'Live gate contracts, sized by the market capitalisation of the token that gates them', note: 'A gate token that is not trading has zero capitalisation and sits at minimum size — that is the honest figure, not a missing one. What these contracts have published lives on Filecoin; switch to Storage on Filecoin to size by bytes pinned under proof.' }
    : axisLabel(axis)

  return (
    <div className="atlas" data-axis={axis}>
      {/* ── The stage ─────────────────────────────────────────────────────── */}
      <div className="atlas-stage stage-interactive">
        <Scene
          bodies={visible}
          axis={axis}
          selectedId={selectedId}
          filter={filter}
          operational={operational}
          showLattice
          onHover={(body, client) =>
            setHover(body && client ? { body, x: client.x, y: client.y } : null)
          }
          onSelect={(body) => select(body?.id ?? null)}
          quality={quality}
        />
        <div className="stage-placeholder" data-ready={ready ? 'true' : 'false'} aria-hidden="true" />
      </div>

      {/* ── Tooltip ───────────────────────────────────────────────────────── */}
      {hover && (
        <div
          className="atlas-tip"
          style={{ left: `${hover.x}px`, top: `${hover.y}px` }}
          role="presentation"
        >
          <span className="atlas-tip-name">{hover.body.label}</span>
          <span className="atlas-tip-measure">{hover.body.sublabel}</span>
          {(hover.body.detail.eyebrow ?? hover.body.detail.constellation) && (
            <span className="label atlas-tip-constellation">
              {hover.body.detail.eyebrow ?? hover.body.detail.constellation}
            </span>
          )}
        </div>
      )}

      <div className="atlas-left-rail">
      {/* ── Axis control ──────────────────────────────────────────────────── */}
      <div className="atlas-axis-control glass">
        <div className="atlas-axis-tabs" role="group" aria-label="Measure">
          {AXES.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className="atlas-axis-tab"
              aria-pressed={axis === entry.id}
              onClick={() => setAxis(entry.id)}
            >
              <span className="atlas-axis-label">{entry.label}</span>
              <kbd className="atlas-key">{entry.key}</kbd>
            </button>
          ))}
        </div>
        <p className="atlas-axis-measure">{meta.measure}</p>
        <p className="atlas-axis-note">{meta.note}</p>
      </div>

      {/* ── Index: the accessible path to every body ─────────────────────── */}
      <aside className="atlas-index glass" aria-label="Bodies on the map">
        <header className="atlas-index-head">
          <span className="label label-seal">
            {arkivGates && arkivGates.length > 0 ? 'Live gates' : 'Candidate gates'}
          </span>
          <span className="label atlas-index-count">
            {visiblePlanets.length}
            {visibleRobotCount > 0
              ? ` · ${visibleRobotCount} ${visibleRobotCount === 1 ? 'robot' : 'robots'}`
              : ''}
          </span>
        </header>

        <div className="atlas-search">
          <input
            ref={searchRef}
            type="search"
            value={query}
            placeholder="Search"
            aria-label="Search bodies"
            onChange={(event) => setQuery(event.target.value)}
          />
          <kbd className="atlas-key">/</kbd>
        </div>

        {(
          <div className="atlas-filters" role="group" aria-label="Constellation">
            <button
              type="button"
              className="atlas-filter"
              aria-pressed={filter === null}
              onClick={() => setFilter(null)}
            >
              All
            </button>
            {CONSTELLATIONS.map((constellation) => (
              <button
                key={constellation}
                type="button"
                className="atlas-filter"
                aria-pressed={filter === constellation}
                onClick={() => setFilter(filter === constellation ? null : constellation)}
              >
                {constellation}
              </button>
            ))}
          </div>
        )}

        <ol className="atlas-list" ref={listRef}>
          {visiblePlanets.map((body, index) => {
            const sats = visibleRobotsByParent.get(body.id) ?? []
            return (
              <li key={body.id}>
                <button
                  type="button"
                  className="atlas-list-item"
                  data-body={body.id}
                  aria-current={selectedId === body.id}
                  onClick={() => select(body.id)}
                  onPointerEnter={(event) =>
                    setHover({ body, x: event.clientX, y: event.clientY })
                  }
                  onPointerLeave={() => setHover(null)}
                >
                  <span className="atlas-list-rank">{index + 1}</span>
                  <span className="atlas-list-name">{body.label}</span>
                  <span className="atlas-list-measure">{body.sublabel}</span>
                </button>
                {sats.map((robot) => (
                  <button
                    key={robot.id}
                    type="button"
                    className="atlas-list-item atlas-list-satellite"
                    data-body={robot.id}
                    aria-current={selectedId === robot.id}
                    onClick={() => select(robot.id)}
                    onPointerEnter={(event) =>
                      setHover({ body: robot, x: event.clientX, y: event.clientY })
                    }
                    onPointerLeave={() => setHover(null)}
                  >
                    <span className="atlas-list-rank atlas-list-bot-tag" aria-hidden="true">↳</span>
                    <span className="atlas-list-name">
                      {robot.label}
                      <span className="atlas-list-bot-badge">ERC-8004</span>
                    </span>
                    <span className="atlas-list-measure">{robot.sublabel}</span>
                  </button>
                ))}
              </li>
            )
          })}
          {visiblePlanets.length === 0 && (
            <li className="atlas-list-empty">Nothing matches that search.</li>
          )}
        </ol>
      </aside>
      </div>

      {/* ── Inspector ─────────────────────────────────────────────────────── */}
      {selected && (
        <aside className="atlas-inspector glass" aria-label={`${selected.label} detail`}>
          <header className="atlas-inspector-head">
            <div>
              {(selected.detail.eyebrow ?? selected.detail.constellation) && (
                <span className="label label-seal">
                  {selected.detail.eyebrow ?? selected.detail.constellation}
                </span>
              )}
              <h2 className="atlas-inspector-title">{selected.detail.heading}</h2>
            </div>
            <button
              type="button"
              className="atlas-close"
              onClick={() => setSelectedId(null)}
              aria-label="Close"
            >
              <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
                <path d="M1.5 1.5L9.5 9.5M9.5 1.5L1.5 9.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          </header>

          {selected.detail.premise && <p className="atlas-premise">{selected.detail.premise}</p>}

          {selected.detail.parent && (
            <button
              type="button"
              className="atlas-parent-jump"
              onClick={() => setSelectedId(selected.detail.parent!.id)}
            >
              <span className="label">Orbiting community</span>
              <span className="atlas-parent-jump-name">{selected.detail.parent.label} →</span>
            </button>
          )}

          <dl className="atlas-rows">
            {selected.detail.rows.map((row) => (
              <div className="atlas-row" key={row.label}>
                <dt className="label">{row.label}</dt>
                <dd className={row.mono ? 'atlas-row-value addr' : 'atlas-row-value'}>{row.value}</dd>
                {row.note && <dd className="atlas-row-note">{row.note}</dd>}
              </div>
            ))}
          </dl>

          {selected.detail.satellites && selected.detail.satellites.length > 0 && (
            <div className="atlas-satellites">
              <span className="label label-seal">Orbiting ERC-8004 agent robots</span>
              <ul className="atlas-satellites-list">
                {selected.detail.satellites.map((sat) => (
                  <li key={sat.id}>
                    <button
                      type="button"
                      className="atlas-satellite-btn"
                      onClick={() => setSelectedId(sat.id)}
                    >
                      <span className="atlas-satellite-name">
                        {sat.label} <span className="atlas-satellite-token">#{sat.tokenId}</span>
                      </span>
                      <span className="atlas-list-measure">{sat.bytesLabel}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {selected.detail.pending && selected.detail.pending.length > 0 && (
            <div className="atlas-pending">
              <span className="label">Indexed on Arkiv Network (Rabdi)</span>
              <ul>
                {selected.detail.pending.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <p className="atlas-pending-note">
                {arkiv?.note ??
                  'Arkiv Network indexes entity records and binds Filecoin CIDs to token gates.'}
              </p>
            </div>
          )}

          {/* Outbound. The Atlas answers "who is here"; these answer "and what
              do I do about it" — acquire the asset, or check whether the address
              already clears the gate. */}
          {(selected.detail.acquire || selected.detail.enrol) && (
            <div className="atlas-onward">
              {selected.detail.enrol && (
                <a className="atlas-enrol" href={selected.detail.enrol}>
                  Check if you already qualify
                  <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true">
                    <path d="M2 8h11M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" />
                  </svg>
                </a>
              )}
              {selected.detail.acquire && (
                <a
                  className="atlas-acquire"
                  href={selected.detail.acquire.href}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  Acquire on {selected.detail.acquire.venue}
                  <span aria-hidden="true"> ↗</span>
                </a>
              )}
            </div>
          )}

          {(selected.detail.explorer || (selected.detail.links && selected.detail.links.length > 0)) && (
            <div className="atlas-links">
              {selected.detail.explorer && (
                <a
                  className="atlas-verify"
                  href={selected.detail.explorer}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  {selected.detail.explorerLabel ?? 'Verify on the explorer'}
                  <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true">
                    <path d="M2 8h11M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" />
                  </svg>
                </a>
              )}
              {selected.detail.links?.map((link) => (
                <a
                  key={link.href}
                  className="atlas-acquire"
                  href={link.href}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  {link.label}
                  <span aria-hidden="true"> ↗</span>
                </a>
              ))}
            </div>
          )}
        </aside>
      )}

      {/* ── Telemetry strip ───────────────────────────────────────────────── */}
      <footer className="atlas-telemetry glass">
        <div className="atlas-telemetry-storage">
          <span className="label label-seal">
            Haven under proof · {network === 'devnet' ? 'Calibration' : 'Mainnet'}
          </span>
          {/* Haven protocol metrics only, calculated in the frontend from
              the gate-tagged Filecoin sets (source=haven + gate=<contract>)
              and the live Arkiv gate capture. Other networks' block heights
              and Filecoin's network-wide totals are not Haven metrics, so
              they are not reported here; the stations are still probed for
              the answering count on the right. */}
          <span className="atlas-telemetry-figure">{bytesInline(havenBytes)}</span>
          <span className="atlas-telemetry-note">
            {integer(havenSets)} stored {havenSets === 1 ? 'data set' : 'data sets'} ·{' '}
            {integer(havenGateCount)} {havenGateCount === 1 ? 'community' : 'communities'} ·{' '}
            {integer(arkivEntityCount)} posts on Arkiv
            {storageScanning ? ' · syncing live…' : ''}
          </span>
        </div>

        <div className="atlas-telemetry-state">
          <span className="label">Rabdi mainnet target · {countdown}</span>
          <span className={`pip ${answering === 0 ? 'pip-idle' : ''}`} aria-hidden="true" />
          <span className="label">{answering}/{pulses.length} answering</span>
        </div>
      </footer>

      {/* ── The brief ─────────────────────────────────────────────────────── */}
      {!briefed && (
        <div className="atlas-brief-scrim" role="dialog" aria-modal="true" aria-labelledby="brief-title">
          <div className="atlas-brief">
            <span className="label label-seal">Reading the index</span>
            <h2 className="atlas-brief-title" id="brief-title">
              Three things and you can read the whole map.
            </h2>
            <ol className="atlas-brief-list">
              <li>
                <span className="folio">1</span>
                <p>
                  <strong>Every body is a community.</strong> Sixteen candidate keys — real
                  contracts whose holders could open an archive. The same sixteen appear on both
                  axes; the axis control re-measures them rather than replacing them, so a body keeps
                  its identity and only changes size.
                </p>
              </li>
              <li>
                <span className="folio">2</span>
                <p>
                  <strong>Size is the measure, and only the measure.</strong> Volume tracks the value —
                  market capitalisation on one axis, bytes pinned under proof on the other. The four
                  outer stations are infrastructure; they are never sized, because the price of a
                  network has nothing to do with whether an archive holds. Storage providers are not
                  bodies either: they supply the capacity, they do not publish the archive.
                </p>
              </li>
              <li>
                <span className="folio">3</span>
                <p>
                  <strong>Every network is probed live in your browser.</strong> Filecoin Warm Storage
                  bytes, EVM token supplies, DFINITY ICP VetKD epochs, and Arkiv Network (Rabdi)
                  entity counts are all queried directly against public RPC endpoints with no central
                  server in between.
                </p>
              </li>
            </ol>
            <button type="button" className="action action-sealed" onClick={dismissBrief}>
              Open the map
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
