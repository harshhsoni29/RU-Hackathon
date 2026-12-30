# Deploy Full Houseflies

The game is static files plus two Node functions: party rooms and the always-on public table. The Python betting API can live in the same Vercel project only if you use [Vercel Services](https://vercel.com/docs/services). This repo's current `vercel.json` does not do that: it deploys the static game, the party function, and the table function.

## Why this shape

Checked 30 Dec 2026:

- [WebSockets on Vercel](https://vercel.com/docs/functions/websockets) (updated 16 Dec 2026): connections work on Fluid compute, stay on one instance, and close at max duration. Room state must live in an external store. Clients in one room can land on different instances.
- [Function duration](https://vercel.com/docs/functions/configuring-functions/duration) and [limits](https://vercel.com/docs/functions/limitations): Hobby is 300 s max. Pro is 800 s, with a 1,800 s beta. A traditional match lasts longer than a Hobby stream.
- [Streaming](https://vercel.com/docs/functions/streaming-functions): SSE works on the Node runtime. Streaming does not extend max duration.
- [Fluid compute](https://vercel.com/docs/fluid-compute): instances can share a process, but that is not a shared store across instances.
- Cron on Hobby runs once a day, so the room clock cannot depend on cron.
- [Python runtime](https://vercel.com/docs/functions/runtimes/python): when Vercel detects a Python framework preset, that application handles all requests and files in `api/` do not become separate functions. Combining Python with a frontend in one project is what [Services](https://vercel.com/docs/services) is for (Beta, all plans).

Party rooms therefore keep a snapshot in Redis. Each request restores `host.js`, ticks due timers, applies the intent, and writes the snapshot back. Clients use SSE, reconnect with a token when the stream hits max duration, and can poll `/party-api/state` if the stream is blocked. Hidden tabs drop the stream and sit back down when the tab is visible again.

Local `node server.mjs` uses the same server code with an in-memory store. No Redis is required on your machine.

## What you need to do

Do not skip the Redis step if you want online play on Vercel. Without it the function refuses `/party-api` and the lobby falls back to local play.

1. Create a Vercel project from this repo.
2. Set **Root Directory** to `fly-poker`. Framework preset: Other. The `fly-poker/vercel.json` file already sets the build.
3. Add an Upstash Redis database from the Vercel Marketplace (or create one at Upstash and paste the REST credentials).
4. Set these environment variables on the Vercel project:
   - `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`
   - or the Marketplace names `KV_REST_API_URL` and `KV_REST_API_TOKEN`
5. Set `TABLE_SECRET` to a long random string. The public table derives each hand from this secret and the wall clock. Without it the table function refuses `/table-api` on Vercel.
6. Deploy. Open the site, confirm the party lobby says **Play online from any device**, and join from two browsers. **Watch the table** on the title screen opens the shared public table.

If you import the repo root instead, the root `vercel.json` builds `fly-poker` and serves `fly-poker/dist`. Still set the Redis variables. Do not set the Framework Preset to Python: that would turn the whole deployment into the betting API and the game would not be served.

## Local

```bash
cd fly-poker
node server.mjs          # http://127.0.0.1:5173/  /party-api/ping  /table-api/now
```

`./start.sh` still starts the betting API on port 8000 and this server on 5173.

Two local processes can share rooms:

```bash
PARTY_STORE=file PARTY_STORE_DIR=/tmp/fly-party PORT=5180 node server.mjs
PARTY_STORE=file PARTY_STORE_DIR=/tmp/fly-party PORT=5181 node server.mjs
```

A local fake of the Upstash REST API lives at `scripts/fake-upstash.mjs`. Point `UPSTASH_REDIS_REST_URL` at it to exercise the production store path without creating a cloud database.

Production build, served locally:

```bash
cd fly-poker
npm run build
# dist/ is the static site. Keep using node server.mjs for /party-api.
```

## Betting API

The FastAPI app in `backend/` is unchanged. It still needs `SUPABASE_URL` and `SUPABASE_DB_URL`. Default solo play does not call it unless the page has `?api=<url>`.

Deploy it as its own Vercel project with Root Directory `backend`, or on any host that can run `uvicorn main:app`. Set `CORS_ORIGINS` to the game's Vercel URL. See [FastAPI on Vercel](https://vercel.com/docs/frameworks/backend/fastapi).

This repo currently ships two Vercel configs: one for the static game plus party function, and the Python app as a separate service. One Vercel project **can** host both if you adopt [Services](https://vercel.com/docs/services) and route `/api` (or the betting paths) to the Python service and everything else to the game. A Python framework preset on the whole project cannot: Vercel then gives every request to FastAPI, and `api/party.js` is not a separate function.

## Costs and limits

Checked 30 Dec 2026. Upstash Redis free tier is **500,000 commands per month**, 250 MB, 10 GB bandwidth, 10,000 commands/sec ([billing](https://upstash.com/docs/redis/overall/billing), [pricing](https://upstash.com/pricing/redis)). Each command inside a pipeline is billed on its own. Vercel Hobby includes **1,000,000 function invocations**, **4 CPU-hours**, **360 GB-hours** of provisioned memory, and 300 s max duration per month ([Hobby plan](https://vercel.com/docs/plans/hobby)).

Measured locally against the Upstash fake, after the polling cuts below, with two players in one hosted room and two function processes:

- Lobby / idle: **65 Redis commands per player-minute**
- During a hand: **125 Redis commands per player-minute**
- A mix of 25% lobby and 75% play: **about 110 commands per player-minute**

At 110 commands per player-minute, the free 500,000 commands cover about **76 player-hours per month**. A four-player public table uses the same room writes, so per-player cost falls as the room fills, but each extra stream still reads the version key.

Those cuts:

- Streams read a cheap version key and skip the room lock when nothing is due.
- A room is written only when the snapshot, seats, or event log changed.
- Poll wait is 400 ms while betting, about 550 ms while a hand plays, and about 900–1400 ms in lobby or after a match.
- The process-wide ticker is off on Vercel and on Redis; connected streams drive the clock.
- Hidden tabs close the event stream. The seat stays reserved for the reconnect grace period.
- `/party-api/state` fallback polls once a second.

Hobby function time is usually the tighter cap. Each connected player holds one streaming invocation. The function ends a stream at 240 s so the client can reconnect before the 300 s Hobby limit. At 2 GB, one player-hour of open streams is about 2 GB-hours, so 360 GB-hours is about **180 player-hours** if every stream stays open. Hidden-tab detach raises that. Invocations at one reconnect every 240 s are about 15 per player-hour, so 1,000,000 invocations is not the first limit.

Redis keys expire after four hours. This repo does not create the Vercel project, the Redis database, or any remote schema.

## Not covered by the deploy

Party chips stay in the match. They are not the betting-API bankroll. The Python API still trusts `X-User-Id` and should not be exposed as a public money service without more work.

## Public table

The public table is clock-driven. No process deals hands in the background. Any instance can answer `GET /table-api/now` from the wall clock and `TABLE_SECRET`. Redis stores only the current round's crowd counts, with a short TTL. A visit wallet lives in `sessionStorage`. When nobody is watching, the table costs nothing and still looks continuous to the next visitor.

The seed is withheld until betting locks, so a tab cannot compute the winner while bets are open. After lock the seed is public so every client can play the same hand. That is enough for a no-stakes, per-visit game.

Measured locally against the Upstash fake, with the production 2 s poll:

- Watching: **30 requests and 30 Redis commands per player-minute** (`HGETALL` of the current crowd)
- Watching and betting a split: **about 32 requests and 40 Redis commands per player-minute**
- A live browser tab made **27 `/table-api` requests per minute**
- Storage: one crowd hash and one seen-key per bettor, both with a 90 s TTL. A few hundred bytes while people are betting, then nothing
- Idle, nobody watching: **0**

At 40 commands per player-minute, the free 500,000 Redis commands cover about **208 player-hours per month**. Hobby's 1,000,000 invocations cover about **520 player-hours**. Function time is short POSTs and GETs, so streams are not held open. Party rooms measured about 110 Redis commands per player-minute; the public table stays well below that.

On Vercel the table needs Redis and `TABLE_SECRET`. Fast timers (`?table=fast`) are ignored there.
