const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildPresence, buildMenuPresence, formatGameMode } = require('../src/presence');

const NOW = 1764000000000;
const LOGO = 'https://static.wikia.nocookie.net/dota2_gamepedia/images/7/76/Dota_2_logo.png/revision/latest?format=original';
const CDN = 'https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react';
const HERO_IMG = 'https://cdn.stratz.com/images/dota2/heroes';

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
    details: 'Juggernaut - Level 12',
    state: 'Radiant - 5 / 2 / 7',
    largeImageKey: HERO_IMG + '/juggernaut_vert.png',
    largeImageText: 'Ranked - Score 23 - 19',
    smallImageKey: CDN + '/icons/hero_agility.png',
    smallImageText: 'Radiant',
    startTimestamp: NOW - 2052000,
    buttons: [{ label: 'View match on Dotabuff', url: 'https://www.dotabuff.com/matches/1234567890' }],
    instance: false,
  });
});

test('Dire + team from player.team_name', () => {
  const p = base();
  p.player.team_name = 'dire';
  p.hero.name = 'npc_dota_hero_axe';
  p.hero.level = 9;
  p.map.matchid = '42';
  const a = buildPresence(p, NOW);
  assert.equal(a.state, 'Dire - 5 / 2 / 7');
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
  assert.equal(buildPresence(p, NOW).state, 'Unknown - 5 / 2 / 7');
});

test('missing player -> Unknown - 0 / 0 / 0', () => {
  const p = base();
  delete p.player;
  assert.equal(buildPresence(p, NOW).state, 'Unknown - 0 / 0 / 0');
});

test('unknown hero -> logo fallback without badge', () => {
  const p = base();
  p.hero.name = 'npc_dota_hero_brand_new';
  const a = buildPresence(p, NOW);
  assert.equal(a.details, 'In match');
  assert.equal(a.largeImageKey, LOGO);
  assert.equal(a.smallImageKey, undefined);
  assert.equal(a.state, 'Radiant - 5 / 2 / 7');
});

test('spectator: Spectating A Game card + score, not Unknown', () => {
  const p = {
    map: {
      matchid: '1234567890',
      game_state: 'DOTA_GAMERULES_STATE_GAME_IN_PROGRESS',
      clock_time: 1608,
      radiant_score: 23,
      dire_score: 19,
      game_mode: 'DOTA_GAMEMODE_ALL_PICK_RANKED',
    },
    player: { activity: 'spectating' },
  };
  assert.deepEqual(buildPresence(p, NOW), {
    details: 'Spectating A Game',
    state: 'Radiant 23 - 19 Dire',
    largeImageKey: LOGO,
    largeImageText: 'Ranked',
    startTimestamp: NOW - 1608000,
    buttons: [{ label: 'View match on Dotabuff', url: 'https://www.dotabuff.com/matches/1234567890' }],
    instance: false,
  });
});

test('spectator without player data still shows Spectating A Game', () => {
  const p = {
    map: {
      game_state: 'DOTA_GAMERULES_STATE_GAME_IN_PROGRESS',
      clock_time: 100,
      radiant_score: 3,
      dire_score: 4,
    },
  };
  const a = buildPresence(p, NOW);
  assert.equal(a.details, 'Spectating A Game');
  assert.equal(a.state, 'Radiant 3 - 4 Dire');
  assert.equal(a.largeImageKey, LOGO);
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
      details: 'Match Found',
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
  assert.equal(a.details, 'Juggernaut - Level 12');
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
    details: 'Main Menu',
    state: 'Waiting for a match',
    largeImageKey: LOGO,
    largeImageText: 'Dota 2',
    instance: false,
  });
});

test('menu presence uses the Dota start timestamp when available', () => {
  assert.deepEqual(buildMenuPresence(1795619902361), {
    details: 'Main Menu',
    state: 'Waiting for a match',
    largeImageKey: LOGO,
    largeImageText: 'Dota 2',
    startTimestamp: 1795619902361,
    instance: false,
  });
});

test('Steam Profile button from provider.steamid', () => {
  const p = base();
  p.provider = { steamid: '76561198000000001' };
  const a = buildPresence(p, NOW);
  assert.deepEqual(a.buttons, [
    { label: 'View match on Dotabuff', url: 'https://www.dotabuff.com/matches/1234567890' },
    { label: 'Steam Profile', url: 'https://steamcommunity.com/profiles/76561198000000001' },
  ]);
});

test('Steam Profile still appears even when matchid is missing', () => {
  const p = base();
  p.map.matchid = '0';
  p.provider = { steamid: '76561198000000001' };
  assert.deepEqual(buildPresence(p, NOW).buttons, [
    { label: 'Steam Profile', url: 'https://steamcommunity.com/profiles/76561198000000001' },
  ]);
});

test('invalid steamid -> no Steam button', () => {
  const p = base();
  p.provider = { steamid: 'abc' };
  assert.deepEqual(buildPresence(p, NOW).buttons, [
    { label: 'View match on Dotabuff', url: 'https://www.dotabuff.com/matches/1234567890' },
  ]);
});

test('spectator also gets the Steam Profile button', () => {
  const p = {
    map: {
      matchid: '123',
      game_state: 'DOTA_GAMERULES_STATE_GAME_IN_PROGRESS',
      clock_time: 10,
      radiant_score: 1,
      dire_score: 2,
    },
    player: { activity: 'spectating' },
    provider: { steamid: '76561198000000001' },
  };
  const buttons = buildPresence(p, NOW).buttons;
  assert.equal(buttons.length, 2);
  assert.deepEqual(buttons[1], {
    label: 'Steam Profile',
    url: 'https://steamcommunity.com/profiles/76561198000000001',
  });
});

test('menu presence uses the Steam Profile button', () => {
  const url = 'https://steamcommunity.com/profiles/76561198000000001';
  assert.deepEqual(buildMenuPresence(1795619902361, url).buttons, [
    { label: 'Steam Profile', url },
  ]);
});

test('numeric game_mode is mapped; unknown numbers do not leak', () => {
  assert.equal(formatGameMode(22), 'All Draft');
  assert.equal(formatGameMode('23'), 'Turbo');
  assert.equal(formatGameMode(1), 'All Pick');
  assert.equal(formatGameMode(99), null);
  const p = base();
  p.map.game_mode = 23;
  assert.equal(buildPresence(p, NOW).largeImageText, 'Turbo - Score 23 - 19');
});

test('pre-game state uses the Match starting card', () => {
  for (const state of [
    'DOTA_GAMERULES_STATE_WAIT_FOR_PLAYERS_TO_LOAD',
    'DOTA_GAMERULES_STATE_STRATEGY_TIME',
    'DOTA_GAMERULES_STATE_TEAM_SHOWCASE',
    'DOTA_GAMERULES_STATE_PRE_GAME',
  ]) {
    const a = buildPresence({ map: { game_state: state } }, NOW);
    assert.equal(a.details, 'Match starting');
    assert.equal(a.state, 'Pre-game');
  }
});
