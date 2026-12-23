import test from 'node:test'
import assert from 'node:assert/strict'
import { crossReferenceAgents, agentsByGate } from '../src/lib/attribution.ts'
import { cacheSet, swrRead } from '../src/lib/runtime-cache.ts'
import {
  ROBOT_STEEL_HUE,
  buildLiveGateBodies,
  positionAtAngle,
} from '../src/lib/atlas.ts'

const FORGOTTEN_RUNES_GATE = '0x521f9c7505005cfa19a8e5786a9c3c9c9f5e6f42'
const HAVEN_GATE = '0x52d139ad7eeb842e4c9ce7ee0a6143ffde89b73d'
const USDC_GATE = '0x1c7d4b196cb0c7b01d743fbc6116a902379c7238'
const HERALD_WALLET = '0x5C32469325d4093aB142DDdC1305F91d76e45141'
const UNREGISTERED_WALLET = '0x1111111111111111111111111111111111111111'
const IDLE_AGENT_WALLET = '0x2222222222222222222222222222222222222222'

test('crossReferenceAgents joins (gate, payer) with ERC-8004 ownerOf without double-counting', () => {
  const daos = [
    {
      gate: FORGOTTEN_RUNES_GATE,
      bytes: '1351519712',
      dataSets: 3,
      uploaders: 2,
      providers: 1,
      payers: [
        { payer: HERALD_WALLET, bytes: '1251519712', dataSets: 1 },
        { payer: UNREGISTERED_WALLET, bytes: '100000000', dataSets: 2 },
      ],
    },
    {
      gate: HAVEN_GATE,
      bytes: '20864',
      dataSets: 1,
      uploaders: 1,
      providers: 1,
      payers: [{ payer: HERALD_WALLET.toLowerCase(), bytes: '20864', dataSets: 1 }],
    },
  ]

  const registrations = [
    // Earlier registration by same wallet — superseded by #11265 below
    {
      tokenId: '100',
      owner: HERALD_WALLET,
      tokenURI: 'ipfs://old',
      name: 'Old Herald',
    },
    {
      tokenId: '11265',
      owner: HERALD_WALLET,
      tokenURI: 'ipfs://bafkreidlminvgngf4rke5mhpzp2qglt43t6qvlrmewqxuwdazkh5lyl744/agent-card.json',
      cardUrl: 'https://calib.ezpdpz.net/ipfs/bafkreidlminvgngf4rke5mhpzp2qglt43t6qvlrmewqxuwdazkh5lyl744?format=raw',
      name: 'Herald',
      capabilities: ['synapse_pin', 'erc8004_register'],
      endpoints: [{ name: 'MCP', endpoint: 'https://api.githubcopilot.com/mcp/', version: '1.0.0' }],
    },
    // Registered agent with zero uploads -> must get no entry / no robot
    {
      tokenId: '999',
      owner: IDLE_AGENT_WALLET,
      tokenURI: 'ipfs://idle',
      name: 'Idle Bot',
    },
  ]

  const agents = crossReferenceAgents(daos, registrations)
  assert.equal(agents.length, 1)
  assert.equal(agents[0].tokenId, '11265')
  assert.equal(agents[0].name, 'Herald')
  assert.equal(agents[0].owner, HERALD_WALLET)
  assert.deepEqual(agents[0].gates, [
    { gate: FORGOTTEN_RUNES_GATE, bytes: '1251519712', dataSets: 1 },
    { gate: HAVEN_GATE, bytes: '20864', dataSets: 1 },
  ])

  const byGate = agentsByGate(agents)
  assert.equal(byGate.get(FORGOTTEN_RUNES_GATE)?.length, 1)
  assert.equal(byGate.get(HAVEN_GATE)?.length, 1)
  assert.equal(byGate.get(USDC_GATE), undefined)
})

test('buildLiveGateBodies attaches volumetric steel robot satellites on inclined slower orbits', () => {
  const liveGates = [
    {
      gate: HAVEN_GATE,
      chain: 11155111,
      entities: 264,
      groups: { 'haven.video.full': 264 },
      threshold: 1,
      name: 'Haven Gate Token',
      symbol: 'HAVEN',
      image: null,
      marketCapUsd: null,
    },
    {
      gate: USDC_GATE,
      chain: 11155111,
      entities: 20,
      groups: { 'haven.audio.full': 20 },
      threshold: '0xf4240',
      name: 'USDC',
      symbol: 'USDC',
      image: null,
      marketCapUsd: 68_000_000_000,
    },
  ]

  const daos = [
    {
      gate: FORGOTTEN_RUNES_GATE,
      bytes: '1351519712',
      dataSets: 3,
      uploaders: 2,
      providers: 1,
      payers: [
        { payer: HERALD_WALLET, bytes: '1251519712', dataSets: 1 },
        { payer: UNREGISTERED_WALLET, bytes: '100000000', dataSets: 2 },
      ],
    },
    {
      gate: HAVEN_GATE,
      bytes: '20864',
      dataSets: 1,
      uploaders: 1,
      providers: 1,
      payers: [{ payer: HERALD_WALLET, bytes: '20864', dataSets: 1 }],
    },
  ]

  const agents = crossReferenceAgents(daos, [
    {
      tokenId: '11265',
      owner: HERALD_WALLET,
      tokenURI: 'ipfs://bafkreidlminvgngf4rke5mhpzp2qglt43t6qvlrmewqxuwdazkh5lyl744/agent-card.json',
      cardUrl: 'https://calib.ezpdpz.net/ipfs/bafkreidlminvgngf4rke5mhpzp2qglt43t6qvlrmewqxuwdazkh5lyl744?format=raw',
      name: 'Herald',
      capabilities: ['synapse_pin', 'erc8004_register'],
    },
  ])

  for (const axis of ['storage', 'capitalisation']) {
    const bodies = buildLiveGateBodies(liveGates, daos, axis, agents)
    const planets = bodies.filter((b) => b.kind === 'dao')
    const robots = bodies.filter((b) => b.kind === 'robot')

    assert.equal(planets.length, 3, '3 DAO planets (Haven, USDC, Forgotten Runes)')
    assert.equal(robots.length, 2, '2 robots (USDC has no uploads -> no robot)')

    const runesPlanet = planets.find((p) => p.gate === FORGOTTEN_RUNES_GATE)
    const havenPlanet = planets.find((p) => p.gate === HAVEN_GATE)
    const usdcPlanet = planets.find((p) => p.gate === USDC_GATE)
    assert.ok(runesPlanet && havenPlanet && usdcPlanet)
    assert.equal(usdcPlanet.detail.satellites, undefined)

    const runesRobot = robots.find((r) => r.parentId === runesPlanet.id)
    const havenRobot = robots.find((r) => r.parentId === havenPlanet.id)
    assert.ok(runesRobot && havenRobot)

    // Cube-root volumetric sizing: 1.25 GB robot is strictly larger than 20.86 KB robot on both axes
    assert.ok(runesRobot.radius > havenRobot.radius)
    // Neutral steel hue with parent DAO accent hue
    assert.deepEqual(runesRobot.hue, ROBOT_STEEL_HUE)
    assert.deepEqual(runesRobot.accentHue, runesPlanet.hue)
    // Slower than parent planet's lane
    assert.ok(runesRobot.speed < runesPlanet.speed)
    assert.ok(havenRobot.speed < havenPlanet.speed)

    // Non-overlapping pick targets on both axes
    const runesPlanetPick = Math.max(runesPlanet.radius + 0.55, 1.25)
    const runesRobotPick = Math.max(runesRobot.radius + 0.38, 0.68)
    assert.ok(runesRobot.orbit > runesPlanetPick + runesRobotPick)

    // Inclined non-flat 3D ring around parent
    const [, yQuarter] = positionAtAngle(runesRobot, Math.PI / 2)
    assert.ok(Math.abs(yQuarter) > 0.2, 'orbit ring is inclined out of y=0 plane')

    // Inspector content checks
    const ownerRow = runesRobot.detail.rows.find((r) => r.label === 'Owner wallet')
    assert.equal(ownerRow?.value, HERALD_WALLET)
    assert.equal(ownerRow?.note, "Uploads paid for by this agent's registered wallet")
    assert.match(runesRobot.detail.explorer ?? '', /11265/)
    assert.ok(runesRobot.detail.links?.some((l) => l.href.includes('calib.ezpdpz.net')))

    // Parent planet reports registered + unregistered breakdown honestly
    const attrRow = runesPlanet.detail.rows.find((r) => r.label === 'ERC-8004 agents')
    assert.match(attrRow?.value ?? '', /1 robot/)
    assert.match(attrRow?.value ?? '', /1 unregistered payer/)
  }
})

test('buildLiveGateBodies creates a body for USDC loaded from on-chain entities', () => {
  const bodies = buildLiveGateBodies([{ gate: USDC_GATE, chain: 11155111, entities: 20, groups: { 'haven.audio.full': 20 }, threshold: 1, name: 'USDC', symbol: 'USDC', image: null, marketCapUsd: 1 }], [], 'capitalisation', [])
  assert.ok(bodies.some((b) => b.gate === USDC_GATE && b.label === 'USDC'))
})

test('swrRead deduplicates concurrent calls, serves fresh cache, and preserves stale value on failure', async () => {
  let calls = 0
  const seen = []
  const [a, b] = await Promise.all([
    swrRead({
      key: 'test:dedup',
      ttlMs: 5_000,
      fetcher: async () => {
        calls += 1
        await new Promise((r) => setTimeout(r, 15))
        return { ok: 42 }
      },
      onValue: (v, fresh) => seen.push({ v, fresh }),
    }),
    swrRead({
      key: 'test:dedup',
      ttlMs: 5_000,
      fetcher: async () => {
        calls += 1
        return { ok: 99 }
      },
    }),
  ])
  assert.equal(calls, 1, 'concurrent reads share one in-flight request')
  assert.deepEqual(a, { ok: 42 })
  assert.deepEqual(b, { ok: 42 })

  // Fresh hit performs zero network calls
  const hit = await swrRead({
    key: 'test:dedup',
    ttlMs: 5_000,
    fetcher: async () => {
      calls += 1
      return { ok: 100 }
    },
  })
  assert.equal(calls, 1)
  assert.deepEqual(hit, { ok: 42 })

  // Stale fallback when upstream 429s / returns null
  await cacheSet('test:stale', { count: 7 })
  const fallback = await swrRead({
    key: 'test:stale',
    ttlMs: -1,
    fetcher: async () => null,
  })
  assert.deepEqual(fallback, { count: 7 })
})


test('buildLiveGateBodies never labels an unresolved gate Chain 0', () => {
  const bodies = buildLiveGateBodies([], [{ gate: USDC_GATE, bytes: '100', dataSets: 1, uploaders: 1, providers: 1 }], 'storage', [])
  const planet = bodies.find((b) => b.gate === USDC_GATE)
  assert.ok(planet)
  const note = planet.detail.rows.find((r) => r.label === 'Contract')?.note ?? ''
  assert.doesNotMatch(note, /Chain 0/)
  assert.match(note, /resolving/i)
})
