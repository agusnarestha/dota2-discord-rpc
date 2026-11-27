# Dota 2 Discord Rich Presence — Design Document

Date: 2026-11-25
Status: awaiting approval

## 1. Intent & why

The user wants their Discord profile to show live Dota 2 match info while
they play: which hero, what level, Radiant/Dire team, K/D/A, and match
duration. Discord itself can only detect "Playing Dota 2" from the game
process; match details must be sent by a small program running on the same
PC as Discord.

Everything runs locally on the user's PC (Windows 11). No bot, server, or
hosting. This program is only for the user themselves.

## 2. Goals

- Rich Presence on the user's Discord profile, updated live from the
  running Dota 2 match.
- The card follows the approved "Option B":
  - line 1: `<Hero> - Level <n>`
  - line 2: `<Radiant|Dire> - <K> / <D> / <A>`
  - large image: hero portrait (square crop)
  - small badge: hero attribute icon (Str/Agi/Int/Universal); hover: team
  - timestamp: running match duration
  - large image hover: `<Mode> - Score <R> - <D>`
  - button: "View match on Dotabuff" (if matchid is available)
- Show "Main Menu" when Dota is open but not in a match.
- Activity is cleared when Dota closes (must not get stuck).
- Runs with `npm start` or by double-clicking `start.bat`; no admin needed
  at runtime.

## 3. Non-goals

- Discord bot / channel messages / any commands.
- Multi-user, web dashboard, hosting, history database.
- In-game overlay.
- Auto-start with Windows (can be added manually later via a Startup
  folder shortcut; not part of v1).
- Showing item build / skill build / respawn countdown (high update churn,
  not worth it).
- Discord web/mobile support (RPC requires the desktop app).

## 4. Anti-goals (fail even if it "runs")

- Showing an "in match" card after Dota has closed.
- Forcing the user to run the terminal as admin every time they play.
- Storing any token/secret in the repo.
- Depending on Steam profile scraping; the data source is Dota 2 GSI.

## 5. Constraints & verified facts

- Windows 11, Node.js v22.23.4 and npm 9.6.0 installed.
- Discord desktop installed at `%LOCALAPPDATA%\Discord\Discord.exe`.
- Dota 2 installed at
  `C:\Program Files (x86)\Steam\steamapps\common\dota 2 beta`.
- Discord Rich Presence card: title (application name) + 2 lines of text
  (~128 characters each) + large image + small image + timestamp + at most
  2 buttons. There is no third line.
- Presence updates are throttled by Discord (~5 updates / 20 seconds).
- GSI data only exists while Dota is running; hero/player/item only for the
  local player (enough for this need).
- External image URLs are supported by Discord RPC (used by PreMiD etc.).
- Steam CDNs that were checked (HTTP 200):
  - vertical hero portrait (hero grid style):
    `https://cdn.stratz.com/images/dota2/heroes/<slug>_vert.png`
  - attribute icons:
    `.../dota_react/icons/hero_strength.png`,
    `hero_agility.png`, `hero_intelligence.png`, `hero_universal.png`
  - square Dota 2 logo (165×165, PNG) for the "Main Menu", pick, and hero
    fallback cards:
    `https://static.wikia.nocookie.net/dota2_gamepedia/images/7/76/Dota_2_logo.png/revision/latest?format=original`
    (The Steam wordmark `steam/apps/570/logo.png` is 640×137, so Discord
    crops it square and only part of it is visible.)
- Official Radiant/Dire team icons were NOT found on the Steam CDN (all
  candidates 404). Therefore the small badge uses the hero attribute icon,
  and the team name still appears in the text line + badge hover.
- Hero dataset: `https://raw.githubusercontent.com/odota/dotaconstants/master/build/heroes.json`
  contains `name` (npc_dota_hero_*), `localized_name`, `img`, `primary_attr`,
  `aliases`. It is stored as a snapshot in the repo, not fetched at runtime.

## 6. Considered approaches

1. **Node.js + `@xhayper/discord-rpc` (chosen).**
   An RPC library that is still maintained (version 1.5.1), Node is already
   installed, the HTTP server can use the built-in `node:http` module
   without a framework.
   (+) the most mature RPC ecosystem, lightweight, easy to maintain.
   (−) runs via terminal/`.bat`.

2. **Python + `pypresence`.**
   Same concept. (+) concise code. (−) the RPC library is less active,
   packaging an exe is more of a hassle.

3. **Use an existing open-source project.**
   (+) fast if it fits. (−) many are broken due to Discord API changes, and
   the card shape cannot exactly match Option B.

Node.js was chosen because the card is custom and the program is small.

## 7. Design

### 7.1 Architecture

```
Dota 2 --(GSI HTTP POST, on every change + heartbeat)--> 127.0.0.1:37015
                                                              |
                                                    gsi-server (parse)
                                                              |
                                              presence.js (payload -> card)
                                                              |
                                          discord.js (throttle + IPC)
                                                              |
                                              Discord desktop -> profile

process-watch.js --(tasklist, every 15 s)--> "is dota2.exe running?"
        |
        +--> no GSI > 30 s & dota running  -> "Main Menu" card
        +--> dota not running             -> clear activity
```

Components:

- `src/index.js` — wires all components, lifecycle.
- `src/gsi-server.js` — HTTP server at `127.0.0.1:37015`, only accepts
  POST JSON (1 MB body limit), always replies 200 (Dota only cares about
  the status), validates that `map`/`player`/`hero` exist; sends the
  payload to the presence layer.
- `src/presence.js` — pure function `buildPresence(state)` that turns the
  GSI payload (+ time context) into a Discord activity object. All mapping
  and text formatting lives here; easy to unit-test.
- `src/discord.js` — `@xhayper/discord-rpc` wrapper: connect, retry every
  10 s if Discord is not running yet, update throttling (see 7.3), clear.
- `src/process-watch.js` — checks `dota2.exe` every 15 s via
  `tasklist /FI "IMAGENAME eq dota2.exe"`; exposes `isDotaRunning()`.
- `src/config.js` — reads `config.json` with defaults.
- `data/heroes.json` — snapshot from dotaconstants, only the fields used:
  `id`, `name`, `localized_name`, `img`, `primary_attr`.
  Used for: display name, image slug, attribute.
- `scripts/generate-heroes.js` — regenerates `data/heroes.json` (dev-time).
- `scripts/install-gsi.js` — finds the Dota folder (checks
  `libraryfolders.vdf` + common paths), copies
  `gsi/gamestate_integration_dota2rpc.cfg` to
  `<dota>/game/dota/cfg/gamestate_integration/`. If it hits EPERM (Program
  Files requires admin), shows clear manual copy instructions.
- `gsi/gamestate_integration_dota2rpc.cfg` — GSI config:
  `uri http://127.0.0.1:37015/`, `timeout 5.0`, `buffer 0.1`,
  `throttle 0.1`, `heartbeat 10.0`, data: `provider`, `map`, `player`,
  `hero`, `draft` (items/abilities are not needed).
- `start.bat` — `cd /d %~dp0 && node src\index.js`, window stays open
  so the logs are visible.
- `config.json` — `{ "discordClientId": "PASTE_HERE", "port": 37015,
  "menuPresence": true, "idleTimeoutSec": 30 }`.

### 7.2 Presence card (Option B) — field specification

While in a match (complete `map` + `hero` + `player` data):

| RPC Field       | Content | Example |
|-----------------|---------|---------|
| (title)         | Discord application name (created by the user in the Dev Portal); recommended "Dota 2" | Dota 2 |
| `details`       | `<localized_name> - Level <level>` | `Juggernaut - Level 12` |
| `state`         | `<Radiant/Dire> - <kills> / <deaths> / <assists>` | `Radiant - 5 / 2 / 7` |
| `largeImageKey` | `.../heroes/<slug>_vert.png` | Juggernaut portrait |
| `largeImageText`| `<Mode> - Score <radiant_score> - <dire_score>` | `Ranked - Score 23 - 19` |
| `smallImageKey` | attribute icon from `primary_attr` | `hero_agility.png` |
| `smallImageText`| team name | `Radiant` |
| `startTimestamp`| `Date.now() - max(clock_time,0) * 1000` | 34:12 elapsed |
| `buttons`       | `View match on Dotabuff` if matchid is numeric > 0; `Steam Profile` if `provider.steamid` is valid (max 2 buttons) | |
| `instance`      | `false` | |

Rule details:

- The hero slug is taken from `name` (drop `npc_dota_hero_`) and then
  matched against the dataset; the image slug is taken from the basename of
  `img` (without `.png`) and then used on the Stratz vertical portrait CDN,
  not a guessed string.
- `team_name` from `player.team_name` (`radiant`/`dire`), title-cased.
- Attribute mapping: `str`→`hero_strength`, `agi`→`hero_agility`,
  `int`→`hero_intelligence`, `all`→`hero_universal`.
- Mode mapping: `game_mode` suffix (`DOTA_GAMEMODE_*`) → label:
  `ALL_PICK`→All Pick, `ALL_PICK_RANKED`→Ranked, `CAPTAINS_MODE`→Captains
  Mode, `ALL_DRAFT`→All Draft, `SINGLE_DRAFT`→Single Draft,
  `RANDOM_DRAFT`→Random Draft, `ALL_RANDOM`→All Random, `TURBO`→Turbo,
  `1V1MID`/`MID_ONLY`→Mid Only, `ABILITY_DRAFT`→Ability Draft,
  `CAPTAINS_DRAFT`→Captains Draft, `REVERSE_CAPTAINS_MODE`→Reverse
  Captains Mode. Fallback: drop the prefix + title-case. If the field is
  missing, `largeImageText` contains only the score.
- Card language: English (Dota terms are English anyway).
- `Steam Profile` uses `provider.steamid` (SteamID64, 17 digits;
  fallback `player.steamid`) → `https://steamcommunity.com/profiles/<id>`.
  The URL is cached while the program runs so it can be used by the menu
  card, because GSI does not send data while in the menu.

"Main Menu" card (Dota running, no match data):

| Field | Content |
|-------|---------|
| `details` | `Main Menu` |
| `state` | `Waiting for a match` |
| `largeImageKey` | Dota 2 logo (Steam CDN) |
| `largeImageText` | `Dota 2` |
| `startTimestamp` | `dota2.exe` process start time (if readable); the timer switches to the match clock once in a match |
| `buttons` | `Steam Profile` if the SteamID is already known from a previous GSI payload |

Spectator card (`player.activity` = `spectating`, or no `hero` and
`team_name` while a match is running):

| Field | Content |
|-------|---------|
| `details` | `Spectating A Game` |
| `state` | `Radiant <R> - <D> Dire` (fallback `Watching match`) |
| `largeImageKey` | square Dota logo |
| `largeImageText` | `<Mode>` (fallback `Dota 2`) |
| `startTimestamp` | same as the match card |
| `buttons` | Dotabuff button if `matchid` is valid + `Steam Profile` if the SteamID is known |

While spectating, GSI does not send local player data (team, K/D/A, hero),
so the card must not show `Unknown - 0 / 0 / 0`. The unknown-hero fallback
on a normal match uses `details: "In match"` (not `"Dota 2"`) so it does not
double up with the application title.

Pick phase card (`game_state` = `DOTA_GAMERULES_STATE_HERO_SELECTION`):

| Field | Content |
|-------|---------|
| `details` | `Match Found` |
| `state` | `Hero selection` |
| `largeImageKey` | Dota 2 logo |
| `startTimestamp` | omitted |

Post-game card (`DOTA_GAMERULES_STATE_POST_GAME`): keep the last card,
change `state` to `Match ended`; clear after 60 seconds.

### 7.3 Lifecycle & timing

- Startup: load config → connect Discord (retry 10 s) → open the HTTP
  listener → start the process watcher.
- On every valid GSI POST: compute the card; send only if the card object
  changed AND at least 15 s have passed since the last send. Exception: if
  the `details` line changes (hero/level), send immediately (still
  respecting Discord's ~5/20 s limit with a minimum 5 s gap).
- The timestamp is recomputed at send time from `clock_time` (clamped ≥ 0).
- Stale: if no POST for > `idleTimeoutSec` (30 s):
  - `dota2.exe` running → "Main Menu" card (if `menuPresence` is true).
  - `dota2.exe` not running → clear activity.
- When the app is shut down (Ctrl+C/window closed): clear activity.
- If Discord is not running at start: presence is delayed, retry connect;
  log a clear warning.
- Never send an in-match card from data older than `idleTimeoutSec`.

### 7.4 User setup flow

1. `npm install`
2. Create a Discord Application at https://discord.com/developers/applications
   (application name = card title, recommended "Dota 2"). Copy the
   **Application ID** into `config.json` → `discordClientId`. Not a bot;
   no token/invite needed.
3. `npm run install-gsi` then **restart Dota 2**. If it fails due to
   permissions, follow the manual copy instructions shown (run the terminal
   as admin or copy the `gsi/*.cfg` file to the folder shown).
4. Make sure Discord desktop is running. Run `npm start` (or
   `start.bat`).
5. Enter a match → check the Discord profile.

Troubleshooting in the README: port used by another program, GSI not
showing up (the file name must be `gamestate_integration_*.cfg`, Dota must
be restarted), Discord not detected, application name rejected by Discord
(rename the app).

### 7.5 Error handling & logging

- Bad JSON / body is not an object → log + ignore, still reply 200.
- Port already in use → clear message + suggestion to change `port` (and
  update the cfg).
- RPC disconnect → reconnect loop 10 s, presence is re-sent after
  connecting.
- Every presence change is logged concisely (1 line), errors are logged
  with the `[ERROR]` prefix. Console only, no log file.
- Log messages in simple English.

### 7.6 Security

- The HTTP server binds only `127.0.0.1`, accepts only POST, body max 1 MB.
- No GSI auth token (localhost only); the data only affects the presence
  display.
- `discordClientId` is not secret, but `config.json` is still ignored by
  git if the repo is initialized later; provide `config.example.json`.

### 7.7 Testing

- Unit (`node:test`, no extra dependencies) for `presence.js` with JSON
  fixtures:
  - in-match Radiant, in-match Dire, dead player, Turbo, unknown mode,
    matchid `0`/empty string (button disappears), pick phase, post-game,
    negative `clock_time`, missing `team_name` field (fallback).
- Unit for throttle: card changes, minimum gap, `details` changes.
- One-off verification: a script checks 126 hero crop URLs on the Steam CDN
  are all HTTP 200 (including Universal heroes).
- Manual E2E: play one match (or a demo/lobby if GSI sends enough data) and
  check the display on the Discord profile.

### 7.8 File structure

```
discord-dotagameactivity/
  package.json
  config.json              (placeholder clientId)
  config.example.json
  start.bat
  README.md
  gsi/
    gamestate_integration_dota2rpc.cfg
  data/
    heroes.json
  scripts/
    generate-heroes.js
    install-gsi.js
  src/
    index.js
    gsi-server.js
    presence.js
    discord.js
    process-watch.js
    config.js
  test/
    presence.test.js
    throttle.test.js
    fixtures/*.json
  docs/superpowers/specs/2026-11-25-dota-discord-presence-design.md
```

### 7.9 Handed off to the builder

- Determine the complete contents of the mode mapping table; add labels
  when new `game_mode` values are found in real payloads.
- Capture real GSI payloads (a real match / lobby) to verify the field
  names (`player.team_name`, `map.game_mode`, `hero.level`, etc.) and
  adjust if they differ.
- Choose the exact throttle strategy within the established limits
  (minimum 15 s gap, `details` change exception).
- Details of `install-gsi.js` (Steam library detection, EPERM error
  message).
- Writing the README (English) and log messages.
- Verify crop URLs for every hero; fall back to the regular portrait if a
  slug has no crop.

### 7.10 Acceptance criteria

1. While in a match, the Discord profile shows the card per 7.2:
   hero + level, team + KDA, running duration, hero portrait, attribute
   badge, mode + score hover, Dotabuff button (if matchid exists).
2. The card updates ≤ 15 seconds after an important change (hero/level/
   major KDA) without hitting Discord's rate limit.
3. After Dota closes, the activity disappears within ≤ 30 seconds.
4. Dota open in the menu > 30 seconds → "Main Menu" card.
5. Discord closed then reopened → the program reconnects on its own.
6. Setup only needs: npm install, fill in clientId, install GSI, restart
   Dota, run the program.
