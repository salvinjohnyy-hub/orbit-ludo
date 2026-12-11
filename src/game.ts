// Ludo rules. Used by the browser AND by the Edge Function (the referee).
//
// Board model
// -----------
// The board is the traditional one with 4 "arms" (and 4 home bases).
// Each arm owns 13 squares of the outer loop and one home lane.
// A player's start square is at loop index 13 * arm.
// Up to 4 players get a base each. From the 5th player on, a player shares
// a base with another player (and uses a different pawn colour). Two players
// in one base share the same start square, track and home lane.
//
// Progress of one pawn:
//   -1               in the base
//   0 .. T-2         on the outer loop        (T = 13 * arms, so 51 on a 4-arm board)
//   T-1 .. T+3       on the coloured home lane (5 squares)
//   T+4              home (centre) = finished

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

export type PlayerStats = {
  rolls: number
  sixes: number
  sixStreak: number
  bestSixStreak: number
  captures: number
  captured: number
}

export type GamePlayer = Player & {
  // Team mode (2 vs 2): partners sit opposite each other and share a team number.
  teamId?: number
  startOffset: number
  laneIndex: number
  armIndex: number
  slotIndex: number
  trackLength: number
}

export type GameState = {
  arms: number
  players: GamePlayer[]
  tokens: Record<string, number[]>
  turnIndex: number
  diceValue: number | null
  winnerId: string | null
  turnStartedAt: number

  // Host settings
  turnSeconds?: number
  teams?: boolean

  // Numbers for the end-of-game screen
  stats?: Record<string, PlayerStats>
  winnerIds?: string[]

  // How many dice rolls a player made (with 2+ pawns in the base) since
  // their last 6. Used to make a 6 come around often enough.
  sixDrought?: Record<string, number>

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

// Colour of each arm, going clockwise from the left arm.
export const ARM_COLORS: Record<number, PlayerColor[]> = {
  4: ['red', 'blue', 'green', 'yellow']
}

// Pawn colour of the SECOND player who shares a base.
export const ACCENT_COLORS: Record<PlayerColor, PlayerColor> = {
  red: 'purple',
  blue: 'orange',
  green: 'teal',
  yellow: 'pink',
  purple: 'red',
  orange: 'blue',
  teal: 'green',
  pink: 'yellow'
}

export const BOARD_ARMS = 4
export const PLAYERS_PER_BASE = 2

export const CELLS_PER_ARM = 13
export const LANE_CELLS = 5
export const TOKENS_PER_PLAYER = 4
export const MAX_PLAYERS = 8
export const MIN_PLAYERS = 2
export const HOME_POSITION = -1

// The dice is fair, except for a player who has 2 or more pawns waiting in the
// base: each roll without a 6 makes the next 6 more likely, and the 10th roll
// is always a 6. So a 6 shows up often, but still randomly.
export const SIX_BOOST_PER_ROLL = 0.04
export const SIX_GUARANTEED_AFTER = 9

// Traditional safe squares: every start square (0) and every star square,
// which is 8 steps after a start square (8).
export const SAFE_OFFSETS = [0, 8]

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

export function armsForPlayerCount(_count?: number): number {
  return BOARD_ARMS
}

// Which base (arm) every player sits at, and whether they are the first
// (slot 0) or second (slot 1) player of that base.
// 2-4 players: spread around the board. 5-8 players: the first four players
// take one base each and every extra player joins a random base that still
// has room.
export function assignSeats(
  count: number,
  random: () => number = Math.random
): Array<{ arm: number; slot: number }> {
  if (count <= BOARD_ARMS) {
    return Array.from({ length: count }, (_, i) => ({
      arm: Math.round((i * BOARD_ARMS) / count) % BOARD_ARMS,
      slot: 0
    }))
  }

  const seats = Array.from({ length: BOARD_ARMS }, (_, arm) => ({ arm, slot: 0 }))
  const open = Array.from({ length: BOARD_ARMS }, (_, arm) => arm)

  for (let i = BOARD_ARMS; i < count; i++) {
    const pick = Math.min(open.length - 1, Math.floor(random() * open.length))
    const [arm] = open.splice(pick, 1)
    seats.push({ arm, slot: 1 })
  }

  return seats
}

export function trackLengthOf(arms: number): number {
  return arms * CELLS_PER_ARM
}

export function finishPosition(player: { trackLength: number }): number {
  return player.trackLength + LANE_CELLS - 1
}

export function hasFinished(
  player: { trackLength: number },
  progress: number
): boolean {
  return progress === finishPosition(player)
}

export function isOnOuterLoop(
  player: { trackLength: number },
  progress: number
): boolean {
  return progress >= 0 && progress <= player.trackLength - 2
}

export function isOnHomeLane(
  player: { trackLength: number },
  progress: number
): boolean {
  return (
    progress >= player.trackLength - 1 &&
    progress < finishPosition(player)
  )
}

export function emptyStats(): PlayerStats {
  return { rolls: 0, sixes: 0, sixStreak: 0, bestSixStreak: 0, captures: 0, captured: 0 }
}

export function getTurnSeconds(state: { turnSeconds?: number }): number {
  return state.turnSeconds ?? TURN_DURATION_MS / 1000
}

// Whose pawns does the current turn move?
// Normally the current player's own. In team mode, a player who already has
// all four pawns home plays the pawns of their partner.
export function getActingPlayer(state: GameState): GamePlayer | null {
  const current = getCurrentPlayer(state)
  if (!current) return null

  if (state.teams && current.teamId !== undefined) {
    const allHome = (state.tokens[current.id] ?? []).every(progress =>
      hasFinished(current, progress)
    )
    if (allHome) {
      const partner = state.players.find(
        other => other.id !== current.id && other.teamId === current.teamId
      )
      if (partner) return partner
    }
  }

  return current
}

export function createInitialGameState(
  players: Player[],
  random: () => number = Math.random,
  options: { turnSeconds?: number; teams?: boolean } = {}
): GameState {
  const activePlayers = players.filter(
    player => !player.isSpectator
  )

  if (
    activePlayers.length < MIN_PLAYERS ||
    activePlayers.length > MAX_PLAYERS
  ) {
    throw new Error('A Ludo game requires 2 to 8 active players.')
  }

  if (options.teams && activePlayers.length !== 4) {
    throw new Error('Team mode needs exactly 4 players.')
  }

  const arms = BOARD_ARMS
  const trackLength = trackLengthOf(arms)
  const seats = assignSeats(activePlayers.length, random)

  const gamePlayers: GamePlayer[] = activePlayers
    .map((player, index): GamePlayer => {
      const seat = seats[index]
      const armColor = ARM_COLORS[arms][seat.arm]

      return {
        ...player,
        color: seat.slot === 0 ? armColor : ACCENT_COLORS[armColor],
        startOffset: seat.arm * CELLS_PER_ARM,
        laneIndex: seat.arm,
        armIndex: seat.arm,
        slotIndex: seat.slot,
        trackLength,
        teamId: options.teams ? seat.arm % 2 : undefined
      }
    })
    // Turn order goes clockwise around the board.
    .sort((a, b) => a.armIndex - b.armIndex || a.slotIndex - b.slotIndex)

  const tokens: Record<string, number[]> = {}
  const missedTurns: Record<string, number> = {}
  const stats: Record<string, PlayerStats> = {}

  for (const player of gamePlayers) {
    stats[player.id] = emptyStats()
    tokens[player.id] = [
      HOME_POSITION,
      HOME_POSITION,
      HOME_POSITION,
      HOME_POSITION
    ]

    missedTurns[player.id] = 0
  }

  return {
    arms,
    players: gamePlayers,
    tokens,
    turnIndex: 0,
    diceValue: null,
    winnerId: null,
    turnStartedAt: Date.now(),
    turnSeconds: options.turnSeconds ?? TURN_DURATION_MS / 1000,
    teams: Boolean(options.teams),
    stats,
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

// Loop index (0 .. T-1) of a pawn that is on the outer loop.
export function getTrackPosition(
  player: GamePlayer,
  progress: number
): number | null {
  if (!isOnOuterLoop(player, progress)) {
    return null
  }

  return (
    (player.startOffset + progress) %
    player.trackLength
  )
}

// 0..4 = which home-lane square (0 is the one nearest the outer loop).
export function getHomeLanePosition(
  player: GamePlayer,
  progress: number
): number | null {
  if (!isOnHomeLane(player, progress)) {
    return null
  }

  return progress - (player.trackLength - 1)
}

export function isSafeSquare(position: number): boolean {
  const inArm =
    ((position % CELLS_PER_ARM) + CELLS_PER_ARM) %
    CELLS_PER_ARM

  return SAFE_OFFSETS.includes(inArm)
}

export function getLegalMoves(
  state: GameState,
  roll: number
): number[] {
  const player = getActingPlayer(state)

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
      if (hasFinished(player, progress)) {
        return false
      }

      if (progress === HOME_POSITION) {
        return canLeaveHome(roll)
      }

      return progress + roll <= finishPosition(player)
    })
    .map(({ index }) => index)
}

// A 6, capturing a pawn, or getting a pawn home gives another turn.
export function canRollAgain(
  roll: number,
  captured: boolean,
  reachedHome = false
): boolean {
  return roll === 6 || captured || reachedHome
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
  const current = getCurrentPlayer(state)
  const player = getActingPlayer(state)

  if (!current || !player || state.winnerId) {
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

  // Captures are possible only on the outer loop, and never on a safe square.
  if (
    landedPosition !== null &&
    !isSafeSquare(landedPosition)
  ) {
    for (const opponent of state.players) {
      if (opponent.id === player.id) continue
      // In team mode partners never capture each other.
      if (
        state.teams &&
        opponent.teamId !== undefined &&
        opponent.teamId === player.teamId
      ) {
        continue
      }

      updatedTokens[opponent.id].forEach(
        (opponentProgress, opponentIndex) => {
          const opponentPosition =
            getTrackPosition(
              opponent,
              opponentProgress
            )

          if (
            opponentPosition !== null &&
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

  // Alone: all four own pawns home. In team mode: all pawns of the whole team home.
  const winners = state.players.filter(
    other =>
      other.id === player.id ||
      (state.teams && other.teamId !== undefined && other.teamId === player.teamId)
  )
  const playerHasWon = winners.every(member =>
    updatedTokens[member.id].every(position => hasFinished(member, position))
  )

  const reachedHome = hasFinished(player, newProgress)

  const getsAnotherTurn =
    canRollAgain(roll, captured, reachedHome)

  const missedTurns = {
    ...state.missedTurns,
    [current.id]: 0
  }

  const stats = { ...(state.stats ?? {}) }
  if (capturedTokens.length > 0) {
    stats[current.id] = {
      ...(stats[current.id] ?? emptyStats()),
      captures: (stats[current.id]?.captures ?? 0) + capturedTokens.length
    }
    for (const hit of capturedTokens) {
      stats[hit.playerId] = {
        ...(stats[hit.playerId] ?? emptyStats()),
        captured: (stats[hit.playerId]?.captured ?? 0) + 1
      }
    }
  }

  const nextState: GameState = {
    ...state,
    stats,
    tokens: updatedTokens,
    turnIndex:
      playerHasWon || getsAnotherTurn
        ? state.turnIndex
        : getNextTurnIndex(state),
    diceValue: null,
    winnerId: playerHasWon
      ? current.id
      : null,
    winnerIds: playerHasWon ? winners.map(member => member.id) : undefined,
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
    !nextState.finishedPlayers.includes(current.id)
  ) {
    nextState.finishedPlayers = [
      ...nextState.finishedPlayers,
      current.id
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

  const acting = getActingPlayer(state) ?? player
  const inBase = (state.tokens[acting.id] ?? []).filter(
    progress => progress === HOME_POSITION
  ).length
  const drought = state.sixDrought?.[player.id] ?? 0

  const before = state.stats?.[player.id] ?? emptyStats()
  const streak = value === 6 ? before.sixStreak + 1 : 0

  return {
    ...state,
    stats: {
      ...(state.stats ?? {}),
      [player.id]: {
        ...before,
        rolls: before.rolls + 1,
        sixes: before.sixes + (value === 6 ? 1 : 0),
        sixStreak: streak,
        bestSixStreak: Math.max(before.bestSixStreak, streak)
      }
    },
    diceValue: value,
    sixDrought: {
      ...(state.sixDrought ?? {}),
      [player.id]:
        value === 6 ? 0 : inBase >= 2 ? drought + 1 : drought
    },
    lastRoll: {
      playerId: player.id,
      value,
      timestamp: Date.now()
    }
  }
}

// Picks the next dice value for the current player (see SIX_BOOST_PER_ROLL).
export function pickDiceValue(
  state: GameState,
  random: () => number = Math.random
): number {
  const player = getCurrentPlayer(state)
  const acting = getActingPlayer(state)
  const inBase = acting
    ? (state.tokens[acting.id] ?? []).filter(
        progress => progress === HOME_POSITION
      ).length
    : 0

  if (player && inBase >= 2) {
    const drought = state.sixDrought?.[player.id] ?? 0
    const chance =
      drought >= SIX_GUARANTEED_AFTER
        ? 1
        : 1 / 6 + SIX_BOOST_PER_ROLL * drought

    if (random() < chance) return 6
    return 1 + Math.floor(random() * 5)
  }

  return 1 + Math.floor(random() * 6)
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

// Handles a dice roll for the current player.
//  - If there is only one possible move (or all possible moves are identical,
//    for example 4 pawns in the base and a 6), the move is made automatically.
//  - If there is a real choice, the player has to pick a pawn.
//  - If nothing can move, the turn passes.
export function applyRoll(
  state: GameState,
  value: number
): GameState {
  const rolled = setDiceValue(state, value)
  const moves = getLegalMoves(rolled, value)

  if (moves.length > 0) {
    const player = getActingPlayer(rolled)!
    const outcomes = new Set(
      moves.map(index => rolled.tokens[player.id][index])
    )

    if (outcomes.size === 1) {
      return moveToken(rolled, moves[0], value)
    }

    return { ...rolled, turnStartedAt: Date.now() }
  }

  const passed = skipTurn(rolled)

  return {
    ...passed,
    lastRoll: passed.lastRoll
      ? { ...passed.lastRoll, noMoves: true }
      : passed.lastRoll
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
  const player = state.players.find(p => p.id === playerId)
  const tokens = state.tokens[playerId] ?? []

  if (!player) {
    return { home: 0, track: 0, lane: 0, finished: 0 }
  }

  return {
    home: tokens.filter(
      value => value === HOME_POSITION
    ).length,

    track: tokens.filter(
      value => isOnOuterLoop(player, value)
    ).length,

    lane: tokens.filter(
      value => isOnHomeLane(player, value)
    ).length,

    finished: tokens.filter(
      value => hasFinished(player, value)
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
  const player = getActingPlayer(state)
  if (!player || moves.length === 0) return moves[0] ?? 0

  let best = moves[0]
  let bestScore = -Infinity

  for (const index of moves) {
    const candidate = moveToken(state, index, roll)
    const progress = candidate.tokens[player.id]?.[index] ?? 0
    const captures = candidate.lastMove?.capturedTokens?.length ?? 0
    const finishes = hasFinished(player, progress) ? 1 : 0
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

// Removes a player from a running game completely (used when the host kicks
// someone): their pawns disappear and the others simply carry on.
// If only one player is left, that player wins.
export function removePlayerFromGame(
  state: GameState,
  playerId: string
): GameState {
  const index = state.players.findIndex(player => player.id === playerId)
  if (index < 0) return state

  const wasTheirTurn = getCurrentPlayer(state)?.id === playerId
  const players = state.players.filter(player => player.id !== playerId)

  const tokens = { ...state.tokens }
  delete tokens[playerId]
  const missedTurns = { ...state.missedTurns }
  delete missedTurns[playerId]
  const sixDrought = { ...(state.sixDrought ?? {}) }
  delete sixDrought[playerId]

  let turnIndex = state.turnIndex
  if (index < turnIndex) turnIndex -= 1
  turnIndex = players.length ? turnIndex % players.length : 0

  const stats = { ...(state.stats ?? {}) }
  delete stats[playerId]

  const next: GameState = {
    ...state,
    // Without a partner the team game cannot go on: everybody plays for themselves.
    teams: false,
    players: state.teams
      ? players.map(other => ({ ...other, teamId: undefined }))
      : players,
    stats,
    tokens,
    missedTurns,
    sixDrought,
    botControlled: state.botControlled.filter(id => id !== playerId),
    finishedPlayers: state.finishedPlayers.filter(id => id !== playerId),
    turnIndex,
    diceValue: wasTheirTurn ? null : state.diceValue,
    turnStartedAt: wasTheirTurn ? Date.now() : state.turnStartedAt,
    lastMove:
      state.lastMove?.playerId === playerId ? undefined : state.lastMove,
    lastRoll:
      state.lastRoll?.playerId === playerId ? undefined : state.lastRoll
  }

  if (players.length === 1 && !next.winnerId) {
    next.winnerId = players[0].id
    next.diceValue = null
    next.finishedPlayers = [...next.finishedPlayers, players[0].id]
  }

  return next
}

// How far a player is, in percent (0 to 100).
// Every pawn can collect (finish position + 1) points: a pawn in the base has
// 0, a pawn on the start square has 1, and a pawn that is home has all of them.
// Example: 3 pawns home and 1 in the base = 75 %.
export function playerProgressPercent(
  state: GameState,
  playerId: string
): number {
  const player = state.players.find(p => p.id === playerId)
  if (!player) return 0

  const perPawn = finishPosition(player) + 1
  const total = perPawn * TOKENS_PER_PLAYER
  const earned = (state.tokens[playerId] ?? []).reduce(
    (sum, progress) => sum + (progress === HOME_POSITION ? 0 : progress + 1),
    0
  )

  return Math.min(100, (earned / total) * 100)
}

// 33.3333 -> "33.33", 12 -> "12", 12.5 -> "12.5"
export function formatPercent(value: number): string {
  return String(Number(value.toFixed(2)))
}

// Final ranking: the winner(s) first, then everybody by progress.
export function getStandings(
  state: GameState
): Array<{ playerId: string; percent: number; rank: number; winner: boolean }> {
  const winners = new Set(state.winnerIds ?? (state.winnerId ? [state.winnerId] : []))

  return state.players
    .map(player => ({
      playerId: player.id,
      percent: playerProgressPercent(state, player.id),
      winner: winners.has(player.id)
    }))
    .sort((a, b) => Number(b.winner) - Number(a.winner) || b.percent - a.percent)
    .map((entry, index) => ({ ...entry, rank: entry.winner ? 1 : index + 1 }))
}

// Quick emotes (the server only accepts these).
export const EMOJIS = [
  '😂', '🤣', '😍', '😎', '😡', '😭', '😱', '🥳',
  '😅', '🤔', '🙄', '😴', '🤯', '😈', '💀', '👏',
  '👍', '👎', '🙏', '💪', '🔥', '🎉', '❤️', '🍀',
  '🎲', '🤝', '👑', '🤡', '😜', '🥲', '🫡', '🤩'
]

export const PHRASES = [
  'Nice move!',
  'Oops!',
  'Hurry up!',
  'Good game!',
  'Well played!',
  'Unlucky!',
  'Thanks!',
  'Wait for me!',
  "Let's go!",
  'No way!',
  'Sorry!',
  'My turn!'
]

export const TURN_SECONDS_OPTIONS = [10, 15, 30]

// Whose dice is shown on the board?
// While YOU are rolling it is always yours: the server's answer (and the new
// turn) can reach your phone a moment before the roll animation ends, and the
// dice must not jump to the next player's base in between.
export function pickDiceHolder(input: {
  rolling: boolean
  myId: string
  currentId: string | null
  diceValue: number | null
  lastRollPlayerId: string | null
  lingerActive: boolean
}): string | null {
  if (input.rolling) return input.myId
  if (input.diceValue !== null) return input.currentId
  if (input.lingerActive && input.lastRollPlayerId) return input.lastRollPlayerId
  return input.currentId
}
