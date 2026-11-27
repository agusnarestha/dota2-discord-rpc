const { getHero, heroImageUrl, attributeIconUrl } = require('./heroes');

const LOGO = 'https://static.wikia.nocookie.net/dota2_gamepedia/images/7/76/Dota_2_logo.png/revision/latest?format=original';
const DOTABUFF = 'https://www.dotabuff.com/matches';
const STEAM_PROFILES = 'https://steamcommunity.com/profiles';

const GAME_MODES = {
  ALL_PICK: 'All Pick',
  ALL_PICK_RANKED: 'Ranked',
  CAPTAINS_MODE: 'Captains Mode',
  ALL_DRAFT: 'All Draft',
  SINGLE_DRAFT: 'Single Draft',
  RANDOM_DRAFT: 'Random Draft',
  ALL_RANDOM: 'All Random',
  TURBO: 'Turbo',
  '1V1MID': 'Mid Only',
  MID_ONLY: 'Mid Only',
  ABILITY_DRAFT: 'Ability Draft',
  CAPTAINS_DRAFT: 'Captains Draft',
  REVERSE_CAPTAINS_MODE: 'Reverse Captains Mode',
};

const GAME_MODE_IDS = {
  1: 'All Pick',
  2: 'Captains Mode',
  3: 'Random Draft',
  4: 'Single Draft',
  5: 'All Random',
  7: 'Diretide',
  8: 'Reverse Captains Mode',
  11: 'Mid Only',
  12: 'Least Played',
  15: 'Custom',
  16: 'Captains Draft',
  18: 'Ability Draft',
  20: 'All Random Death Match',
  21: '1v1 Mid',
  22: 'All Draft',
  23: 'Turbo',
};

const STARTING_STATES = new Set([
  'DOTA_GAMERULES_STATE_WAIT_FOR_PLAYERS_TO_LOAD',
  'DOTA_GAMERULES_STATE_STRATEGY_TIME',
  'DOTA_GAMERULES_STATE_TEAM_SHOWCASE',
  'DOTA_GAMERULES_STATE_PRE_GAME',
]);

function titleCase(raw) {
  return String(raw)
    .toLowerCase()
    .split('_')
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : word))
    .join(' ');
}

function formatGameMode(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const asString = String(raw);
  if (/^\d+$/.test(asString)) {
    return GAME_MODE_IDS[Number(asString)] || null;
  }
  const key = asString.replace(/^DOTA_GAMEMODE_/, '');
  return GAME_MODES[key] || titleCase(key);
}

function formatTeam(teamName) {
  if (!teamName) return 'Unknown';
  return titleCase(teamName);
}

function numberOrZero(value) {
  return Number.isFinite(value) ? value : 0;
}

function formatKda(player) {
  return `${numberOrZero(player && player.kills)} / ${numberOrZero(player && player.deaths)} / ${numberOrZero(player && player.assists)}`;
}

function formatImageText(map) {
  const parts = [];
  const mode = formatGameMode(map.game_mode);
  if (mode) parts.push(mode);
  if (Number.isFinite(map.radiant_score) && Number.isFinite(map.dire_score)) {
    parts.push(`Score ${map.radiant_score} - ${map.dire_score}`);
  }
  return parts.join(' - ');
}

function dotabuffUrl(matchid) {
  const raw = String(matchid ?? '');
  if (!/^\d+$/.test(raw) || Number(raw) <= 0) return null;
  return `${DOTABUFF}/${raw}`;
}

function getSteamProfileUrl(payload) {
  const raw = (payload.provider && payload.provider.steamid) ||
    (payload.player && payload.player.steamid);
  const steamId = String(raw || '').trim();
  if (!/^\d{17}$/.test(steamId)) return null;
  return `${STEAM_PROFILES}/${steamId}`;
}

function steamProfileButton(payload) {
  const url = getSteamProfileUrl(payload);
  return url ? { label: 'Steam Profile', url } : null;
}

function formatHeroDetails(hero, gsiHero) {
  const level = gsiHero && Number.isFinite(gsiHero.level) ? gsiHero.level : null;
  return level === null ? hero.localized_name : `${hero.localized_name} - Level ${level}`;
}

function formatScoreLine(map) {
  if (Number.isFinite(map.radiant_score) && Number.isFinite(map.dire_score)) {
    return `Radiant ${map.radiant_score} - ${map.dire_score} Dire`;
  }
  return 'Watching match';
}

function buildMatchActivity(payload, nowMs, postGame) {
  const map = payload.map;
  const player = payload.player;
  const gsiHero = payload.hero && payload.hero.name ? payload.hero : null;
  const hero = getHero(gsiHero && gsiHero.name);
  const team = formatTeam(player && player.team_name);
  const hasTeam = Boolean(player && player.team_name);
  const spectator = !postGame && (
    (player && player.activity === 'spectating') || (!hero && !hasTeam)
  );

  let details;
  let state;
  if (postGame) {
    details = hero ? formatHeroDetails(hero, gsiHero) : 'Match ended';
    state = hero ? 'Match ended' : formatScoreLine(map);
  } else if (spectator) {
    details = 'Spectating A Game';
    state = formatScoreLine(map);
  } else {
    details = hero ? formatHeroDetails(hero, gsiHero) : 'In match';
    state = `${team} - ${formatKda(player)}`;
  }

  const activity = {
    details,
    state,
    largeImageKey: hero ? heroImageUrl(hero) : LOGO,
  };

  const imageText = spectator
    ? (formatGameMode(map.game_mode) || 'Dota 2')
    : formatImageText(map);
  if (imageText) activity.largeImageText = imageText;

  if (hero) {
    const icon = attributeIconUrl(hero.primary_attr);
    if (icon) {
      activity.smallImageKey = icon;
      activity.smallImageText = team;
    }
  }

  if (!postGame && Number.isFinite(map.clock_time)) {
    activity.startTimestamp = nowMs - Math.max(map.clock_time, 0) * 1000;
  }

  if (!postGame) {
    const buttons = [];
    const dotabuff = dotabuffUrl(map.matchid);
    if (dotabuff) {
      buttons.push({ label: 'View match on Dotabuff', url: dotabuff });
    }
    const steam = steamProfileButton(payload);
    if (steam) {
      buttons.push(steam);
    }
    if (buttons.length > 0) {
      activity.buttons = buttons;
    }
  }

  activity.instance = false;
  return activity;
}

function buildPresence(payload, nowMs = Date.now()) {
  if (!payload || !payload.map) return null;
  const gameState = payload.map.game_state;

  if (gameState === 'DOTA_GAMERULES_STATE_HERO_SELECTION') {
    return {
      details: 'Match Found',
      state: 'Hero selection',
      largeImageKey: LOGO,
      largeImageText: 'Dota 2',
      instance: false,
    };
  }

  if (STARTING_STATES.has(gameState)) {
    return {
      details: 'Match starting',
      state: 'Pre-game',
      largeImageKey: LOGO,
      largeImageText: 'Dota 2',
      instance: false,
    };
  }

  if (gameState === 'DOTA_GAMERULES_STATE_POST_GAME') {
    return buildMatchActivity(payload, nowMs, true);
  }

  if (gameState === 'DOTA_GAMERULES_STATE_GAME_IN_PROGRESS') {
    return buildMatchActivity(payload, nowMs, false);
  }

  return null;
}

function buildMenuPresence(startTimestamp, steamProfileUrl) {
  const activity = {
    details: 'Main Menu',
    state: 'Waiting for a match',
    largeImageKey: LOGO,
    largeImageText: 'Dota 2',
    instance: false,
  };
  if (Number.isFinite(startTimestamp)) {
    activity.startTimestamp = startTimestamp;
  }
  if (steamProfileUrl) {
    activity.buttons = [{ label: 'Steam Profile', url: steamProfileUrl }];
  }
  return activity;
}

module.exports = { buildPresence, buildMenuPresence, formatGameMode, getSteamProfileUrl };
