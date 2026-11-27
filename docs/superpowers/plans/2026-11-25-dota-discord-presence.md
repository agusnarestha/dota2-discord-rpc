# Dota 2 Discord Rich Presence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A local Node.js program that reads Dota 2 match data through Game State Integration and displays it as Rich Presence on the user's Discord profile (hero, level, team, K/D/A, duration, score, Dotabuff button).

**Architecture:** A single Node.js process: a small HTTP server at `127.0.0.1:37015` receives POST JSON from Dota 2, `presence.js` turns the payload into a Discord activity object, `throttle.js` decides when it may send, `discord.js` sends it over Discord IPC. `process-watch.js` + `lifecycle.js` manage the "In menu" card and clearing activity when Dota closes.

**Tech Stack:** Node.js v22 (CommonJS), `@xhayper/discord-rpc` ^1.5.1, built-in `node:http`/`node:test` modules, no framework and no other runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-11-25-dota-discord-presence-design.md`

## Global Constraints

- Node.js >= 22; the only runtime dependency: `@xhayper/discord-rpc` ^1.5.1.
- HTTP listener binds only `127.0.0.1`, default port `37015`, accepts only POST, body max 1 MB (1048576 bytes).
- All card text is in English with the exact strings below; terminal logs are in English.
- Card values (exact): `details = "<Hero> • Level <n>"`, `state = "<Radiant|Dire> • <K> / <D> / <A>"`, `largeImageText = "<Mode> • Score <R> - <D>"`, button `label: "View match on Dotabuff"`, `smallImageText = "<Radiant|Dire>"`.
- Image URLs: hero `https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/crops/<slug>.png`; attribute `https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/icons/hero_{strength|agility|intelligence|universal}.png`; logo `https://cdn.cloudflare.steamstatic.com/steam/apps/570/logo.png`; button `https://www.dotabuff.com/matches/<matchid>`.
- Timing: GSI `heartbeat 10.0`, `throttle 0.1`, `timeout 5.0`; stale/idle 30 seconds; post-game card held for 60 seconds; process check cache 15 seconds; Discord retry 10 seconds; send throttle minimum 15 seconds, `details` change exception minimum 5 seconds.
- The hero dataset is a snapshot committed at `data/heroes.json`; no network fetch at runtime.
- Do not commit `config.json` or `node_modules/`.
- Dota process detection uses `tasklist /FI "IMAGENAME eq dota2.exe" /NH` (Windows).

## Review Focus

1. **Incomplete/partial GSI payload** (no `hero`, no `player.team_name`, no `game_mode`, no `clock_time`) → the card still looks sensible and the program does not crash. Test: Task 3.
2. **Hero not in the dataset** (new hero/rename/wrong name) → card fallback without a hero image, no crash. Test: Task 3.
3. **Broken POST**: invalid JSON and body > 1 MB → server stays alive, replies 200/413, `onError` called, payload not forwarded. Test: Task 5.
4. **Port 37015 already in use** → startup fails with a clear message (not a hang or raw stack trace). Test: Task 5 (EADDRINUSE) + message handling in Task 7.
5. **Dota closed mid-match / Discord not running yet** → activity cleared quickly (≤ 30 seconds) and the program stays alive waiting for Discord. Test: Task 6 (lifecycle) + Task 7 (client retry).

---

### Task 1: Scaffold project + config loader

**Files:**
- Create: `package.json`, `.gitignore`, `config.example.json`, `src/config.js`
- Create (not committed): `config.json`
- Test: `test/config.test.js`

**Interfaces:**
- Consumes: -
- Produces: `loadConfig(filePath?) -> { discordClientId: string, port: number, menuPresence: boolean, idleTimeoutSec: number }` from `src/config.js`. Throws an `Error` with a message containing `discordClientId` if it is empty/`PASTE_HERE`.

- [ ] **Step 1: Initialize the repo and package.json**

Create `package.json`:

```json
{
  "name": "discord-dotagameactivity",
  "version": "1.0.0",
  "private": true,
  "main": "src/index.js",
  "scripts": {
    "start": "node src/index.js",
    "test": "node --test",
    "generate-heroes": "node scripts/generate-heroes.js",
    "install-gsi": "node scripts/install-gsi.js"
  },
  "engines": { "node": ">=22" },
  "dependencies": { "@xhayper/discord-rpc": "^1.5.1" }
}
```

Create `.gitignore` containing `node_modules/`, `config.json`, `*.log`. Then:

```bash
git init
npm install
```

Verify: `npm ls @xhayper/discord-rpc` shows version 1.5.x.

- [ ] **Step 2: Write a failing test for loadConfig**

`test/config.test.js`:

```js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadConfig } = require('../src/config');

function writeTemp(obj) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-'));
  const file = path.join(dir, 'config.json');
  fs.writeFileSync(file, JSON.stringify(obj));
  return file;
}

test('fills in default port, menuPresence, idleTimeoutSec', () => {
  const cfg = loadConfig(writeTemp({ discordClientId: '123456789' }));
  assert.equal(cfg.discordClientId, '123456789');
  assert.equal(cfg.port, 37015);
  assert.equal(cfg.menuPresence, true);
  assert.equal(cfg.idleTimeoutSec, 30);
});

test('overrides defaults with values from the file', () => {
  const cfg = loadConfig(writeTemp({
    discordClientId: '123', port: 40000, menuPresence: false, idleTimeoutSec: 45,
  }));
  assert.equal(cfg.port, 40000);
  assert.equal(cfg.menuPresence, false);
  assert.equal(cfg.idleTimeoutSec, 45);
});

test('rejects an empty or placeholder discordClientId', () => {
  assert.throws(() => loadConfig(writeTemp({ discordClientId: '' })), /discordClientId/);
  assert.throws(() => loadConfig(writeTemp({ discordClientId: 'PASTE_HERE' })), /discordClientId/);
});
```

- [ ] **Step 3: Run the test, make sure it fails**

Run: `node --test test/config.test.js`
Expected: FAIL because `Cannot find module '../src/config'`.

- [ ] **Step 4: Implement `loadConfig`**

In `src/config.js`, signature `loadConfig(filePath = path.join(__dirname, '..', 'config.json'))`. Read the JSON, merge with the defaults `{ port: 37015, menuPresence: true, idleTimeoutSec: 30 }`, trim `discordClientId`, throw `Error('discordClientId is not set...')` if it is empty or equal to `'PASTE_HERE'`.

- [ ] **Step 5: Run the test, make sure it passes**

Run: `node --test test/config.test.js`
Expected: 3 tests PASS.

- [ ] **Step 6: Create the sample config and the local config**

`config.example.json`:

```json
{
  "discordClientId": "PASTE_HERE",
  "port": 37015,
  "menuPresence": true,
  "idleTimeoutSec": 30
}
```

Copy it to `config.json` (not committed).

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json .gitignore config.example.json src/config.js test/config.test.js
git commit -m "feat: scaffold project and config loader" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

If the commit fails because the git identity is not set, set the repo-local identity and retry (`git config user.name "..."`, `git config user.email "..."`).

---

### Task 2: Hero dataset + lookup

**Files:**
- Create: `scripts/generate-heroes.js`, `src/heroes.js`, `data/heroes.json`
- Test: `test/generate-heroes.test.js`, `test/heroes.test.js`

**Interfaces:**
- Consumes: -
- Produces:
  - `transformHeroes(rawObject) -> Array<{ id, name, localized_name, img, primary_attr }>` (ascending order by `id`, `img` without `?`).
  - `buildHeroIndex(heroesArray) -> Map<string, Hero>` (key `name`).
  - `getHero(npcName) -> Hero | null` — uses `data/heroes.json`.
  - `heroImageUrl(hero) -> string`.
  - `attributeIconUrl(primaryAttr) -> string | null`.

- [ ] **Step 1: Write a failing transform test**

`test/generate-heroes.test.js`:

```js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { transformHeroes } = require('../scripts/generate-heroes');

test('transformHeroes only keeps the fields used and strips the query string', () => {
  const raw = {
    '2': { id: 2, name: 'npc_dota_hero_axe', localized_name: 'Axe',
           img: '/apps/dota2/images/dota_react/heroes/axe.png?', primary_attr: 'str' },
    '1': { id: 1, name: 'npc_dota_hero_antimage', localized_name: 'Anti-Mage',
           img: '/apps/dota2/images/dota_react/heroes/antimage.png?', primary_attr: 'agi' },
  };
  assert.deepEqual(transformHeroes(raw), [
    { id: 1, name: 'npc_dota_hero_antimage', localized_name: 'Anti-Mage',
      img: '/apps/dota2/images/dota_react/heroes/antimage.png', primary_attr: 'agi' },
    { id: 2, name: 'npc_dota_hero_axe', localized_name: 'Axe',
      img: '/apps/dota2/images/dota_react/heroes/axe.png', primary_attr: 'str' },
  ]);
});
```

- [ ] **Step 2: Run it, make sure it fails**

Run: `node --test test/generate-heroes.test.js`
Expected: FAIL `Cannot find module '../scripts/generate-heroes'`.

- [ ] **Step 3: Implement the generator**

`scripts/generate-heroes.js` exports `transformHeroes` and, when run directly (`require.main === module`), fetches `https://raw.githubusercontent.com/odota/dotaconstants/master/build/heroes.json` (Node 22 `fetch`), transforms, writes `data/heroes.json` (JSON indent 2), logs the hero count. Sort by `id`.

- [ ] **Step 4: Run the transform test, make sure it passes**

Run: `node --test test/generate-heroes.test.js`
Expected: PASS.

- [ ] **Step 5: Generate the hero dataset**

Run: `node scripts/generate-heroes.js`
Expected: `data/heroes.json` is created with > 100 entries (this file is committed).

- [ ] **Step 6: Write a failing lookup test**

`test/heroes.test.js`:

```js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getHero, heroImageUrl, attributeIconUrl } = require('../src/heroes');

test('heroImageUrl uses Steam CDN crop portraits', () => {
  assert.equal(
    heroImageUrl(getHero('npc_dota_hero_juggernaut')),
    'https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/crops/juggernaut.png'
  );
});

test('getHero returns null for an unknown hero', () => {
  assert.equal(getHero('npc_dota_hero_does_not_exist'), null);
  assert.equal(getHero(undefined), null);
});

test('attributeIconUrl maps all four attributes', () => {
  const base = 'https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/icons/';
  assert.equal(attributeIconUrl('str'), base + 'hero_strength.png');
  assert.equal(attributeIconUrl('agi'), base + 'hero_agility.png');
  assert.equal(attributeIconUrl('int'), base + 'hero_intelligence.png');
  assert.equal(attributeIconUrl('all'), base + 'hero_universal.png');
  assert.equal(attributeIconUrl('unknown'), null);
});

test('the dataset contains at least 100 heroes with complete fields', () => {
  const heroes = require('../data/heroes.json');
  assert.ok(heroes.length >= 100);
  for (const h of heroes) {
    assert.equal(typeof h.id, 'number');
    assert.match(h.name, /^npc_dota_hero_/);
    assert.ok(h.localized_name && h.img && h.primary_attr);
  }
});
```

- [ ] **Step 7: Implement `src/heroes.js`**

Load `data/heroes.json` once at module scope, build the index with `buildHeroIndex`. `heroImageUrl` = CDN base + the `img` with `/heroes/` replaced by `/heroes/crops/`. `attributeIconUrl` uses the table `{ str: 'hero_strength.png', agi: 'hero_agility.png', int: 'hero_intelligence.png', all: 'hero_universal.png' }`.

- [ ] **Step 8: Run the tests, make sure they pass**

Run: `node --test test/heroes.test.js test/generate-heroes.test.js`
Expected: all PASS.

- [ ] **Step 9: Commit**

```bash
git add scripts/generate-heroes.js src/heroes.js data/heroes.json test/generate-heroes.test.js test/heroes.test.js
git commit -m "feat: add hero dataset and lookup" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 3: Presence mapping (match card, pick, post-game, fallback)

**Files:**
- Create: `src/presence.js`
- Test: `test/presence.test.js`

**Interfaces:**
- Consumes: `getHero`, `heroImageUrl`, `attributeIconUrl` from Task 2.
- Produces:
  - `buildPresence(payload, nowMs = Date.now()) -> Activity | null`
  - `buildMenuPresence() -> Activity`
  - `formatGameMode(raw) -> string | null`
  - `Activity` type: `{ details, state, largeImageKey, largeImageText?, smallImageKey?, smallImageText?, startTimestamp?, buttons?, instance: false }`.

Rules: `DOTA_GAMERULES_STATE_GAME_IN_PROGRESS` → match card; `DOTA_GAMERULES_STATE_HERO_SELECTION` → pick card; `DOTA_GAMERULES_STATE_POST_GAME` → match card with `state: "Match ended"` without `startTimestamp` and without `buttons`; any other state/no `map` → `null`.

- [ ] **Step 1: Write the main match-card test (failing)**

`test/presence.test.js`:

```js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildPresence, buildMenuPresence, formatGameMode } = require('../src/presence');

const NOW = 1764000000000;
const LOGO = 'https://cdn.cloudflare.steamstatic.com/steam/apps/570/logo.png';
const CDN = 'https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react';

const base = () => ({
  map: {
    matchid: '1234567890',
    game_state: 'DOTA_GAMERULES_STATE_GAME_IN_PROGRESS',
    clock_time: 2052,
    radiant_score: 23,
    dire_score: 19,
    game_mode: 'DOTA_GAMEMODE_ALL_PICK_RANKED',
  },
  player: { team_name: 'radiant', kills: 5, deaths: 2, assists: 7 },
  hero: { name: 'npc_dota_hero_juggernaut', level: 12 },
});

test('in-match Radiant card matches the spec', () => {
  assert.deepEqual(buildPresence(base(), NOW), {
    details: 'Juggernaut • Level 12',
    state: 'Radiant • 5 / 2 / 7',
    largeImageKey: CDN + '/heroes/crops/juggernaut.png',
    largeImageText: 'Ranked • Score 23 - 19',
    smallImageKey: CDN + '/icons/hero_agility.png',
    smallImageText: 'Radiant',
    startTimestamp: NOW - 2052000,
    buttons: [{ label: 'View match on Dotabuff', url: 'https://www.dotabuff.com/matches/1234567890' }],
    instance: false,
  });
});
```

- [ ] **Step 2: Run it, make sure it fails**

Run: `node --test test/presence.test.js`
Expected: FAIL module not found.

- [ ] **Step 3: Implement the match card + helpers**

Implement `buildPresence`, `formatGameMode`, and `buildMenuPresence` in `src/presence.js` per the spec table §7.2 and the Global Constraints. Mode mapping: `ALL_PICK`→`All Pick`, `ALL_PICK_RANKED`→`Ranked`, `CAPTAINS_MODE`→`Captains Mode`, `ALL_DRAFT`→`All Draft`, `SINGLE_DRAFT`→`Single Draft`, `RANDOM_DRAFT`→`Random Draft`, `ALL_RANDOM`→`All Random`, `TURBO`→`Turbo`, `1V1MID`/`MID_ONLY`→`Mid Only`, `ABILITY_DRAFT`→`Ability Draft`, `CAPTAINS_DRAFT`→`Captains Draft`, `REVERSE_CAPTAINS_MODE`→`Reverse Captains Mode`; fallback drops the `DOTA_GAMEMODE_` prefix then title-cases each word (e.g. `SOMETHING_NEW` → `Something New`). Team is title-cased; fallback `Unknown`. Missing K/D/A → `0 / 0 / 0`. Missing level → `details = localized_name`. Missing/unknown hero → `details = 'Dota 2'`, `largeImageKey = logo`, without `smallImageKey`/`smallImageText`. `startTimestamp` only if `clock_time` is a number, clamped to ≥ 0. Buttons only if `matchid` matches `/^\d+$/` and > 0.

- [ ] **Step 4: Run the main test, make sure it passes**

Run: `node --test test/presence.test.js`
Expected: PASS.

- [ ] **Step 5: Add edge-case tests**

Add to `test/presence.test.js`:

```js
test('Dire + team from player.team_name', () => {
  const p = base();
  p.player.team_name = 'dire';
  p.hero.name = 'npc_dota_hero_axe';
  p.hero.level = 9;
  p.map.matchid = '42';
  const a = buildPresence(p, NOW);
  assert.equal(a.state, 'Dire • 5 / 2 / 7');
  assert.equal(a.smallImageText, 'Dire');
  assert.equal(a.smallImageKey, CDN + '/icons/hero_strength.png');
});

test('matchid 0 or empty -> no buttons', () => {
  for (const id of ['0', '', undefined, 'abc']) {
    const p = base();
    p.map.matchid = id;
    assert.equal(buildPresence(p, NOW).buttons, undefined);
  }
});

test('negative clock_time -> startTimestamp = now', () => {
  const p = base();
  p.map.clock_time = -90;
  assert.equal(buildPresence(p, NOW).startTimestamp, NOW);
});

test('missing clock_time -> no startTimestamp', () => {
  const p = base();
  delete p.map.clock_time;
  assert.equal(buildPresence(p, NOW).startTimestamp, undefined);
});

test('unknown mode -> title-case; missing mode -> score only', () => {
  assert.equal(formatGameMode('DOTA_GAMEMODE_SOMETHING_NEW'), 'Something New');
  assert.equal(formatGameMode(undefined), null);
  const p = base();
  delete p.map.game_mode;
  assert.equal(buildPresence(p, NOW).largeImageText, 'Score 23 - 19');
});

test('missing team_name -> Unknown', () => {
  const p = base();
  delete p.player.team_name;
  assert.equal(buildPresence(p, NOW).state, 'Unknown • 5 / 2 / 7');
});

test('missing player -> Unknown • 0 / 0 / 0', () => {
  const p = base();
  delete p.player;
  assert.equal(buildPresence(p, NOW).state, 'Unknown • 0 / 0 / 0');
});

test('unknown hero -> logo fallback without badge', () => {
  const p = base();
  p.hero.name = 'npc_dota_hero_brand_new';
  const a = buildPresence(p, NOW);
  assert.equal(a.details, 'Dota 2');
  assert.equal(a.largeImageKey, LOGO);
  assert.equal(a.smallImageKey, undefined);
  assert.equal(a.state, 'Radiant • 5 / 2 / 7');
});

test('missing level -> details without level', () => {
  const p = base();
  delete p.hero.level;
  assert.equal(buildPresence(p, NOW).details, 'Juggernaut');
});

test('hero selection phase', () => {
  assert.deepEqual(
    buildPresence({ map: { game_state: 'DOTA_GAMERULES_STATE_HERO_SELECTION' } }, NOW),
    {
      details: 'Picking hero',
      state: 'Hero selection',
      largeImageKey: LOGO,
      largeImageText: 'Dota 2',
      instance: false,
    }
  );
});

test('post-game keeps the hero but state becomes Match ended', () => {
  const p = base();
  p.map.game_state = 'DOTA_GAMERULES_STATE_POST_GAME';
  const a = buildPresence(p, NOW);
  assert.equal(a.details, 'Juggernaut • Level 12');
  assert.equal(a.state, 'Match ended');
  assert.equal(a.startTimestamp, undefined);
  assert.equal(a.buttons, undefined);
});

test('unknown state / no map -> null', () => {
  assert.equal(buildPresence({ map: { game_state: 'DOTA_GAMERULES_STATE_INIT' } }, NOW), null);
  assert.equal(buildPresence({}, NOW), null);
});

test('menu presence', () => {
  assert.deepEqual(buildMenuPresence(), {
    details: 'In menu',
    state: 'Waiting for a match',
    largeImageKey: LOGO,
    largeImageText: 'Dota 2',
    instance: false,
  });
});
```

- [ ] **Step 6: Run all presence tests**

Run: `node --test test/presence.test.js`
Expected: all PASS.

- [ ] **Step 7: Commit**

```bash
git add src/presence.js test/presence.test.js
git commit -m "feat: map GSI payload to Discord activity card" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 4: Throttled sender

**Files:**
- Create: `src/throttle.js`
- Test: `test/throttle.test.js`

**Interfaces:**
- Consumes: the `Activity` object from Task 3 (only reads `details` and compares objects).
- Produces:
  - `shouldSend({ lastActivity, nextActivity, lastSentAt, nowMs, minIntervalMs?, minDetailsIntervalMs? }) -> boolean`
  - `createSender({ sendActivity, now = Date.now }) -> { update(activity, { force = false }?), clear(), reset() }`

`shouldSend` rules: `lastSentAt` null → true; identical activity (deep equal) → false; difference ≥ 15000 ms → true; `details` changed and difference ≥ 5000 ms → true; otherwise false. `update` calls `sendActivity(activity)` only if `force` or `shouldSend`, then records the activity + time **only after `sendActivity` succeeds** (if it fails, the state does not change so the next attempt sends again). `clear` calls `sendActivity(null)` and resets. `reset` resets without sending (used after a Discord reconnect).

- [ ] **Step 1: Write the throttle test (failing)**

`test/throttle.test.js`:

```js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { shouldSend, createSender } = require('../src/throttle');

const A = { details: 'Juggernaut • Level 12', state: 'Radiant • 5 / 2 / 7' };
const B = { details: 'Juggernaut • Level 12', state: 'Radiant • 6 / 2 / 7' };
const C = { details: 'Juggernaut • Level 13', state: 'Radiant • 6 / 2 / 7' };

test('the first send is always allowed', () => {
  assert.equal(shouldSend({ lastActivity: null, nextActivity: A, lastSentAt: null, nowMs: 1000 }), true);
});

test('identical activity is not sent', () => {
  assert.equal(shouldSend({ lastActivity: A, nextActivity: { ...A }, lastSentAt: 0, nowMs: 60000 }), false);
});

test('regular changes wait 15 seconds', () => {
  assert.equal(shouldSend({ lastActivity: A, nextActivity: B, lastSentAt: 0, nowMs: 10000 }), false);
  assert.equal(shouldSend({ lastActivity: A, nextActivity: B, lastSentAt: 0, nowMs: 15000 }), true);
});

test('details changes are allowed after 5 seconds', () => {
  assert.equal(shouldSend({ lastActivity: B, nextActivity: C, lastSentAt: 0, nowMs: 4000 }), false);
  assert.equal(shouldSend({ lastActivity: B, nextActivity: C, lastSentAt: 0, nowMs: 5000 }), true);
});

test('createSender sends and respects the throttle', async () => {
  const sent = [];
  let clock = 0;
  const sender = createSender({ sendActivity: async (a) => sent.push(a), now: () => clock });
  await sender.update(A);
  clock = 1000;
  await sender.update(B);
  assert.deepEqual(sent, [A]);
  clock = 15000;
  await sender.update(B);
  assert.deepEqual(sent, [A, B]);
});

test('force sends even before 5 seconds', async () => {
  const sent = [];
  let clock = 0;
  const sender = createSender({ sendActivity: async (a) => sent.push(a), now: () => clock });
  await sender.update(A);
  clock = 1000;
  await sender.update(B, { force: true });
  assert.deepEqual(sent, [A, B]);
});

test('clear sends null and reset makes the next update send immediately', async () => {
  const sent = [];
  let clock = 0;
  const sender = createSender({ sendActivity: async (a) => sent.push(a), now: () => clock });
  await sender.update(A);
  clock = 1000;
  await sender.clear();
  assert.deepEqual(sent, [A, null]);
  clock = 2000;
  await sender.update(A);
  assert.deepEqual(sent, [A, null, A]);
});

test('reset without sending makes the next update send immediately', async () => {
  const sent = [];
  let clock = 0;
  const sender = createSender({ sendActivity: async (a) => sent.push(a), now: () => clock });
  await sender.update(A);
  sender.reset();
  clock = 1000;
  await sender.update(A);
  assert.deepEqual(sent, [A, A]);
});
```

- [ ] **Step 2: Run it, make sure it fails**

Run: `node --test test/throttle.test.js`
Expected: FAIL module not found.

- [ ] **Step 3: Implement `src/throttle.js`**

`shouldSend` with the rules above (deep equal via `JSON.stringify` is enough because the activity object is flat). `createSender` stores `lastActivity`, `lastSentAt`. `reset()` clears both. `clear()` calls `sendActivity(null)` then resets.

- [ ] **Step 4: Run the test, make sure it passes**

Run: `node --test test/throttle.test.js`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add src/throttle.js test/throttle.test.js
git commit -m "feat: add throttled activity sender" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 5: GSI HTTP server

**Files:**
- Create: `src/gsi-server.js`
- Test: `test/gsi-server.test.js`

**Interfaces:**
- Consumes: -
- Produces: `startGsiServer({ port = 37015, host = '127.0.0.1', onPayload, onError = () => {}, maxBodyBytes = 1048576 }) -> Promise<{ server, close: () => Promise<void> }>`.
  - `onPayload(parsedJsonObject)` is called for a valid JSON POST.
  - `onError(Error)` is called for invalid JSON, oversized body, and unexpected errors.
  - Response: 200 for both valid POSTs and invalid JSON; 405 for non-POST; 413 for an oversized body.
  - The server binds to `host` (default `127.0.0.1`).

- [ ] **Step 1: Write the server test (failing)**

`test/gsi-server.test.js`:

```js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startGsiServer } = require('../src/gsi-server');

async function start(overrides = {}) {
  const payloads = [];
  const errors = [];
  const srv = await startGsiServer({
    port: 0,
    onPayload: (p) => payloads.push(p),
    onError: (e) => errors.push(e),
    ...overrides,
  });
  const url = `http://127.0.0.1:${srv.server.address().port}/`;
  return { srv, url, payloads, errors };
}

test('valid JSON POST is forwarded and answered with 200', async () => {
  const { srv, url, payloads } = await start();
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ map: { game_state: 'DOTA_GAMERULES_STATE_GAME_IN_PROGRESS' } }),
    });
    assert.equal(res.status, 200);
    assert.equal(payloads.length, 1);
    assert.equal(payloads[0].map.game_state, 'DOTA_GAMERULES_STATE_GAME_IN_PROGRESS');
  } finally {
    await srv.close();
  }
});

test('invalid JSON -> 200, onError called, onPayload not', async () => {
  const { srv, url, payloads, errors } = await start();
  try {
    const res = await fetch(url, { method: 'POST', body: '{not json' });
    assert.equal(res.status, 200);
    assert.equal(payloads.length, 0);
    assert.equal(errors.length, 1);
  } finally {
    await srv.close();
  }
});

test('GET is rejected with 405', async () => {
  const { srv, url } = await start();
  try {
    const res = await fetch(url);
    assert.equal(res.status, 405);
  } finally {
    await srv.close();
  }
});

test('body exceeds the limit -> 413, server stays alive', async () => {
  const { srv, url, errors } = await start({ maxBodyBytes: 10 });
  try {
    const res = await fetch(url, { method: 'POST', body: 'x'.repeat(50) });
    assert.equal(res.status, 413);
    assert.equal(errors.length, 1);
    const ok = await fetch(url, { method: 'POST', body: '{"a":1}' });
    assert.equal(ok.status, 200);
  } finally {
    await srv.close();
  }
});

test('binds only to 127.0.0.1', async () => {
  const { srv } = await start();
  try {
    assert.equal(srv.server.address().address, '127.0.0.1');
  } finally {
    await srv.close();
  }
});

test('port already in use -> rejects with EADDRINUSE', async () => {
  const first = await start();
  try {
    await assert.rejects(
      () => startGsiServer({ port: first.srv.server.address().port, onPayload: () => {} }),
      (err) => err.code === 'EADDRINUSE'
    );
  } finally {
    await first.srv.close();
  }
});
```

- [ ] **Step 2: Run it, make sure it fails**

Run: `node --test test/gsi-server.test.js`
Expected: FAIL module not found.

- [ ] **Step 3: Implement `src/gsi-server.js`**

Use `node:http`. `startGsiServer` returns a Promise that resolves after `listen` succeeds, and rejects on error (EADDRINUSE). Collect the body per chunk by summing sizes; if > `maxBodyBytes`: reply 413, call `onError(new Error('body too large'))`, and ignore subsequent chunks (do not `req.destroy()` before the response is sent, so the client receives the 413 cleanly). `JSON.parse` in try/catch; on failure reply 200 + `onError`. Methods other than POST → 405. `close()` = `new Promise(resolve => server.close(resolve))`.

- [ ] **Step 4: Run the test, make sure it passes**

Run: `node --test test/gsi-server.test.js`
Expected: all PASS (including 413 and EADDRINUSE).

- [ ] **Step 5: Commit**

```bash
git add src/gsi-server.js test/gsi-server.test.js
git commit -m "feat: add local GSI HTTP server" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 6: Process watcher + lifecycle decision

**Files:**
- Create: `src/process-watch.js`, `src/lifecycle.js`
- Test: `test/process-watch.test.js`, `test/lifecycle.test.js`

**Interfaces:**
- Consumes: -
- Produces:
  - `parseTasklist(stdout) -> boolean` — true if any line contains `dota2.exe`.
  - `isDotaRunning({ exec = defaultExec } = {}) -> Promise<boolean>`; `defaultExec` runs `tasklist` with the args `['/FI', 'IMAGENAME eq dota2.exe', '/NH']`.
  - `decideStaleAction({ nowMs, lastGsiAt, postGameUntil, dotaRunning, menuPresence, idleTimeoutSec = 30 }) -> 'none' | 'menu' | 'clear'`.

`decideStaleAction` rules (order matters):
1. `!dotaRunning && (lastGsiAt === null || nowMs - lastGsiAt > 5000)` → `'clear'`.
2. `lastGsiAt !== null && nowMs - lastGsiAt <= idleTimeoutSec * 1000` → `'none'`.
3. `postGameUntil !== null && nowMs < postGameUntil` → `'none'`.
4. `dotaRunning && menuPresence` → `'menu'`.
5. otherwise → `'clear'`.

- [ ] **Step 1: Write the process watcher test (failing)**

`test/process-watch.test.js`:

```js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseTasklist, isDotaRunning } = require('../src/process-watch');

test('parseTasklist detects dota2.exe', () => {
  assert.equal(parseTasklist('dota2.exe                    12345 Console        1     1.234 K\r\n'), true);
});

test('parseTasklist returns false when there is no task', () => {
  assert.equal(parseTasklist('INFO: No tasks are running which match the specified criteria.\r\n'), false);
  assert.equal(parseTasklist(''), false);
});

test('isDotaRunning uses the injected exec', async () => {
  const fake = (file, args, cb) => cb(null, 'dota2.exe  1  Console  1  100 K\r\n', '');
  assert.equal(await isDotaRunning({ exec: fake }), true);
});

test('isDotaRunning throws when exec errors', async () => {
  const fake = (file, args, cb) => cb(new Error('boom'), '', '');
  await assert.rejects(() => isDotaRunning({ exec: fake }), /boom/);
});
```

- [ ] **Step 2: Run it, make sure it fails**

Run: `node --test test/process-watch.test.js`
Expected: FAIL module not found.

- [ ] **Step 3: Implement `src/process-watch.js`**

Use `node:child_process.execFile`. `parseTasklist` = the regex `/^\s*dota2\.exe\s/im` on stdout. `defaultExec` signature `(file, args, cb)` so it is injectable.

- [ ] **Step 4: Write the lifecycle test (failing)**

`test/lifecycle.test.js`:

```js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { decideStaleAction } = require('../src/lifecycle');

const NOW = 1000000;
const base = {
  nowMs: NOW,
  lastGsiAt: NOW - 5000,
  postGameUntil: null,
  dotaRunning: true,
  menuPresence: true,
  idleTimeoutSec: 30,
};

test('GSI data is still fresh -> none', () => {
  assert.equal(decideStaleAction(base), 'none');
});

test('stale + dota running + menuPresence -> menu', () => {
  assert.equal(decideStaleAction({ ...base, lastGsiAt: NOW - 31000 }), 'menu');
});

test('stale + dota running + menuPresence false -> clear', () => {
  assert.equal(decideStaleAction({ ...base, lastGsiAt: NOW - 31000, menuPresence: false }), 'clear');
});

test('dota not running 6 seconds after the last POST -> clear', () => {
  assert.equal(decideStaleAction({ ...base, dotaRunning: false, lastGsiAt: NOW - 6000 }), 'clear');
});

test('dota not running but a POST just happened (<5 seconds) -> none', () => {
  assert.equal(decideStaleAction({ ...base, dotaRunning: false, lastGsiAt: NOW - 3000 }), 'none');
});

test('no GSI ever received + dota not running -> clear', () => {
  assert.equal(decideStaleAction({ ...base, lastGsiAt: null, dotaRunning: false }), 'clear');
});

test('no GSI ever received + dota running -> menu', () => {
  assert.equal(decideStaleAction({ ...base, lastGsiAt: null, dotaRunning: true }), 'menu');
});

test('the post-game window holds off clear even when stale', () => {
  assert.equal(
    decideStaleAction({ ...base, lastGsiAt: NOW - 40000, postGameUntil: NOW + 10000 }),
    'none'
  );
});

test('post-game already over -> normal menu/clear', () => {
  assert.equal(
    decideStaleAction({ ...base, lastGsiAt: NOW - 40000, postGameUntil: NOW - 1000 }),
    'menu'
  );
});
```

- [ ] **Step 5: Run the lifecycle test, make sure it fails**

Run: `node --test test/lifecycle.test.js`
Expected: FAIL module not found.

- [ ] **Step 6: Implement `src/lifecycle.js`**

The pure function follows the rule order above exactly.

- [ ] **Step 7: Run both tests**

Run: `node --test test/process-watch.test.js test/lifecycle.test.js`
Expected: all PASS.

- [ ] **Step 8: Commit**

```bash
git add src/process-watch.js src/lifecycle.js test/process-watch.test.js test/lifecycle.test.js
git commit -m "feat: add process watcher and stale-presence decisions" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 7: Discord RPC client + app wiring

**Files:**
- Create: `src/discord.js`, `src/index.js`
- Test: `test/discord.test.js`

**Interfaces:**
- Consumes: `loadConfig` (Task 1), `buildPresence`/`buildMenuPresence` (Task 3), `createSender` (Task 4), `startGsiServer` (Task 5), `isDotaRunning`/`decideStaleAction` (Task 6).
- Produces:
  - `createPresenceClient({ clientId, logger = console, retryMs = 10000, rpcFactory = defaultFactory }) -> { start(), isReady(), send(activity), onReady(cb), stop() }`.
  - `defaultFactory()` creates `new Client({ transport: 'ipc' })` from `@xhayper/discord-rpc`.
  - `start()` is non-blocking; if `login()` fails, log and retry after `retryMs`.
  - `send(activity)` rejects with an Error containing `not connected` if it is not ready yet.
  - `onReady(cb)` calls all callbacks each time the connection is ready.
  - `src/index.js` is wiring only (no unit tests).

- [ ] **Step 1: Write the client retry test (failing)**

`test/discord.test.js`:

```js
const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const { createPresenceClient } = require('../src/discord');

function fakeRpc(failFirst) {
  let attempts = 0;
  const client = {
    login: async () => {
      attempts += 1;
      if (failFirst && attempts === 1) throw new Error('discord closed');
      return undefined;
    },
    user: { id: '1' },
    clearActivity: async () => {},
    setActivity: async () => {},
  };
  return { factory: () => client, attempts: () => attempts };
}

test('retries login after 10 seconds and then calls onReady', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { factory, attempts } = fakeRpc(true);
    let ready = 0;
    const c = createPresenceClient({ clientId: '123', rpcFactory: factory, logger: { log() {}, warn() {}, error() {} } });
    c.onReady(() => { ready += 1; });
    c.start();
    await new Promise((r) => setImmediate(r));
    assert.equal(ready, 0);
    mock.timers.tick(10000);
    await new Promise((r) => setImmediate(r));
    assert.equal(attempts(), 2);
    assert.equal(ready, 1);
    c.stop();
  } finally {
    mock.timers.reset();
  }
});

test('send rejects when not yet connected', async () => {
  const { factory } = fakeRpc(true);
  const c = createPresenceClient({ clientId: '123', rpcFactory: factory, logger: { log() {}, warn() {}, error() {} } });
  await assert.rejects(() => c.send({}), /not connected/);
  c.stop();
});
```

- [ ] **Step 2: Run it, make sure it fails**

Run: `node --test test/discord.test.js`
Expected: FAIL module not found.

- [ ] **Step 3: Implement `src/discord.js`**

Wrap the library: `login({ clientId })`; after it resolves, set ready and call the `onReady` callbacks. `send(activity)` → `client.setActivity(activity)`; `send(null)` → `client.clearActivity()`. Handle the library's `disconnected`/`ready` events if available (adjust to the installed `@xhayper/discord-rpc` API). `stop()` clears timers and calls `client.destroy()` if present.

- [ ] **Step 4: Run the client test**

Run: `node --test test/discord.test.js`
Expected: PASS.

- [ ] **Step 5: Implement `src/index.js` (wiring)**

Flow:
1. `loadConfig()`; if it throws → log the error message in English + `process.exit(1)`.
2. `const client = createPresenceClient({ clientId })`; `const sender = createSender({ sendActivity: (a) => client.send(a) })`.
3. `client.onReady(() => { sender.reset(); if (currentActivity) sender.update(currentActivity).catch(logErr); })`.
4. `await startGsiServer({ port, onPayload, onError })`; on an EADDRINUSE error log `[ERROR] Port ${port} is in use by another program...` then exit 1.
5. `onPayload(payload)`: `const activity = buildPresence(payload)`; if null return; `currentActivity = activity`; `lastGsiAt = Date.now()`; `postGameUntil = payload.map.game_state === 'DOTA_GAMERULES_STATE_POST_GAME' ? Date.now() + 60000 : null`; `sender.update(activity).catch(logErr)`; log `[INFO] Presence updated: <details>`.
6. Tick `setInterval(..., 1000)`: refresh `dotaRunning` via `isDotaRunning()` at most every 15 seconds (cache); `decideStaleAction(...)`; `'menu'` → `sender.update(buildMenuPresence())` (log once on transition), `'clear'` → `sender.clear()` + `currentActivity = null`.
7. `SIGINT`/`SIGTERM`: `clearInterval`, `await sender.clear()` (try/catch), close the server, `client.stop()`, exit 0.
8. Startup log: `[INFO] Waiting for data from Dota 2 at http://127.0.0.1:${port} ...`

- [ ] **Step 6: Test the wiring manually without Dota (Discord must be open & `config.json` filled with the Application ID)**

Create `test/fixtures/in-match.json` containing the `base()` payload from Task 3 (matchid `1234567890`). Run:

```bash
npm start
# another terminal:
curl -s -X POST http://127.0.0.1:37015/ -H "Content-Type: application/json" --data @test/fixtures/in-match.json
```

Expected: log `[INFO] Presence updated: Juggernaut • Level 12`, and the Discord profile shows the Juggernaut card. Ctrl+C → activity disappears, the process stops.

- [ ] **Step 7: Test the port conflict**

Run `npm start` twice. Expected: the second instance logs `[ERROR] Port 37015 is in use by another program...` and exits with code 1.

- [ ] **Step 8: Commit**

```bash
git add src/discord.js src/index.js test/discord.test.js test/fixtures/in-match.json
git commit -m "feat: add Discord RPC client and app wiring" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Task 8: GSI config, installer, README, launcher

**Files:**
- Create: `gsi/gamestate_integration_dota2rpc.cfg`, `scripts/install-gsi.js`, `test/install-gsi.test.js`, `README.md`, `start.bat`

**Interfaces:**
- Consumes: -
- Produces:
  - `parseLibraryFolders(vdfText) -> string[]` — all `"path"` values with `\\` unescaped.
  - `findDotaCfgDir(libraryPaths, { exists = fs.existsSync } = {}) -> string | null` — checks `<lib>/steamapps/common/dota 2 beta/game/dota/cfg/gamestate_integration`.

- [ ] **Step 1: Write the GSI config file**

`gsi/gamestate_integration_dota2rpc.cfg`:

```
"Dota 2 Integration Configuration"
{
    "uri"           "http://127.0.0.1:37015/"
    "timeout"       "5.0"
    "buffer"        "0.1"
    "throttle"      "0.1"
    "heartbeat"     "10.0"
    "data"
    {
        "provider"      "1"
        "map"           "1"
        "player"        "1"
        "hero"          "1"
        "draft"         "1"
    }
}
```

- [ ] **Step 2: Write the installer test (failing)**

`test/install-gsi.test.js`:

```js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseLibraryFolders, findDotaCfgDir } = require('../scripts/install-gsi');

const VDF = `"libraryfolders"
{
    "0"
    {
        "path"      "C:\\\\Program Files (x86)\\\\Steam"
        "apps" { "570" "123" }
    }
    "1"
    {
        "path"      "D:\\\\SteamLibrary"
    }
}`;

test('parseLibraryFolders returns all paths and unescapes them', () => {
  assert.deepEqual(parseLibraryFolders(VDF), [
    'C:\\Program Files (x86)\\Steam',
    'D:\\SteamLibrary',
  ]);
});

test('findDotaCfgDir finds the cfg folder in the first matching library', () => {
  const wanted = 'D:\\SteamLibrary\\steamapps\\common\\dota 2 beta\\game\\dota\\cfg\\gamestate_integration';
  const exists = (p) => p === wanted;
  assert.equal(findDotaCfgDir(['C:\\Program Files (x86)\\Steam', 'D:\\SteamLibrary'], { exists }), wanted);
});

test('findDotaCfgDir returns null when none exists', () => {
  assert.equal(findDotaCfgDir(['C:\\Steam'], { exists: () => false }), null);
});
```

- [ ] **Step 3: Run it, make sure it fails**

Run: `node --test test/install-gsi.test.js`
Expected: FAIL module not found.

- [ ] **Step 4: Implement `scripts/install-gsi.js`**

Export the two functions above. CLI (`require.main === module`): gather library candidates from `C:\Program Files (x86)\Steam\steamapps\libraryfolders.vdf` and `C:\Program Files\Steam\steamapps\libraryfolders.vdf` (parse if present), determine the cfg folder; if null → log English containing the manual paths and exit 1. If found → `fs.mkdirSync(dir, { recursive: true })`, `fs.copyFileSync(cfg, path.join(dir, 'gamestate_integration_dota2rpc.cfg'))`, log success + `Restart Dota 2 so the config is picked up.` If an `EPERM`/`EACCES` error → log instructions to run the terminal as admin or copy manually to that path, exit 1.

- [ ] **Step 5: Run the installer test**

Run: `node --test test/install-gsi.test.js`
Expected: PASS.

- [ ] **Step 6: Test the installer on this machine**

Run: `node scripts/install-gsi.js`
Expected on success: the `gamestate_integration_dota2rpc.cfg` file is at `C:\Program Files (x86)\Steam\steamapps\common\dota 2 beta\game\dota\cfg\gamestate_integration\`. If EPERM: manual instructions appear with the correct paths.

- [ ] **Step 7: Create `start.bat`**

```bat
@echo off
cd /d %~dp0
node src\index.js
pause
```

- [ ] **Step 8: Write the README**

The README (English) contains: what this is; requirements (Node 22, Discord desktop, Dota 2); 5-step setup (npm install → create Discord Application & paste Application ID → `npm run install-gsi` + restart Dota → run Discord → `npm start`/`start.bat`); troubleshooting (port 37015 in use, GSI does not appear → check the `gamestate_integration_*.cfg` file name & restart Dota, Discord not detected, application name rejected → rename the app, card only appears during a match); development (`npm test`, `npm run generate-heroes`).

- [ ] **Step 9: Run all tests**

Run: `npm test`
Expected: all tests PASS (config, heroes, generate-heroes, presence, throttle, gsi-server, process-watch, lifecycle, discord, install-gsi).

- [ ] **Step 10: Commit**

```bash
git add gsi/gamestate_integration_dota2rpc.cfg scripts/install-gsi.js test/install-gsi.test.js start.bat README.md
git commit -m "feat: add GSI config, installer, and docs" -m "Co-Authored-By: Claude Code <noreply@anthropic.com>"
```

---

### Final verification (after all tasks)

- [ ] `npm test` passes all.
- [ ] With Discord open and `config.json` filled: `npm start` then POST the fixture → the card displays correctly on the profile.
- [ ] Close Dota (or stop the fixture stream) → after ≤ 30 seconds the activity disappears; Dota open in the menu → "In menu" card.
- [ ] `node scripts/install-gsi.js` places the cfg in the Dota folder (or shows the correct manual instructions).
- [ ] Play one real match and compare with the spec §7.2 (real payloads may differ: note and adjust if needed).
