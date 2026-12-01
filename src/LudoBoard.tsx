
import React, { useEffect, useRef, useState } from 'react'
import type {
  GameState,
  GamePlayer,
  PlayerColor
} from './game'

type Props = {
  gameState: GameState
  playerId: string
  legalMoves: number[]
  isMyTurn: boolean
  onTokenClick: (index: number) => void
}

type Cell = {
  row: number
  col: number
}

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

// Traditional clockwise 52-square outer track.
const TRACK: Cell[] = [
  { row: 6, col: 1 },
  { row: 6, col: 2 },
  { row: 6, col: 3 },
  { row: 6, col: 4 },
  { row: 6, col: 5 },
  { row: 5, col: 6 },
  { row: 4, col: 6 },
  { row: 3, col: 6 },
  { row: 2, col: 6 },
  { row: 1, col: 6 },
  { row: 0, col: 6 },
  { row: 0, col: 7 },
  { row: 0, col: 8 },
  { row: 1, col: 8 },
  { row: 2, col: 8 },
  { row: 3, col: 8 },
  { row: 4, col: 8 },
  { row: 5, col: 8 },
  { row: 6, col: 9 },
  { row: 6, col: 10 },
  { row: 6, col: 11 },
  { row: 6, col: 12 },
  { row: 6, col: 13 },
  { row: 6, col: 14 },
  { row: 7, col: 14 },
  { row: 8, col: 14 },
  { row: 8, col: 13 },
  { row: 8, col: 12 },
  { row: 8, col: 11 },
  { row: 8, col: 10 },
  { row: 8, col: 9 },
  { row: 9, col: 8 },
  { row: 10, col: 8 },
  { row: 11, col: 8 },
  { row: 12, col: 8 },
  { row: 13, col: 8 },
  { row: 14, col: 8 },
  { row: 14, col: 7 },
  { row: 14, col: 6 },
  { row: 13, col: 6 },
  { row: 12, col: 6 },
  { row: 11, col: 6 },
  { row: 10, col: 6 },
  { row: 9, col: 6 },
  { row: 8, col: 5 },
  { row: 8, col: 4 },
  { row: 8, col: 3 },
  { row: 8, col: 2 },
  { row: 8, col: 1 },
  { row: 8, col: 0 },
  { row: 7, col: 0 },
  { row: 6, col: 0 }
]

// Six home-lane cells for each traditional colour.
const HOME_LANES: Record<PlayerColor, Cell[]> = {
  red: [
    { row: 7, col: 1 },
    { row: 7, col: 2 },
    { row: 7, col: 3 },
    { row: 7, col: 4 },
    { row: 7, col: 5 },
    { row: 7, col: 6 }
  ],
  blue: [
    { row: 1, col: 7 },
    { row: 2, col: 7 },
    { row: 3, col: 7 },
    { row: 4, col: 7 },
    { row: 5, col: 7 },
    { row: 6, col: 7 }
  ],
  green: [
    { row: 7, col: 13 },
    { row: 7, col: 12 },
    { row: 7, col: 11 },
    { row: 7, col: 10 },
    { row: 7, col: 9 },
    { row: 7, col: 8 }
  ],
  yellow: [
    { row: 13, col: 7 },
    { row: 12, col: 7 },
    { row: 11, col: 7 },
    { row: 10, col: 7 },
    { row: 9, col: 7 },
    { row: 8, col: 7 }
  ],
  purple: [
    { row: 7, col: 1 },
    { row: 7, col: 2 },
    { row: 7, col: 3 },
    { row: 7, col: 4 },
    { row: 7, col: 5 },
    { row: 7, col: 6 }
  ],
  orange: [
    { row: 1, col: 7 },
    { row: 2, col: 7 },
    { row: 3, col: 7 },
    { row: 4, col: 7 },
    { row: 5, col: 7 },
    { row: 6, col: 7 }
  ],
  teal: [
    { row: 7, col: 13 },
    { row: 7, col: 12 },
    { row: 7, col: 11 },
    { row: 7, col: 10 },
    { row: 7, col: 9 },
    { row: 7, col: 8 }
  ],
  pink: [
    { row: 13, col: 7 },
    { row: 12, col: 7 },
    { row: 11, col: 7 },
    { row: 10, col: 7 },
    { row: 9, col: 7 },
    { row: 8, col: 7 }
  ]
}

const BASES: Record<PlayerColor, {
  row: number
  col: number
}> = {
  red: { row: 9, col: 0 },
  blue: { row: 0, col: 0 },
  green: { row: 0, col: 9 },
  yellow: { row: 9, col: 9 },
  purple: { row: 9, col: 0 },
  orange: { row: 0, col: 0 },
  teal: { row: 0, col: 9 },
  pink: { row: 9, col: 9 }
}

const SAFE_SQUARES = [8, 21, 34, 47]

function getTrackCell(
  player: GamePlayer,
  progress: number
): Cell | null {
  if (progress < 0 || progress >= 52) return null

  const index =
    (player.startOffset + progress) % 52

  return TRACK[index]
}

function getHomeCell(
  player: GamePlayer,
  progress: number
): Cell | null {
  if (progress < 52 || progress > 57) return null

  const lane = HOME_LANES[player.color]
  return lane[progress - 52] ?? null
}

function getBaseTokenCell(
  player: GamePlayer,
  tokenIndex: number
): Cell {
  const base = BASES[player.color]
  // The second player sharing a traditional quadrant receives a separate
  // 2x2 pawn cluster, so eight-player home pawns never occupy identical cells.
  const clusters = [
    [
      { row: 1, col: 1 }, { row: 1, col: 3 },
      { row: 3, col: 1 }, { row: 3, col: 3 }
    ],
    [
      { row: 2, col: 2 }, { row: 2, col: 4 },
      { row: 4, col: 2 }, { row: 4, col: 4 }
    ]
  ]
  const clusterByColor: Record<PlayerColor, number> = {
    red: 0, blue: 0, green: 0, yellow: 0,
    purple: 1, orange: 1, teal: 1, pink: 1
  }
  const slot = clusters[clusterByColor[player.color]][tokenIndex]
  return { row: base.row + slot.row, col: base.col + slot.col }
}

function getLaneColor(color: PlayerColor): PlayerColor {
  if (color === 'purple') return 'red'
  if (color === 'orange') return 'blue'
  if (color === 'teal') return 'green'
  if (color === 'pink') return 'yellow'
  return color
}

function getPlayerCell(
  player: GamePlayer,
  progress: number,
  tokenIndex: number
): Cell | null {
  if (progress === -1) {
    return getBaseTokenCell(player, tokenIndex)
  }

  if (progress >= 52) {
    return getHomeCell(player, progress)
  }

  return getTrackCell(player, progress)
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

  const [red, blue, green, yellow] = [
    'red',
    'blue',
    'green',
    'yellow'
  ] as PlayerColor[]

  const currentPlayer =
    gameState.players.find(p => p.id === playerId)

  const rotationByLane: Record<number, number> = {
    0: 0,
    1: -90,
    2: 180,
    3: 90
  }

  const rotation = currentPlayer
    ? rotationByLane[currentPlayer.laneIndex] ?? 0
    : 0

  const cells: React.ReactNode[] = []

  const tokenLocations = new Map<
    string,
    {
      player: GamePlayer
      tokenIndex: number
      progress: number
    }[]
  >()

  gameState.players.forEach(player => {
    const positions = gameState.tokens[player.id] ?? []

    positions.forEach((storedProgress, tokenIndex) => {
      const progress = animatedProgress[`${player.id}:${tokenIndex}`] ?? storedProgress
      const cell = getPlayerCell(
        player,
        progress,
        tokenIndex
      )

      if (!cell) return

      const key = `${cell.row}-${cell.col}`
      const existing = tokenLocations.get(key) ?? []

      existing.push({
        player,
        tokenIndex,
        progress
      })

      tokenLocations.set(key, existing)
    })
  })

  const playersByLane = new Map<number, GamePlayer[]>()
  gameState.players.forEach(player => {
    const existing = playersByLane.get(player.laneIndex) ?? []
    existing.push(player)
    playersByLane.set(player.laneIndex, existing)
  })

  function getBaseOwner(
    row: number,
    col: number
  ): PlayerColor | null {
    if (row >= 9 && row <= 14 && col >= 0 && col <= 5) {
      return red
    }

    if (row >= 0 && row <= 5 && col >= 0 && col <= 5) {
      return blue
    }

    if (row >= 0 && row <= 5 && col >= 9 && col <= 14) {
      return green
    }

    if (row >= 9 && row <= 14 && col >= 9 && col <= 14) {
      return yellow
    }

    return null
  }

  function getHomeLaneOwner(
    row: number,
    col: number
  ): PlayerColor | null {
    for (const color of [
      red,
      blue,
      green,
      yellow
    ]) {
      const lane = HOME_LANES[color]

      if (lane.some(cell =>
        cell.row === row && cell.col === col
      )) {
        return color
      }
    }

    return null
  }

  function getTrackIndex(
    row: number,
    col: number
  ): number {
    return TRACK.findIndex(
      cell => cell.row === row && cell.col === col
    )
  }

  function getSafeStar(
    row: number,
    col: number
  ): boolean {
    const index = getTrackIndex(row, col)
    const extraStars = gameState.players.map(player => (player.startOffset + 1) % 52)
    return SAFE_SQUARES.includes(index) || extraStars.includes(index)
  }

  function getStartColor(
    row: number,
    col: number
  ): PlayerColor | null {
    const index = getTrackIndex(row, col)

    if (index === 0) return red
    if (index === 13) return blue
    if (index === 26) return green
    if (index === 39) return yellow

    return null
  }

  function renderTokens(
    row: number,
    col: number
  ) {
    const key = `${row}-${col}`
    const tokens = tokenLocations.get(key) ?? []

    return (
      <div className="board-token-stack">
        {tokens.map(token => {
          const isMine =
            token.player.id === playerId

          const selectable =
            isMine &&
            isMyTurn &&
            legalMoves.includes(token.tokenIndex)

          return (
            <button
              type="button"
              key={`${token.player.id}-${token.tokenIndex}`}
              className={[
                'ludo-token',
                `token-${token.player.color}`,
                selectable ? 'token-selectable' : '',
                isMine ? 'token-mine' : '',
                token.progress === 57 ? 'token-finished' : ''
              ].join(' ')}
              style={{
                background: COLORS[token.player.color],
                borderColor: '#ffffff',
                zIndex: selectable ? 20 : 5,
                transform: `rotate(${-rotation}deg)`
              }}
              disabled={!selectable}
              onClick={() => onTokenClick(token.tokenIndex)}
              title={`${token.player.name} pawn ${token.tokenIndex + 1}`}
            >
              <span>{token.tokenIndex + 1}</span>
            </button>
          )
        })}
      </div>
    )
  }

  function renderCell(
    row: number,
    col: number
  ) {
    const baseOwner = getBaseOwner(row, col)
    const laneOwner = getHomeLaneOwner(row, col)
    const trackIndex = getTrackIndex(row, col)
    const startColor = getStartColor(row, col)
    const isStar = getSafeStar(row, col)

    const isCentre =
      row >= 6 && row <= 8 &&
      col >= 6 && col <= 8

    let className = 'ludo-cell'

    if (trackIndex >= 0) {
      className += ' track-cell'
    }

    if (baseOwner) {
      className += ` base-cell base-${baseOwner}`
    }

    if (laneOwner) {
      className += ` lane-cell lane-${laneOwner}`
    }

    if (isCentre) {
      className += ' centre-cell'
    }

    if (isStar) {
      className += ' safe-cell'
    }

    if (startColor) {
      className += ` start-cell start-${startColor}`
    }

    const baseLaneIndex = baseOwner === red ? 0 : baseOwner === blue ? 1 : baseOwner === green ? 2 : baseOwner === yellow ? 3 : -1
    const playerLabels = baseLaneIndex >= 0
      ? playersByLane.get(baseLaneIndex) ?? []
      : []

    return (
      <div
        key={`${row}-${col}`}
        className={className}
        style={{
          background:
            baseOwner
              ? PALE[baseOwner]
              : laneOwner
                ? PALE[laneOwner]
                : undefined
        }}
      >
        {baseOwner &&
          row === BASES[baseOwner].row &&
          col === BASES[baseOwner].col + 2 && (
            <div className="base-player-label" style={{ transform: `translateX(-50%) rotate(${-rotation}deg)` }}>
              {playerLabels.map(player => (
                <span className="base-player-chip" key={player.id} style={{ color: COLORS[player.color] }}>
                  <b className="base-player-avatar" style={{ background: COLORS[player.color] }}>
                    {(player.avatar || player.name.slice(0, 1)).toUpperCase()}
                  </b>
                  <span>{player.name}{player.id === playerId ? ' · YOU' : ''}</span>
                </span>
              ))}
            </div>
          )}

        {isStar && (
          <span className="safe-star">★</span>
        )}

        {startColor && (
          <span
            className="start-marker"
            style={{
              background: COLORS[startColor]
            }}
          />
        )}

        {renderTokens(row, col)}
      </div>
    )
  }

  for (let row = 0; row < 15; row++) {
    for (let col = 0; col < 15; col++) {
      cells.push(renderCell(row, col))
    }
  }

  return (
    <div className="ludo-board-container">
      <div className="board-player-labels">
        {gameState.players.map(player => (
          <div
            className={`board-player-label ${player.id === playerId ? 'board-player-self' : ''}`}
            key={player.id}
          >
            <span
              className="board-player-dot"
              style={{
                background: COLORS[player.color]
              }}
            />
            <span>{player.name}</span>
            {player.id === playerId && (
              <span className="board-you-label">YOU</span>
            )}
          </div>
        ))}
      </div>

      <div className="ludo-board-frame">
        <div
          className="ludo-grid"
          style={{
            transform: `rotate(${rotation}deg)`
          }}
        >
          {cells}
          <div className="centre-finish" aria-label="Ludo finishing centre">
            <div className="finish-triangle finish-red" />
            <div className="finish-triangle finish-blue" />
            <div className="finish-triangle finish-green" />
            <div className="finish-triangle finish-yellow" />
            <div className="finish-core">★</div>
          </div>
        </div>
      </div>

      <div className="board-legend">
        <span>
          <span className="legend-star">★</span>
          Safe square
        </span>
        <span>
          <span className="legend-dot" />
          Your selectable pawns glow
        </span>
      </div>
    </div>
  )
}
