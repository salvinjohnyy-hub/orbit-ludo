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
  avatar?: string
}

export type GamePlayer = Player & {
  startOffset: number
  laneIndex: number
  slotIndex: number
}

export type GameState = {
  players: GamePlayer[]
  tokens: Record<string, number[]>
  turnIndex: number
  diceValue: number | null
  winnerId: string | null
  turnStartedAt: number

  // Multiplayer turn information
  missedTurns: Record<string, number>
  botControlled: string[]

  // Animation and game history
  lastMove?: {
    playerId: string
    tokenIndex: number
    from: number
    to: number
    capturedPlayerId?: string
    capturedTokenIndex?: number
    capturedTokens?: Array<{ playerId: string; tokenIndex: number; from: number }>
    timestamp: number
  }

  lastRoll?: {
    playerId: string
    value: number
    timestamp: number
    noMoves?: boolean
  }

  finishedPlayers: string[]
}

export const PLAYER_COLORS: PlayerColor[] = [
  'red',
  'blue',
  'green',
  'yellow',
  'purple',
  'orange',
  'teal',
  'pink'
]

export const TRACK_LENGTH = 52
export const HOME_LENGTH = 6
export const TOKENS_PER_PLAYER = 4
export const MAX_PLAYERS = 8
export const MIN_PLAYERS = 2

export const HOME_POSITION = -1
export const FINISH_POSITION = TRACK_LENGTH + HOME_LENGTH - 1

export const STAR_SQUARES = [8, 21, 34, 47]

// The four traditional Ludo entry points.
export const CLASSIC_STARTS = [0, 13, 26, 39]

// Eight players share the four traditional routes.
// Each route is used by two players.
export const EIGHT_PLAYER_STARTS = [
  0, 13, 26, 39,
  0, 13, 26, 39
]

export const HOME_LANE_LENGTH = 6

export const BOT_MISSED_TURN_LIMIT = 5
export const TURN_DURATION_MS = 15000

export const COLOR_NAMES: Record<PlayerColor, string> = {
  red: 'Red',
  blue: 'Blue',
  green: 'Green',
  yellow: 'Yellow',
  purple: 'Purple',
  orange: 'Orange',
  teal: 'Teal',
  pink: 'Pink'
}

export function createRoomCode(): string {
  return Math.random()
    .toString(36)
    .slice(2, 8)
    .toUpperCase()
}

export function rollDie(): number {
  return Math.floor(Math.random() * 6) + 1
}

export function canLeaveHome(roll: number): boolean {
  return roll === 6
}

export function createInitialGameState(players: Player[]): GameState {
  const activePlayers = players.filter(
    player => !player.isSpectator
  )

  if (
    activePlayers.length < MIN_PLAYERS ||
    activePlayers.length > MAX_PLAYERS
  ) {
    throw new Error('A Ludo game requires 2 to 8 active players.')
  }

  const routeByColor: Record<PlayerColor, { start: number; lane: number }> = {
    red: { start: 0, lane: 0 },
    purple: { start: 0, lane: 0 },
    blue: { start: 13, lane: 1 },
    orange: { start: 13, lane: 1 },
    green: { start: 26, lane: 2 },
    teal: { start: 26, lane: 2 },
    yellow: { start: 39, lane: 3 },
    pink: { start: 39, lane: 3 }
  }

  const gamePlayers: GamePlayer[] = activePlayers.map(
    (player, index) => ({
      ...player,
      startOffset: routeByColor[player.color].start,
      laneIndex: routeByColor[player.color].lane,
      slotIndex: index
    })
  )

  const tokens: Record<string, number[]> = {}

  const missedTurns: Record<string, number> = {}

  for (const player of gamePlayers) {
    tokens[player.id] = [
      HOME_POSITION,
      HOME_POSITION,
      HOME_POSITION,
      HOME_POSITION
    ]

    missedTurns[player.id] = 0
  }

  return {
    players: gamePlayers,
    tokens,
    turnIndex: 0,
    diceValue: null,
    winnerId: null,
    turnStartedAt: Date.now(),
    missedTurns,
    botControlled: [],
    finishedPlayers: []
  }
}

export function getCurrentPlayer(
  state: GameState
): GamePlayer | null {
  if (
    state.winnerId ||
    state.players.length === 0
  ) {
    return null
  }

  const index =
    ((state.turnIndex % state.players.length) +
      state.players.length) %
    state.players.length

  return state.players[index] ?? null
}

export function getTrackPosition(
  player: GamePlayer,
  progress: number
): number | null {
  if (
    progress < 0 ||
    progress >= TRACK_LENGTH
  ) {
    return null
  }

  return (
    (player.startOffset + progress) %
    TRACK_LENGTH
  )
}

export function getHomeLanePosition(
  progress: number
): number | null {
  if (
    progress < TRACK_LENGTH ||
    progress > FINISH_POSITION
  ) {
    return null
  }

  return progress - TRACK_LENGTH
}

export function isOnHomeLane(progress: number): boolean {
  return (
    progress >= TRACK_LENGTH &&
    progress <= FINISH_POSITION
  )
}

export function hasFinished(progress: number): boolean {
  return progress === FINISH_POSITION
}

export function isSafeSquare(
  position: number,
  players: GamePlayer[] = []
): boolean {
  const normalized =
    ((position % TRACK_LENGTH) + TRACK_LENGTH) %
    TRACK_LENGTH

  return (
    STAR_SQUARES.includes(normalized) ||
    players.some(
      player =>
        player.startOffset === normalized ||
        (player.startOffset + 1) % TRACK_LENGTH === normalized
    )
  )
}

export function getLegalMoves(
  state: GameState,
  roll: number
): number[] {
  const player = getCurrentPlayer(state)

  if (
    !player ||
    !Number.isInteger(roll) ||
    roll < 1 ||
    roll > 6
  ) {
    return []
  }

  const playerTokens =
    state.tokens[player.id] ?? []

  return playerTokens
    .map((progress, index) => ({
      progress,
      index
    }))
    .filter(({ progress }) => {
      if (hasFinished(progress)) {
        return false
      }

      if (progress === HOME_POSITION) {
        return canLeaveHome(roll)
      }

      return progress + roll <= FINISH_POSITION
    })
    .map(({ index }) => index)
}

export function canRollAgain(
  roll: number,
  captured: boolean
): boolean {
  return roll === 6 || captured
}

export function getNextTurnIndex(
  state: GameState
): number {
  if (state.players.length === 0) return 0
  return (state.turnIndex + 1) % state.players.length
}

export function recordMissedTurn(
  state: GameState,
  playerId: string
): GameState {
  const missedTurns = {
    ...state.missedTurns
  }

  missedTurns[playerId] =
    (missedTurns[playerId] ?? 0) + 1

  const botControlled = [
    ...state.botControlled
  ]

  if (
    missedTurns[playerId] >= BOT_MISSED_TURN_LIMIT &&
    !botControlled.includes(playerId)
  ) {
    botControlled.push(playerId)
  }

  return {
    ...state,
    missedTurns,
    botControlled
  }
}

export function resetMissedTurns(
  state: GameState,
  playerId: string
): GameState {
  return {
    ...state,
    missedTurns: {
      ...state.missedTurns,
      [playerId]: 0
    }
  }
}

export function isBotControlled(
  state: GameState,
  playerId: string
): boolean {
  return state.botControlled.includes(playerId)
}

export function reclaimPlayer(
  state: GameState,
  playerId: string
): GameState {
  return {
    ...state,
    missedTurns: {
      ...state.missedTurns,
      [playerId]: 0
    },
    botControlled: state.botControlled.filter(
      id => id !== playerId
    )
  }
}

export function moveToken(
  state: GameState,
  tokenIndex: number,
  roll: number
): GameState {
  const player = getCurrentPlayer(state)

  if (!player || state.winnerId) {
    throw new Error('The game has already finished.')
  }

  if (
    !Number.isInteger(tokenIndex) ||
    tokenIndex < 0 ||
    tokenIndex >= TOKENS_PER_PLAYER
  ) {
    throw new Error('Invalid token.')
  }

  if (
    !getLegalMoves(state, roll).includes(tokenIndex)
  ) {
    throw new Error(
      'That token cannot move with this roll.'
    )
  }

  const updatedTokens: Record<string, number[]> = {}

  for (const gamePlayer of state.players) {
    updatedTokens[gamePlayer.id] = [
      ...(state.tokens[gamePlayer.id] ?? [
        HOME_POSITION,
        HOME_POSITION,
        HOME_POSITION,
        HOME_POSITION
      ])
    ]
  }

  const oldProgress =
    updatedTokens[player.id][tokenIndex]

  const newProgress =
    oldProgress === HOME_POSITION
      ? 0
      : oldProgress + roll

  updatedTokens[player.id][tokenIndex] =
    newProgress

  let captured = false
  let capturedPlayerId: string | undefined
  let capturedTokenIndex: number | undefined
  const capturedTokens: Array<{ playerId: string; tokenIndex: number; from: number }> = []

  const landedPosition =
    getTrackPosition(player, newProgress)

  // Captures are possible only on the shared outer track.
  if (
    landedPosition !== null &&
    !isSafeSquare(landedPosition, state.players)
  ) {
    for (const opponent of state.players) {
      if (opponent.id === player.id) continue

      updatedTokens[opponent.id].forEach(
        (opponentProgress, opponentIndex) => {
          if (
            opponentProgress < 0 ||
            opponentProgress >= TRACK_LENGTH
          ) {
            return
          }

          const opponentPosition =
            getTrackPosition(
              opponent,
              opponentProgress
            )

          if (
            opponentPosition === landedPosition
          ) {
            updatedTokens[opponent.id][opponentIndex] =
              HOME_POSITION
            capturedTokens.push({
              playerId: opponent.id,
              tokenIndex: opponentIndex,
              from: opponentProgress
            })

            captured = true
            capturedPlayerId = opponent.id
            capturedTokenIndex = opponentIndex
          }
        }
      )
    }
  }

  const playerHasWon =
    updatedTokens[player.id].every(
      position => hasFinished(position)
    )

  const getsAnotherTurn =
    canRollAgain(roll, captured)

  const missedTurns = {
    ...state.missedTurns,
    [player.id]: 0
  }

  const nextState: GameState = {
    ...state,
    tokens: updatedTokens,
    turnIndex:
      playerHasWon || getsAnotherTurn
        ? state.turnIndex
        : getNextTurnIndex(state),
    diceValue: null,
    winnerId: playerHasWon
      ? player.id
      : null,
    turnStartedAt: Date.now(),
    missedTurns,
    lastMove: {
      playerId: player.id,
      tokenIndex,
      from: oldProgress,
      to: newProgress,
      capturedPlayerId,
      capturedTokenIndex,
      capturedTokens,
      timestamp: Date.now()
    }
  }

  if (
    playerHasWon &&
    !nextState.finishedPlayers.includes(player.id)
  ) {
    nextState.finishedPlayers = [
      ...nextState.finishedPlayers,
      player.id
    ]
  }

  return nextState
}

export function setDiceValue(
  state: GameState,
  value: number
): GameState {
  if (
    !Number.isInteger(value) ||
    value < 1 ||
    value > 6
  ) {
    throw new Error('Dice value must be between 1 and 6.')
  }

  const player = getCurrentPlayer(state)

  if (!player || state.winnerId) {
    throw new Error('The game has finished.')
  }

  if (state.diceValue !== null) {
    throw new Error('The dice has already been rolled.')
  }

  return {
    ...state,
    diceValue: value,
    lastRoll: {
      playerId: player.id,
      value,
      timestamp: Date.now()
    }
  }
}

export function skipTurn(
  state: GameState
): GameState {
  if (!state.players.length || state.winnerId) {
    return state
  }

  const player = getCurrentPlayer(state)

  if (!player) return state

  return {
    ...state,
    diceValue: null,
    turnIndex: getNextTurnIndex(state),
    turnStartedAt: Date.now()
  }
}

export function getPlayerProgress(
  state: GameState,
  playerId: string
): {
  home: number
  track: number
  lane: number
  finished: number
} {
  const tokens = state.tokens[playerId] ?? []

  return {
    home: tokens.filter(
      value => value === HOME_POSITION
    ).length,

    track: tokens.filter(
      value => value >= 0 && value < TRACK_LENGTH
    ).length,

    lane: tokens.filter(
      value =>
        value >= TRACK_LENGTH &&
        value < FINISH_POSITION
    ).length,

    finished: tokens.filter(
      value => value === FINISH_POSITION
    ).length
  }
}

export function getWinner(
  state: GameState
): GamePlayer | null {
  if (!state.winnerId) return null

  return (
    state.players.find(
      player => player.id === state.winnerId
    ) ?? null
  )
}

// A simple, legal-moves-only bot. It prefers captures and finishing a pawn,
// then pawns that are further along, with a little randomness.
export function chooseBotMove(
  state: GameState,
  moves: number[],
  roll: number
): number {
  const player = getCurrentPlayer(state)
  if (!player || moves.length === 0) return moves[0] ?? 0

  let best = moves[0]
  let bestScore = -Infinity

  for (const index of moves) {
    const candidate = moveToken(state, index, roll)
    const progress = candidate.tokens[player.id]?.[index] ?? 0
    const captures = candidate.lastMove?.capturedTokens?.length ?? 0
    const finishes = progress === FINISH_POSITION ? 1 : 0
    const leavesHome = state.tokens[player.id]?.[index] === HOME_POSITION ? 1 : 0
    const score =
      captures * 100 +
      finishes * 80 +
      leavesHome * 20 +
      progress * 0.15 +
      Math.random() * 4

    if (score > bestScore) {
      bestScore = score
      best = index
    }
  }

  return best
}
