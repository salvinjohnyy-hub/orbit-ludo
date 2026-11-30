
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
  Maximize,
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
  host_player_id?: string | null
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
          .select('id, code, status, game_state, host_player_id')
          .eq('id', id)
          .single()
      ])

    if (playerResult.error) throw playerResult.error
    if (messageResult.error) throw messageResult.error
    if (roomResult.error) throw roomResult.error

    const rows = (playerResult.data ?? []) as PlayerRow[]
    const firstActivePlayer = rows.find(player => !player.is_spectator)

    const storedHostId = (roomResult.data as RoomRow).host_player_id
    const validHostId = storedHostId && rows.some(player => player.id === storedHostId && !player.is_spectator)
      ? storedHostId
      : firstActivePlayer?.id ?? ''
    setHostPlayerId(validHostId)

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

  function playSound(frequency = 520, duration = 0.08) {
    if (!sound) return
    try {
      const AudioContextClass = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AudioContextClass) return
      const context = new AudioContextClass()
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      oscillator.type = 'sine'
      oscillator.frequency.value = frequency
      gain.gain.setValueAtTime(0.055, context.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + duration)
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

      const { error: hostError } = await supabase
        .from('rooms')
        .update({ host_player_id: newPlayer.id })
        .eq('id', created.id)
      if (hostError) throw hostError

      setRoom(created.code)
      setRoomCode(created.code)
      setRoomId(created.id)
      setPlayerId(newPlayer.id)
      setReconnectToken(token)
      reconnectTokenRef.current = token
      localStorage.setItem('orbit_ludo_session', JSON.stringify({ roomId: created.id, roomCode: created.code, playerId: newPlayer.id, token }))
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

      let savedSession: { roomId?: string; roomCode?: string; playerId?: string; token?: string } | null = null
      try {
        savedSession = JSON.parse(localStorage.getItem('orbit_ludo_session') || 'null')
      } catch {
        savedSession = null
      }

      let existing: { id: string; display_name: string; color: string; is_spectator: boolean; reconnect_token: string | null } | null = null
      if (savedSession && savedSession.roomId === found.id && savedSession.token && savedSession.playerId) {
        const { data: existingRow, error: existingError } = await supabase
          .from('room_players')
          .select('id, display_name, color, is_spectator, reconnect_token')
          .eq('room_id', found.id)
          .eq('id', savedSession.playerId)
          .eq('reconnect_token', savedSession.token)
          .maybeSingle()
        if (existingError) throw existingError
        existing = existingRow
      }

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
        const { data: existingPlayers, error: countError } = await supabase
          .from('room_players')
          .select('color')
          .eq('room_id', found.id)
          .eq('is_spectator', false)

        if (countError) throw countError
        const count = existingPlayers?.length ?? 0

        isSpectator = found.status !== 'waiting'

        if (!isSpectator && count >= 8) {
          throw new Error('This room already has 8 players.')
        }

        const usedColors = new Set((existingPlayers ?? []).map(row => row.color))
        const assignedColor = PLAYER_COLORS.find(color => !usedColors.has(color)) ?? PLAYER_COLORS[count % PLAYER_COLORS.length]
        token = makeReconnectToken()

        const { data: inserted, error: insertError } = await supabase
          .from('room_players')
          .insert({
            room_id: found.id,
            display_name: displayName,
            color: assignedColor,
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
      localStorage.setItem('orbit_ludo_session', JSON.stringify({ roomId: found.id, roomCode: found.code, playerId: joinedPlayerId, token }))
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
    playSound(330, 0.12)

    try {
      for (let i = 0; i < 10; i++) {
        setDisplayDie(rollDie())
        await new Promise(resolve => setTimeout(resolve, 65))
      }

      const value = rollDie()
      setDisplayDie(value)
      playSound(430 + value * 55, 0.16)

      const nextState = setDiceValue(gameState, value)
      await saveGameState(nextState)

      const possibleMoves = getLegalMoves(nextState, value)

      if (possibleMoves.length === 0) {
        window.setTimeout(async () => {
          try {
            const skipped = skipTurn(nextState)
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
      if (nextState.lastMove?.capturedTokens?.length) playSound(190, 0.24)
      if (nextState.winnerId) playSound(880, 0.5)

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

      if (isHost) {
        const nextHost = activePlayers.find(player => player.id !== playerId)
        await supabase.from('rooms')
          .update({ host_player_id: nextHost?.id ?? null })
          .eq('id', roomId)
      }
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
    localStorage.removeItem('orbit_ludo_session')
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
    if (!gameState || !currentPlayer || !roomId || !isHost) return
    if (gameState.winnerId || actionLockRef.current) return
    if (!gameState.botControlled.includes(currentPlayer.id)) return

    actionLockRef.current = true
    try {
      const botPlayerId = currentPlayer.id
      const value = gameState.diceValue ?? rollDie()
      let nextState = gameState.diceValue === null
        ? setDiceValue(gameState, value)
        : gameState
      const moves = getLegalMoves(nextState, value)

      if (moves.length > 0) {
        // Score legal moves: captures and finishing a pawn are preferred.
        const candidates = moves.map(index => {
          const candidateState = moveToken(nextState, index, value)
          const movedPawn = candidateState.tokens[botPlayerId]?.[index] ?? 0
          const captures = candidateState.lastMove?.capturedTokens?.length ?? 0
          const finishes = movedPawn === 57 ? 1 : 0
          return {
            state: candidateState,
            score: captures * 100 + finishes * 80 + movedPawn * 0.15 + Math.random() * 4
          }
        })
        candidates.sort((a, b) => b.score - a.score)
        nextState = candidates[0].state
      } else {
        nextState = skipTurn(nextState)
      }

      // Do not call reclaimPlayer here. Bot ownership persists until the player
      // explicitly reclaims their seat.
      if (!nextState.botControlled.includes(botPlayerId)) {
        nextState = {
          ...nextState,
          botControlled: [...nextState.botControlled, botPlayerId]
        }
      }

      await saveGameState(nextState)
    } catch (caught) {
      console.error('Bot turn failed:', caught)
      setError('The automatic player could not complete its turn.')
    } finally {
      actionLockRef.current = false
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
        const value = nextState.diceValue ?? rollDie()
        if (nextState.diceValue === null) {
          nextState = setDiceValue(nextState, value)
        }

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


  async function transferHost(nextHostId: string) {
    if (!roomId || !isHost || !nextHostId) return
    try {
      const { error: updateError } = await supabase
        .from('rooms')
        .update({ host_player_id: nextHostId })
        .eq('id', roomId)
      if (updateError) throw updateError
      setHostPlayerId(nextHostId)
    } catch (caught) {
      console.error(caught)
      setError('Could not transfer host ownership.')
    }
  }

  async function kickPlayer(targetId: string) {
    if (!roomId || !isHost || targetId === playerId || roomStatus !== 'waiting') return
    try {
      const { error: deleteError } = await supabase
        .from('room_players')
        .delete()
        .eq('id', targetId)
        .eq('room_id', roomId)
      if (deleteError) throw deleteError
      await loadRoomData(roomId)
    } catch (caught) {
      console.error(caught)
      setError('Could not remove that player.')
    }
  }

  useEffect(() => {
    chatOpenRef.current = chatOpen
  }, [chatOpen])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [chat])

  useEffect(() => {
    let cancelled = false
    const restoreSession = async () => {
      let saved: { roomId?: string; roomCode?: string; playerId?: string; token?: string } | null = null
      try {
        saved = JSON.parse(localStorage.getItem('orbit_ludo_session') || 'null')
      } catch {
        localStorage.removeItem('orbit_ludo_session')
      }
      if (!saved?.roomId || !saved.playerId || !saved.token) return
      try {
        const { data: row, error: playerError } = await supabase
          .from('room_players')
          .select('id, display_name, is_spectator')
          .eq('id', saved.playerId)
          .eq('room_id', saved.roomId)
          .eq('reconnect_token', saved.token)
          .maybeSingle()
        if (playerError) throw playerError
        if (!row || cancelled) return
        const { data: roomRow, error: roomError } = await supabase
          .from('rooms')
          .select('id, code, status')
          .eq('id', saved.roomId)
          .maybeSingle()
        if (roomError) throw roomError
        if (!roomRow || cancelled) return
        await supabase.from('room_players').update({
          is_connected: true,
          last_seen_at: new Date().toISOString()
        }).eq('id', row.id)
        if (cancelled) return
        setName(row.display_name)
        setRoom(roomRow.code)
        setRoomCode(roomRow.code)
        setRoomId(roomRow.id)
        setPlayerId(row.id)
        setReconnectToken(saved.token)
        reconnectTokenRef.current = saved.token
        setRoomStatus(roomRow.status)
        setSpectating(row.is_spectator)
        await loadRoomData(roomRow.id)
      } catch (caught) {
        console.error('Session restore failed:', caught)
      }
    }
    void restoreSession()
    return () => { cancelled = true }
  }, [])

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
    if (gameState?.lastRoll?.value) {
      setDisplayDie(gameState.lastRoll.value)
    }
  }, [gameState?.lastRoll?.timestamp])

  useEffect(() => {
    if (!isPlaying || !gameState || !currentPlayer) return

    const interval = window.setInterval(() => {
      const elapsed = Date.now() - (gameState.turnStartedAt || turnStartedAtRef.current)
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
                  {gameState?.winnerId && (
                    <section className="winner-panel" role="status" aria-live="polite">
                      <div className="winner-icon">🏆</div>
                      <h2 className="winner-title">
                        {gameState.players.find(player => player.id === gameState.winnerId)?.name ?? 'A player'} wins!
                      </h2>
                      <p className="panel-subtitle">All four pawns reached the finish.</p>
                    </section>
                  )}
                  {gameState && !gameState.winnerId && (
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
                                {gameState.botControlled.includes(player.id) ? ' · BOT ACTIVE' : missed > 0 ? ` · ${missed}/5 missed` : ''}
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