import { supabase } from './supabase'
import type { GameState } from './game'

// Everything that changes the game goes through the "ludo" Edge Function.
// The browser can only READ the database directly.

export type Snapshot = {
  version: number
  status: string
  game_state: GameState | Record<string, never> | null
  host_player_id: string | null
  settings?: { turnSeconds?: number; teams?: boolean } | null
  scores?: Record<string, { name: string; wins: number }> | null
}

export type ApiResult = {
  ok: true
  serverTime: number
  snapshot?: Snapshot | null
  [key: string]: unknown
}

export class ApiError extends Error {
  code: string | null
  constructor(message: string, code: string | null = null) {
    super(message)
    this.code = code
  }
}

export async function callLudo(
  body: Record<string, unknown>
): Promise<ApiResult> {
  const { data, error } = await supabase.functions.invoke('Ludo', { body })

  if (error) {
    throw new ApiError(
      'Could not reach the game server. Check your internet connection and try again.'
    )
  }

  if (!data || typeof data !== 'object') {
    throw new ApiError('The game server sent an unexpected answer.')
  }

  if ((data as { ok?: boolean }).ok !== true) {
    const failure = data as { error?: string; code?: string | null }
    throw new ApiError(
      failure.error || 'Something went wrong.',
      failure.code ?? null
    )
  }

  return data as ApiResult
}
