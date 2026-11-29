
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Copy,
  Dice1,
  Dice2,
  Dice3,
  Dice4,
  Dice5,
  Dice6,
  MessageCircle,
  Plus,
  Users,
  Volume2,
  VolumeX,
  X
} from 'lucide-react'

import {
  createRoomCode,
  createInitialGameState,
  getCurrentPlayer,
  getLegalMoves,
  moveToken,
  PLAYER_COLORS,
  rollDie,
  recordMissedTurn,
  resetMissedTurns,
  skipTurn,
  setDiceValue,
  reclaimPlayer,
  BOT_MISSED_TURN_LIMIT,
  TURN_DURATION_MS,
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
  is_connected?: boolean
  last_seen_at?: string
  reconnect_token?: string
}

type MessageRow = {
  id: string
  display_name: string
  body: string
  created_at?: string
}

type RoomRow = {
  id: string
  code: string
  status: string
  game_state: GameState | null
}

const DICE_ICONS = [
  Dice1,
  Dice2,
  Dice3,
  Dice4,
  Dice5,
  Dice6
]

function makeReconnectToken() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

export default function App() {
  const [name, setName] = useState('')
  const [roomCode, setRoomCode] = useState('')
  const [room, setRoom] = useState('')
  const [roomId, setRoomId] = useState('')
  const [playerId, setPlayerId] = useState('')
  const [reconnectToken, setReconnectToken] = useState('')
  const [hostPlayerId, setHostPlayerId] = useState('')
  const [players, setPlayers] = useState<Player[]>([])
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
  const [displayDie, setDisplayDie] = useState(1)
  const [secondsLeft, setSecondsLeft] = useState(15)

  const ownMessageIds = useRef<Set<string>>(new Set())
  const receivedMessageIds = useRef<Set<string>>(new Set())
  const chatEndRef = useRef<HTMLDivElement | null>(null)
  const chatOpenRef = useRef(false)
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null)
  const turnStartedAtRef = useRef<number>(Date.now())
  const actionLockRef = useRef(false)
  const reconnectTokenRef = useRef('')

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

  const legalMoves =
    gameState && gameState.diceValue !== null && isMyTurn
      ? getLegalMoves(gameState, gameState.diceValue)
      : []

  const DiceIcon = DICE_ICONS[displayDie - 1] ?? Dice1

  const receiveMessage = useCallback((incoming: MessageRow) => {
    if (!incoming?.id || receivedMessageIds.current.has(incoming.id)) {
      return
    }

    receivedMessageIds.current.add(incoming.id)
    setChat(items => [...items, incoming])

    if (!ownMessageIds.current.has(incoming.id) && !chatOpenRef.current) {
      setUnreadCount(count => count + 1)
    }
  }, [])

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
          .select('id, display_name, color, is_spectator, joined_at, is_connected, last_seen_at, reconnect_token')
          .eq('room_id', id)
          .order('joined_at', { ascending: true }),

        supabase
          .from('room_messages')
          .select('id, display_name, body, created_at')
          .eq('room_id', id)
          .order('created_at', { ascending: true }),

        supabase
          .from('rooms')
          .select('id, code, status, game_state')
          .eq('id', id)
          .single()
      ])

    if (playerResult.error) throw playerResult.error
    if (messageResult.error) throw messageResult.error
    if (roomResult.error) throw roomResult.error

    const rows = (playerResult.data ?? []) as PlayerRow[]
    const firstActivePlayer = rows.find(player => !player.is_spectator)

    setHostPlayerId(firstActivePlayer?.id ?? '')

    setPlayers(rows.map(player => ({
      id: player.id,
      name: player.display_name,
      color: player.color as PlayerColor,
      isSpectator: player.is_spectator
    })))

    const loadedMessages = (messageResult.data ?? []) as MessageRow[]
    loadedMessages.forEach(item => receivedMessageIds.current.add(item.id))
    setChat(loadedMessages)

    const loadedRoom = roomResult.data as RoomRow
    setRoomStatus(loadedRoom.status)

    if (
      loadedRoom.game_state &&
      Array.isArray(loadedRoom.game_state.players)
    ) {
      setGameState(loadedRoom.game_state)
    } else {
      setGameState(null)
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

    if (saveError) throw saveError

    setGameState(nextState)
    setRoomStatus(status)
  }

  async function createGame() {
    if (busy) return

    setBusy(true)
    setError('')

    try {
      const code = createRoomCode()
      const token = makeReconnectToken()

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
          is_connected: true,
          last_seen_at: new Date().toISOString(),
          reconnect_token: token
        })
        .select('id')
        .single()

      if (playerError) throw playerError

      setRoom(created.code)
      setRoomCode(created.code)
      setRoomId(created.id)
      setPlayerId(newPlayer.id)
      setReconnectToken(token)
      reconnectTokenRef.current = token
      setRoomStatus(created.status)
      setSpectating(false)

      await loadRoomData(created.id)
    } catch (caught) {
      console.error(caught)
      setError(
        caught instanceof Error
          ? caught.message
          : 'Could not create the room.'
      )
    } finally {
      setBusy(false)
    }
  }

  async function joinGame() {
    const code = roomCode.trim().toUpperCase()
    const displayName = name.trim() || 'Guest'

    if (!code) {
      setError('Enter a room code first.')
      return
    }

    if (busy) return

    setBusy(true)
    setError('')

    try {
      const { data: found, error: findError } = await supabase
        .from('rooms')
        .select('id, code, status')
        .eq('code', code)
        .maybeSingle()

      if (findError) throw findError
      if (!found) throw new Error('Room not found. Check the code.')

      const { data: existing, error: existingError } = await supabase
        .from('room_players')
        .select('id, display_name, color, is_spectator, reconnect_token')
        .eq('room_id', found.id)
        .eq('display_name', displayName)
        .maybeSingle()

      if (existingError) throw existingError

      let joinedPlayerId = ''
      let isSpectator = false
      let token = ''

      if (existing) {
        joinedPlayerId = existing.id
        isSpectator = existing.is_spectator
        token = existing.reconnect_token || makeReconnectToken()

        const { error: reconnectError } = await supabase
          .from('room_players')
          .update({
            is_connected: true,
            last_seen_at: new Date().toISOString(),
            reconnect_token: token
          })
          .eq('id', existing.id)

        if (reconnectError) throw reconnectError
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

        token = makeReconnectToken()

        const { data: inserted, error: insertError } = await supabase
          .from('room_players')
          .insert({
            room_id: found.id,
            display_name: displayName,
            color: PLAYER_COLORS[(count ?? 0) % PLAYER_COLORS.length],
            is_spectator: isSpectator,
            is_connected: true,
            last_seen_at: new Date().toISOString(),
            reconnect_token: token
          })
          .select('id')
          .single()

        if (insertError) throw insertError
        joinedPlayerId = inserted.id
      }

      setRoom(found.code)
      setRoomCode(found.code)
      setRoomId(found.id)
      setPlayerId(joinedPlayerId)
      setReconnectToken(token)
      reconnectTokenRef.current = token
      setRoomStatus(found.status)
      setSpectating(isSpectator)

      await loadRoomData(found.id)
    } catch (caught) {
      console.error(caught)
      setError(
        caught instanceof Error
          ? caught.message
          : 'Could not join the room.'
      )
    } finally {
      setBusy(false)
    }
  }

  async function startGame() {
    if (!roomId || !isHost || activePlayers.length < 2) return

    setBusy(true)
    setError('')

    try {
      const initialState = createInitialGameState(activePlayers)

      await saveGameState(initialState, 'playing')
      turnStartedAtRef.current = Date.now()
      setSecondsLeft(15)
    } catch (caught) {
      console.error(caught)
      setError(
        caught instanceof Error
          ? caught.message
          : 'Could not start the game.'
      )
    } finally {
      setBusy(false)
    }
  }

  async function rollDice() {
    if (
      !gameState ||
      !isMyTurn ||
      gameState.diceValue !== null ||
      rolling ||
      actionLockRef.current
    ) return

    actionLockRef.current = true
    setRolling(true)

    try {
      for (let i = 0; i < 10; i++) {
        setDisplayDie(rollDie())
        await new Promise(resolve => setTimeout(resolve, 65))
      }

      const value = rollDie()
      setDisplayDie(value)

      const nextState = setDiceValue(gameState, value)
      await saveGameState(nextState)

      const possibleMoves = getLegalMoves(nextState, value)

      if (possibleMoves.length === 0) {
        window.setTimeout(async () => {
          try {
            const skipped = recordMissedTurn(
              skipTurn(nextState),
              currentPlayer?.id ?? ''
            )
            await saveGameState(skipped)
            turnStartedAtRef.current = Date.now()
          } catch (caught) {
            console.error(caught)
            setError('Could not complete the turn.')
          } finally {
            actionLockRef.current = false
            setRolling(false)
          }
        }, 700)

        return
      }
    } catch (caught) {
      console.error(caught)
      setError(
        caught instanceof Error
          ? caught.message
          : 'Dice roll failed.'
      )
      actionLockRef.current = false
      setRolling(false)
    }

    setRolling(false)
    actionLockRef.current = false
  }

  async function handleTokenClick(tokenIndex: number) {
    if (
      !gameState ||
      !isMyTurn ||
      gameState.diceValue === null ||
      actionLockRef.current
    ) return

    if (!legalMoves.includes(tokenIndex)) return

    actionLockRef.current = true

    try {
      const nextState = moveToken(
        gameState,
        tokenIndex,
        gameState.diceValue
      )

      await saveGameState(nextState)

      turnStartedAtRef.current = Date.now()
      setSecondsLeft(15)
    } catch (caught) {
      console.error(caught)
      setError(
        caught instanceof Error
          ? caught.message
          : 'Could not move that pawn.'
      )
    } finally {
      actionLockRef.current = false
    }
  }

  async function sendMessage() {
    const body = message.trim()

    if (!body || !roomId || !playerId) return

    setMessage('')

    try {
      const { data, error: sendError } = await supabase
        .from('room_messages')
        .insert({
          room_id: roomId,
          player_id: playerId,
          display_name: name.trim() || 'Guest',
          body
        })
        .select('id, display_name, body, created_at')
        .single()

      if (sendError) throw sendError

      if (data) {
        ownMessageIds.current.add(data.id)
        receiveMessage(data as MessageRow)
      }
    } catch (caught) {
      console.error(caught)
      setError('Could not send your message.')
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
    if (!roomId || !playerId) return

    try {
      await supabase
        .from('room_players')
        .update({
          is_connected: false,
          last_seen_at: new Date().toISOString()
        })
        .eq('id', playerId)
    } catch (caught) {
      console.error(caught)
    }

    channelRef.current?.unsubscribe()
    channelRef.current = null

    setRoom('')
    setRoomCode('')
    setRoomId('')
    setPlayerId('')
    setReconnectToken('')
    reconnectTokenRef.current = ''
    setHostPlayerId('')
    setPlayers([])
    setChat([])
    setGameState(null)
    setRoomStatus('waiting')
    setSpectating(false)
    setChatOpen(false)
    setUnreadCount(0)
    setError('')
    ownMessageIds.current.clear()
    receivedMessageIds.current.clear()
  }

  async function refreshRoom() {
    if (!roomId) return

    try {
      await loadRoomData(roomId)
    } catch (caught) {
      console.error('Room refresh failed:', caught)
    }
  }

  async function handleBotTurn() {
    if (!gameState || !currentPlayer || !roomId) return
    if (gameState.winnerId) return

    const playerIdForBot = currentPlayer.id
    const missed = gameState.missedTurns[playerIdForBot] ?? 0

    if (missed < BOT_MISSED_TURN_LIMIT) return

    let nextState = reclaimPlayer(gameState, playerIdForBot)

    const value = rollDie()
    nextState = setDiceValue(nextState, value)

    const moves = getLegalMoves(nextState, value)

    if (moves.length > 0) {
      const chosenMove = moves[Math.floor(Math.random() * moves.length)]
      nextState = moveToken(nextState, chosenMove, value)
    } else {
      nextState = skipTurn(nextState)
    }

    try {
      await saveGameState(nextState)
      turnStartedAtRef.current = Date.now()
    } catch (caught) {
      console.error('Bot turn failed:', caught)
    }
  }

  async function handleTurnTimeout() {
    if (!gameState || !currentPlayer || actionLockRef.current) return

    actionLockRef.current = true

    try {
      const timedOutPlayerId = currentPlayer.id

      let nextState = recordMissedTurn(
        gameState,
        timedOutPlayerId
      )

      if (nextState.botControlled.includes(timedOutPlayerId)) {
        const value = rollDie()
        nextState = setDiceValue(nextState, value)

        const moves = getLegalMoves(nextState, value)

        if (moves.length > 0) {
          const chosenMove = moves[Math.floor(Math.random() * moves.length)]
          nextState = moveToken(nextState, chosenMove, value)
        } else {
          nextState = skipTurn(nextState)
        }
      } else {
        nextState = skipTurn(nextState)
      }

      await saveGameState(nextState)
      turnStartedAtRef.current = Date.now()
    } catch (caught) {
      console.error(caught)
      setError('Could not advance the turn.')
    } finally {
      actionLockRef.current = false
    }
  }

  async function handleReclaimSeat() {
    if (!gameState || !playerId) return

    try {
      const nextState = reclaimPlayer(gameState, playerId)
      await saveGameState(nextState)
    } catch (caught) {
      console.error(caught)
      setError('Could not reclaim your seat.')
    }
  }

  useEffect(() => {
    chatOpenRef.current = chatOpen
  }, [chatOpen])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [chat])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const invitedRoom = params.get('room')

    if (invitedRoom) {
      setRoomCode(invitedRoom.toUpperCase())
    }
  }, [])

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

          if (updated.status) setRoomStatus(updated.status)

          if (
            updated.game_state &&
            Array.isArray(updated.game_state.players)
          ) {
            setGameState(updated.game_state)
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
          void loadRoomData(roomId)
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

    channelRef.current = channel

    const poll = window.setInterval(() => {
      void refreshRoom()
    }, 1500)

    return () => {
      window.clearInterval(poll)
      channel.unsubscribe()
      channelRef.current = null
    }
  }, [roomId, receiveMessage])

  useEffect(() => {
    if (!roomId || !playerId) return

    const heartbeat = window.setInterval(async () => {
      await supabase
        .from('room_players')
        .update({
          is_connected: true,
          last_seen_at: new Date().toISOString()
        })
        .eq('id', playerId)
    }, 15000)

    return () => window.clearInterval(heartbeat)
  }, [roomId, playerId])

  useEffect(() => {
    if (!isPlaying || !gameState || !currentPlayer) return

    const interval = window.setInterval(() => {
      const elapsed = Date.now() - turnStartedAtRef.current
      const remaining = Math.max(
        0,
        Math.ceil((TURN_DURATION_MS - elapsed) / 1000)
      )

      setSecondsLeft(remaining)

      if (remaining <= 0) {
        window.clearInterval(interval)

        if (isHost) {
          void handleTurnTimeout()
        }
      }
    }, 250)

    return () => window.clearInterval(interval)
  }, [isPlaying, gameState, currentPlayer?.id, isHost])

  useEffect(() => {
    if (!gameState || !currentPlayer) return

    const missed = gameState.missedTurns[currentPlayer.id] ?? 0

    if (
      gameState.botControlled.includes(currentPlayer.id) &&
      isHost
    ) {
      void handleBotTurn()
    }

    if (missed >= BOT_MISSED_TURN_LIMIT) {
      console.log('Bot control is active for', currentPlayer.name)
    }
  }, [gameState, currentPlayer?.id, isHost])

  return (
    <div className="app-shell">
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
          <div className="home-layout">
            <section className="panel">
              <h2 className="panel-title">Play Ludo</h2>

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

            <section className="panel">
              <h2 className="panel-title">How to play</h2>
              <div className="player-list">
                <div className="player-row">
                  <div className="player-avatar" style={{ background: '#ed444b' }}>1</div>
                  <div className="player-info">
                    <div className="player-name">Create or join</div>
                    <div className="player-meta">Play with friends using a room code</div>
                  </div>
                </div>
                <div className="player-row">
                  <div className="player-avatar" style={{ background: '#3284e8' }}>2</div>
                  <div className="player-info">
                    <div className="player-name">Roll a six</div>
                    <div className="player-meta">Bring your pawns out of home</div>
                  </div>
                </div>
                <div className="player-row">
                  <div className="player-avatar" style={{ background: '#20a65a' }}>3</div>
                  <div className="player-info">
                    <div className="player-name">Race to the centre</div>
                    <div className="player-meta">Capture opponents and finish all four pawns</div>
                  </div>
                </div>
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
                          </div>
                        </div>
                        {player.id === hostPlayerId && (
                          <span className="status-pill">HOST</span>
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
                          </div>
                        ))}
                      </div>
                    </>
                  )}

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
                            item.display_name === (name.trim() || 'Guest')
                              ? 'chat-message-mine'
                              : ''
                          }`}
                          key={item.id}
                        >
                          <div className="chat-author">{item.display_name}</div>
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
              <div className="game-layout">
                <main className="game-main">
                  {gameState && (
                    <LudoBoard
                      gameState={gameState}
                      playerId={playerId}
                      legalMoves={legalMoves}
                      isMyTurn={isMyTurn}
                      onTokenClick={index => void handleTokenClick(index)}
                    />
                  )}

                  <div className="panel" style={{ marginTop: 16 }}>
                    <div className="game-topbar">
                      <div className="turn-indicator">
                        {isMyTurn
                          ? 'Your turn'
                          : currentPlayer
                            ? `${currentPlayer.name} is playing`
                            : 'Waiting'}
                      </div>
                      <strong>{secondsLeft}s</strong>
                    </div>
                    <div className="timer-track">
                      <div
                        className="timer-fill"
                        style={{
                          width: `${(secondsLeft / 15) * 100}%`
                        }}
                      />
                    </div>

                    <div className="dice-area" style={{ marginTop: 16 }}>
                      <div className={`dice-face ${rolling ? 'dice-rolling' : ''}`}>
                        <DiceIcon size={48} strokeWidth={2.2} />
                      </div>

                      <div className="panel-subtitle" style={{ margin: 0 }}>
                        {isMyTurn
                          ? gameState?.diceValue === null
                            ? 'Roll the dice'
                            : `You rolled ${gameState?.diceValue}. Select a glowing pawn.`
                          : 'Waiting for the current player'}
                      </div>

                      <button
                        type="button"
                        className="button button-primary"
                        disabled={
                          !isMyTurn ||
                          rolling ||
                          gameState?.diceValue !== null
                        }
                        onClick={() => void rollDice()}
                      >
                        {rolling ? 'Rolling...' : 'Roll Dice'}
                      </button>
                    </div>
                  </div>
                </main>

                <aside className="game-sidebar">
                  <section className="panel">
                    <h2 className="panel-title">Players</h2>
                    <div className="player-list">
                      {gameState?.players.map(player => {
                        const isCurrent = player.id === currentPlayer?.id
                        const progress = gameState.tokens[player.id] ?? []
                        const finished = progress.filter(value => value === 57).length
                        const missed = gameState.missedTurns[player.id] ?? 0

                        return (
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
                                {finished}/4 finished
                                {missed > 0 ? ` · ${missed}/5 missed` : ''}
                              </div>
                            </div>
                            {isCurrent && (
                              <span className="status-pill">TURN</span>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </section>

                  <section className="panel">
                    <h2 className="panel-title">Game chat</h2>
                    <button
                      type="button"
                      className="button button-secondary button-full"
                      onClick={openChat}
                    >
                      <MessageCircle size={17} />
                      Open chat
                    </button>
                  </section>

                  {gameState?.botControlled.includes(playerId) && (
                    <section className="panel">
                      <p className="panel-subtitle">
                        Bot control is active for your seat. You can reclaim it.
                      </p>
                      <button
                        type="button"
                        className="button button-primary button-full"
                        onClick={() => void handleReclaimSeat()}
                      >
                        Reclaim my seat
                      </button>
                    </section>
                  )}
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
                    <div className="chat-message" key={item.id}>
                      <div className="chat-author">{item.display_name}</div>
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

      {roomId && !chatOpen && (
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