import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { STATIONS, STATION_RADIUS, inclinationOf, positionAt, positionAtAngle, type Axis, type Body } from '../../../lib/atlas.ts'

/**
 * THE ATLAS — SCENE
 *
 * An orrery of the archive.
 *
 * At the centre is the void: the archive itself, enclosed by the arrangement and
 * owned by none of its parts — the mark, at scale, in three dimensions. Around it
 * orbit the bodies of whichever population the axis control has selected. At the
 * outer edge sit four fixed stations, one per public network, positioned like the
 * blades of the mark.
 *
 * Two rules govern everything here.
 *
 * Scale is honest: a body's radius varies with the cube root of its measure, so
 * the sphere's VOLUME tracks the value. Sqrt scaling — correct for flat circles —
 * would overstate the largest bodies by a wide margin on a sphere.
 *
 * Absence is drawn, not hidden: the edges that would bind a community to the
 * storage holding its archive require the metadata index, and the metadata index
 * is not operational. Those edges are rendered unlit and dashed. The gap is the
 * honest centre of the picture.
 */

const UP = new THREE.Vector3(0, 1, 0)

/**
 * Opt a mesh out of picking entirely. Assigned to every decorative object — the
 * void, the stations, atmospheres, rings, lanes, tethers, stars — so the only
 * things the raycaster ever considers are the pick spheres around the bodies.
 * Cheaper per frame, and it removes any chance of glow stealing a click.
 */
const NO_PICK = () => {}

/** A drag past this many CSS pixels is a camera move, not a selection. */
const DRAG_SLOP = 6

/* ────────────────────────────────────────────────────────────────────────────
   CAMERA
   Damped orbit control with a slow idle drift. The drift is what makes the map
   feel like an instrument left running rather than a still image.
   ──────────────────────────────────────────────────────────────────────────── */
function Rig({
  positions,
  selectedId,
  focusDistance,
  interacting,
  onInteract,
}: {
  /** Live positions, written every frame by each body. */
  positions: React.RefObject<Map<string, THREE.Vector3>>
  selectedId: string | null
  focusDistance: number
  interacting: boolean
  onInteract: (v: boolean) => void
}) {
  const { camera, gl } = useThree()
  const controls = useRef<OrbitControls | null>(null)
  const target = useRef(new THREE.Vector3(0, 0, 0))
  const desiredDistance = useRef(52)

  useEffect(() => {
    const c = new OrbitControls(camera, gl.domElement)
    c.enableDamping = true
    c.dampingFactor = 0.055
    c.rotateSpeed = 0.42
    c.zoomSpeed = 0.62
    c.panSpeed = 0.5
    c.enablePan = true
    c.minDistance = 4.5
    c.maxDistance = 130
    c.minPolarAngle = 0.18
    c.maxPolarAngle = Math.PI - 0.18
    c.autoRotate = true
    c.autoRotateSpeed = 0.07
    controls.current = c

    const start = () => onInteract(true)
    c.addEventListener('start', start)

    return () => {
      c.removeEventListener('start', start)
      c.dispose()
    }
  }, [camera, gl, onInteract])

  useEffect(() => {
    const c = controls.current
    if (!c) return
    c.autoRotate = !interacting
  }, [interacting])

  useFrame((_, delta) => {
    const c = controls.current
    if (!c) return

    // A selected body keeps orbiting, so the camera has to track its live
    // position rather than the point where it happened to be when clicked.
    const live = selectedId ? positions.current?.get(selectedId) : null
    if (live) {
      target.current.copy(live)
      desiredDistance.current = focusDistance
    } else {
      target.current.set(0, 0, 0)
      desiredDistance.current = 52
    }

    // Half-life smoothing: identical behaviour at any refresh rate.
    const k = Math.pow(2, -delta / 0.3)
    c.target.lerp(target.current, 1 - k)

    const current = camera.position.distanceTo(c.target)
    const next = desiredDistance.current + (current - desiredDistance.current) * k
    const direction = camera.position.clone().sub(c.target).normalize()
    camera.position.copy(c.target).add(direction.multiplyScalar(next))

    c.update()
  })

  return null
}

/* ────────────────────────────────────────────────────────────────────────────
   THE VOID
   The archive. A dark body with a bright rim and an internal ember — lit from
   inside so it reads as contained rather than solid.
   ──────────────────────────────────────────────────────────────────────────── */
function Void() {
  // The centre is a point, not a planet: the archive belongs to none of
  // the bodies around it, so it gets a small matte marker and one
  // hairline ring — enough to orbit around, nothing to compete with
  // the bodies that carry the data.
  return (
    <group>
      <mesh raycast={NO_PICK}>
        <sphereGeometry args={[0.55, 32, 32]} />
        <meshStandardMaterial color="#232323" roughness={0.9} metalness={0} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]} raycast={NO_PICK}>
        <torusGeometry args={[1.5, 0.008, 6, 128]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.35} />
      </mesh>
    </group>
  )
}

/* ────────────────────────────────────────────────────────────────────────────
   ORBIT LANES
   Faint rings at each lane radius. Drawn once, never animated: they are the
   graticule of the map and should feel printed onto it.
   ──────────────────────────────────────────────────────────────────────────── */
function Lanes({ bodies }: { bodies: Body[] }) {
  // One full path per body, sampled from the same inclined-orbit math the
  // bodies actually move on — the old flat rings sat in y=0 while bodies
  // floated above them, so the graticule lied about every path.
  const lines = useMemo(
    () =>
      bodies.map((body) => {
        const pts: THREE.Vector3[] = []
        for (let i = 0; i <= 160; i += 1) {
          const [x, y, z] = positionAtAngle(body, (i / 160) * Math.PI * 2)
          pts.push(new THREE.Vector3(x, y, z))
        }
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.05 }),
        )
        line.raycast = NO_PICK
        return line
      }),
    [bodies],
  )

  useEffect(
    () => () =>
      lines.forEach((line) => {
        line.geometry.dispose()
        ;(line.material as THREE.Material).dispose()
      }),
    [lines],
  )

  return (
    <group>
      {lines.map((line, index) => (
        <primitive key={index} object={line} />
      ))}
    </group>
  )
}

/** A brighter arc trailing each body along its own orbit — motion you can read. */
function TrailLine({ body, positions }: { body: Body; positions: React.RefObject<Map<string, THREE.Vector3>> }) {
  const line = useMemo(() => {
    const l = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({
        color: new THREE.Color(body.hue[0], body.hue[1], body.hue[2]),
        transparent: true,
        opacity: 0.4,
      }),
    )
    l.raycast = NO_PICK
    return l
  }, [body])
  useEffect(() => () => { line.geometry.dispose(); (line.material as THREE.Material).dispose() }, [line])
  useFrame(() => {
    const pos = positions.current?.get(body.id)
    if (!pos) return
    // Invert the inclination rotation to recover the orbital angle.
    const incl = inclinationOf(body)
    const zFlat = (pos.z - body.elevation * Math.sin(incl)) / Math.cos(incl)
    const head = Math.atan2(zFlat, pos.x)
    const pts: THREE.Vector3[] = []
    for (let s = 0; s <= 24; s += 1) {
      const [x, y, z] = positionAtAngle(body, head - (s / 24) * 0.55)
      pts.push(new THREE.Vector3(x, y, z))
    }
    line.geometry.setFromPoints(pts)
  })
  return <primitive object={line} />
}

function Trails({ bodies, positions }: { bodies: Body[]; positions: React.RefObject<Map<string, THREE.Vector3>> }) {
  return (
    <group>
      {bodies.map((body) => (
        <TrailLine key={body.id} body={body} positions={positions} />
      ))}
    </group>
  )
}

/* ────────────────────────────────────────────────────────────────────────────
   A BODY
   ──────────────────────────────────────────────────────────────────────────── */
function BodyMesh({
  body,
  selected,
  hovered,
  dimmed,
  onHover,
  onSelect,
  onPosition,
}: {
  body: Body
  selected: boolean
  hovered: boolean
  dimmed: boolean
  onHover: (body: Body | null, client: { x: number; y: number } | null) => void
  onSelect: (body: Body) => void
  onPosition: (id: string, position: THREE.Vector3) => void
}) {
  const group = useRef<THREE.Group>(null)
  const core = useRef<THREE.Mesh>(null)
  const halo = useRef<THREE.Mesh>(null)
  const scale = useRef(0.001)

  // Textures are loaded imperatively so a failure is observable. A body whose
  // image never arrives must fall back to the machined material — an unresolved
  // texture on a standard material renders as a featureless white sphere, which
  // looks like a bug rather than a missing logo.
  const [texture, setTexture] = useState<THREE.Texture | null>(null)

  useEffect(() => {
    if (!body.image) {
      // No icon published by the contract: draw a monogram from the body's
      // own name in its hue, so a live planet still carries an identity
      // mark instead of a bare sphere. Generated locally, not fetched.
      const canvas = document.createElement('canvas')
      canvas.width = 256
      canvas.height = 256
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const [r, g, b] = body.hue.map((v) => Math.round(v * 255))
      ctx.fillStyle = '#0b0e14'
      ctx.fillRect(0, 0, 256, 256)
      ctx.beginPath()
      ctx.arc(128, 128, 92, 0, Math.PI * 2)
      ctx.fillStyle = `rgba(${r},${g},${b},0.9)`
      ctx.fill()
      const initials = body.label.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('')
      ctx.fillStyle = '#0b0e14'
      ctx.font = '700 92px Inter, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(initials || '?', 128, 134)
      const tex = new THREE.CanvasTexture(canvas)
      tex.colorSpace = THREE.SRGBColorSpace
      setTexture(tex)
      return () => tex.dispose()
    }
    let live = true
    const loader = new THREE.TextureLoader()
    loader.setCrossOrigin('anonymous')
    loader.load(
      body.image,
      (loaded) => {
        if (!live) {
          loaded.dispose()
          return
        }
        loaded.colorSpace = THREE.SRGBColorSpace
        setTexture(loaded)
      },
      undefined,
      () => setTexture(null),
    )
    return () => {
      live = false
    }
  }, [body.image, body.label, body.hue])

  useEffect(() => () => texture?.dispose(), [texture])

  const hue = useMemo(() => new THREE.Color(body.hue[0], body.hue[1], body.hue[2]), [body.hue])

  useFrame(({ clock }, delta) => {
    const t = clock.elapsedTime
    const [x, y, z] = positionAt(body, t)
    if (group.current) {
      group.current.position.set(x, y, z)
      onPosition(body.id, group.current.position)
    }
    if (core.current) core.current.rotation.y = t * 0.12 + body.phase

    // Entrance and axis changes are sprung rather than cut, so switching the
    // axis reads as the same system re-measuring itself.
    const targetScale = dimmed ? 0.42 : selected || hovered ? 1.16 : 1
    const k = Math.pow(2, -delta / 0.16)
    scale.current = targetScale + (scale.current - targetScale) * k
    if (group.current) group.current.scale.setScalar(scale.current)

    if (halo.current) {
      const material = halo.current.material as THREE.MeshBasicMaterial
      // A body carrying artwork can hold a full atmosphere; a bare vessel cannot.
      // At full strength the additive shell rings a dark sphere in near-white and
      // the body starts reading as a soap bubble, so it is held back here.
      const shell = texture ? 1 : 0.5
      const targetOpacity = (dimmed ? 0.03 : selected ? 0.3 : hovered ? 0.22 : 0.1) * shell
      material.opacity += (targetOpacity - material.opacity) * (1 - k)
    }
  })

  // The pick target is deliberately larger than small bodies so a near miss
  // still selects, while bounded to a fixed margin on large planets so it never
  // shields orbiting robot satellites from pointer events.
  const pick = Math.max(body.radius + 0.55, 1.25)

  return (
    <group ref={group}>
      {/* Transparent material rather than visible={false}: Three.js skips
          invisible objects during raycasting, which would defeat the larger
          hit target on small bodies. */}
      <mesh
        onPointerOver={(event: ThreeEvent<PointerEvent>) => {
          event.stopPropagation()
          onHover(body, { x: event.nativeEvent.clientX, y: event.nativeEvent.clientY })
        }}
        onPointerMove={(event: ThreeEvent<PointerEvent>) => {
          event.stopPropagation()
          onHover(body, { x: event.nativeEvent.clientX, y: event.nativeEvent.clientY })
        }}
        onPointerOut={(event: ThreeEvent<PointerEvent>) => {
          event.stopPropagation()
          onHover(null, null)
        }}
        onClick={(event: ThreeEvent<MouseEvent>) => {
          event.stopPropagation()
          onSelect(body)
        }}
      >
        <sphereGeometry args={[pick, 16, 16]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
      </mesh>

      <mesh ref={core} raycast={NO_PICK}>
        <sphereGeometry args={[body.radius, 42, 42]} />
        {texture ? (
          // A community's own image, mapped onto the body. Kept bright and low
          // metalness so the artwork stays legible; the emissive map lifts it out
          // of the void without washing the colour.
          //
          // The explicit `key` matters: without it React patches the untextured
          // material in place when the image arrives, and the props that only
          // exist on the other branch are left behind on the instance — which
          // silently suppresses the map. Keying forces a fresh material.
          <meshStandardMaterial
            key="textured"
            map={texture}
            color="#ffffff"
            emissiveMap={texture}
            emissive="#ffffff"
            emissiveIntensity={selected || hovered ? 0.55 : 0.34}
            roughness={0.58}
            metalness={0.06}
            toneMapped={false}
          />
        ) : (
          // An uploader has no image of its own, so it is drawn as a sealed
          // vessel: a dark body with a lit edge, not a coloured ball.
          //
          // The emissive figures look implausibly small and are not. Emissive is
          // applied in linear space and the frame is gamma-encoded on the way
          // out, which lifts small values hard — an intensity of 0.12 against a
          // near-white hue lands around sRGB 90, a mid grey, which is exactly
          // how twenty-eight of these came to read as pale marbles. Keeping the
          // face near-black is what lets the rim and the atmosphere do the work.
          <meshStandardMaterial
            key="machined"
            color="#0e131b"
            emissive={hue}
            emissiveIntensity={selected || hovered ? 0.11 : 0.022}
            roughness={0.62}
            metalness={0.3}
          />
        )}
      </mesh>

      {/* A machined equatorial edge, so a body with no artwork still has
          structure to catch the light and a sense of being built. */}
      {!texture && (
        <mesh rotation={[Math.PI / 2, 0.2, 0]} raycast={NO_PICK}>
          <torusGeometry args={[body.radius * 1.03, body.radius * 0.016, 6, 72]} />
          <meshBasicMaterial
            color={hue}
            transparent
            opacity={selected || hovered ? 0.8 : 0.4}
            toneMapped={false}
          />
        </mesh>
      )}

      {/* Atmosphere. Back-side additive shell: the standard trick, and still the
          only one that reads as a lit body rather than a sticker. Excluded from
          the raycast — decoration should never compete for the pointer. */}
      <mesh ref={halo} scale={1.18} raycast={NO_PICK}>
        <sphereGeometry args={[body.radius, 24, 24]} />
        <meshBasicMaterial
          color={hue}
          transparent
          opacity={0.1}
          blending={THREE.AdditiveBlending}
          side={THREE.BackSide}
          depthWrite={false}
        />
      </mesh>

      {selected && (
        <mesh rotation={[Math.PI / 2, 0, 0]} raycast={NO_PICK}>
          <torusGeometry args={[body.radius * 1.75, 0.014, 6, 96]} />
          <meshBasicMaterial color="#ff8a5c" toneMapped={false} />
        </mesh>
      )}
    </group>
  )
}

/* ────────────────────────────────────────────────────────────────────────────
   AGENT ROBOTS (ERC-8004 SATELLITES)
   Small machined polyhedra orbiting the DAO planet whose gate they pinned
   storage under. Neutral brushed steel with the parent DAO's hue as a collar
   accent — built, not grown, matching the visual grammar of Stations.
   ──────────────────────────────────────────────────────────────────────────── */
function RobotSatellite({
  parent,
  robot,
  selected,
  hovered,
  parentActive,
  dimmed,
  onHover,
  onSelect,
  onPosition,
}: {
  parent: Body
  robot: Body
  selected: boolean
  hovered: boolean
  parentActive: boolean
  dimmed: boolean
  onHover: (body: Body | null, client: { x: number; y: number } | null) => void
  onSelect: (body: Body) => void
  onPosition: (id: string, position: THREE.Vector3) => void
}) {
  const satGroup = useRef<THREE.Group>(null)
  const hull = useRef<THREE.Mesh>(null)
  const scale = useRef(0.001)
  const worldScratch = useMemo(() => new THREE.Vector3(), [])

  const steelColor = useMemo(
    () => new THREE.Color(robot.hue[0], robot.hue[1], robot.hue[2]),
    [robot.hue],
  )
  const accentSource = robot.accentHue ?? parent.hue
  const accentColor = useMemo(
    () => new THREE.Color(accentSource[0], accentSource[1], accentSource[2]),
    [accentSource],
  )

  // Inclined ring around the parent planet.
  const orbitRing = useMemo(() => {
    const pts: THREE.Vector3[] = []
    for (let i = 0; i <= 96; i += 1) {
      const [x, y, z] = positionAtAngle(robot, (i / 96) * Math.PI * 2)
      pts.push(new THREE.Vector3(x, y, z))
    }
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({
        color: steelColor,
        transparent: true,
        opacity: 0.16,
      }),
    )
    line.raycast = NO_PICK
    return line
  }, [robot, steelColor])

  // Short trailing arc in the parent DAO's hue so the slower orbital motion reads at a glance.
  const trailLine = useMemo(() => {
    const line = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({
        color: accentColor,
        transparent: true,
        opacity: 0.48,
      }),
    )
    line.raycast = NO_PICK
    return line
  }, [accentColor])

  useEffect(
    () => () => {
      orbitRing.geometry.dispose()
      ;(orbitRing.material as THREE.Material).dispose()
      trailLine.geometry.dispose()
      ;(trailLine.material as THREE.Material).dispose()
    },
    [orbitRing, trailLine],
  )

  useFrame(({ clock }, delta) => {
    const t = clock.elapsedTime
    const [px, py, pz] = positionAt(parent, t)
    const head = robot.phase + t * robot.speed
    const [lx, ly, lz] = positionAtAngle(robot, head)

    if (satGroup.current) {
      satGroup.current.position.set(lx, ly, lz)
    }
    worldScratch.set(px + lx, py + ly, pz + lz)
    onPosition(robot.id, worldScratch)

    if (hull.current) {
      hull.current.rotation.y = t * 0.28 + robot.phase
      hull.current.rotation.x = Math.sin(t * 0.19 + robot.phase) * 0.22
    }

    const pts: THREE.Vector3[] = []
    for (let s = 0; s <= 18; s += 1) {
      const [tx, ty, tz] = positionAtAngle(robot, head - (s / 18) * 0.72)
      pts.push(new THREE.Vector3(tx, ty, tz))
    }
    trailLine.geometry.setFromPoints(pts)

    const ringMat = orbitRing.material as THREE.LineBasicMaterial
    ringMat.opacity = dimmed ? 0.04 : selected || hovered || parentActive ? 0.3 : 0.15
    const trailMat = trailLine.material as THREE.LineBasicMaterial
    trailMat.opacity = dimmed ? 0.08 : selected || hovered ? 0.78 : 0.46

    const targetScale = dimmed ? 0.45 : selected || hovered ? 1.24 : 1
    const k = Math.pow(2, -delta / 0.16)
    scale.current = targetScale + (scale.current - targetScale) * k
    if (satGroup.current) satGroup.current.scale.setScalar(scale.current)
  })

  const pick = Math.max(robot.radius + 0.38, 0.68)

  return (
    <group>
      <primitive object={orbitRing} />
      <primitive object={trailLine} />
      <group ref={satGroup}>
        {/* Raycastable hit sphere (`colorWrite={false}` instead of `visible={false}`
            so Three.js raycaster always tests the full satellite pick radius). */}
        <mesh
          onPointerOver={(event: ThreeEvent<PointerEvent>) => {
            event.stopPropagation()
            onHover(robot, { x: event.nativeEvent.clientX, y: event.nativeEvent.clientY })
          }}
          onPointerMove={(event: ThreeEvent<PointerEvent>) => {
            event.stopPropagation()
            onHover(robot, { x: event.nativeEvent.clientX, y: event.nativeEvent.clientY })
          }}
          onPointerOut={(event: ThreeEvent<PointerEvent>) => {
            event.stopPropagation()
            onHover(null, null)
          }}
          onClick={(event: ThreeEvent<MouseEvent>) => {
            event.stopPropagation()
            onSelect(robot)
          }}
        >
          <sphereGeometry args={[pick, 14, 14]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>

        {/* Faceted steel octahedron — reads as built hardware rather than a planet. */}
        <mesh ref={hull} raycast={NO_PICK}>
          <octahedronGeometry args={[robot.radius, 0]} />
          <meshStandardMaterial
            color="#3a4759"
            emissive={steelColor}
            emissiveIntensity={selected || hovered ? 0.44 : 0.14}
            roughness={0.28}
            metalness={0.86}
          />
        </mesh>

        {/* DAO-hue transponder collar tying the neutral machine hull to its community. */}
        <mesh rotation={[Math.PI / 2.35, 0.28, 0]} raycast={NO_PICK}>
          <torusGeometry args={[robot.radius * 1.34, Math.max(0.013, robot.radius * 0.055), 6, 48]} />
          <meshBasicMaterial
            color={accentColor}
            transparent
            opacity={selected || hovered ? 0.96 : 0.74}
            toneMapped={false}
          />
        </mesh>

        {/* Subtle steel aura so small robots stay legible against the void. */}
        <mesh scale={1.55} raycast={NO_PICK}>
          <octahedronGeometry args={[robot.radius, 0]} />
          <meshBasicMaterial
            color={steelColor}
            transparent
            opacity={dimmed ? 0.02 : selected || hovered ? 0.22 : 0.09}
            blending={THREE.AdditiveBlending}
            side={THREE.BackSide}
            depthWrite={false}
          />
        </mesh>

        {selected && (
          <mesh rotation={[Math.PI / 2, 0, 0]} raycast={NO_PICK}>
            <torusGeometry args={[robot.radius * 2.05, 0.013, 6, 72]} />
            <meshBasicMaterial color="#ff8a5c" toneMapped={false} />
          </mesh>
        )}
      </group>
    </group>
  )
}

function SatelliteSystem({
  parent,
  robots,
  selectedId,
  hoveredId,
  parentActive,
  dimmed,
  onHover,
  onSelect,
  onPosition,
}: {
  parent: Body
  robots: Body[]
  selectedId: string | null
  hoveredId: string | null
  parentActive: boolean
  dimmed: boolean
  onHover: (body: Body | null, client: { x: number; y: number } | null) => void
  onSelect: (body: Body) => void
  onPosition: (id: string, position: THREE.Vector3) => void
}) {
  const anchor = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    if (!anchor.current) return
    const [x, y, z] = positionAt(parent, clock.elapsedTime)
    anchor.current.position.set(x, y, z)
  })
  return (
    <group ref={anchor}>
      {robots.map((robot) => (
        <RobotSatellite
          key={robot.id}
          parent={parent}
          robot={robot}
          selected={selectedId === robot.id}
          hovered={hoveredId === robot.id}
          parentActive={parentActive}
          dimmed={dimmed}
          onHover={onHover}
          onSelect={onSelect}
          onPosition={onPosition}
        />
      ))}
    </group>
  )
}

/* ────────────────────────────────────────────────────────────────────────────
   STATIONS
   Four fixed markers, one per network. Never sized by anything: their asset
   prices are irrelevant to whether an archive holds. An unlit station is a
   network that is not answering.
   ──────────────────────────────────────────────────────────────────────────── */
function Stations({ operational }: { operational: Record<string, boolean> }) {
  return (
    <group>
      {STATIONS.map((station) => {
        const position = new THREE.Vector3(
          Math.cos(station.angle) * STATION_RADIUS,
          station.elevation,
          Math.sin(station.angle) * STATION_RADIUS,
        )
        const live = operational[station.id] ?? station.operational
        const hue = new THREE.Color(station.hue[0], station.hue[1], station.hue[2])

        return (
          <group key={station.id} position={position}>
            {/* An octahedron reads as built rather than grown — stations should
                not look like planets. */}
            <mesh rotation={[0, station.angle, 0]} raycast={NO_PICK}>
              <octahedronGeometry args={[live ? 1.5 : 1.32, 0]} />
              <meshStandardMaterial
                color={live ? '#1b2230' : '#12141b'}
                emissive={hue}
                emissiveIntensity={live ? 0.85 : 0.06}
                roughness={0.3}
                metalness={0.85}
                wireframe={!live}
              />
            </mesh>

            {live && (
              <mesh scale={2.1} raycast={NO_PICK}>
                <octahedronGeometry args={[1.5, 0]} />
                <meshBasicMaterial
                  color={hue}
                  transparent
                  opacity={0.1}
                  blending={THREE.AdditiveBlending}
                  side={THREE.BackSide}
                  depthWrite={false}
                />
              </mesh>
            )}

            {/* Tether to the core. Solid when the station answers, dashed and
                dim when it does not. */}
            <Tether from={position} to={new THREE.Vector3(0, 0, 0)} hue={hue} live={live} />
          </group>
        )
      })}
    </group>
  )
}

function Tether({
  from,
  to,
  hue,
  live,
}: {
  from: THREE.Vector3
  to: THREE.Vector3
  hue: THREE.Color
  live: boolean
}) {
  const object = useMemo(() => {
    const local = to.clone().sub(from)
    const mid = local.clone().multiplyScalar(0.5)
    mid.add(UP.clone().multiplyScalar(local.length() * 0.14))
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), mid, local)
    const geometry = new THREE.BufferGeometry().setFromPoints(curve.getPoints(60))

    if (live) {
      const material = new THREE.LineBasicMaterial({ color: hue, transparent: true, opacity: 0.3 })
      const solid = new THREE.Line(geometry, material)
      solid.raycast = NO_PICK
      return solid
    }
    const material = new THREE.LineDashedMaterial({
      color: hue,
      transparent: true,
      opacity: 0.24,
      dashSize: 0.7,
      gapSize: 0.7,
    })
    const line = new THREE.Line(geometry, material)
    line.raycast = NO_PICK
    line.computeLineDistances()
    return line
  }, [from, to, hue, live])

  useEffect(
    () => () => {
      object.geometry.dispose()
      ;(object.material as THREE.Material).dispose()
    },
    [object],
  )

  return <primitive object={object} />
}

/* ────────────────────────────────────────────────────────────────────────────
   STARFIELD
   A thin shell of points. Sparse on purpose: a dense field competes with the
   bodies for attention and turns an instrument into a screensaver.
   ──────────────────────────────────────────────────────────────────────────── */
function Starfield({ count = 900 }: { count?: number }) {
  const geometry = useMemo(() => {
    const positions = new Float32Array(count * 3)
    for (let i = 0; i < count; i += 1) {
      const r = 120 + Math.random() * 190
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta)
      positions[i * 3 + 1] = r * Math.cos(phi) * 0.55
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    return g
  }, [count])

  useEffect(() => () => geometry.dispose(), [geometry])

  // WebGL points are squares without a sprite; a soft radial disc makes
  // them read as stars instead of stray pixels.
  const sprite = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 64
    canvas.height = 64
    const ctx = canvas.getContext('2d')!
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
    grad.addColorStop(0, 'rgba(255,255,255,1)')
    grad.addColorStop(0.4, 'rgba(255,255,255,0.6)')
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 64, 64)
    const tex = new THREE.CanvasTexture(canvas)
    return tex
  }, [])
  useEffect(() => () => sprite.dispose(), [sprite])

  const points = useRef<THREE.Points>(null)
  useFrame(({ clock }) => {
    if (points.current) points.current.rotation.y = clock.elapsedTime * 0.004
  })

  return (
    <points ref={points} geometry={geometry} raycast={NO_PICK}>
      <pointsMaterial size={0.9} map={sprite} color="#8fa4c8" transparent opacity={0.55} sizeAttenuation depthWrite={false} alphaTest={0.01} />
    </points>
  )
}

/* ────────────────────────────────────────────────────────────────────────────
   THE PENDING LATTICE
   What the metadata index would draw. Every one of these edges is unlit, because
   binding a data set to the community that published it is Arkiv's job and Arkiv
   is not answering. Drawing the absence is the most truthful thing on the map.
   ──────────────────────────────────────────────────────────────────────────── */
function PendingLattice({ visible }: { visible: boolean }) {
  const group = useRef<THREE.Group>(null)

  const lines = useMemo(() => {
    const out: THREE.Line[] = []
    for (let i = 0; i < 14; i += 1) {
      const a = (i / 14) * Math.PI * 2
      const inner = new THREE.Vector3(Math.cos(a) * 10.5, Math.sin(i * 1.3) * 1.4, Math.sin(a) * 10.5)
      const outerAngle = a + 0.7
      const outer = new THREE.Vector3(
        Math.cos(outerAngle) * 24,
        Math.sin(i * 0.9) * 2.2,
        Math.sin(outerAngle) * 24,
      )
      const mid = inner.clone().lerp(outer, 0.5).add(UP.clone().multiplyScalar(2.6))
      const curve = new THREE.QuadraticBezierCurve3(inner, mid, outer)
      const geometry = new THREE.BufferGeometry().setFromPoints(curve.getPoints(40))
      const material = new THREE.LineDashedMaterial({
        color: '#56d68e',
        transparent: true,
        opacity: 0.16,
        dashSize: 0.5,
        gapSize: 0.9,
      })
      const line = new THREE.Line(geometry, material)
      line.raycast = NO_PICK
      line.computeLineDistances()
      out.push(line)
    }
    return out
  }, [])

  useEffect(
    () => () =>
      lines.forEach((line) => {
        line.geometry.dispose()
        ;(line.material as THREE.Material).dispose()
      }),
    [lines],
  )

  useFrame(({ clock }) => {
    if (!group.current) return
    group.current.visible = visible
    // The lattice breathes rather than crawls: three's dashed material exposes no
    // dash offset, and a slow opacity pulse reads as "waiting" more clearly than a
    // marching pattern would anyway.
    const pulse = 0.1 + (Math.sin(clock.elapsedTime * 0.6) * 0.5 + 0.5) * 0.12
    for (const line of lines) {
      const material = line.material as THREE.LineDashedMaterial
      material.opacity = pulse
    }
  })

  return (
    <group ref={group}>
      {lines.map((line, index) => (
        <primitive key={index} object={line} />
      ))}
    </group>
  )
}

/* ────────────────────────────────────────────────────────────────────────────
   POINTER INTENT
   Separates a selection from a camera move.

   Displacement between press and release is not enough: an orbit that swings out
   and comes back releases exactly where it started, which measures as a perfectly
   still click. So the flag is sticky — once the pointer travels past the slop
   during a press, that press can no longer select anything, wherever it ends up.
   It stays set through release, because the click event arrives after pointerup.
   ──────────────────────────────────────────────────────────────────────────── */
interface Intent {
  origin: { x: number; y: number } | null
  moved: boolean
}

function PointerIntent({ intent }: { intent: React.RefObject<Intent> }) {
  const { gl } = useThree()

  useEffect(() => {
    const canvas = gl.domElement

    const onDown = (event: PointerEvent) => {
      const state = intent.current
      if (!state) return
      state.origin = { x: event.clientX, y: event.clientY }
      state.moved = false
    }

    const onMove = (event: PointerEvent) => {
      const state = intent.current
      if (!state?.origin || state.moved) return
      const travelled = Math.hypot(event.clientX - state.origin.x, event.clientY - state.origin.y)
      if (travelled > DRAG_SLOP) state.moved = true
    }

    // Released outside the canvas still ends the gesture, so this listens wide.
    const onUp = () => {
      const state = intent.current
      if (state) state.origin = null
    }

    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    addEventListener('pointerup', onUp)

    return () => {
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      removeEventListener('pointerup', onUp)
    }
  }, [gl, intent])

  return null
}

/* ────────────────────────────────────────────────────────────────────────────
   CURSOR
   The stage cursor is `grab`, which tells a reader the view can be moved but not
   that anything in it can be opened. Over a body it becomes `pointer`. Without
   this the map is fully interactive and still reads as a picture.
   ──────────────────────────────────────────────────────────────────────────── */
function Cursor({ over }: { over: boolean }) {
  const { gl } = useThree()

  useEffect(() => {
    const canvas = gl.domElement
    canvas.style.cursor = over ? 'pointer' : ''
    return () => {
      canvas.style.cursor = ''
    }
  }, [gl, over])

  return null
}

/* ────────────────────────────────────────────────────────────────────────────
   SCENE
   ──────────────────────────────────────────────────────────────────────────── */
export interface SceneProps {
  bodies: Body[]
  axis: Axis
  selectedId: string | null
  filter: string | null
  operational: Record<string, boolean>
  showLattice: boolean
  onHover: (body: Body | null, client: { x: number; y: number } | null) => void
  onSelect: (body: Body | null) => void
  quality: 'high' | 'low'
}

export default function Scene({
  bodies,
  axis,
  selectedId,
  filter,
  operational,
  showLattice,
  onHover,
  onSelect,
  quality,
}: SceneProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [interacting, setInteracting] = useState(false)
  const positions = useRef(new Map<string, THREE.Vector3>())

  // Where the pointer went down and whether it has since travelled. A body click
  // and a camera orbit both end in a release over the scene; only the path taken
  // tells them apart.
  const intent = useRef<Intent>({ origin: null, moved: false })


  const planets = useMemo(() => bodies.filter((b) => b.kind !== 'robot'), [bodies])
  const robotsByParent = useMemo(() => {
    const map = new Map<string, Body[]>()
    for (const b of bodies) {
      if (b.kind !== 'robot' || !b.parentId) continue
      const list = map.get(b.parentId) ?? []
      list.push(b)
      map.set(b.parentId, list)
    }
    return map
  }, [bodies])

  const selectedBody = useMemo(
    () => (selectedId ? bodies.find((b) => b.id === selectedId) ?? null : null),
    [bodies, selectedId],
  )
  const activePlanetId = selectedBody
    ? selectedBody.kind === 'robot'
      ? selectedBody.parentId ?? null
      : selectedBody.id
    : null
  const focusDistance = selectedBody?.kind === 'robot' ? 9.5 : 20

  const handleHover = (body: Body | null, client: { x: number; y: number } | null) => {
    setHoveredId(body?.id ?? null)
    onHover(body, client)
  }

  const handleSelect = (body: Body) => {
    if (intent.current.moved) return
    onSelect(body)
  }

  return (
    <Canvas
      dpr={quality === 'high' ? [1, 1.75] : [0.75, 1]}
      camera={{ position: [30, 26, 46], fov: 42, near: 0.1, far: 600 }}
      gl={{ antialias: quality === 'high', powerPreference: 'high-performance' }}
      onPointerMissed={() => {
        // Dismissing is a click too, so it takes the same test: releasing a long
        // orbit over empty space is not a request to clear the selection.
        if (intent.current.moved) return
        onSelect(null)
      }}
    >
      <color attach="background" args={['#0e0920']} />
      {/* Fog starts well beyond the outer stations so it only softens the
          starfield, never the bodies. */}
      <fog attach="fog" args={['#0e0920', 120, 340]} />

      {/* Lighting: Y2K Cyber-Planetarium key, cool cyan fill, and hyper-berry core! */}
      <ambientLight intensity={0.92} />
      <directionalLight position={[24, 34, 18]} intensity={2.15} color="#fff7d6" />
      <directionalLight position={[-28, -14, -20]} intensity={0.88} color="#00e5ff" />

      <Starfield count={quality === 'high' ? 900 : 380} />
      <Lanes bodies={planets} />
      <Trails bodies={planets} positions={positions} />
      <Void />
      <Stations operational={operational} />
      <PendingLattice visible={showLattice} />

      {planets.map((body) => {
        const planetDimmed =
          (filter !== null && body.detail.constellation !== filter) ||
          (activePlanetId !== null && activePlanetId !== body.id)
        const planetRobots = robotsByParent.get(body.id) ?? []
        return (
          <group key={`${axis}-${body.id}`}>
            <BodyMesh
              body={body}
              selected={selectedId === body.id}
              hovered={hoveredId === body.id}
              dimmed={planetDimmed}
              onHover={handleHover}
              onSelect={handleSelect}
              onPosition={(id, position) => {
                const cur = positions.current.get(id)
                if (cur) cur.copy(position)
                else positions.current.set(id, position.clone())
              }}
            />
            {planetRobots.length > 0 && (
              <SatelliteSystem
                parent={body}
                robots={planetRobots}
                selectedId={selectedId}
                hoveredId={hoveredId}
                parentActive={activePlanetId === body.id || hoveredId === body.id}
                dimmed={planetDimmed}
                onHover={handleHover}
                onSelect={handleSelect}
                onPosition={(id, position) => {
                  const cur = positions.current.get(id)
                  if (cur) cur.copy(position)
                  else positions.current.set(id, position.clone())
                }}
              />
            )}
          </group>
        )
      })}

      <PointerIntent intent={intent} />
      <Cursor over={hoveredId !== null} />

      <Rig
        positions={positions}
        selectedId={selectedId}
        focusDistance={focusDistance}
        interacting={interacting}
        onInteract={setInteracting}
      />

      {quality === 'high' && (
        <EffectComposer>
          <Bloom intensity={0.18} luminanceThreshold={0.8} luminanceSmoothing={0.2} mipmapBlur radius={0.4} />
          <Vignette eskil={false} offset={0.3} darkness={0.6} />
        </EffectComposer>
      )}
    </Canvas>
  )
}
