import { useEffect, useRef, useState } from 'react'
import {
  Copy,
  Dice5,
  MessageCircle,
  Plus,
  Users,
  Volume2,
  VolumeX,
  X,
  UserX
} from 'lucide-react'

import {
  createRoomCode,
  createInitialGameState,
  getCurrentPlayer,
  getLegalMoves,
  moveToken,
  PLAYER_COLORS,
  rollDie,
  type GameState,
  type Player,
  type PlayerColor
} from './game'

import { supabase } from './supabase'
import LudoBoard from './LudoBoard'

type PlayerRow = {
  id: string
  display_name: string
  color: string
  is_spectator: boolean
  joined_at?: string
  last_seen_at?: string
  is_connected?: boolean
}

type LobbyPlayer = Player & {
  isConnected: boolean
}

type MessageRow = {
  id: string
  display_name: string
  body: string
}

type RoomRow = {
  id: string
  code: string
  status: string
  game_state: GameState | null
}

type TimedGameState = GameState & {
  turnEndsAt?: number
}

const TURN_SECONDS = 15
const CONNECTION_TIMEOUT = 15000

function getReconnectToken(): string {
  const key = 'orbit-ludo-reconnect-token'
  let token = window.localStorage.getItem(key)

  if (!token) {
    token = window.crypto?.randomUUID?.() ??
      `${Date.now()}-${Math.random().toString(36).slice(2)}`

    window.localStorage.setItem(key, token)
  }

  return token
}

function withTimer(state: GameState, milliseconds = TURN_SECONDS * 1000): TimedGameState {
  return {
    ...state,
    turnEndsAt: Date.now() + milliseconds
  }
}

export default function App() {
  const [name, setName] = useState('')
  const [roomCode, setRoomCode] = useState('')
  const [room, setRoom] = useState('')
  const [roomId, setRoomId] = useState('')
  const [playerId, setPlayerId] = useState('')
  const [hostPlayerId, setHostPlayerId] = useState('')
  const [players, setPlayers] = useState<LobbyPlayer[]>([])
  const [spectating, setSpectating] = useState(false)
  const [sound, setSound] = useState(true)
  const [chat, setChat] = useState<MessageRow[]>([])
  const [message, setMessage] = useState('')
  const [chatOpen, setChatOpen] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)
  const [gameState, setGameState] = useState<GameState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [roomStatus, setRoomStatus] = useState('waiting')
  const [secondsLeft, setSecondsLeft] = useState(TURN_SECONDS)

  const ownMessageIds = useRef<Set<string>>(new Set())
  const receivedMessageIds = useRef<Set<string>>(new Set())
  const chatEndRef = useRef<HTMLDivElement | null>(null)
  const chatOpenRef = useRef(false)
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null)
  const botActionRef = useRef(false)

  const shareUrl = room
    ? `${window.location.origin}/?room=${room}`
    : ''

  const activePlayers = players.filter(p => !p.isSpectator)
  const spectators = players.filter(p => p.isSpectator)
  const isHost = Boolean(playerId && playerId === hostPlayerId)

  const currentPlayer = gameState
    ? getCurrentPlayer(gameState)
    : null

  const isMyTurn = Boolean(
    currentPlayer && currentPlayer.id === playerId
  )

  const isPlaying = Boolean(
    gameState && roomStatus === 'playing'
  )

  const legalMoves =
    gameState && gameState.diceValue !== null && isMyTurn
      ? getLegalMoves(gameState, gameState.diceValue)
      : []

  const timedState = gameState as TimedGameState | null

  const currentPlayerConnected = currentPlayer
    ? players.find(p => p.id === currentPlayer.id)?.isConnected !== false
    : true

  function receiveMessage(m: MessageRow) {
    if (!m?.id || receivedMessageIds.current.has(m.id)) return

    receivedMessageIds.current.add(m.id)
    setChat(items => [...items, m])

    if (!ownMessageIds.current.has(m.id) && !chatOpenRef.current) {
      setUnreadCount(count => count + 1)
    }
  }

  function openChat() {
    chatOpenRef.current = true
    setChatOpen(true)
    setUnreadCount(0)
  }

  function closeChat() {
    chatOpenRef.current = false
    setChatOpen(false)
  }

  async function loadRoomData(id: string) {
    const [playerResult, messageResult, roomResult] =
      await Promise.all([
        supabase
          .from('room_players')
          .select('id, display_name, color, is_spectator, joined_at, last_seen_at, is_connected')
          .eq('room_id', id)
          .order('joined_at', { ascending: true }),

        supabase
          .from('room_messages')
          .select('id, display_name, body')
          .eq('room_id', id)
          .order('created_at', { ascending: true }),

        supabase
          .from('rooms')
          .select('id, code, status, game_state')
          .eq('id', id)
          .single()
      ])

    if (playerResult.error) {
      setError(playerResult.error.message)
    } else {
      const rows = (playerResult.data ?? []) as PlayerRow[]
      const firstActivePlayer = rows.find(p => !p.is_spectator)

      setHostPlayerId(firstActivePlayer?.id ?? '')

      setPlayers(rows.map(p => ({
        id: p.id,
        name: p.display_name,
        color: p.color as PlayerColor,
        isSpectator: p.is_spectator,
        isConnected: p.is_connected !== false &&
          (!p.last_seen_at ||
            Date.now() - new Date(p.last_seen_at).getTime() < CONNECTION_TIMEOUT)
      })))
    }

    if (messageResult.error) {
      setError(messageResult.error.message)
    } else {
      const loadedMessages = (messageResult.data ?? []) as MessageRow[]

      loadedMessages.forEach(m => {
        receivedMessageIds.current.add(m.id)
      })

      setChat(loadedMessages)
    }

    if (roomResult.error) {
      setError(roomResult.error.message)
    } else {
      const r = roomResult.data as RoomRow
      setRoomStatus(r.status)

      if (r.game_state && Array.isArray(r.game_state.players)) {
        const state = r.game_state as TimedGameState

        setGameState(
          state.turnEndsAt
            ? state
            : withTimer(state)
        )
      } else {
        setGameState(null)
      }
    }
  }

  async function saveGameState(
    nextState: GameState,
    status = 'playing'
  ) {
    if (!roomId) return

    const { error: saveError } = await supabase
      .from('rooms')
      .update({
        game_state: nextState,
        status
      })
      .eq('id', roomId)

    if (saveError) {
      setError(saveError.message)
      return
    }

    setGameState(nextState)
    setRoomStatus(status)
  }

  async function createGame() {
    setBusy(true)
    setError('')

    try {
      const code = createRoomCode()
      const reconnectToken = getReconnectToken()

      const { data: created, error: roomError } = await supabase
        .from('rooms')
        .insert({
          code,
          status: 'waiting',
          game_state: {}
        })
        .select('id, code, status')
        .single()

      if (roomError) throw roomError

      const { data: newPlayer, error: playerError } = await supabase
        .from('room_players')
        .insert({
          room_id: created.id,
          display_name: name.trim() || 'Player 1',
          color: PLAYER_COLORS[0],
          is_spectator: false,
          reconnect_token: reconnectToken,
          last_seen_at: new Date().toISOString(),
          is_connected: true
        })
        .select('id')
        .single()

      if (playerError) throw playerError

      setRoom(created.code)
      setRoomId(created.id)
      setPlayerId(newPlayer.id)
      setRoomStatus(created.status)
      setSpectating(false)

      await loadRoomData(created.id)
    } catch (e) {
      console.error(e)
      setError(e instanceof Error ? e.message : 'Could not create room.')
    } finally {
      setBusy(false)
    }
  }

  async function joinGame() {
    const code = roomCode.trim().toUpperCase()
    const displayName = name.trim() || 'Guest'

    if (!code) {
      setError('Enter a room code.')
      return
    }

    setBusy(true)
    setError('')

    try {
      const reconnectToken = getReconnectToken()

      const { data: found, error: findError } = await supabase
        .from('rooms')
        .select('id, code, status')
        .eq('code', code)
        .maybeSingle()

      if (findError) throw findError
      if (!found) throw new Error('Room not found. Check the code.')

      let existing: {
        id: string
        is_spectator: boolean
      } | null = null

      const { data: tokenMatch, error: tokenError } = await supabase
        .from('room_players')
        .select('id, is_spectator')
        .eq('room_id', found.id)
        .eq('reconnect_token', reconnectToken)
        .maybeSingle()

      if (tokenError) throw tokenError

      if (tokenMatch) {
        existing = tokenMatch
      } else {
        // Compatibility with players who joined before reconnect tokens existed.
        const { data: oldMatch, error: oldError } = await supabase
          .from('room_players')
          .select('id, is_spectator')
          .eq('room_id', found.id)
          .eq('display_name', displayName)
          .maybeSingle()

        if (oldError) throw oldError

        if (oldMatch) {
          existing = oldMatch

          await supabase
            .from('room_players')
            .update({
              reconnect_token: reconnectToken,
              last_seen_at: new Date().toISOString(),
              is_connected: true
            })
            .eq('id', oldMatch.id)
        }
      }

      let isSpectator = false
      let joinedPlayerId = ''

      if (existing) {
        isSpectator = existing.is_spectator
        joinedPlayerId = existing.id
      } else {
        const { count, error: countError } = await supabase
          .from('room_players')
          .select('id', { count: 'exact', head: true })
          .eq('room_id', found.id)
          .eq('is_spectator', false)

        if (countError) throw countError

        isSpectator = found.status !== 'waiting'

        if (!isSpectator && (count ?? 0) >= 8) {
          throw new Error('This room already has 8 players.')
        }

        const { data: inserted, error: insertError } = await supabase
          .from('room_players')
          .insert({
            room_id: found.id,
            display_name: displayName,
            color: PLAYER_COLORS[(count ?? 0) % 8],
            is_spectator: isSpectator,
            reconnect_token: reconnectToken,
            last_seen_at: new Date().toISOString(),
            is_connected: true
          })
          .select('id')
          .single()

        if (insertError) throw insertError
        joinedPlayerId = inserted.id
      }

      setRoom(found.code)
      setRoomId(found.id)
      setPlayerId(joinedPlayerId)
      setRoomStatus(found.status)
      setSpectating(isSpectator)

      await loadRoomData(found.id)
    } catch (e) {
      console.error(e)
      setError(e instanceof Error ? e.message : 'Could not join room.')
    } finally {
      setBusy(false)
    }
  }
  async function startGame() {
    if (!isHost || activePlayers.length < 2) return

    try {
      const initialState = createInitialGameState(
        activePlayers.map(p => ({
          id: p.id,
          name: p.name,
          color: p.color,
          isSpectator: false
        }))
      )

      await saveGameState(withTimer(initialState), 'playing')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start game.')
    }
  }

  async function rollForTurn() {
    if (!gameState || !isMyTurn || gameState.diceValue !== null) return

    const roll = rollDie()
    const nextState: TimedGameState = {
      ...(gameState as TimedGameState),
      diceValue: roll
    }

    const moves = getLegalMoves(nextState, roll)

    if (moves.length === 0) {
      nextState.diceValue = null

      if (roll !== 6) {
        nextState.turnIndex =
          (nextState.turnIndex + 1) % nextState.players.length
      }

      nextState.turnEndsAt = Date.now() + TURN_SECONDS * 1000
    }

    await saveGameState(nextState)
  }

  async function chooseToken(tokenIndex: number) {
    if (!gameState || !isMyTurn || gameState.diceValue === null) return

    try {
      const roll = gameState.diceValue
      const moved = moveToken(gameState, tokenIndex, roll)
      const nextState = withTimer(moved)

      await saveGameState(nextState)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not move token.')
    }
  }

  async function sendMessage() {
    const body = message.trim()
    if (!body || !roomId || !playerId) return

    setMessage('')

    const { data, error: sendError } = await supabase
      .from('room_messages')
      .insert({
        room_id: roomId,
        player_id: playerId,
        display_name: name.trim() || 'Player',
        body
      })
      .select('id, display_name, body')
      .single()

    if (sendError) {
      setError(sendError.message)
      setMessage(body)
      return
    }

    const sent = data as MessageRow
    ownMessageIds.current.add(sent.id)
    receiveMessage(sent)
  }

  async function kickPlayer(targetId: string) {
    if (!isHost || targetId === playerId || roomStatus !== 'waiting') return

    const target = players.find(p => p.id === targetId)
    if (!target || target.isSpectator) return

    const { error: kickError } = await supabase
      .from('room_players')
      .delete()
      .eq('id', targetId)
      .eq('room_id', roomId)

    if (kickError) {
      setError(kickError.message)
      return
    }

    await loadRoomData(roomId)
  }

  async function leaveRoom() {
    if (!roomId || !playerId) return

    await supabase
      .from('room_players')
      .delete()
      .eq('id', playerId)

    setRoom('')
    setRoomId('')
    setPlayerId('')
    setHostPlayerId('')
    setPlayers([])
    setChat([])
    setGameState(null)
    setRoomStatus('waiting')
    setSpectating(false)
    setError('')

    window.history.replaceState({}, '', window.location.pathname)
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const invitation = params.get('room')

    if (invitation) {
      setRoomCode(invitation.toUpperCase())
    }
  }, [])

  useEffect(() => {
    chatOpenRef.current = chatOpen
  }, [chatOpen])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [chat])

  // Keep the player's connection heartbeat alive.
  useEffect(() => {
    if (!playerId) return

    const updateHeartbeat = async () => {
      await supabase
        .from('room_players')
        .update({
          last_seen_at: new Date().toISOString(),
          is_connected: true
        })
        .eq('id', playerId)
    }

    updateHeartbeat()

    const heartbeat = window.setInterval(updateHeartbeat, 5000)

    return () => window.clearInterval(heartbeat)
  }, [playerId])

  // Realtime updates plus polling as a backup.
  useEffect(() => {
    if (!roomId) return

    let active = true

    const syncRoomState = async () => {
      if (!active) return
      await loadRoomData(roomId)
    }

    const channel = supabase
      .channel(`room-${roomId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'room_players',
          filter: `room_id=eq.${roomId}`
        },
        syncRoomState
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'room_messages',
          filter: `room_id=eq.${roomId}`
        },
        payload => receiveMessage(payload.new as MessageRow)
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'rooms',
          filter: `id=eq.${roomId}`
        },
        syncRoomState
      )
      .subscribe()

    channelRef.current = channel

    const poll = window.setInterval(syncRoomState, 1200)

    return () => {
      active = false
      window.clearInterval(poll)
      supabase.removeChannel(channel)
      channelRef.current = null
    }
  }, [roomId])

  // Update the visible countdown.
  useEffect(() => {
    if (!isPlaying || !timedState?.turnEndsAt) return

    const updateCountdown = () => {
      const remaining = Math.max(
        0,
        Math.ceil((timedState.turnEndsAt! - Date.now()) / 1000)
      )

      setSecondsLeft(remaining)
    }

    updateCountdown()

    const interval = window.setInterval(updateCountdown, 200)

    return () => window.clearInterval(interval)
  }, [isPlaying, timedState?.turnEndsAt])

  // Host handles timed-out turns and disconnected-player bot turns.
  useEffect(() => {
    if (!isHost || !isPlaying || !gameState || !currentPlayer) return
    if (!timedState?.turnEndsAt || botActionRef.current) return

    const remaining = timedState.turnEndsAt - Date.now()
    if (remaining > 0) return

    botActionRef.current = true

    const handleExpiredTurn = async () => {
      try {
        const player = players.find(p => p.id === currentPlayer.id)
        const disconnected = !player || !player.isConnected

        // A connected player who runs out of time loses the turn.
        if (!disconnected) {
          const skipped: TimedGameState = {
            ...(gameState as TimedGameState),
            diceValue: null,
            turnIndex: (gameState.turnIndex + 1) % gameState.players.length,
            turnEndsAt: Date.now() + TURN_SECONDS * 1000
          }

          await saveGameState(skipped)
          return
        }

        // A disconnected player is temporarily controlled by the bot.
        let botState: GameState = {
          ...gameState,
          diceValue: null
        }

        const roll = rollDie()
        botState = {
          ...botState,
          diceValue: roll
        }

        const possibleMoves = getLegalMoves(botState, roll)

        if (possibleMoves.length > 0) {
          const randomIndex = Math.floor(Math.random() * possibleMoves.length)
          botState = moveToken(botState, possibleMoves[randomIndex], roll)
        } else if (roll !== 6) {
          botState = {
            ...botState,
            turnIndex: (botState.turnIndex + 1) % botState.players.length,
            diceValue: null
          }
        } else {
          botState = {
            ...botState,
            diceValue: null
          }
        }

        const nextState = withTimer(botState)
        await saveGameState(nextState)
      } catch (e) {
        console.error('Automatic turn failed:', e)
      } finally {
        botActionRef.current = false
      }
    }

    handleExpiredTurn()
  }, [
    isHost,
    isPlaying,
    gameState,
    currentPlayer,
    players,
    timedState?.turnEndsAt
  ])

  const copyRoomLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl)
    } catch {
      setError('Could not copy the invitation link.')
    }
  }

  const copyRoomCode = async () => {
    try {
      await navigator.clipboard.writeText(room)
    } catch {
      setError('Could not copy the room code.')
    }
  }

  return (
    <main className="shell">
      {!roomId ? (
        <>
          <header className="topbar">
            <div className="brand">
              <span className="brand-mark">O</span>
              <span>ORBIT LUDO</span>
            </div>
            <button
              className="sound-button"
              onClick={() => setSound(!sound)}
              aria-label="Toggle sound"
            >
              {sound ? <Volume2 size={19} /> : <VolumeX size={19} />}
            </button>
          </header>

          <section className="hero">
            <p className="eyebrow">THE CLASSIC, REIMAGINED</p>
            <h1>Roll. Race. Rule the board.</h1>
            <p>Bring your people together. Create a room, invite your friends and play.</p>
            <p className="made-by">Made by Salu 💋❤️</p>
          </section>

          <section className="entry-card">
            <label htmlFor="player-name">YOUR NAME</label>
            <input
              id="player-name"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Enter your name"
              maxLength={18}
            />

            <button
              className="primary"
              onClick={createGame}
              disabled={busy}
            >
              <Plus size={18} />
              {busy ? 'Creating...' : 'Create a room'}
            </button>

            <div className="entry-divider">
              <span>OR JOIN A ROOM</span>
            </div>

            <label htmlFor="room-code">ROOM CODE</label>
            <input
              id="room-code"
              value={roomCode}
              onChange={e => setRoomCode(e.target.value.toUpperCase())}
              placeholder="Enter room code"
              maxLength={8}
            />

            <button
              className="secondary"
              onClick={joinGame}
              disabled={busy}
            >
              <Users size={18} />
              {busy ? 'Joining...' : 'Join room'}
            </button>

            {error && <p className="error-message">{error}</p>}
          </section>

          <footer className="footer">
            Made by Salu 💋❤️
          </footer>
        </>
      ) : (
        <>
          <header className="topbar">
            <div className="brand">
              <span className="brand-mark">O</span>
              <span>ORBIT LUDO</span>
            </div>

            <div className="topbar-actions">
              <button
                className="secondary small-button"
                onClick={copyRoomCode}
              >
                <Copy size={16} />
                {room}
              </button>

              <button
                className="sound-button"
                onClick={() => setSound(!sound)}
                aria-label="Toggle sound"
              >
                {sound ? <Volume2 size={19} /> : <VolumeX size={19} />}
              </button>

              <button
                className="sound-button"
                onClick={leaveRoom}
                aria-label="Leave room"
              >
                <X size={19} />
              </button>
            </div>
          </header>

          {roomStatus === 'waiting' ? (
            <section className="room-card">
              <div className="room-heading">
                <p className="eyebrow">ROOM LOBBY</p>
                <h1>Waiting for players</h1>
                <p>Share the room code or invitation link with your friends.</p>
              </div>

              <div className="invite-box">
                <div>
                  <span className="eyebrow">ROOM CODE</span>
                  <strong>{room}</strong>
                </div>
                <button className="secondary" onClick={copyRoomCode}>
                  <Copy size={16} />
                  Copy code
                </button>
              </div>

              <button
                className="secondary invite-link-button"
                onClick={copyRoomLink}
              >
                <Copy size={16} />
                Copy invitation link
              </button>

              <div className="player-section">
                <div className="section-heading">
                  <h2>Players</h2>
                  <span>{activePlayers.length}/8</span>
                </div>

                <div className="player-list">
                  {activePlayers.map((player, index) => (
                    <div className="player-row" key={player.id}>
                      <div className="player-info">
                        <span
                          className="player-dot"
                          style={{ background: player.color }}
                        />
                        <span>{player.name}</span>
                        {player.id === hostPlayerId && (
                          <span className="host-label">HOST</span>
                        )}
                        {!player.isConnected && (
                          <span className="disconnected-label">OFFLINE</span>
                        )}
                      </div>

                      {isHost && player.id !== playerId && (
                        <button
                          className="kick-button"
                          onClick={() => kickPlayer(player.id)}
                          title="Remove player"
                        >
                          <UserX size={17} />
                        </button>
                      )}
                    </div>
                  ))}

                  {activePlayers.length === 0 && (
                    <p className="empty-message">No players yet.</p>
                  )}
                </div>
              </div>

              {spectators.length > 0 && (
                <div className="player-section">
                  <div className="section-heading">
                    <h2>Spectators</h2>
                    <span>{spectators.length}</span>
                  </div>

                  {spectators.map(player => (
                    <div className="player-row" key={player.id}>
                      <span>{player.name}</span>
                      <span className="spectator-label">WATCHING</span>
                    </div>
                  ))}
                </div>
              )}

              {isHost ? (
                <button
                  className="primary start-button"
                  onClick={startGame}
                  disabled={activePlayers.length < 2}
                >
                  <Dice5 size={19} />
                  Start game
                </button>
              ) : (
                <p className="waiting-message">
                  Waiting for the host to start the game...
                </p>
              )}

              {error && <p className="error-message">{error}</p>}
            </section>
          ) : (
            <section className="game-panel">
              <div className="game-header">
                <div>
                  <p className="eyebrow">ROOM {room}</p>
                  <h1>{gameState?.winnerId
                    ? `${gameState.players.find(p => p.id === gameState.winnerId)?.name ?? 'Player'} wins!`
                    : 'Game in progress'}
                  </h1>
                </div>

                <div className="turn-timer">
                  <span>TIME LEFT</span>
                  <strong className={secondsLeft <= 5 ? 'timer-danger' : ''}>
                    {secondsLeft}s
                  </strong>
                </div>
              </div>

              <div className="timer-track">
                <div
                  className={`timer-progress ${secondsLeft <= 5 ? 'timer-progress-danger' : ''}`}
                  style={{ width: `${(secondsLeft / TURN_SECONDS) * 100}%` }}
                />
              </div>

              {gameState && currentPlayer && (
                <>
                  <div className="turn-banner">
                    <span
                      className="player-dot"
                      style={{ background: currentPlayer.color }}
                    />
                    <div>
                      <strong>
                        {isMyTurn ? 'Your turn' : `${currentPlayer.name}'s turn`}
                      </strong>
                      <span>
                        {currentPlayerConnected ? 'Player connected' : 'Bot controlling this player'}
                      </span>
                    </div>
                  </div>

                  <div className="board-wrapper">
                    <LudoBoard
                      gameState={gameState}
                      playerId={playerId}
                      legalMoves={legalMoves}
                      isMyTurn={isMyTurn}
                      onTokenClick={chooseToken}
                    />
                  </div>

                  <div className="game-controls">
                    <div className="dice-area">
                      <button
                        className={`die ${gameState.diceValue !== null ? 'die-rolled' : ''}`}
                        onClick={rollForTurn}
                        disabled={!isMyTurn || gameState.diceValue !== null || Boolean(gameState.winnerId)}
                      >
                        {gameState.diceValue ?? <Dice5 size={30} />}
                      </button>

                      <span>
                        {gameState.diceValue !== null
                          ? legalMoves.length > 0
                            ? 'Choose a token'
                            : 'No legal moves'
                          : isMyTurn
                            ? 'Roll the dice'
                            : 'Waiting for your turn'}
                      </span>
                    </div>

                    <div className="game-player-strip">
                      {gameState.players.map(player => (
                        <div
                          className={`game-player-chip ${currentPlayer.id === player.id ? 'active' : ''}`}
                          key={player.id}
                        >
                          <span
                            className="player-dot"
                            style={{ background: player.color }}
                          />
                          <span>{player.name}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {spectating && (
                <p className="spectator-notice">
                  You are watching this game as a spectator.
                </p>
              )}

              {error && <p className="error-message">{error}</p>}
            </section>
          )}

          <button
            className="chat-float-button"
            onClick={() => chatOpen ? closeChat() : openChat()}
            aria-label="Open chat"
          >
            {chatOpen ? <X size={22} /> : <MessageCircle size={22} />}
            {!chatOpen && unreadCount > 0 && (
              <span className="unread-badge">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>

          {chatOpen && (
            <aside className="chat-panel">
              <div className="chat-header">
                <div>
                  <strong>Room chat</strong>
                  <span>{players.length} people</span>
                </div>
                <button onClick={closeChat} aria-label="Close chat">
                  <X size={19} />
                </button>
              </div>

              <div className="chat-messages">
                {chat.map(item => (
                  <div
                    className={`chat-message ${ownMessageIds.current.has(item.id) ? 'own-message' : ''}`}
                    key={item.id}
                  >
                    <strong>{item.display_name}</strong>
                    <p>{item.body}</p>
                  </div>
                ))}

                <div ref={chatEndRef} />

                {chat.length === 0 && (
                  <p className="empty-message">No messages yet. Say hello!</p>
                )}
              </div>

              <form
                className="chat-input-row"
                onSubmit={e => {
                  e.preventDefault()
                  sendMessage()
                }}
              >
                <input
                  value={message}
                  onChange={e => setMessage(e.target.value)}
                  placeholder="Write a message..."
                  maxLength={500}
                />
                <button
                  type="submit"
                  disabled={!message.trim()}
                  aria-label="Send message"
                >
                  <MessageCircle size={18} />
                </button>
              </form>
            </aside>
          )}
        </>
      )}
    </main>
  )
}
