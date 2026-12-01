# Orbit Ludo

Online Ludo for 2–8 players. React + TypeScript + Vite, Supabase (database, live updates and one Edge Function) and Vercel.

## How it works

- The browser can only **read** the database (rooms, players, chat) so it can show live updates.
- Every **change** (create/join a room, roll, move, timeouts, bots, kick, host transfer, chat) goes through one Supabase Edge Function called `ludo`. It checks the rules and who is allowed to act. Players cannot edit the game directly.
- Each seat has a secret token kept in a private table (`player_secrets`). It is only used by the Edge Function.
- Any connected browser asks the server to run a timeout or a bot move when one is due. The server only does it if it is really due, and two browsers asking at the same moment cannot cause it to happen twice.

## Setup (one time)

1. **Database:** Supabase → SQL Editor → paste `supabase/schema.sql` → Run. Safe to run again.
2. **Edge Function:** Supabase → Edge Functions → *Deploy a new function* → *Via Editor*.
   - Name: `ludo`
   - Paste the whole of `supabase/functions/ludo/index.ts`
   - Turn **Verify JWT** OFF for this function (the game uses its own seat tokens).
   - Deploy.
   - With the CLI instead: `supabase functions deploy ludo --no-verify-jwt`
3. **Vercel/local environment variables:**
   ```env
   VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
   ```
   Never put a `service_role` key in the frontend.
4. Push the code to GitHub; Vercel rebuilds.

## Development

```bash
npm install
npm run dev          # local game
npm run build        # production build (also type-checks)
node tests/server.test.mjs   # rules/security tests for the Edge Function logic
node tests/board.test.mjs    # board renders for 2-8 players and every viewer
node scripts/build-function.mjs   # regenerate supabase/functions/ludo/index.ts after editing src/game.ts or server.part.ts
```

`supabase/functions/ludo/index.ts` is generated from `src/game.ts` + `supabase/functions/ludo/server.part.ts`. If you change game rules, edit `src/game.ts`, run the build script, and redeploy the function.

## Known limits

- Timeouts and bots run when at least one player's browser is open. If everyone closes the game, it pauses until someone returns.
- Rooms and room codes can be listed by anyone who has the public key (needed for live updates). There is no rate limiting.
- Old rooms are not cleaned up automatically.
