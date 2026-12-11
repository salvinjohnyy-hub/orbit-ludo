import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Copy,
  MessageCircle,
  Maximize,
  QrCode as QrIcon,
  Smile,
  Plus,
  Users,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'

import {
  getCurrentPlayer,
  getLegalMoves,
  hasFinished,
  formatPercent,
  moveToken,
  pickDiceHolder,
  playerProgressPercent,
  rollDie,
  EMOJIS,
  PHRASES,
  TURN_SECONDS_OPTIONS,
  getActingPlayer,
  getStandings,
  getTurnSeconds,
  type GameState,
  type Player,
  type PlayerColor
} from './game'

import { supabase } from './supabase'
import { ApiError, callLudo, type ApiResult, type Snapshot } from './api'
import LudoBoard, { type BoardEmote } from './LudoBoard'
import { makeQr } from './qr'

type PlayerRow = {
  id: string
  display_name: string
  color: string
  is_spectator: boolean
  joined_at?: string
  last_seen_at?: string | null
}

type MessageRow = {
  id: string
  player_id?: string | null
  display_name: string
  body: string
  kind?: string
  created_at?: string
}

type RoomRow = Snapshot & {
  id: string
  code: string
}

type Session = {
  roomId: string
  roomCode: string
  playerId: string
  token: string
}

const COLOR_HEX: Record<string, string> = {
  red: '#ed444b',
  blue: '#3284e8',
  green: '#20a65a',
  yellow: '#f5c542',
  purple: '#9859db',
  orange: '#f28b32',
  teal: '#16a6a0',
  pink: '#ed69a8'
}

// A short beep (used for new chat messages, which must be noticed).
function beep(frequency: number, duration: number, volume = 0.09) {
  try {
    const AudioContextClass = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioContextClass) return
    const context = new AudioContextClass()
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.value = frequency
    gain.gain.setValueAtTime(0.0001, context.currentTime)
    gain.gain.exponentialRampToValueAtTime(volume, context.currentTime + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + duration)
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillator.start()
    oscillator.stop(context.currentTime + duration)
    oscillator.onended = () => { void context.close() }
  } catch {
    // sound is optional
  }
}

const SESSION_KEY = 'orbit_ludo_session'
const AWAY_AFTER_MS = 25_000
const BOT_DELAY_MS = 1_200
const TIMEOUT_GRACE_MS = 400

function readSavedSession(): Partial<Session> | null {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null')
  } catch {
    localStorage.removeItem(SESSION_KEY)
    return null
  }
}

function QrCode({ text }: { text: string }) {
  let matrix: boolean[][] = []
  try {
    matrix = makeQr(text)
  } catch {
    return <p className="panel-subtitle">This link is too long for a QR code.</p>
  }
  const size = matrix.length + 8
  let path = ''
  matrix.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) path += `M${x + 4} ${y + 4}h1v1h-1z`
    })
  )
  return (
    <svg
      className="qr-code"
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="QR code to join the room"
    >
      <rect width={size} height={size} fill="#ffffff" rx="1.5" />
      <path d={path} fill="#101436" />
    </svg>
  )
}

function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: 70 }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 2.2,
        duration: 2.8 + Math.random() * 2.4,
        size: 7 + Math.random() * 7,
        color: ['#ed444b', '#3284e8', '#20a65a', '#f5c542', '#9859db', '#f28b32', '#16a6a0', '#ed69a8'][i % 8],
        spin: Math.random() * 360
      })),
    []
  )
  return (
    <div className="confetti" aria-hidden="true">
      {pieces.map((piece, i) => (
        <span
          key={i}
          style={{
            left: `${piece.left}%`,
            width: piece.size,
            height: piece.size * 0.55,
            background: piece.color,
            animationDelay: `${piece.delay}s`,
            animationDuration: `${piece.duration}s`,
            transform: `rotate(${piece.spin}deg)`
          }}
        />
      ))}
    </div>
  )
}

export default function App() {
  const [name, setName] = useState('')
  const [roomCode, setRoomCode] = useState('')
  const [room, setRoom] = useState('')
  const [roomId, setRoomId] = useState('')
  const [playerId, setPlayerId] = useState('')
  const [hostPlayerId, setHostPlayerId] = useState('')
  const [players, setPlayers] = useState<Player[]>([])
  const [presence, setPresence] = useState<Record<string, string | null | undefined>>({})
  const [spectating, setSpectating] = useState(false)

  const [sound, setSound] = useState(true)
  const [chat, setChat] = useState<MessageRow[]>([])
  const [message, setMessage] = useState('')
  const [chatOpen, setChatOpen] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)

  const [gameState, setGameState] = useState<GameState | null>(null)
  const [roomStatus, setRoomStatus] = useState('waiting')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [joinConfirmationOpen, setJoinConfirmationOpen] = useState(false)
  const [rolling, setRolling] = useState(false)
  const [remoteRolling, setRemoteRolling] = useState(false)
  const [displayDie, setDisplayDie] = useState(1)
  const [secondsLeft, setSecondsLeft] = useState(15)
  const [noMoveNote, setNoMoveNote] = useState('')
  const [playersOpen, setPlayersOpen] = useState(false)
  const [settings, setSettings] = useState({ turnSeconds: 15, teams: false })
  const [scores, setScores] = useState<Record<string, { name: string; wins: number }>>({})
  const [emotes, setEmotes] = useState<BoardEmote[]>([])
  const [emoteOpen, setEmoteOpen] = useState(false)
  const [qrOpen, setQrOpen] = useState(false)
  const [toast, setToast] = useState<{ id: string; name: string; body: string; system: boolean } | null>(null)
  const [lingerExpired, setLingerExpired] = useState<number | null>(null)

  const receivedMessageIds = useRef<Set<string>>(new Set())
  const chatEndRef = useRef<HTMLDivElement | null>(null)
  const chatOpenRef = useRef(false)
  const actionLockRef = useRef(false)

  // "Latest value" copies so timers and callbacks never read old data.
  const sessionRef = useRef<Session>({ roomId: '', roomCode: '', playerId: '', token: '' })
  const versionRef = useRef(-1)
  const serverOffsetRef = useRef(0)
  const gameStateRef = useRef<GameState | null>(null)
  const roomStatusRef = useRef('waiting')
  const presenceRef = useRef<Record<string, string | null | undefined>>({})
  const lastTickRef = useRef(0)
  const pollCountRef = useRef(0)
  const firstLoadRef = useRef(true)
  const soundRef = useRef(true)
  const hostIdRef = useRef('')
  const playersRef = useRef<Player[]>([])
  const emoteCooldownRef = useRef(0)
  const serverStateRef = useRef<GameState | null>(null)
  const toastTimerRef = useRef<number | null>(null)
  const playersKeyRef = useRef('')
  const presenceKeyRef = useRef('')

  gameStateRef.current = gameState
  soundRef.current = sound
  hostIdRef.current = hostPlayerId
  playersRef.current = players
  roomStatusRef.current = roomStatus
  presenceRef.current = presence

  const shareUrl = room
    ? `${window.location.origin}/?room=${room}`
    : ''

  const activePlayers = players.filter(player => !player.isSpectator)
  const spectators = players.filter(player => player.isSpectator)

  const currentPlayer = gameState
    ? getCurrentPlayer(gameState)
    : null

  const isMyTurn = Boolean(
    currentPlayer && currentPlayer.id === playerId
  )

  const isPlaying = Boolean(
    gameState && roomStatus === 'playing'
  )

  const isHost = Boolean(playerId && playerId === hostPlayerId)

  const botSeatMine = Boolean(
    gameState && playerId && gameState.botControlled.includes(playerId)
  )

  // Team mode: a player with all pawns home plays the partner's pawns.
  const actingPlayer = gameState ? getActingPlayer(gameState) : null
  const playingForPartner = Boolean(
    actingPlayer && currentPlayer && actingPlayer.id !== currentPlayer.id
  )
  const myTurnNow = Boolean(
    isMyTurn && roomStatus === 'playing' && gameState && !gameState.winnerId && !botSeatMine
  )

  const legalMoves = useMemo(
    () =>
      gameState && gameState.diceValue !== null && isMyTurn
        ? getLegalMoves(gameState, gameState.diceValue)
        : [],
    [gameState, isMyTurn]
  )

  function serverNow() {
    return Date.now() + serverOffsetRef.current
  }

  function isAway(id: string) {
    const seen = presence[id]
    if (!seen) return false
    return serverNow() - Date.parse(seen) > AWAY_AFTER_MS
  }

  const receiveMessage = useCallback((incoming: MessageRow, silent = false) => {
    if (!incoming?.id || receivedMessageIds.current.has(incoming.id)) {
      return
    }

    receivedMessageIds.current.add(incoming.id)

    // Emotes are not chat: they float over the board for a moment.
    if (incoming.kind === 'emote') {
      const age = Date.now() + serverOffsetRef.current - Date.parse(incoming.created_at ?? '')
      if (!silent && incoming.player_id && !(age > 6000)) {
        const separator = incoming.body.indexOf(':')
        const kind = incoming.body.slice(0, separator) === 'phrase' ? 'phrase' : 'emoji'
        const value = incoming.body.slice(separator + 1)
        const sender = playersRef.current.find(person => person.id === incoming.player_id)
        let seed = 0
        for (const ch of incoming.id) seed = (seed * 31 + ch.charCodeAt(0)) % 100000
        const emote: BoardEmote = {
          id: incoming.id,
          playerId: incoming.player_id,
          kind,
          value,
          cheer: sender ? Boolean(sender.isSpectator) : true,
          name: incoming.display_name,
          seed
        }
        setEmotes(list => [...list.slice(-7), emote])
        window.setTimeout(
          () => setEmotes(list => list.filter(item => item.id !== emote.id)),
          3300
        )
      }
      return
    }

    setChat(items =>
      [...items, incoming].sort((a, b) =>
        (a.created_at ?? '').localeCompare(b.created_at ?? '')
      )
    )

    if (
      !silent &&
      incoming.player_id !== sessionRef.current.playerId &&
      !chatOpenRef.current
    ) {
      setUnreadCount(count => count + 1)

      // Make new messages impossible to miss: a popup at the top + a sound.
      setToast({
        id: incoming.id,
        name: incoming.player_id ? incoming.display_name : '',
        body: incoming.body,
        system: !incoming.player_id
      })
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
      toastTimerRef.current = window.setTimeout(() => setToast(null), 5000)
      if (soundRef.current) {
        beep(760, 0.12)
        window.setTimeout(() => beep(990, 0.16), 120)
      }
    }
  }, [])

  function openChat() {
    setToast(null)
    chatOpenRef.current = true
    setChatOpen(true)
    setUnreadCount(0)
  }

  function closeChat() {
    chatOpenRef.current = false
    setChatOpen(false)
  }

  // ------------------------------------------------------------------
  // Talking to the game server
  // ------------------------------------------------------------------

  function syncClock(serverTime: unknown) {
    if (typeof serverTime === 'number') {
      serverOffsetRef.current = serverTime - Date.now()
    }
  }

  // Accepts a room snapshot (from the server, realtime or polling).
  // Older snapshots are ignored so the screen never goes backwards.
  function applySnapshot(snapshot: Snapshot | null | undefined) {
    if (!snapshot) return
    if (snapshot.version < versionRef.current) return
    const isNewer = snapshot.version > versionRef.current
    versionRef.current = snapshot.version

    setRoomStatus(snapshot.status)

    if (snapshot.settings) {
      const next = {
        turnSeconds: TURN_SECONDS_OPTIONS.includes(Number(snapshot.settings.turnSeconds))
          ? Number(snapshot.settings.turnSeconds)
          : 15,
        teams: Boolean(snapshot.settings.teams)
      }
      setSettings(previous =>
        previous.turnSeconds === next.turnSeconds && previous.teams === next.teams
          ? previous
          : next
      )
    }
    if (snapshot.scores) {
      setScores(previous =>
        JSON.stringify(previous) === JSON.stringify(snapshot.scores)
          ? previous
          : (snapshot.scores as typeof previous)
      )
    }

    // `undefined` means "this update did not include the game", so keep it.
    // The same version is the same game: do not redraw the board for it.
    if (snapshot.game_state !== undefined && isNewer) {
      const state = snapshot.game_state as GameState | null
      if (state && Array.isArray(state.players)) {
        serverStateRef.current = state
        setGameState(state)
      } else {
        serverStateRef.current = null
        setGameState(null)
      }
    }
  }

  async function callApi(
    action: string,
    extra: Record<string, unknown> = {}
  ): Promise<ApiResult> {
    const session = sessionRef.current
    const result = await callLudo({
      action,
      ...extra,
      roomId: session.roomId,
      playerId: session.playerId,
      token: session.token
    })
    syncClock(result.serverTime)
    return result
  }

  function resetLocalRoom() {
    sessionRef.current = { roomId: '', roomCode: '', playerId: '', token: '' }
    versionRef.current = -1
    serverStateRef.current = null
    playersKeyRef.current = ''
    presenceKeyRef.current = ''
    firstLoadRef.current = true
    localStorage.removeItem(SESSION_KEY)

    setRoom('')
    setRoomCode('')
    setRoomId('')
    setPlayerId('')
    setHostPlayerId('')
    setPlayers([])
    setPresence({})
    setChat([])
    setGameState(null)
    setRoomStatus('waiting')
    setSpectating(false)
    setChatOpen(false)
    chatOpenRef.current = false
    setUnreadCount(0)
    setRolling(false)
    setRemoteRolling(false)
    setNoMoveNote('')
    actionLockRef.current = false
    receivedMessageIds.current.clear()
  }

  function handleFailure(caught: unknown, fallback: string) {
    console.error(caught)

    if (caught instanceof ApiError && caught.code === 'SESSION') {
      resetLocalRoom()
      setError(caught.message)
      return
    }

    setError(caught instanceof Error ? caught.message : fallback)
  }

  async function loadRoomData(id: string, includeMessages = true) {
    const [playerResult, roomResult, messageResult] = await Promise.all([
      supabase
        .from('room_players')
        .select('id, display_name, color, is_spectator, joined_at, last_seen_at')
        .eq('room_id', id)
        .order('joined_at', { ascending: true }),

      supabase
        .from('rooms')
        .select('id, code, status, game_state, host_player_id, version, settings, scores')
        .eq('id', id)
        .maybeSingle(),

      includeMessages
        ? supabase
            .from('room_messages')
            .select('id, player_id, display_name, body, kind, created_at')
            .eq('room_id', id)
            .order('created_at', { ascending: false })
            .limit(100)
        : Promise.resolve({ data: null, error: null })
    ])

    if (playerResult.error) throw playerResult.error
    if (roomResult.error) throw roomResult.error
    if (messageResult.error) throw messageResult.error

    // Ignore answers that arrive after we already left this room.
    if (sessionRef.current.roomId !== id) return

    const loadedRoom = roomResult.data as RoomRow | null
    if (!loadedRoom) {
      resetLocalRoom()
      setError('This room no longer exists.')
      return
    }

    const rows = (playerResult.data ?? []) as PlayerRow[]
    const mine = rows.find(row => row.id === sessionRef.current.playerId)

    if (!mine) {
      resetLocalRoom()
      setError('You were removed from the room.')
      return
    }

    const firstActivePlayer = rows.find(player => !player.is_spectator)
    const storedHostId = loadedRoom.host_player_id
    const validHostId =
      storedHostId && rows.some(player => player.id === storedHostId && !player.is_spectator)
        ? storedHostId
        : firstActivePlayer?.id ?? ''
    setHostPlayerId(validHostId)
    setSpectating(mine.is_spectator)

    const nextPlayers = rows.map(player => ({
      id: player.id,
      name: player.display_name,
      color: player.color as PlayerColor,
      isSpectator: player.is_spectator
    }))
    const playersKey = JSON.stringify(nextPlayers)
    if (playersKey !== playersKeyRef.current) {
      playersKeyRef.current = playersKey
      setPlayers(nextPlayers)
    }

    const nextPresence = Object.fromEntries(
      rows.map(player => [player.id, player.last_seen_at])
    )
    const presenceKey = JSON.stringify(nextPresence)
    if (presenceKey !== presenceKeyRef.current) {
      presenceKeyRef.current = presenceKey
      setPresence(nextPresence)
    }

    if (messageResult.data) {
      const loaded = [...(messageResult.data as MessageRow[])].reverse()
      const silent = firstLoadRef.current
      loaded.forEach(item => receiveMessage(item, silent))
      firstLoadRef.current = false
    }

    applySnapshot(loadedRoom)
  }

  async function enterRoom(result: ApiResult) {
    const session: Session = {
      roomId: String(result.roomId),
      roomCode: String(result.code),
      playerId: String(result.playerId),
      token: String(result.token)
    }

    sessionRef.current = session
    versionRef.current = -1
    serverStateRef.current = null
    playersKeyRef.current = ''
    presenceKeyRef.current = ''
    firstLoadRef.current = true
    receivedMessageIds.current.clear()
    syncClock(result.serverTime)
    localStorage.setItem(SESSION_KEY, JSON.stringify(session))

    setChat([])
    setUnreadCount(0)
    setRoom(session.roomCode)
    setRoomCode(session.roomCode)
    setRoomId(session.roomId)
    setPlayerId(session.playerId)
    setSpectating(Boolean(result.isSpectator))

    await loadRoomData(session.roomId)
  }

  // ------------------------------------------------------------------
  // Sound and fullscreen
  // ------------------------------------------------------------------

  function playSound(frequency = 520, duration = 0.08) {
    if (!sound) return
    try {
      const AudioContextClass = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AudioContextClass) return
      const context = new AudioContextClass()
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      oscillator.type = 'triangle'
      oscillator.frequency.value = frequency
      gain.gain.setValueAtTime(0.0001, context.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.08, context.currentTime + 0.01)
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + duration)
      oscillator.connect(gain)
      gain.connect(context.destination)
      oscillator.start()
      oscillator.stop(context.currentTime + duration)
      oscillator.onended = () => { void context.close() }
    } catch (caught) {
      console.debug('Sound is unavailable:', caught)
    }
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch (caught) {
      console.error(caught)
      setError('Fullscreen is not available in this browser.')
    }
  }

  // ------------------------------------------------------------------
  // Actions (all of them are checked by the game server)
  // ------------------------------------------------------------------

  async function createGame() {
    if (busy) return

    setBusy(true)
    setError('')

    try {
      const result = await callLudo({
        action: 'create',
        name: name.trim() || 'Player 1'
      })
      await enterRoom(result)
    } catch (caught) {
      handleFailure(caught, 'Could not create the room.')
    } finally {
      setBusy(false)
    }
  }

  async function joinGame() {
    const code = roomCode.trim().toUpperCase()

    if (!code) {
      setError('Enter a room code first.')
      return
    }

    if (busy) return

    setBusy(true)
    setError('')

    try {
      const saved = readSavedSession()
      const sameRoom = saved?.roomCode?.toUpperCase() === code

      const result = await callLudo({
        action: 'join',
        code,
        name: name.trim() || 'Guest',
        playerId: sameRoom ? saved?.playerId : undefined,
        token: sameRoom ? saved?.token : undefined
      })
      await enterRoom(result)
    } catch (caught) {
      handleFailure(caught, 'Could not join the room.')
    } finally {
      setBusy(false)
    }
  }

  async function startGame() {
    if (!roomId || !isHost || activePlayers.length < 2 || busy) return

    setBusy(true)
    setError('')

    try {
      const result = await callApi('start')
      applySnapshot(result.snapshot)
      setSecondsLeft(15)
    } catch (caught) {
      handleFailure(caught, 'Could not start the game.')
    } finally {
      setBusy(false)
    }
  }

  async function rematch() {
    if (!roomId || !isHost) return

    try {
      const result = await callApi('rematch')
      applySnapshot(result.snapshot)
      await loadRoomData(roomId, false)
    } catch (caught) {
      handleFailure(caught, 'Could not start a new game.')
    }
  }

  async function rollDice() {
    if (
      !gameState ||
      !isMyTurn ||
      botSeatMine ||
      gameState.diceValue !== null ||
      rolling ||
      actionLockRef.current
    ) return

    actionLockRef.current = true
    setRolling(true)
    playSound(330, 0.12)

    const spin = window.setInterval(() => setDisplayDie(rollDie()), 70)

    try {
      const minimumSpin = new Promise(resolve => window.setTimeout(resolve, 650))
      const [result] = await Promise.all([callApi('roll'), minimumSpin])
      const value = Number(result.value)
      if (value >= 1 && value <= 6) setDisplayDie(value)
      playSound(430 + value * 55, 0.16)
      applySnapshot(result.snapshot)
    } catch (caught) {
      handleFailure(caught, 'Dice roll failed.')
    } finally {
      window.clearInterval(spin)
      setRolling(false)
      actionLockRef.current = false
    }
  }

  async function handleTokenClick(tokenIndex: number) {
    if (
      !gameState ||
      !isMyTurn ||
      botSeatMine ||
      gameState.diceValue === null ||
      actionLockRef.current
    ) return

    if (!legalMoves.includes(tokenIndex)) return

    actionLockRef.current = true

    // Show the move at once (same rules as the server) so it feels instant.
    // The server's answer replaces it a moment later.
    try {
      const guess = moveToken(gameState, tokenIndex, gameState.diceValue)
      gameStateRef.current = guess
      setGameState(guess)
      if (guess.lastMove?.capturedTokens?.length) playSound(190, 0.24)
    } catch {
      // the server will decide
    }

    try {
      const result = await callApi('move', { tokenIndex })
      applySnapshot(result.snapshot)

      const next = result.snapshot?.game_state as GameState | undefined
      if (next?.winnerId) playSound(880, 0.5)
      setSecondsLeft(15)
    } catch (caught) {
      // the move was refused: go back to what the server says
      setGameState(serverStateRef.current)
      handleFailure(caught, 'Could not move that pawn.')
    } finally {
      actionLockRef.current = false
    }
  }

  async function sendMessage() {
    const body = message.trim()

    if (!body || !roomId || !playerId) return

    setMessage('')

    try {
      const result = await callApi('chat', { body })
      if (result.message) receiveMessage(result.message as MessageRow, true)
    } catch (caught) {
      handleFailure(caught, 'Could not send your message.')
    }
  }

  function buzz(pattern: number | number[]) {
    if (!soundRef.current) return
    try {
      if ('vibrate' in navigator) navigator.vibrate(pattern)
    } catch {
      // vibration is optional
    }
  }

  async function changeSettings(change: { turnSeconds?: number; teams?: boolean }) {
    if (!isHost) return
    try {
      const result = await callApi('settings', change)
      applySnapshot(result.snapshot)
    } catch (caught) {
      handleFailure(caught, 'Could not change the settings.')
    }
  }

  async function sendEmote(kind: 'emoji' | 'phrase', value: string) {
    if (Date.now() - emoteCooldownRef.current < 900) return
    emoteCooldownRef.current = Date.now()
    setEmoteOpen(false)
    try {
      await callApi('emote', { kind, value })
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'SESSION') {
        handleFailure(caught, '')
      }
      // a refused emote (too fast) is not worth an error message
    }
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(shareUrl)
    } catch {
      setError('Could not copy the invite link.')
    }
  }

  async function leaveRoom() {
    if (roomId && playerId) {
      try {
        await callApi('leave')
      } catch (caught) {
        console.error(caught)
      }
    }

    resetLocalRoom()
    setError('')
  }

  async function handleReclaimSeat() {
    if (!gameState || !playerId) return

    try {
      const result = await callApi('reclaim')
      applySnapshot(result.snapshot)
    } catch (caught) {
      handleFailure(caught, 'Could not reclaim your seat.')
    }
  }

  async function transferHost(nextHostId: string) {
    if (!roomId || !isHost || !nextHostId) return

    try {
      const result = await callApi('transfer_host', { targetId: nextHostId })
      applySnapshot(result.snapshot)
      setHostPlayerId(nextHostId)
    } catch (caught) {
      handleFailure(caught, 'Could not transfer host ownership.')
    }
  }

  async function kickPlayer(targetId: string) {
    if (!roomId || !isHost || targetId === playerId) return

    try {
      const result = await callApi('kick', { targetId })
      applySnapshot(result.snapshot)
      await loadRoomData(roomId, false)
    } catch (caught) {
      handleFailure(caught, 'Could not remove that player.')
    }
  }

  // ------------------------------------------------------------------
  // Effects
  // ------------------------------------------------------------------

  useEffect(() => {
    chatOpenRef.current = chatOpen
  }, [chatOpen])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [chat])

  // Page reload: get the same seat back (never creates a new seat).
  useEffect(() => {
    let cancelled = false

    const invited = new URLSearchParams(window.location.search)
      .get('room')?.toUpperCase()
    if (invited) setRoomCode(invited)

    const saved = readSavedSession()
    if (!saved?.roomCode || !saved.playerId || !saved.token) return
    if (invited && invited !== saved.roomCode.toUpperCase()) return

    const restore = async () => {
      try {
        const result = await callLudo({
          action: 'join',
          code: saved.roomCode,
          playerId: saved.playerId,
          token: saved.token,
          reconnectOnly: true
        })
        if (cancelled) return
        if (typeof result.displayName === 'string') setName(result.displayName)
        await enterRoom(result)
      } catch (caught) {
        if (caught instanceof ApiError && caught.code === 'SESSION') {
          localStorage.removeItem(SESSION_KEY)
        } else {
          console.error('Session restore failed:', caught)
        }
      }
    }

    void restore()
    return () => { cancelled = true }
  }, [])

  // Live updates + a polling safety net.
  useEffect(() => {
    if (!roomId) return

    const channel = supabase
      .channel(`orbit-room-${roomId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'rooms',
          filter: `id=eq.${roomId}`
        },
        payload => {
          const updated = payload.new as Partial<RoomRow>
          if (typeof updated.version === 'number' && updated.status) {
            applySnapshot(updated as Snapshot)
            if (updated.host_player_id) setHostPlayerId(updated.host_player_id)
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'room_players',
          filter: `room_id=eq.${roomId}`
        },
        () => {
          void loadRoomData(roomId, false).catch(caught =>
            console.error('Player refresh failed:', caught)
          )
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'room_messages',
          filter: `room_id=eq.${roomId}`
        },
        payload => {
          receiveMessage(payload.new as MessageRow)
        }
      )
      .subscribe()

    const poll = window.setInterval(() => {
      pollCountRef.current += 1
      void loadRoomData(roomId, pollCountRef.current % 3 === 0).catch(caught =>
        console.error('Room refresh failed:', caught)
      )
    }, 1500)

    return () => {
      window.clearInterval(poll)
      void supabase.removeChannel(channel)
    }
  }, [roomId, receiveMessage])

  // Heartbeat: tells the server this player is still here.
  useEffect(() => {
    if (!roomId || !playerId) return

    const beat = async () => {
      try {
        const result = await callApi('ping')
        applySnapshot(result.snapshot as Snapshot | null | undefined)
      } catch (caught) {
        if (caught instanceof ApiError && caught.code === 'SESSION') {
          handleFailure(caught, '')
        }
      }
    }

    void beat()
    const heartbeat = window.setInterval(() => { void beat() }, 8000)
    return () => window.clearInterval(heartbeat)
  }, [roomId, playerId])

  // Every connected browser nudges the server when a turn has run out of
  // time or a bot must play. The server decides if it is really due, and
  // simultaneous nudges are safe (only one is applied).
  useEffect(() => {
    if (!roomId || !playerId) return

    const timer = window.setInterval(() => {
      const state = gameStateRef.current
      if (!state || roomStatusRef.current !== 'playing' || state.winnerId) return

      const current = getCurrentPlayer(state)
      if (!current) return

      const botSeat = state.botControlled.includes(current.id)
      const seen = presenceRef.current[current.id]
      const away = !seen || serverNow() - Date.parse(seen) > AWAY_AFTER_MS
      const needed = botSeat || away
        ? BOT_DELAY_MS
        : getTurnSeconds(state) * 1000 + TIMEOUT_GRACE_MS

      if (serverNow() - state.turnStartedAt < needed) return

      // The host's device drives bots and timeouts quickly; everybody else is
      // only a backup (in case the host's phone is asleep).
      const isLeader = sessionRef.current.playerId === hostIdRef.current
      const wait = isLeader ? 250 + Math.random() * 250 : 1800 + Math.random() * 1500
      if (Date.now() - lastTickRef.current < wait) return
      lastTickRef.current = Date.now()

      void callApi('tick')
        .then(result => applySnapshot(result.snapshot))
        .catch(caught => {
          if (caught instanceof ApiError && caught.code === 'SESSION') {
            handleFailure(caught, '')
          }
        })
    }, 500)

    return () => window.clearInterval(timer)
  }, [roomId, playerId])

  // Countdown shown to the player (uses the server's clock).
  useEffect(() => {
    if (!isPlaying || !gameState) return

    const interval = window.setInterval(() => {
      const elapsed = serverNow() - gameState.turnStartedAt
      const total = getTurnSeconds(gameState)
      setSecondsLeft(
        Math.max(0, Math.min(total, Math.ceil((total * 1000 - elapsed) / 1000)))
      )

      const roll = gameState.lastRoll
      if (roll?.noMoves && serverNow() - roll.timestamp < 2500) {
        const who = gameState.players.find(p => p.id === roll.playerId)?.name ?? 'Player'
        setNoMoveNote(`${who} rolled ${roll.value}: no move possible`)
      } else {
        setNoMoveNote('')
      }
    }, 250)

    return () => window.clearInterval(interval)
  }, [isPlaying, gameState])

  // Dice: show the real value, and let everyone else watch a short roll.
  const lastRollStamp = gameState?.lastRoll?.timestamp
  useEffect(() => {
    const roll = gameStateRef.current?.lastRoll
    if (!roll) return

    if (roll.playerId === sessionRef.current.playerId) {
      setDisplayDie(roll.value)
      return
    }

    let frames = 0
    setRemoteRolling(true)
    const spin = window.setInterval(() => {
      frames += 1
      if (frames >= 8) {
        window.clearInterval(spin)
        setDisplayDie(roll.value)
        setRemoteRolling(false)
      } else {
        setDisplayDie(rollDie())
      }
    }, 70)

    return () => {
      window.clearInterval(spin)
      setRemoteRolling(false)
      setDisplayDie(roll.value)
    }
  }, [lastRollStamp])

  // "It's your turn": a buzz, and a flashing tab title when you are in another app/tab.
  useEffect(() => {
    if (!myTurnNow) return
    buzz(document.hidden ? [220, 110, 220, 110, 220] : [80])

    const original = document.title
    let on = false
    const flash = window.setInterval(() => {
      if (document.hidden) {
        on = !on
        document.title = on ? '🎲 YOUR TURN!' : original
      } else {
        on = false
        document.title = original
      }
    }, 900)
    const back = () => {
      if (!document.hidden) document.title = original
    }
    document.addEventListener('visibilitychange', back)

    return () => {
      window.clearInterval(flash)
      document.removeEventListener('visibilitychange', back)
      document.title = original
    }
  }, [myTurnNow, gameState?.turnIndex])

  // A buzz when you roll a 6.
  useEffect(() => {
    const roll = gameStateRef.current?.lastRoll
    if (roll && roll.value === 6 && roll.playerId === sessionRef.current.playerId) {
      buzz([70, 40, 70])
    }
  }, [lastRollStamp])

  // A capture: a buzz for the players involved, a sound for the others.
  const lastMove = gameState?.lastMove
  const captureSignature =
    lastMove && (lastMove.capturedTokens?.length ?? 0) > 0
      ? `${lastMove.timestamp}:${lastMove.playerId}:${lastMove.tokenIndex}`
      : ''
  useEffect(() => {
    if (!captureSignature || !lastMove) return
    if (Math.abs(Date.now() + serverOffsetRef.current - lastMove.timestamp) > 6000) return
    const me = sessionRef.current.playerId
    const involved =
      lastMove.playerId === me ||
      (lastMove.capturedTokens ?? []).some(hit => hit.playerId === me)
    if (involved) buzz(220)
    if (lastMove.playerId !== me) playSound(190, 0.24)
  }, [captureSignature])

  // The game just ended: a fanfare (and a buzz for the winner).
  const winnerSignature = gameState?.winnerId ?? ''
  useEffect(() => {
    if (!winnerSignature) return
    playSound(880, 0.45)
    window.setTimeout(() => playSound(1175, 0.5), 260)
    if (gameStateRef.current?.winnerIds?.includes(sessionRef.current.playerId)) {
      buzz([120, 60, 120, 60, 300])
    }
  }, [winnerSignature])

  // The rolled number stays visible for a moment after the turn has passed.
  useEffect(() => {
    const roll = gameStateRef.current?.lastRoll
    if (!roll) return
    const stamp = roll.timestamp
    const timer = window.setTimeout(() => setLingerExpired(stamp), 2200)
    return () => window.clearTimeout(timer)
  }, [lastRollStamp])

  const inGame = Boolean(roomId && roomStatus !== 'waiting' && gameState)


  // Stable functions, so the board is not redrawn on every small update.
  const rollRef = useRef<() => void>(() => {})
  rollRef.current = () => { void rollDice() }
  const onRollStable = useCallback(() => rollRef.current(), [])
  const tokenClickRef = useRef<(index: number) => void>(() => {})
  tokenClickRef.current = index => { void handleTokenClick(index) }
  const onTokenClickStable = useCallback((index: number) => tokenClickRef.current(index), [])

  // Every player has a dice of their own. It is only there during their turn.
  // Right after a roll the number stays visible for a moment (also after an
  // automatic move or a bot move), so everybody can read it.
  // (Worked out straight from the game, not from a delayed effect, so the dice
  // never jumps to another player's base for a split second.)
  const lastRoll = gameState?.lastRoll
  const lingerActive = Boolean(
    lastRoll &&
      gameState &&
      !gameState.winnerId &&
      lastRoll.timestamp !== lingerExpired &&
      serverNow() - lastRoll.timestamp < 6000
  )
  const diceHolderId =
    gameState && !gameState.winnerId
      ? pickDiceHolder({
          rolling,
          myId: playerId,
          currentId: currentPlayer?.id ?? null,
          diceValue: gameState.diceValue,
          lastRollPlayerId: lastRoll?.playerId ?? null,
          lingerActive
        })
      : null
  const canRoll = Boolean(
    gameState &&
      !gameState.winnerId &&
      isMyTurn &&
      !botSeatMine &&
      gameState.diceValue === null &&
      !rolling
  )
  const diceShown: number | null = rolling || remoteRolling
    ? displayDie
    : gameState?.diceValue ?? (lingerActive ? lastRoll!.value : null)

  // Games made by an older server have no base/seat numbers; the new board
  // cannot draw them.
  const boardIsCurrent = Boolean(
    gameState &&
      gameState.players.every(
        player =>
          typeof player.armIndex === 'number' &&
          typeof player.slotIndex === 'number' &&
          player.slotIndex <= 1
      )
  )

  const dockText = !gameState
    ? ''
    : noMoveNote
      ? noMoveNote
      : spectating
          ? `You are watching. ${currentPlayer?.name ?? 'A player'}'s turn`
          : botSeatMine && isMyTurn
            ? 'A bot is playing for you'
            : isMyTurn
              ? gameState.diceValue === null
                ? playingForPartner
                  ? `Your turn. Tap the dice, you move ${actingPlayer?.name}'s pawns!`
                  : 'Your turn. Tap the dice to roll!'
                : playingForPartner
                  ? `You rolled ${gameState.diceValue}. Tap one of ${actingPlayer?.name}'s pawns`
                  : `You rolled ${gameState.diceValue}. Tap a glowing pawn`
              : `${currentPlayer?.name ?? 'Player'}'s turn`

  const standings = gameState?.winnerId ? getStandings(gameState) : []
  const nameOf = (id: string) =>
    gameState?.players.find(person => person.id === id)?.name ?? scores[id]?.name ?? 'Player'
  const colorOf = (id: string) =>
    COLOR_HEX[gameState?.players.find(person => person.id === id)?.color ?? 'red']

  const best = (pick: (stat: NonNullable<GameState['stats']>[string]) => number, minimum: number) => {
    if (!gameState?.stats) return null
    let top: { id: string; value: number } | null = null
    for (const [id, stat] of Object.entries(gameState.stats)) {
      const value = pick(stat)
      if (value >= minimum && (!top || value > top.value)) top = { id, value }
    }
    return top
  }

  const gameOverPanel = gameState?.winnerId ? (
    <section className="gameover" role="status" aria-live="polite">
      <Confetti />
      <div className="gameover-trophy">🏆</div>
      <h2 className="gameover-title">
        {(gameState.winnerIds ?? [gameState.winnerId]).map(nameOf).join(' & ')}{' '}
        {(gameState.winnerIds?.length ?? 1) > 1 ? 'win!' : 'wins!'}
      </h2>
      {gameState.teams && <p className="gameover-sub">Teamwork! Both partners got all pawns home.</p>}

      <div className="podium">
        {[standings[1], standings[0], standings[2]].map((entry, column) => {
          if (!entry) return <div className="podium-slot" key={column} />
          const place = column === 1 ? 1 : column === 0 ? 2 : 3
          return (
            <div className={`podium-slot podium-${place}`} key={entry.playerId}>
              <div className="podium-avatar" style={{ background: colorOf(entry.playerId) }}>
                {nameOf(entry.playerId).slice(0, 1).toUpperCase()}
              </div>
              <div className="podium-name">{nameOf(entry.playerId)}</div>
              <div className="podium-percent">{formatPercent(entry.percent)}%</div>
              <div className="podium-block">{entry.winner ? '1' : place}</div>
            </div>
          )
        })}
      </div>

      <div className="awards">
        {(() => {
          const hunter = best(stat => stat.captures, 1)
          const unlucky = best(stat => stat.captured, 1)
          const streak = best(stat => stat.bestSixStreak, 2)
          const sixes = best(stat => stat.sixes, 1)
          return (
            <>
              {hunter && <div className="award">🏹 <b>Hunter</b>: {nameOf(hunter.id)} captured {hunter.value} {hunter.value === 1 ? 'pawn' : 'pawns'}</div>}
              {unlucky && <div className="award">😢 <b>Most unlucky</b>: {nameOf(unlucky.id)} was captured {unlucky.value} {unlucky.value === 1 ? 'time' : 'times'}</div>}
              {streak && <div className="award">🔥 <b>Longest streak</b>: {nameOf(streak.id)} rolled {streak.value} sixes in a row</div>}
              {sixes && <div className="award">🎲 <b>Most sixes</b>: {nameOf(sixes.id)} rolled {sixes.value}</div>}
            </>
          )
        })()}
      </div>

      <div className="stats-table">
        <div className="stats-head"><span>Player</span><span>🏹</span><span>😢</span><span>🎲</span><span>%</span></div>
        {gameState.players.map(person => {
          const stat = gameState.stats?.[person.id]
          return (
            <div className="stats-row" key={person.id}>
              <span><i style={{ background: COLOR_HEX[person.color] }} />{person.name}</span>
              <span>{stat?.captures ?? 0}</span>
              <span>{stat?.captured ?? 0}</span>
              <span>{stat?.sixes ?? 0}</span>
              <span>{formatPercent(playerProgressPercent(gameState, person.id))}</span>
            </div>
          )
        })}
      </div>

      {Object.keys(scores).length > 0 && (
        <div className="scoreboard">
          <div className="scoreboard-title">👑 Wins in this room</div>
          {Object.entries(scores)
            .sort((a, b) => b[1].wins - a[1].wins)
            .map(([id, entry]) => (
              <div className="scoreboard-row" key={id}>
                <span>{entry.name}</span>
                <b>{entry.wins} {entry.wins === 1 ? 'win' : 'wins'}</b>
              </div>
            ))}
        </div>
      )}

      {isHost ? (
        <button type="button" className="button button-primary" onClick={() => void rematch()}>
          Play again
        </button>
      ) : (
        <p className="panel-subtitle">Waiting for the host to start a new game.</p>
      )}
    </section>
  ) : null

  const playerList = gameState && (
    <div className="player-list">
      {gameState.players.map(player => {
        const isCurrent = player.id === currentPlayer?.id
        const progress = gameState.tokens[player.id] ?? []
        const finished = progress.filter(value => hasFinished(player, value)).length
        const missed = gameState.missedTurns[player.id] ?? 0

        return (
          <div className="player-row" key={player.id}>
            <div
              className="player-avatar"
              style={{ background: COLOR_HEX[player.color] }}
            >
              {player.name.slice(0, 1).toUpperCase()}
            </div>
            <div className="player-info">
              <div className="player-name">
                {player.name}
                {player.id === playerId ? ' (you)' : ''}
              </div>
              <div className="player-meta">
                {gameState.teams && player.teamId !== undefined ? `Team ${player.teamId + 1} · ` : ''}
                {formatPercent(playerProgressPercent(gameState, player.id))}% done
                {' · '}{progress.filter(value => value === -1).length} in base
                {' · '}{finished} home
                {gameState.botControlled.includes(player.id)
                  ? ' · BOT ACTIVE'
                  : isAway(player.id)
                    ? ' · OFFLINE (bot playing)'
                    : missed > 0 ? ` · ${missed}/5 missed` : ''}
              </div>
            </div>
            {isCurrent && <span className="status-pill">TURN</span>}
            <div className="progress-mini">
              <div
                className="progress-mini-fill"
                style={{
                  width: `${playerProgressPercent(gameState, player.id)}%`,
                  background: COLOR_HEX[player.color]
                }}
              />
            </div>
            {isHost && player.id !== playerId && players.some(p => p.id === player.id) && (
              <div className="host-player-actions">
                <button type="button" className="mini-action" onClick={() => void transferHost(player.id)}>Make host</button>
                <button type="button" className="mini-action mini-action-danger" onClick={() => void kickPlayer(player.id)}>Remove</button>
              </div>
            )}
          </div>
        )
      })}
      {spectators.length > 0 && (
        <div className="player-meta" style={{ marginTop: 8 }}>
          Watching: {spectators.map(person => person.name).join(', ')}
        </div>
      )}
      {botSeatMine && (
        <button
          type="button"
          className="button button-primary button-full"
          style={{ marginTop: 10 }}
          onClick={() => void handleReclaimSeat()}
        >
          Reclaim my seat
        </button>
      )}
    </div>
  )

  return (
    <div className={`app-shell ${inGame ? 'in-game' : ''}`}>
      <div className="app-container">
        <header className="app-header">
          <div className="brand">
            <div className="brand-mark">🎲</div>
            <span>Ludo</span>
          </div>
          <div className="made-by">Made by Salu ❤️</div>
        </header>

        {error && (
          <div className="error-message" style={{ marginBottom: 16 }}>
            {error}
            <button
              type="button"
              onClick={() => setError('')}
              style={{
                float: 'right',
                border: 0,
                background: 'transparent',
                fontWeight: 900
              }}
            >
              ×
            </button>
          </div>
        )}

        {!roomId ? (
          <div className="home-layout home-screen">
            <section className="panel home-card">
              <div className="form-group">
                <label className="form-label">Your name</label>
                <input
                  className="input"
                  placeholder="Enter your name"
                  value={name}
                  maxLength={20}
                  onChange={event => setName(event.target.value)}
                />
              </div>

              <div className="home-actions">
                <button
                  type="button"
                  className="button button-primary button-full"
                  disabled={busy}
                  onClick={() => void createGame()}
                >
                  <Plus size={19} />
                  {busy ? 'Creating...' : 'Create Room'}
                </button>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Room code</label>
                  <input
                    className="input"
                    placeholder="Enter room code"
                    value={roomCode}
                    maxLength={12}
                    onChange={event =>
                      setRoomCode(event.target.value.toUpperCase())
                    }
                  />
                </div>

                <button
                  type="button"
                  className="button button-secondary button-full"
                  disabled={busy || !roomCode.trim()}
                  onClick={() => {
                    setError('')
                    setJoinConfirmationOpen(true)
                  }}
                >
                  <Users size={18} />
                  Join Room
                </button>
              </div>
            </section>


          </div>
        ) : (
          <>
            <div className="game-topbar">
              <div>
                <div className="turn-indicator">
                  <span
                    className="turn-dot"
                    style={{
                      background: currentPlayer
                        ? ({
                            red: '#ed444b',
                            blue: '#3284e8',
                            green: '#20a65a',
                            yellow: '#f5c542',
                            purple: '#9859db',
                            orange: '#f28b32',
                            teal: '#16a6a0',
                            pink: '#ed69a8'
                          } as Record<string, string>)[currentPlayer.color]
                        : '#888'
                    }}
                  />
                  {roomStatus === 'waiting'
                    ? 'Waiting room'
                    : currentPlayer
                      ? `${currentPlayer.name}'s turn`
                      : 'Game'}
                </div>
                <div className="player-meta">
                  Room {room}
                  {spectating ? ' · Spectator' : ''}
                  {isHost ? ' · Host' : ''}
                </div>
              </div>

              <div className="lobby-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => void copyInvite()}
                >
                  <Copy size={16} />
                  Invite
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => void toggleFullscreen()}
                  aria-label="Toggle fullscreen"
                >
                  <Maximize size={16} />
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => setSound(value => !value)}
                >
                  {sound ? <Volume2 size={16} /> : <VolumeX size={16} />}
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => void leaveRoom()}
                >
                  <X size={16} />
                  Leave
                </button>
              </div>
            </div>

            {roomStatus === 'waiting' ? (
              <div className="home-layout">
                <section className="panel">
                  <h2 className="panel-title">Room lobby</h2>
                  <p className="panel-subtitle">
                    Share this code with friends to invite them.
                  </p>

                  <div className="room-code">{room}</div>

                  <button
                    type="button"
                    className="button button-secondary button-full"
                    style={{ marginTop: 12 }}
                    onClick={() => void copyInvite()}
                  >
                    <Copy size={17} />
                    Copy invite link
                  </button>

                  <a
                    className="button whatsapp-button button-full"
                    style={{ marginTop: 10 }}
                    href={`https://wa.me/?text=${encodeURIComponent(`Join my Ludo game! 🎲 ${shareUrl}`)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Invite on WhatsApp
                  </a>

                  <button
                    type="button"
                    className="button button-secondary button-full"
                    style={{ marginTop: 10 }}
                    onClick={() => setQrOpen(open => !open)}
                  >
                    <QrIcon size={17} />
                    {qrOpen ? 'Hide QR code' : 'Show QR code'}
                  </button>

                  {qrOpen && (
                    <div className="qr-box">
                      <QrCode text={shareUrl} />
                      <p className="panel-subtitle">Friends next to you can scan this to join room {room}.</p>
                    </div>
                  )}

                  <h3 style={{ marginTop: 24 }}>Players ({activePlayers.length}/8)</h3>

                  <div className="player-list">
                    {activePlayers.map(player => (
                      <div className="player-row" key={player.id}>
                        <div
                          className="player-avatar"
                          style={{
                            background: ({
                              red: '#ed444b',
                              blue: '#3284e8',
                              green: '#20a65a',
                              yellow: '#f5c542',
                              purple: '#9859db',
                              orange: '#f28b32',
                              teal: '#16a6a0',
                              pink: '#ed69a8'
                            } as Record<string, string>)[player.color]
                          }}
                        >
                          {player.name.slice(0, 1).toUpperCase()}
                        </div>
                        <div className="player-info">
                          <div className="player-name">{player.name}</div>
                          <div className="player-meta">
                            {player.id === hostPlayerId ? 'Host' : 'Player'}
                            {player.id === playerId ? ' · You' : ''}
                            {isAway(player.id) ? ' · Offline' : ''}
                          </div>
                        </div>
                        {player.id === hostPlayerId && (
                          <span className="status-pill">HOST</span>
                        )}
                        {isHost && player.id !== playerId && (
                          <div className="host-player-actions">
                            <button type="button" className="mini-action" onClick={() => void transferHost(player.id)}>Make host</button>
                            <button type="button" className="mini-action mini-action-danger" onClick={() => void kickPlayer(player.id)}>Remove</button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {spectators.length > 0 && (
                    <>
                      <h3>Spectators ({spectators.length})</h3>
                      <div className="player-list">
                        {spectators.map(player => (
                          <div className="player-row" key={player.id}>
                            <div className="player-info">
                              <div className="player-name">{player.name}</div>
                              <div className="player-meta">Watching</div>
                            </div>
                            {isHost && (
                              <button type="button" className="mini-action mini-action-danger" onClick={() => void kickPlayer(player.id)}>Remove</button>
                            )}
                          </div>
                        ))}
                      </div>
                    </>
                  )}

                  <h3 style={{ marginTop: 24 }}>Game settings</h3>
                  <div className="settings-card">
                    <div className="settings-row">
                      <span>Turn timer</span>
                      <div className="segmented">
                        {TURN_SECONDS_OPTIONS.map(seconds => (
                          <button
                            type="button"
                            key={seconds}
                            className={settings.turnSeconds === seconds ? 'seg-active' : ''}
                            disabled={!isHost}
                            onClick={() => void changeSettings({ turnSeconds: seconds })}
                          >
                            {seconds}s
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="settings-row">
                      <span>
                        Team mode (2 vs 2)
                        <small>Partners sit opposite each other. When a player has all pawns home, they play their partner's pawns. Partners never capture each other.</small>
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={settings.teams}
                        className={`switch ${settings.teams ? 'switch-on' : ''}`}
                        disabled={!isHost}
                        onClick={() => void changeSettings({ teams: !settings.teams })}
                      >
                        <i />
                      </button>
                    </div>
                    {settings.teams && (
                      <p className="settings-hint">
                        {activePlayers.length === 4
                          ? 'Teams by join order: players 1 and 3 against players 2 and 4.'
                          : `Team mode needs exactly 4 players (now ${activePlayers.length}).`}
                      </p>
                    )}
                    {!isHost && <p className="settings-hint">Only the host can change the settings.</p>}
                  </div>

                  {isHost && (
                    <button
                      type="button"
                      className="button button-primary button-full"
                      style={{ marginTop: 20 }}
                      disabled={busy || activePlayers.length < 2}
                      onClick={() => void startGame()}
                    >
                      {busy ? 'Starting...' : 'Start Game'}
                    </button>
                  )}

                  {!isHost && (
                    <p className="panel-subtitle" style={{ marginTop: 18 }}>
                      Waiting for the host to start the game.
                    </p>
                  )}
                </section>

                <section className="panel">
                  <h2 className="panel-title">Room chat</h2>
                  <div className="chat-panel">
                    <div className="chat-messages">
                      {chat.map(item => (
                        <div
                          className={`chat-message ${
                            !item.player_id
                              ? 'chat-message-system'
                              : item.player_id === playerId
                                ? 'chat-message-mine'
                                : ''
                          }`}
                          key={item.id}
                        >
                          {item.player_id && <div className="chat-author">{item.display_name}</div>}
                          <div className="chat-text">{item.body}</div>
                        </div>
                      ))}
                      <div ref={chatEndRef} />
                    </div>
                    <div className="chat-compose">
                      <input
                        className="input"
                        placeholder="Write a message..."
                        value={message}
                        maxLength={300}
                        onChange={event => setMessage(event.target.value)}
                        onKeyDown={event => {
                          if (event.key === 'Enter') void sendMessage()
                        }}
                      />
                      <button
                        type="button"
                        className="button button-primary"
                        onClick={() => void sendMessage()}
                        disabled={!message.trim()}
                      >
                        Send
                      </button>
                    </div>
                  </div>
                </section>
              </div>
            ) : (
              <div className="play-screen">
                <main className="play-main">
                  <div className="play-top">
                    <div className="play-top-info">
                      <span
                        className="turn-dot"
                        style={{ background: currentPlayer ? COLOR_HEX[currentPlayer.color] : '#888' }}
                      />
                      <div>
                        <strong>
                          {gameState?.winnerId
                            ? 'Game over'
                            : currentPlayer
                              ? `${currentPlayer.name}'s turn`
                              : 'Game'}
                        </strong>
                        <div className="player-meta">
                          Room {room}
                          {spectating ? ' · Spectator' : ''}
                          {isHost ? ' · Host' : ''}
                        </div>
                      </div>
                    </div>
                    <div className="play-top-actions">
                      <button type="button" className="button button-secondary icon-button" onClick={() => void copyInvite()} aria-label="Copy invite link">
                        <Copy size={16} />
                      </button>
                      <button
                        type="button"
                        className={`button icon-button chat-top-button ${unreadCount > 0 ? 'has-unread' : ''}`}
                        onClick={openChat}
                        aria-label="Open chat"
                      >
                        <MessageCircle size={18} />
                        {unreadCount > 0 && (
                          <span className="chat-badge">{unreadCount > 9 ? '9+' : unreadCount}</span>
                        )}
                      </button>
                      <button type="button" className="button button-secondary icon-button play-players-button" onClick={() => setPlayersOpen(true)} aria-label="Players">
                        <Users size={16} />
                      </button>
                      <button type="button" className="button button-secondary icon-button" onClick={() => void toggleFullscreen()} aria-label="Toggle fullscreen">
                        <Maximize size={16} />
                      </button>
                      <button type="button" className="button button-secondary icon-button" onClick={() => setSound(value => !value)} aria-label="Toggle sound">
                        {sound ? <Volume2 size={16} /> : <VolumeX size={16} />}
                      </button>
                      <button type="button" className="button button-danger icon-button" onClick={() => void leaveRoom()} aria-label="Leave room">
                        <X size={16} />
                      </button>
                    </div>
                  </div>

                  {gameOverPanel ? (
                    gameOverPanel                  ) : (
                    gameState && (
                      boardIsCurrent ? (
                        <LudoBoard
                          gameState={gameState}
                          playerId={playerId}
                          legalMoves={legalMoves}
                          isMyTurn={isMyTurn}
                          onTokenClick={onTokenClickStable}
                          diceHolderId={diceHolderId}
                          diceValue={diceShown}
                          diceRolling={rolling || remoteRolling}
                          canRoll={canRoll}
                          onRoll={onRollStable}
                          secondsLeft={secondsLeft}
                          turnSeconds={getTurnSeconds(gameState)}
                          showTimer={Boolean(diceHolderId && diceHolderId === currentPlayer?.id)}
                          actingPlayerId={actingPlayer?.id ?? null}
                          emotes={emotes}
                        />
                      ) : (
                        <section className="panel">
                          <p className="panel-subtitle">
                            This game was started by an older version of the
                            server. Press the red X to leave, then create a
                            new room. (Make sure the newest Supabase function
                            is deployed.)
                          </p>
                        </section>
                      )
                    )
                  )}

                  <div className="play-dock">
                    <div className="dock-row2">
                      <button
                        type="button"
                        className="emote-button"
                        onClick={() => setEmoteOpen(true)}
                        aria-label="Emotes and quick phrases"
                      >
                        <Smile size={24} />
                      </button>
                      <div className={`dock-text ${canRoll ? 'dock-text-go' : ''}`}>{dockText}</div>
                    </div>
                    {botSeatMine && (
                      <button
                        type="button"
                        className="button button-secondary button-full"
                        style={{ marginTop: 8 }}
                        onClick={() => void handleReclaimSeat()}
                      >
                        Bot is playing for you. Reclaim my seat
                      </button>
                    )}
                  </div>
                </main>

                <aside className="play-side">
                  <section className="panel">
                    <h2 className="panel-title">Players</h2>
                    {playerList}
                  </section>
                  <section className="panel">
                    <button type="button" className="button button-secondary button-full" onClick={openChat}>
                      <MessageCircle size={17} />
                      Open chat
                    </button>
                  </section>
                </aside>
              </div>
            )}
          </>
        )}

        {joinConfirmationOpen && (
          <div className="modal-backdrop">
            <div className="modal">
              <h2 className="modal-title">Are you a Salu fan?</h2>
              <p className="modal-text">
                Confirm to join this Ludo room.
              </p>
              <div className="modal-actions">
                <button
                  type="button"
                  className="button button-primary"
                  disabled={busy}
                  onClick={() => {
                    setJoinConfirmationOpen(false)
                    void joinGame()
                  }}
                >
                  YES ❤️
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={busy}
                  onClick={() => {
                    setJoinConfirmationOpen(false)
                    void joinGame()
                  }}
                >
                  YES, OBVIOUSLY 😘
                </button>
              </div>
            </div>
          </div>
        )}

        {emoteOpen && (
          <div className="sheet-backdrop" onClick={() => setEmoteOpen(false)}>
            <div className="sheet" onClick={event => event.stopPropagation()}>
              <div className="sheet-title">{spectating ? 'Cheer for the players' : 'Quick emotes'}</div>
              <div className="emoji-grid">
                {EMOJIS.map(emoji => (
                  <button type="button" key={emoji} onClick={() => void sendEmote('emoji', emoji)}>
                    {emoji}
                  </button>
                ))}
              </div>
              {!spectating && (
                <>
                  <div className="sheet-title">Quick phrases</div>
                  <div className="phrase-list">
                    {PHRASES.map(phrase => (
                      <button type="button" key={phrase} onClick={() => void sendEmote('phrase', phrase)}>
                        {phrase}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {playersOpen && (
          <div className="modal-backdrop" onClick={() => setPlayersOpen(false)}>
            <div
              className="modal"
              style={{ width: 'min(440px, 100%)' }}
              onClick={event => event.stopPropagation()}
            >
              <div className="game-topbar">
                <h2 className="modal-title">Players</h2>
                <button type="button" className="button button-secondary" onClick={() => setPlayersOpen(false)}>
                  <X size={17} />
                </button>
              </div>
              {playerList}
            </div>
          </div>
        )}

        {chatOpen && (
          <div className="modal-backdrop" onClick={closeChat}>
            <div
              className="modal"
              style={{ width: 'min(480px, 100%)' }}
              onClick={event => event.stopPropagation()}
            >
              <div className="game-topbar">
                <h2 className="modal-title">Room chat</h2>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={closeChat}
                >
                  <X size={17} />
                </button>
              </div>
              <div className="chat-panel">
                <div className="chat-messages">
                  {chat.map(item => (
                    <div
                      className={`chat-message ${
                        !item.player_id
                          ? 'chat-message-system'
                          : item.player_id === playerId
                            ? 'chat-message-mine'
                            : ''
                      }`}
                      key={item.id}
                    >
                      {item.player_id && <div className="chat-author">{item.display_name}</div>}
                      <div className="chat-text">{item.body}</div>
                    </div>
                  ))}
                  <div ref={chatEndRef} />
                </div>
                <div className="chat-compose">
                  <input
                    className="input"
              placeholder="Write a message..."
                    value={message}
                    maxLength={300}
                    onChange={event => setMessage(event.target.value)}
                    onKeyDown={event => {
                      if (event.key === 'Enter') void sendMessage()
                    }}
                  />
                  <button
                    type="button"
                    className="button button-primary"
                    onClick={() => void sendMessage()}
                    disabled={!message.trim()}
                  >
                    Send
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {toast && !chatOpen && (
        <button type="button" className="chat-toast" onClick={openChat}>
          <MessageCircle size={18} />
          <span className="chat-toast-text">
            {toast.system ? toast.body : <><strong>{toast.name}:</strong> {toast.body}</>}
          </span>
        </button>
      )}

      {roomId && !chatOpen && !inGame && (
        <button
          type="button"
          className="chat-floating-button"
          onClick={openChat}
          aria-label="Open chat"
        >
          <MessageCircle size={23} />
          {unreadCount > 0 && (
            <span className="chat-unread">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </button>
      )}
    </div>
  )
}
