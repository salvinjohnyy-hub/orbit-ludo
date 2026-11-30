# Orbit Ludo

Orbit Ludo is a React + TypeScript + Vite multiplayer Ludo application using Supabase.

## Local development

Requires Node.js 20+.

```bash
npm install
npm run dev
```

## Environment variables

Configure these in your local `.env` file and in Vercel Project Settings:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
```

Never put a Supabase `service_role` key in frontend code.

## Supabase database

Review and run `supabase/schema.sql` in the Supabase SQL Editor. It creates the starter tables and adds the columns used by the current application without dropping existing data:

- `rooms.game_state`
- `rooms.host_player_id`
- `room_players.is_connected`
- `room_players.last_seen_at`
- `room_players.reconnect_token`
- `room_messages.player_id`

The script also adds the room/player/message tables to `supabase_realtime` when that publication exists.

**Security note:** the app currently uses the Supabase publishable key directly from the browser. Preserve and review your existing Row Level Security (RLS) policies and grants. Do not solve access errors by blindly allowing unrestricted public writes. A production launch should use authenticated room membership and server-side validation/RPCs for authoritative game actions.

## Current implementation notes

- 2–8 active player seats use four shared traditional routes and home lanes.
- The board rotates locally so the current player sees their home quadrant at bottom-left.
- Traditional safe stars plus the second tile after each route's start are safe.
- Pawns animate through intermediate route squares; captured pawns animate back to base.
- The bot takes over after five timed-out turns and remains in control until the player reclaims the seat.
- A browser session token supports restoring the same seat after a page reload.

Before deploying, run:

```bash
npm run build
```

Then test room creation/joining, chat, spectators, host actions, reconnect, 2/4/8-player games and turn timeouts using multiple browser sessions.
