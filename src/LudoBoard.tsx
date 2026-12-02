import { useEffect, useRef, useState } from 'react'

import {
  ARM_COLORS,
  CELLS_PER_ARM,
  HOME_POSITION,
  getCurrentPlayer,
  hasFinished,
  isSafeSquare,
  type GamePlayer,
  type GameState,
  type PlayerColor
} from './game'

type Props = {
  gameState: GameState
  playerId: string
  legalMoves: number[]
  isMyTurn: boolean
  onTokenClick: (index: number) => void
}

type Pt = { x: number; y: number }

const COLORS: Record<PlayerColor, string> = {
  red: '#ed444b',
  blue: '#3284e8',
  green: '#20a65a',
  yellow: '#f5c542',
  purple: '#9859db',
  orange: '#f28b32',
  teal: '#16a6a0',
  pink: '#ed69a8'
}

const DARK: Record<PlayerColor, string> = {
  red: '#a8232a',
  blue: '#1b5bb0',
  green: '#12753d',
  yellow: '#b8901a',
  purple: '#6a37a8',
  orange: '#b8601a',
  teal: '#0c7873',
  pink: '#b8447a'
}

const PALE: Record<PlayerColor, string> = {
  red: '#ffe1e2',
  blue: '#dcecff',
  green: '#dcf8e6',
  yellow: '#fff5c9',
  purple: '#f0e2ff',
  orange: '#ffead7',
  teal: '#d9f6f3',
  pink: '#ffe2f0'
}

const RAD = Math.PI / 180

function mix(hex: string, other: string, amount: number) {
  const a = parseInt(hex.slice(1), 16)
  const b = parseInt(other.slice(1), 16)
  const channel = (shift: number) =>
    Math.round(((a >> shift) & 255) * (1 - amount) + ((b >> shift) & 255) * amount)
  return `#${((channel(16) << 16) | (channel(8) << 8) | channel(0)).toString(16).padStart(6, '0')}`
}
const lighten = (hex: string, amount: number) => mix(hex, '#ffffff', amount)
const darken = (hex: string, amount: number) => mix(hex, '#000000', amount)
const COLOR_KEYS = Object.keys(COLORS) as PlayerColor[]

// Traditional square yards in the four corners. Every yard has room for 8
// pawns: the left half for the first player, the right half for a second player.
const YARD_SIZE = 5.6
const YARD_DISTANCE = 4.5 * Math.SQRT2
const NEST_GROUP_X = 1.25
const NEST_SPACING = 0.45

function innerRadius(arms: number) {
  return Math.max(1.5, 1.5 / Math.tan(Math.PI / arms))
}

type CellInfo = {
  x: number
  y: number
  angle: number
  fill: string
  stroke: string
  loopIndex: number | null
  startColor: PlayerColor | null
  safe: boolean
  arrow: { points: string; color: PlayerColor } | null
  key: string
}

function buildLayout(arms: number, theta: number) {
  const r0 = innerRadius(arms)
  const total = arms * CELLS_PER_ARM

  const armAngle = (k: number) => 270 + (k * 360) / arms + theta
  const point = (u: number, v: number, k: number): Pt => {
    const a = armAngle(k) * RAD
    return {
      x: u * Math.sin(a) + v * Math.cos(a),
      y: -u * Math.cos(a) + v * Math.sin(a)
    }
  }
  const wrap = (n: number) => ((n % total) + total) % total

  const loop: Pt[] = new Array(total)
  const cells: CellInfo[] = []
  const lane: Pt[][] = []
  const finish: Pt[][][] = []
  const triangles: Array<{ points: string; color: PlayerColor }> = []

  const addLoopCell = (index: number, u: number, v: number, k: number) => {
    const p = point(u, v, k)
    const i = wrap(index)
    loop[i] = p
    const safe = isSafeSquare(i)
    const isStart = i % CELLS_PER_ARM === 0
    const owner = ARM_COLORS[arms][Math.floor(i / CELLS_PER_ARM)]

    // The square at the very end of an arm gets an arrow pointing to the centre.
    let arrow: CellInfo['arrow'] = null
    if (i === wrap(CELLS_PER_ARM * k - 2)) {
      const a = armAngle(k) * RAD
      const d = { x: Math.sin(a), y: -Math.cos(a) }
      const q = { x: Math.cos(a), y: Math.sin(a) }
      const pt = (along: number, side: number) =>
        `${p.x + d.x * along + q.x * side},${p.y + d.y * along + q.y * side}`
      arrow = {
        points: `${pt(-0.3, 0)} ${pt(0.14, -0.3)} ${pt(0.14, 0.3)}`,
        color: ARM_COLORS[arms][k]
      }
    }

    cells.push({
      x: p.x,
      y: p.y,
      angle: armAngle(k),
      fill: isStart ? `url(#g-${owner})` : '#ffffff',
      stroke: isStart ? DARK[owner] : '#c4c9dc',
      loopIndex: i,
      startColor: isStart ? owner : null,
      safe,
      arrow,
      key: `loop-${i}`
    })
  }

  for (let k = 0; k < arms; k++) {
    const color = ARM_COLORS[arms][k]

    for (let j = 0; j < 6; j++) {
      const u = r0 + 0.5 + j
      addLoopCell(CELLS_PER_ARM * k - 8 + j, u, -1, k)
      addLoopCell(CELLS_PER_ARM * k - 1 + (5 - j), u, 1, k)
    }
    addLoopCell(CELLS_PER_ARM * k - 2, r0 + 5.5, 0, k)

    const laneCells: Pt[] = []
    for (let i = 0; i < 5; i++) {
      const p = point(r0 + 0.5 + (4 - i), 0, k)
      laneCells.push(p)
      cells.push({
        x: p.x,
        y: p.y,
        angle: armAngle(k),
        fill: `url(#g-${color})`,
        stroke: DARK[color],
        loopIndex: null,
        startColor: null,
        safe: false,
        arrow: null,
        key: `lane-${k}-${i}`
      })
    }
    lane.push(laneCells)

    const a = point(r0, -1.5, k)
    const b = point(r0, 1.5, k)
    triangles.push({
      points: `0,0 ${a.x},${a.y} ${b.x},${b.y}`,
      color
    })

    // Where finished pawns rest inside the coloured centre triangle.
    const groups: Pt[][] = [
      [-0.72, -0.24, 0.24, 0.72].map(v => point(1.15, v, k)),
      [-0.42, -0.14, 0.14, 0.42].map(v => point(0.7, v, k))
    ]
    finish.push(groups)
  }

  // Home yards sit in the corners between two arms.
  const yards = Array.from({ length: arms }, (_, k) => {
    const baseAngle = (armAngle(k) + 180 / arms) * RAD
    const centre = {
      x: YARD_DISTANCE * Math.sin(baseAngle),
      y: -YARD_DISTANCE * Math.cos(baseAngle)
    }
    const nests: Pt[][] = [0, 1].map(group =>
      [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1]
      ].map(([sx, sy]) => ({
        x: centre.x + (group === 0 ? -NEST_GROUP_X : NEST_GROUP_X) + sx * NEST_SPACING,
        y: centre.y + sy * NEST_SPACING
      }))
    )
    return { centre, nests, color: ARM_COLORS[arms][k] }
  })

  return { r0, loop, cells, lane, finish, triangles, yards, total }
}

function starPoints(cx: number, cy: number, outer: number, inner: number) {
  const pts: string[] = []
  for (let i = 0; i < 10; i++) {
    const radius = i % 2 === 0 ? outer : inner
    const angle = (-90 + i * 36) * RAD
    pts.push(`${cx + radius * Math.cos(angle)},${cy + radius * Math.sin(angle)}`)
  }
  return pts.join(' ')
}

function stackOffsets(count: number) {
  if (count <= 1) return [{ dx: 0, dy: 0, s: 1 }]
  if (count === 2) return [{ dx: -0.2, dy: 0, s: 0.78 }, { dx: 0.2, dy: 0, s: 0.78 }]
  if (count === 3) return [
    { dx: -0.22, dy: 0.14, s: 0.66 },
    { dx: 0.22, dy: 0.14, s: 0.66 },
    { dx: 0, dy: -0.22, s: 0.66 }
  ]
  if (count === 4) return [
    { dx: -0.22, dy: -0.2, s: 0.6 },
    { dx: 0.22, dy: -0.2, s: 0.6 },
    { dx: -0.22, dy: 0.22, s: 0.6 },
    { dx: 0.22, dy: 0.22, s: 0.6 }
  ]
  return [
    { dx: -0.27, dy: -0.27, s: 0.46 },
    { dx: 0, dy: -0.27, s: 0.46 },
    { dx: 0.27, dy: -0.27, s: 0.46 },
    { dx: -0.27, dy: 0, s: 0.46 },
    { dx: 0.27, dy: 0, s: 0.46 },
    { dx: -0.27, dy: 0.27, s: 0.46 },
    { dx: 0, dy: 0.27, s: 0.46 },
    { dx: 0.27, dy: 0.27, s: 0.46 }
  ]
}

type PawnProps = {
  x: number
  y: number
  scale: number
  color: PlayerColor
  selectable: boolean
  mine: boolean
  label: string
  onClick: () => void
}

function Pawn({ x, y, scale, color, selectable, mine, label, onClick }: PawnProps) {
  return (
    <g
      transform={`translate(${x} ${y}) scale(${scale})`}
      style={{ cursor: selectable ? 'pointer' : 'default' }}
      onClick={selectable ? onClick : undefined}
      role={selectable ? 'button' : undefined}
      aria-label={label}
    >
      <title>{label}</title>
      {selectable && (
        <>
          <circle r="0.66" fill="none" stroke="#10163a" strokeWidth="0.22" opacity="0.4" />
          <circle r="0.64" fill="none" stroke="#ffe14d" strokeWidth="0.15" className="pawn-ring" />
        </>
      )}
      <g className={selectable ? 'pawn-bounce' : undefined}>
        <ellipse cx="0.04" cy="0.38" rx="0.38" ry="0.14" fill="#000" opacity="0.32" />
        <path
          d="M -0.33 0.36 C -0.34 0.12 -0.14 0.02 -0.1 -0.14 L 0.1 -0.14 C 0.14 0.02 0.34 0.12 0.33 0.36 Q 0 0.45 -0.33 0.36 Z"
          fill={`url(#pb-${color})`}
          stroke={DARK[color]}
          strokeWidth="0.05"
          strokeLinejoin="round"
        />
        <circle cx="0" cy="-0.3" r="0.225" fill={`url(#ph-${color})`} stroke={DARK[color]} strokeWidth="0.05" />
        <ellipse cx="-0.08" cy="-0.39" rx="0.085" ry="0.05" fill="#fff" opacity="0.8" />
        <path d="M -0.22 0.24 Q 0 0.14 0.22 0.24" fill="none" stroke="#fff" strokeOpacity="0.45" strokeWidth="0.05" strokeLinecap="round" />
        {mine && <circle cx="0" cy="-0.3" r="0.07" fill="#fff" opacity="0.95" />}
      </g>
      {selectable && <circle r="0.72" fill="transparent" />}
    </g>
  )
}

export default function LudoBoard({
  gameState,
  playerId,
  legalMoves,
  isMyTurn,
  onTokenClick
}: Props) {
  const [animatedProgress, setAnimatedProgress] = useState<Record<string, number>>({})
  const lastAnimatedMove = useRef<number | null>(null)

  useEffect(() => {
    const move = gameState.lastMove
    if (!move?.timestamp || lastAnimatedMove.current === move.timestamp) return
    lastAnimatedMove.current = move.timestamp
    let cancelled = false
    const timers: number[] = []
    const updates: Record<string, number> = {}
    updates[`${move.playerId}:${move.tokenIndex}`] = move.from
    for (const captured of move.capturedTokens ?? []) {
      updates[`${captured.playerId}:${captured.tokenIndex}`] = captured.from
    }
    setAnimatedProgress(current => ({ ...current, ...updates }))

    const animate = (key: string, from: number, to: number) => {
      const direction = to >= from ? 1 : -1
      const start = from < 0 && to >= 0 ? 0 : from
      const steps: number[] = []
      if (from < 0 && to >= 0) steps.push(0)
      else if (from >= 0 && to < 0) {
        for (let value = from - 1; value >= 0; value--) steps.push(value)
        steps.push(-1)
      } else {
        for (let value = start + direction; direction > 0 ? value <= to : value >= to; value += direction) steps.push(value)
      }
      steps.forEach((value, index) => {
        const timer = window.setTimeout(() => {
          if (!cancelled) setAnimatedProgress(current => ({ ...current, [key]: value }))
        }, (index + 1) * 115)
        timers.push(timer)
      })
      const finish = window.setTimeout(() => {
        if (!cancelled) setAnimatedProgress(current => {
          const next = { ...current }
          delete next[key]
          return next
        })
      }, (steps.length + 1) * 115)
      timers.push(finish)
    }

    animate(`${move.playerId}:${move.tokenIndex}`, move.from, move.to)
    for (const captured of move.capturedTokens ?? []) {
      animate(`${captured.playerId}:${captured.tokenIndex}`, captured.from, -1)
    }
    return () => {
      cancelled = true
      timers.forEach(timer => window.clearTimeout(timer))
      // Drop any half-finished animation so pawns never stay on a wrong square.
      setAnimatedProgress(current => {
        const next = { ...current }
        for (const key of Object.keys(updates)) delete next[key]
        return next
      })
    }
  }, [gameState.lastMove?.timestamp])

  const arms = gameState.arms ?? 4
  const viewer = gameState.players.find(player => player.id === playerId)

  // Turn the board so the viewer's own home yard is at the bottom-left.
  // Only the picture turns: the real game positions never change.
  const theta = viewer ? 225 - (270 + (viewer.armIndex * 360) / arms + 180 / arms) : 0

  const L = buildLayout(arms, theta)
  const currentPlayer = getCurrentPlayer(gameState)
  const playersByArm = new Map<number, GamePlayer[]>()
  gameState.players.forEach(player =>
    playersByArm.set(player.armIndex, [...(playersByArm.get(player.armIndex) ?? []), player])
  )

  // ---- where does every pawn stand on the screen? ----
  type Placed = {
    player: GamePlayer
    tokenIndex: number
    progress: number
    at: Pt
    zone: 'yard' | 'cell' | 'finish'
  }
  const placed: Placed[] = []

  gameState.players.forEach(player => {
    const yard = L.yards[player.armIndex]
    const positions = gameState.tokens[player.id] ?? []

    positions.forEach((stored, tokenIndex) => {
      const progress = animatedProgress[`${player.id}:${tokenIndex}`] ?? stored
      let at: Pt
      let zone: Placed['zone'] = 'cell'

      if (progress === HOME_POSITION) {
        at = yard.nests[player.slotIndex][tokenIndex]
        zone = 'yard'
      } else if (hasFinished(player, progress)) {
        at = L.finish[player.armIndex][player.slotIndex][tokenIndex]
        zone = 'finish'
      } else if (progress >= player.trackLength - 1) {
        at = L.lane[player.armIndex][progress - (player.trackLength - 1)]
      } else {
        at = L.loop[(player.startOffset + progress) % L.total]
      }

      placed.push({ player, tokenIndex, progress, at, zone })
    })
  })

  const groups = new Map<string, Placed[]>()
  for (const item of placed) {
    const key = `${item.zone}:${item.at.x.toFixed(2)},${item.at.y.toFixed(2)}`
    groups.set(key, [...(groups.get(key) ?? []), item])
  }

  // ---- size of the picture ----
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const grow = (x: number, y: number, pad = 0) => {
    minX = Math.min(minX, x - pad)
    maxX = Math.max(maxX, x + pad)
    minY = Math.min(minY, y - pad)
    maxY = Math.max(maxY, y + pad)
  }
  L.cells.forEach(cell => grow(cell.x, cell.y, 0.6))

  const yardHalf = (YARD_SIZE / 2) * Math.SQRT2
  const labels = L.yards.flatMap((yard, k) => {
    const sitting = [...(playersByArm.get(k) ?? [])].sort((a, b) => a.slotIndex - b.slotIndex)
    const below = yard.centre.y >= 0
    const half = YARD_SIZE / 2

    return sitting.map((player, index) => {
      const step = 0.75 + index * 1.45
      const y = yard.centre.y + (below ? half + step : -half - step)
      const text = player.name.length > 12 ? `${player.name.slice(0, 11)}…` : player.name
      const width = 1.5 + text.length * 0.52 + (player.id === playerId ? 1.6 : 0)
      grow(yard.centre.x - width / 2, y, 0.8)
      grow(yard.centre.x + width / 2, y, 0.8)
      return { player, x: yard.centre.x, y, text, width }
    })
  })
  L.yards.forEach(yard => grow(yard.centre.x, yard.centre.y, yardHalf + 0.2))

  const pad = 0.45
  const viewBox = `${minX - pad} ${minY - pad} ${maxX - minX + pad * 2} ${maxY - minY + pad * 2}`

  return (
    <div className="orbit-board">
      <svg
        className="orbit-svg"
        viewBox={viewBox}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="Ludo board"
      >
        <defs>
          <filter id="yardShadow" x="-10%" y="-10%" width="120%" height="125%">
            <feDropShadow dx="0" dy="0.14" stdDeviation="0.16" floodColor="#000" floodOpacity="0.35" />
          </filter>
          {COLOR_KEYS.map(color => (
            <g key={`defs-${color}`}>
              <linearGradient id={`g-${color}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={lighten(COLORS[color], 0.3)} />
                <stop offset="1" stopColor={darken(COLORS[color], 0.1)} />
              </linearGradient>
              <linearGradient id={`pb-${color}`} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0" stopColor={darken(COLORS[color], 0.25)} />
                <stop offset="0.45" stopColor={lighten(COLORS[color], 0.3)} />
                <stop offset="1" stopColor={darken(COLORS[color], 0.3)} />
              </linearGradient>
              <radialGradient id={`ph-${color}`} cx="0.35" cy="0.3" r="0.8">
                <stop offset="0" stopColor="#ffffff" />
                <stop offset="0.3" stopColor={lighten(COLORS[color], 0.25)} />
                <stop offset="0.65" stopColor={COLORS[color]} />
                <stop offset="1" stopColor={darken(COLORS[color], 0.35)} />
              </radialGradient>
            </g>
          ))}
        </defs>

        {/* Home yards: room for 8 pawns (two players) in every yard */}
        {L.yards.map((yard, k) => {
          const sitting = playersByArm.get(k) ?? []
          const color = yard.color
          const active = sitting.some(player => currentPlayer?.id === player.id)
          const used = sitting.length > 0
          const fill = used ? `url(#g-${color})` : '#cfd3e3'
          return (
            <g key={`yard-${k}`} filter="url(#yardShadow)">
              <rect
                x={yard.centre.x - YARD_SIZE / 2}
                y={yard.centre.y - YARD_SIZE / 2}
                width={YARD_SIZE}
                height={YARD_SIZE}
                rx="0.9"
                fill={fill}
                stroke={active ? '#ffcf33' : DARK[color]}
                strokeWidth={active ? 0.2 : 0.08}
                className={active ? 'yard-active' : undefined}
              />
              <rect
                x={yard.centre.x - YARD_SIZE / 2 + 0.55}
                y={yard.centre.y - YARD_SIZE / 2 + 0.55}
                width={YARD_SIZE - 1.1}
                height={YARD_SIZE - 1.1}
                rx="0.6"
                fill={used ? '#ffffff' : '#eceef6'}
                stroke={used ? '#00000018' : 'none'}
                strokeWidth="0.06"
              />
              <line
                x1={yard.centre.x}
                y1={yard.centre.y - YARD_SIZE / 2 + 0.9}
                x2={yard.centre.x}
                y2={yard.centre.y + YARD_SIZE / 2 - 0.9}
                stroke="#d6d9e6"
                strokeWidth="0.06"
                strokeDasharray="0.2 0.18"
              />
              {yard.nests.map((group, slot) => {
                const owner = sitting.find(player => player.slotIndex === slot)
                return group.map((nest, i) => (
                  <g key={`${slot}-${i}`}>
                    <circle cx={nest.x} cy={nest.y} r="0.44" fill={owner ? '#a9aec4' : '#dfe2ee'} />
                    <circle
                      cx={nest.x}
                      cy={nest.y + 0.03}
                      r="0.36"
                      fill={owner ? '#cdd1e1' : '#eef0f7'}
                      stroke={owner ? 'none' : '#c6cadb'}
                      strokeWidth="0.05"
                      strokeDasharray={owner ? undefined : '0.14 0.1'}
                    />
                  </g>
                ))
              })}
            </g>
          )
        })}

        {/* Track and home lanes */}
        {L.cells.map(cell => (
          <g key={cell.key}>
            <rect
              x={cell.x - 0.47}
              y={cell.y - 0.47}
              width="0.94"
              height="0.94"
              rx="0.13"
              fill={cell.fill}
              stroke={cell.stroke}
              strokeWidth="0.05"
              transform={`rotate(${cell.angle} ${cell.x} ${cell.y})`}
            />
            {cell.safe && (
              <polygon
                points={starPoints(cell.x, cell.y, 0.36, 0.15)}
                fill={cell.startColor ? '#ffffff' : '#d3d7e6'}
                stroke={cell.startColor ? DARK[cell.startColor] : '#8f97b8'}
                strokeWidth="0.04"
                strokeLinejoin="round"
              />
            )}
            {cell.arrow && (
              <polygon
                points={cell.arrow.points}
                fill={COLORS[cell.arrow.color]}
                stroke={DARK[cell.arrow.color]}
                strokeWidth="0.04"
                strokeLinejoin="round"
              />
            )}
          </g>
        ))}

        {/* Centre: one coloured triangle per arm */}
        {L.triangles.map((triangle, k) => (
          <polygon
            key={`tri-${k}`}
            points={triangle.points}
            fill={`url(#g-${triangle.color})`}
            stroke="#ffffff"
            strokeWidth="0.08"
            strokeLinejoin="round"
          />
        ))}
        <circle r="0.32" fill="#ffffff" opacity="0.9" />
        <polygon points={starPoints(0, 0, 0.26, 0.11)} fill="#f5b400" />

        {/* Pawns */}
        {Array.from(groups.values()).flatMap(group => {
          const offsets = stackOffsets(group.length)
          return group.map((item, index) => {
            const offset = offsets[Math.min(index, offsets.length - 1)]
            const mine = item.player.id === playerId
            const selectable =
              mine && isMyTurn && legalMoves.includes(item.tokenIndex)
            const baseScale = item.zone === 'cell' ? 1 : item.zone === 'finish' ? 0.42 : 0.74
            return {
              selectable,
              node: (
                <Pawn
                  key={`${item.player.id}-${item.tokenIndex}`}
                  x={item.at.x + (item.zone === 'cell' ? offset.dx : 0)}
                  y={item.at.y + (item.zone === 'cell' ? offset.dy : 0)}
                  scale={baseScale * (item.zone === 'cell' ? offset.s : 1)}
                  color={item.player.color}
                  selectable={selectable}
                  mine={mine}
                  label={`${item.player.name} pawn ${item.tokenIndex + 1}`}
                  onClick={() => onTokenClick(item.tokenIndex)}
                />
              )
            }
          })
        })
          .sort((a, b) => Number(a.selectable) - Number(b.selectable))
          .map(entry => entry.node)}

        {/* Player names next to their yards */}
        {labels.map(label => {
          if (!label) return null
          const { player, x, y, text, width } = label
          const mine = player.id === playerId
          const isTurn = currentPlayer?.id === player.id
          const away = gameState.botControlled.includes(player.id)
          return (
            <g key={`label-${player.id}`}>
              <rect
                x={x - width / 2}
                y={y - 0.62}
                width={width}
                height="1.24"
                rx="0.62"
                fill="#ffffff"
                stroke={isTurn ? '#ffcf33' : COLORS[player.color]}
                strokeWidth={isTurn ? 0.14 : 0.08}
              />
              <circle cx={x - width / 2 + 0.62} cy={y} r="0.46" fill={COLORS[player.color]} />
              <text
                x={x - width / 2 + 0.62}
                y={y + 0.02}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize="0.62"
                fontWeight="800"
                fill="#fff"
              >
                {(player.avatar || player.name.slice(0, 1)).toUpperCase()}
              </text>
              <text
                x={x - width / 2 + 1.3}
                y={y + 0.03}
                dominantBaseline="central"
                fontSize="0.66"
                fontWeight="700"
                fill="#202333"
              >
                {text}
                {away ? ' 🤖' : ''}
              </text>
              {mine && (
                <text
                  x={x + width / 2 - 0.45}
                  y={y + 0.03}
                  textAnchor="end"
                  dominantBaseline="central"
                  fontSize="0.5"
                  fontWeight="800"
                  fill={DARK[player.color]}
                >
                  YOU
                </text>
              )}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
