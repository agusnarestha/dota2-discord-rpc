# Dota 2 Discord Rich Presence

Show the Dota 2 match you are playing on your Discord profile: hero, level,
team (Radiant/Dire), K/D/A, match duration, score + mode (when Dota sends
it), and a button to the match on Dotabuff.

![Dota 2 Rich Presence shown on a Discord profile](public/images/example.png)

```
Dota 2
Juggernaut - Level 12
Radiant - 5 / 2 / 7        34:12 elapsed
[hero portrait] [Agility icon]   [View match on Dotabuff]
```

Everything runs locally on your PC. No bot, server, or hosting.

## How it works

```mermaid
flowchart LR
    CFG["gsi/gamestate_integration_dota2rpc.cfg<br/>(installed into the Dota 2 folder)"]
    Dota["Dota 2"]

    CFG -.->|"configures GSI"| Dota

    subgraph App["Local Node.js program"]
        Server["gsi-server.js<br/>HTTP server on 127.0.0.1:37015"]
        Presence["presence.js<br/>GSI payload → card"]
        Throttle["throttle.js<br/>rate limits updates"]
        Discord["discord.js<br/>Discord RPC over local IPC"]
        Watch["process-watch.js<br/>checks dota2.exe every 15 s"]
        Lifecycle["lifecycle.js<br/>decides none / menu / clear"]
    end

    Profile["Discord desktop<br/>→ your profile"]

    Dota -->|"JSON POST on every change<br/>+ heartbeat every 10 s"| Server
    Server --> Presence --> Throttle --> Discord --> Profile

    Watch --> Lifecycle
    Server -.->|"last GSI timestamp"| Lifecycle
    Lifecycle -->|"no GSI for 30 s and Dota open:<br/>show Main Menu card"| Presence
    Lifecycle -->|"Dota closed:<br/>clear activity"| Throttle
    Discord -.->|"Discord closed:<br/>retry every 10 s"| Discord
```

- `gsi/gamestate_integration_dota2rpc.cfg` makes Dota 2 send match data
  (JSON) to `http://127.0.0.1:37015/`.
- This program reads that data, builds the Rich Presence card, and sends
  it to Discord over local IPC.
- When not in a match: the "Main Menu" card. When Dota closes: the activity
  is removed within ≤ 30 seconds.
- When spectating, GSI does not send local player data, so the card shows
  "Spectating A Game" + the match score (not "Unknown - 0/0/0").
- In the menu, the timer is counted from when Dota 2 was first launched
  (from the `dota2.exe` process start time). Once you enter a match, the
  timer switches to the match time.
- The **Steam Profile** button is built from the SteamID sent by Dota
  (`provider.steamid`). In the menu, this button appears after the program
  has received GSI data at least once (the SteamID is cached while the
  program runs).

## Requirements

- Windows
- Node.js 22 or newer
- Discord desktop (the web version will not work)
- Dota 2 installed through Steam

## Setup

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Create a Discord Application**

   Open <https://discord.com/developers/applications> → **New Application**.
   Name it whatever you like (this name appears as the card title, e.g.
   "Dota 2"). Copy `config.example.json` to `config.json` (if it does not
   exist yet), then paste the **Application ID** into `config.json`:

   ```json
   {
     "discordClientId": "123456789012345678",
     "port": 37015,
     "menuPresence": true,
     "idleTimeoutSec": 30
   }
   ```

   This is **not a bot** — no token needed, no need to invite it to a server.

3. **Install the GSI config into the Dota 2 folder**

   ```bash
   npm run install-gsi
   ```

   Then **restart Dota 2**. If you get a permission error, run the terminal
   as Administrator or manually copy the
   `gsi/gamestate_integration_dota2rpc.cfg` file to the folder shown.

4. **Run Discord desktop**, then run this program:

   ```bash
   npm start
   ```

   or double-click `start.bat`.

5. **Play one match** and check your Discord profile.

Make sure in Discord: **Settings → Activity Privacy → "Display current
activity as a status message"** is enabled.

## Troubleshooting

- **"Port 37015 is in use by another program"** — close the program using
  that port, or change `"port"` in `config.json` **and** the `uri` in the
  GSI cfg file (both must match).
- **The card does not appear even though you have played** — make sure the
  cfg file is named `gamestate_integration_*.cfg`, lives in the
  `game/dota/cfg/gamestate_integration/` folder, and Dota was restarted
  after the config was installed.
- **Discord is not detected** — make sure the Discord desktop app is
  running; the program will retry connecting every 10 seconds.
- **"Failed to connect to Discord (...)"** — check the message in
  parentheses and make sure `discordClientId` in `config.json` is the
  correct **Application ID** from the Developer Portal (not the Client
  Secret, not a bot token).
- **Discord rejects the application name** — rename your Discord
  Application.
- **The card only appears during a match** — that is the intended
  behavior. In the menu it shows "Main Menu"; hero/level data only exists
  while a match is running.
- **You do not want to show your activity publicly** — adjust it in
  Discord's Activity Privacy settings.

## Development

```bash
npm test                 # unit tests (node:test)
npm run generate-heroes  # regenerate data/heroes.json from dotaconstants
```

Brief structure:

- `src/gsi-server.js` — local HTTP server that receives GSI data
- `src/presence.js` — GSI payload → Discord card
- `src/throttle.js` — update rate limiting
- `src/discord.js` — Discord RPC connection + retry
- `src/process-watch.js` — detects whether `dota2.exe` is running
- `src/lifecycle.js` — when to show "Main Menu" / clear
- `src/index.js` — wires everything together
- `scripts/install-gsi.js` — installs the config into the Dota 2 folder
