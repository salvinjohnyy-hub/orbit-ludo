export type PlayerColor =
  | 'red'
  | 'blue'
  | 'green'
  | 'yellow'
  | 'purple'
  | 'orange'
  | 'teal'
  | 'pink'

export type Player = {
  id: string
  name: string
  color: PlayerColor
  isSpectator?: boolean
}

export type GamePlayer = Player & {
  /** Position of this player's start square on the shared 52-square loop. */
  startOffset: number
  /** One of the four traditional bases/home lanes. Extra players share a lane. */
  laneIndex: number
  /** Position in the room's active-player order. */
  slotIndex: number
}

export type GameState = {
  players: GamePlayer[]
  tokens: Record<string, number[]>
  turnIndex: number
  diceValue: number | null
  winnerId: string | null
}

export const PLAYER_COLORS: PlayerColor[] = [
  'red', 'blue', 'green', 'yellow',
  'purple', 'orange', 'teal', 'pink'
]

export const TRACK_LENGTH = 52
export const HOME_LENGTH = 6
export const FINISH_POSITION = TRACK_LENGTH + HOME_LENGTH - 1 // 57

// Four-player starts match the four traditional Ludo arms.
const CLASSIC_STARTS = [50, 11, 24, 37]
const EIGHT_PLAYER_STARTS = [50, 11, 24, 37, 50, 11, 24, 37]
const STAR_SQUARES = [8, 21, 34, 47]

export function createRoomCode(): string {
  return Math.random().toString(36).slice(2, 8).toUpperCase()
}

export function rollDie(): number {
  return Math.floor(Math.random() * 6) + 1
}

export function canLeaveHome(roll: number): boolean {
  return roll === 6
}

export function createInitialGameState(players: Player[]): GameState {
  const activePlayers = players.filter(player => !player.isSpectator)

  if (activePlayers.length < 2 || activePlayers.length > 8) {
    throw new Error('A Ludo game requires 2 to 8 active players.')
  }

  // Up to four players use the classic start squares. With 5–8 players,
  // additional players share one of the four traditional routes and
  // finishing lanes. This keeps every route connected to its home lane.
  const starts = activePlayers.length <= 4
    ? CLASSIC_STARTS.slice(0, activePlayers.length)
    : EIGHT_PLAYER_STARTS.slice(0, activePlayers.length)

  const gamePlayers: GamePlayer[] = activePlayers.map((player, index) => ({
    ...player,
    startOffset: starts[index],
    laneIndex: index % 4,
    slotIndex: index
  }))

  const tokens: Record<string, number[]> = {}
  for (const player of gamePlayers) tokens[player.id] = [-1, -1, -1, -1]

  return {
    players: gamePlayers,
    tokens,
    turnIndex: 0,
    diceValue: null,
    winnerId: null
  }
}

export function getCurrentPlayer(state: GameState): GamePlayer | null {
  if (state.winnerId || state.players.length === 0) return null
  const index = ((state.turnIndex % state.players.length) + state.players.length) % state.players.length
  return state.players[index] ?? null
}

export function getTrackPosition(player: GamePlayer, progress: number): number | null {
  if (progress < 0 || progress >= TRACK_LENGTH) return null
  return (player.startOffset + progress) % TRACK_LENGTH
}

export function isSafeSquare(position: number, players: GamePlayer[] = []): boolean {
  const normalized = ((position % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH
  return STAR_SQUARES.includes(normalized) ||
    CLASSIC_STARTS.includes(normalized) ||
    players.some(player => player.startOffset === normalized)
}

export function getLegalMoves(state: GameState, roll: number): number[] {
  const player = getCurrentPlayer(state)
  if (!player || !Number.isInteger(roll) || roll < 1 || roll > 6) return []

  return (state.tokens[player.id] ?? [])
    .map((progress, index) => ({ progress, index }))
    .filter(({ progress }) => {
      if (progress === FINISH_POSITION) return false
      if (progress === -1) return canLeaveHome(roll)
      return progress >= 0 && progress + roll <= FINISH_POSITION
    })
    .map(({ index }) => index)
}

export function moveToken(state: GameState, tokenIndex: number, roll: number): GameState {
  const player = getCurrentPlayer(state)
  if (!player || state.winnerId) throw new Error('The game has already finished.')
  if (!Number.isInteger(tokenIndex) || tokenIndex < 0 || tokenIndex > 3) {
    throw new Error('Invalid token.')
  }
  if (!getLegalMoves(state, roll).includes(tokenIndex)) {
    throw new Error('That token cannot move with this roll.')
  }

  const updatedTokens: Record<string, number[]> = {}
  for (const gamePlayer of state.players) {
    updatedTokens[gamePlayer.id] = [...(state.tokens[gamePlayer.id] ?? [-1, -1, -1, -1])]
  }

  const oldProgress = updatedTokens[player.id][tokenIndex]
  const newProgress = oldProgress === -1 ? 0 : oldProgress + roll
  updatedTokens[player.id][tokenIndex] = newProgress

  let captured = false
  const landedPosition = getTrackPosition(player, newProgress)

  if (landedPosition !== null && !isSafeSquare(landedPosition, state.players)) {
    for (const opponent of state.players) {
      if (opponent.id === player.id) continue
      updatedTokens[opponent.id].forEach((opponentProgress, opponentTokenIndex) => {
        if (opponentProgress < 0 || opponentProgress >= TRACK_LENGTH) return
        if (getTrackPosition(opponent, opponentProgress) === landedPosition) {
          updatedTokens[opponent.id][opponentTokenIndex] = -1
          captured = true
        }
      })
    }
  }

  const playerHasWon = updatedTokens[player.id].every(position => position === FINISH_POSITION)
  const getsAnotherTurn = roll === 6 || captured

  return {
    ...state,
    tokens: updatedTokens,
    turnIndex: playerHasWon || getsAnotherTurn
      ? state.turnIndex
      : (state.turnIndex + 1) % state.players.length,
    diceValue: null,
    winnerId: playerHasWon ? player.id : null
  }
}
