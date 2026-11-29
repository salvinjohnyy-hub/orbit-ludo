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
  red: '#e53935', blue: '#2878d0', green: '#159447', yellow: '#f2c230',
  purple: '#9856dc', orange: '#ed8734', teal: '#20a7a0', pink: '#df639e'
}

// 52-square clockwise outer route on a traditional 15 x 15 Ludo board.
const track: [number, number][] = [
  [1,6],[2,6],[3,6],[4,6],[5,6],[6,5],[6,4],[6,3],[6,2],[6,1],[6,0],
  [7,0],[8,0],[8,1],[8,2],[8,3],[8,4],[8,5],[9,6],[10,6],[11,6],[12,6],[13,6],[14,6],
  [14,7],[14,8],[13,8],[12,8],[11,8],[10,8],[9,8],[8,9],[8,10],[8,11],[8,12],[8,13],[8,14],
  [7,14],[6,14],[6,13],[6,12],[6,11],[6,10],[6,9],[5,8],[4,8],[3,8],[2,8],[1,8],[0,8],[0,7],[0,6]
]

const homeLanes: [number, number][][] = [
  [[1,7],[2,7],[3,7],[4,7],[5,7],[6,7]],
  [[7,1],[7,2],[7,3],[7,4],[7,5],[7,6]],
  [[13,7],[12,7],[11,7],[10,7],[9,7],[8,7]],
  [[7,13],[7,12],[7,11],[7,10],[7,9],[7,8]]
]

const laneColors = ['red', 'blue', 'green', 'yellow'] as const
const starts = [0, 13, 26, 39]
const starSquares = new Set([8, 21, 34, 47])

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

function getLaneIndex(player: GamePlayer, index: number): number {
  return Number.isInteger(player.laneIndex) ? player.laneIndex % 4 : index % 4
}

function getTokenCell(player: GamePlayer, index: number, progress: number, tokenIndex: number): [number, number] {
  if (progress < 0) {
    const lane = getLaneIndex(player, index)
    const pair = Math.floor((player.slotIndex ?? index) / 4)
    return baseTokenCells[lane][(pair * 4 + tokenIndex) % 8]
  }
  if (progress < 52) return track[(player.startOffset + progress) % 52]
  return homeLanes[getLaneIndex(player, index)][Math.min(progress - 52, 5)]
}

function isPlayable(x: number, y: number): boolean {
  const base = (x <= 5 && y <= 5) ||
    (x >= 9 && x <= 14 && y <= 5) ||
    (x >= 9 && x <= 14 && y >= 9 && y <= 14) ||
    (x <= 5 && y >= 9 && y <= 14)
  return base || (x >= 6 && x <= 8) || (y >= 6 && y <= 8)
}

export default function LudoBoard({ gameState, playerId, legalMoves, isMyTurn, onTokenClick }: Props) {
  const tokenMap = new Map<string, { player: GamePlayer; tokenIndex: number; clickable: boolean }[]>()

  gameState.players.forEach((player, index) => {
    ;(gameState.tokens[player.id] ?? []).forEach((progress, tokenIndex) => {
      const [x, y] = getTokenCell(player, index, progress, tokenIndex)
      const key = `${x}-${y}`
      const list = tokenMap.get(key) ?? []
      list.push({
        player,
        tokenIndex,
        clickable: player.id === playerId && isMyTurn && legalMoves.includes(tokenIndex)
      })
      tokenMap.set(key, list)
    })
  })

  function cellStyle(x: number, y: number): React.CSSProperties {
    if (!isPlayable(x, y)) return { background: 'transparent', border: 'none' }

    let background = '#fff'
    let border = '1px solid #aeb5bf'
    const base = baseAreas.find(a => x >= a.x0 && x <= a.x1 && y >= a.y0 && y <= a.y1)
    if (base) {
      background = colorMap[base.color]
      border = '1px solid rgba(0,0,0,.12)'
    }

    const innerBase =
      (x >= 1 && x <= 4 && y >= 1 && y <= 4) ||
      (x >= 10 && x <= 13 && y >= 1 && y <= 4) ||
      (x >= 10 && x <= 13 && y >= 10 && y <= 13) ||
      (x >= 1 && x <= 4 && y >= 10 && y <= 13)
    if (innerBase) {
      background = '#fff'
      border = '1px solid rgba(0,0,0,.13)'
    }

    const trackIndex = track.findIndex(([tx, ty]) => tx === x && ty === y)
    if (trackIndex >= 0) {
      background = '#fff'
      border = '1px solid #aeb5bf'
      const startIndex = starts.indexOf(trackIndex)
      if (startIndex >= 0) background = colorMap[laneColors[startIndex]]
      else if (starSquares.has(trackIndex)) background = '#fff4cc'
    }

    homeLanes.forEach((lane, i) => {
      if (lane.some(([lx, ly]) => lx === x && ly === y)) {
        background = colorMap[laneColors[i]]
        border = '1px solid rgba(0,0,0,.13)'
      }
    })

    // Keep the 3 x 3 centre clear; the four-colour finish is drawn above it.
    if (x >= 6 && x <= 8 && y >= 6 && y <= 8) {
      background = '#fff'
      border = '1px solid #aeb5bf'
    }
    return { background, border }
  }

  return (
    <div className="orbit-board-wrap">
      <div className="orbit-board" aria-label="Traditional cross-shaped Ludo board">
        {Array.from({ length: 225 }, (_, index) => {
          const x = index % 15
          const y = Math.floor(index / 15)
          const playable = isPlayable(x, y)
          const tokens = tokenMap.get(`${x}-${y}`) ?? []
          const trackIndex = track.findIndex(([tx, ty]) => tx === x && ty === y)
          const isStar = trackIndex >= 0 && starSquares.has(trackIndex)
          const isHomeSlot = baseTokenCells.some(cells => cells.some(([sx, sy]) => sx === x && sy === y))
          const isInnerBase =
            (x >= 1 && x <= 4 && y >= 1 && y <= 4) ||
            (x >= 10 && x <= 13 && y >= 1 && y <= 4) ||
            (x >= 10 && x <= 13 && y >= 10 && y <= 13) ||
            (x >= 1 && x <= 4 && y >= 10 && y <= 13)

          return (
            <div key={`${x}-${y}`} className={`orbit-cell${playable ? ' is-playable' : ''}${isInnerBase ? ' is-inner-base' : ''}`} style={cellStyle(x, y)}>
              {isHomeSlot && <span className="orbit-home-slot" />}
              {isStar && <span className="orbit-star">★</span>}
              {tokens.map(token => (
                <button
                  key={`${token.player.id}-${token.tokenIndex}`}
                  type="button"
                  className="orbit-token"
                  disabled={!token.clickable}
                  onClick={() => onTokenClick(token.tokenIndex)}
                  aria-label={`${token.player.name}, token ${token.tokenIndex + 1}`}
                  style={{
                    background: colorMap[token.player.color],
                    border: token.clickable ? '2px solid #fff' : '1px solid #fff',
                    boxShadow: token.clickable ? '0 0 0 2px #6d35c5, 0 2px 5px #0007' : '0 1px 3px #0006',
                    width: tokens.length > 1 ? '46%' : '76%',
                    height: tokens.length > 1 ? '46%' : '76%',
                    cursor: token.clickable ? 'pointer' : 'default'
                  }}
                >{token.tokenIndex + 1}</button>
              ))}
            </div>
          )
        })}
        <div className="orbit-finish" aria-hidden="true">
          <span className="finish-red" />
          <span className="finish-blue" />
          <span className="finish-green" />
          <span className="finish-yellow" />
        </div>
      </div>

      <div className="orbit-player-strip">
        {gameState.players.map((player, index) => {
          const current = player.id === gameState.players[gameState.turnIndex % gameState.players.length]?.id
          return (
            <div key={player.id} className="orbit-player-card" style={{
              borderColor: colorMap[player.color],
              background: current ? '#292d43' : '#171b2a'
            }}>
              <span className="orbit-player-dot" style={{ background: colorMap[player.color] }} />
              <span>{player.name}</span>
              {current && <small>TURN</small>}
              {gameState.players.length > 4 && <small>LANE {getLaneIndex(player, index) + 1}</small>}
            </div>
          )
        })}
      </div>

      <style>{`
        .orbit-board-wrap{width:100%;max-width:650px;margin:12px auto;padding:clamp(5px,1.5vw,10px);box-sizing:border-box;border-radius:12px;background:#f4f0e6;border:1px solid #d5cdbb;box-shadow:0 8px 25px #0003}
        .orbit-board{position:relative;display:grid;grid-template-columns:repeat(15,minmax(0,1fr));grid-template-rows:repeat(15,minmax(0,1fr));aspect-ratio:1;width:100%;overflow:hidden;background:#fff;border:1px solid #59616b;box-sizing:border-box}
        .orbit-cell{min-width:0;min-height:0;display:flex;flex-wrap:wrap;justify-content:center;align-items:center;align-content:center;position:relative;gap:1px;box-sizing:border-box}
        .orbit-cell.is-inner-base{margin:0}
        .orbit-home-slot{position:absolute;width:72%;height:72%;border-radius:50%;background:#fff;border:2px solid #b8bdc5;box-shadow:inset 0 2px 4px #0001,0 1px 2px #0002}
        .orbit-token{position:relative;min-width:0;min-height:0;max-width:30px;max-height:30px;border-radius:50%;color:#fff;font-size:clamp(6px,1.3vw,10px);font-weight:900;padding:0;z-index:3;touch-action:manipulation;line-height:1}
        .orbit-star{position:absolute;color:#b78312;font-size:clamp(9px,2vw,17px);pointer-events:none;z-index:1;text-shadow:0 1px #fff}
        .orbit-finish{position:absolute;left:40%;top:40%;width:20%;height:20%;pointer-events:none;z-index:2;border:1px solid #68717b;box-sizing:border-box}
        .orbit-finish span{position:absolute;inset:0}
        .orbit-finish .finish-red{background:#e53935;clip-path:polygon(0 0,0 100%,50% 50%)}
        .orbit-finish .finish-blue{background:#2878d0;clip-path:polygon(0 0,100% 0,50% 50%)}
        .orbit-finish .finish-green{background:#159447;clip-path:polygon(100% 0,100% 100%,50% 50%)}
        .orbit-finish .finish-yellow{background:#f2c230;clip-path:polygon(0 100%,100% 100%,50% 50%)}
        .orbit-player-strip{display:flex;flex-wrap:wrap;gap:7px;justify-content:center;margin-top:12px}
        .orbit-player-card{display:flex;align-items:center;gap:6px;border:1px solid;border-radius:20px;padding:6px 9px;color:white;font-size:11px}
        .orbit-player-card small{font-size:9px;color:#c7c9d5}
        .orbit-player-dot{width:9px;height:9px;border-radius:50%;flex:none}
      `}</style>
    </div>
  )
}
