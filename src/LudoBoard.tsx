import React from 'react'
import type { GameState, GamePlayer, PlayerColor } from './game'

type Props = {
  gameState: GameState
  playerId: string
  legalMoves: number[]
  isMyTurn: boolean
  onTokenClick: (index: number) => void
}

const colorMap: Record<PlayerColor, string> = {
  red: '#e94b55', blue: '#3978df', green: '#25a765', yellow: '#e8b92e',
  purple: '#9856dc', orange: '#ed8734', teal: '#20a7a0', pink: '#df639e'
}

// A traditional 15 × 15 Ludo cross: 52 shared outer squares.
const track: [number, number][] = [
  [1,6],[2,6],[3,6],[4,6],[5,6],[6,5],[6,4],[6,3],[6,2],[6,1],[6,0],
  [7,0],[8,0],[8,1],[8,2],[8,3],[8,4],[8,5],[9,6],[10,6],[11,6],[12,6],[13,6],[14,6],
  [14,7],[14,8],[13,8],[12,8],[11,8],[10,8],[9,8],[8,9],[8,10],[8,11],[8,12],[8,13],[8,14],
  [7,14],[6,14],[6,13],[6,12],[6,11],[6,10],[6,9],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8],[0,7],[0,6]
]

// Four traditional finishing lanes, in red / blue / green / yellow order.
const homeLanes: [number, number][][] = [
  [[1,7],[2,7],[3,7],[4,7],[5,7],[6,7]],
  [[7,1],[7,2],[7,3],[7,4],[7,5],[7,6]],
  [[13,7],[12,7],[11,7],[10,7],[9,7],[8,7]],
  [[7,13],[7,12],[7,11],[7,10],[7,9],[7,8]]
]

// Four tokens per player; a second player sharing a traditional lane gets
// four additional marked positions in the same coloured home base.
const baseTokenCells: [number, number][][] = [
  [[1,1],[3,1],[1,3],[3,3],[2,2],[4,2],[2,4],[4,4]],
  [[10,1],[12,1],[10,3],[12,3],[11,2],[13,2],[11,4],[13,4]],
  [[10,10],[12,10],[10,12],[12,12],[11,11],[13,11],[11,13],[13,13]],
  [[1,10],[3,10],[1,12],[3,12],[2,11],[4,11],[2,13],[4,13]]
]

const baseAreas = [
  { x0: 0, x1: 5, y0: 0, y1: 5, color: 'red' as PlayerColor },
  { x0: 9, x1: 14, y0: 0, y1: 5, color: 'blue' as PlayerColor },
  { x0: 9, x1: 14, y0: 9, y1: 14, color: 'green' as PlayerColor },
  { x0: 0, x1: 5, y0: 9, y1: 14, color: 'yellow' as PlayerColor }
]

function getLaneIndex(player: GamePlayer, playerIndex: number): number {
  return Number.isInteger(player.laneIndex) ? player.laneIndex % 4 : playerIndex % 4
}

function getTokenCell(player: GamePlayer, playerIndex: number, progress: number, tokenIndex: number): [number, number] | null {
  if (progress < 0) {
    const laneIndex = getLaneIndex(player, playerIndex)
    const pair = Math.floor((player.slotIndex ?? playerIndex) / 4)
    const bayIndex = (pair * 4 + tokenIndex) % 8
    return baseTokenCells[laneIndex][bayIndex]
  }
  if (progress < 52) {
    return track[(player.startOffset + progress) % 52]
  }
  const laneIndex = getLaneIndex(player, playerIndex)
  return homeLanes[laneIndex][Math.min(progress - 52, 5)]
}

export default function LudoBoard({ gameState, playerId, legalMoves, isMyTurn, onTokenClick }: Props) {
  const tokenMap = new Map<string, { player: GamePlayer; tokenIndex: number; clickable: boolean }[]>()
  gameState.players.forEach((player, playerIndex) => {
    ;(gameState.tokens[player.id] ?? []).forEach((progress, tokenIndex) => {
      const cell = getTokenCell(player, playerIndex, progress, tokenIndex)
      if (!cell) return
      const key = `${cell[0]}-${cell[1]}`
      const list = tokenMap.get(key) ?? []
      list.push({
        player,
        tokenIndex,
        clickable: player.id === playerId && isMyTurn && legalMoves.includes(tokenIndex)
      })
      tokenMap.set(key, list)
    })
  })

  const startColors = new Map<number, string>()
  gameState.players.forEach(player => startColors.set(player.startOffset, colorMap[player.color]))
  const starSquares = new Set([8, 21, 34, 47])

  const getCellStyle = (x: number, y: number): React.CSSProperties => {
    let background = '#fff'
    let border = '1px solid #cbd0d9'

    const base = baseAreas.find(area => x >= area.x0 && x <= area.x1 && y >= area.y0 && y <= area.y1)
    if (base) background = `${colorMap[base.color]}35`

    // White token bay in each coloured home base.
    if (
      (x >= 1 && x <= 4 && y >= 1 && y <= 4) ||
      (x >= 10 && x <= 13 && y >= 1 && y <= 4) ||
      (x >= 10 && x <= 13 && y >= 10 && y <= 13) ||
      (x >= 1 && x <= 4 && y >= 10 && y <= 13)
    ) {
      background = '#fff'
      border = '1px solid #e5e7eb'
    }

    const trackIndex = track.findIndex(([tx, ty]) => tx === x && ty === y)
    if (trackIndex >= 0) {
      background = '#fff'
      if (startColors.has(trackIndex)) background = startColors.get(trackIndex) ?? '#fff'
      if (starSquares.has(trackIndex)) background = '#fff5d8'
    }

    homeLanes.forEach((lane, laneIndex) => {
      if (lane.some(([lx, ly]) => lx === x && ly === y)) {
        background = `${['#e94b55','#3978df','#25a765','#e8b92e'][laneIndex]}65`
      }
    })

    if (x >= 6 && x <= 8 && y >= 6 && y <= 8) {
      const isLaneCell = homeLanes.some(lane => lane.some(([lx, ly]) => lx === x && ly === y))
      if (x === 7 && y === 7) {
        background = 'conic-gradient(#e94b55 0 25%, #3978df 25% 50%, #25a765 50% 75%, #e8b92e 75% 100%)'
      } else if (!isLaneCell) {
        background = '#f3f4f6'
      }
    }

    return { background, border }
  }

  return (
    <div className="orbit-board-wrap">
      <div className="orbit-board" role="img" aria-label="Traditional four-colour Ludo board">
        {Array.from({ length: 225 }, (_, index) => {
          const x = index % 15
          const y = Math.floor(index / 15)
          const tokens = tokenMap.get(`${x}-${y}`) ?? []
          const trackIndex = track.findIndex(([tx, ty]) => tx === x && ty === y)
          const isStar = trackIndex >= 0 && starSquares.has(trackIndex)

          return (
            <div key={`${x}-${y}`} className="orbit-cell" style={getCellStyle(x, y)}>
              {isStar && <span className="orbit-star">★</span>}
              {x === 7 && y === 7 && <span className="orbit-center">✦</span>}
              {tokens.map(token => (
                <button
                  key={`${token.player.id}-${token.tokenIndex}`}
                  type="button"
                  className="orbit-token"
                  disabled={!token.clickable}
                  onClick={() => onTokenClick(token.tokenIndex)}
                  title={`${token.player.name} token ${token.tokenIndex + 1}`}
                  style={{
                    background: colorMap[token.player.color],
                    border: token.clickable ? '2px solid #fff' : '1px solid #fff',
                    boxShadow: token.clickable ? '0 0 0 2px #8b5cf6, 0 2px 5px #0006' : '0 1px 3px #0005',
                    width: tokens.length > 1 ? '44%' : '78%',
                    height: tokens.length > 1 ? '44%' : '78%',
                    cursor: token.clickable ? 'pointer' : 'default'
                  }}
                >
                  {token.tokenIndex + 1}
                </button>
              ))}
            </div>
          )
        })}
      </div>

      <div className="orbit-player-strip">
        {gameState.players.map((player, index) => (
          <div key={player.id} className="orbit-player-card" style={{
            borderColor: colorMap[player.color],
            background: player.id === gameState.players[gameState.turnIndex % gameState.players.length]?.id ? '#292d43' : '#171b2a'
          }}>
            <span className="orbit-player-dot" style={{ background: colorMap[player.color] }} />
            <span>{player.name}</span>
            {player.id === gameState.players[gameState.turnIndex % gameState.players.length]?.id && <small>TURN</small>}
            {gameState.players.length > 4 && <small>LANE {getLaneIndex(player, index) + 1}</small>}
          </div>
        ))}
      </div>

      <style>{`
        .orbit-board-wrap{width:100%;max-width:650px;margin:12px auto}
        .orbit-board{display:grid;grid-template-columns:repeat(15,minmax(0,1fr));aspect-ratio:1;width:100%;overflow:hidden;border:4px solid #30364c;border-radius:12px;background:#fff;box-shadow:0 12px 32px #0005}
        .orbit-cell{min-width:0;min-height:0;display:flex;flex-wrap:wrap;justify-content:center;align-items:center;align-content:center;position:relative;gap:1px}
        .orbit-token{min-width:0;min-height:0;max-width:30px;max-height:30px;border-radius:50%;color:#fff;font-size:clamp(6px,1.3vw,10px);font-weight:900;padding:0;z-index:2;touch-action:manipulation;line-height:1}
        .orbit-star{position:absolute;color:#d49b20;font-size:clamp(9px,2vw,17px);pointer-events:none}
        .orbit-center{position:absolute;color:#fff;font-size:clamp(12px,3vw,25px);text-shadow:0 1px 3px #0008;pointer-events:none}
        .orbit-player-strip{display:flex;flex-wrap:wrap;gap:7px;justify-content:center;margin-top:12px}
        .orbit-player-card{display:flex;align-items:center;gap:6px;border:1px solid;border-radius:20px;padding:6px 9px;color:white;font-size:11px}
        .orbit-player-card small{font-size:9px;color:#c7c9d5}
        .orbit-player-dot{width:9px;height:9px;border-radius:50%;flex:none}
      `}</style>
    </div>
  )
}
