const { loadConfig } = require('./config');
const { buildPresence, buildMenuPresence, getSteamProfileUrl } = require('./presence');
const { createSender } = require('./throttle');
const { startGsiServer } = require('./gsi-server');
const { isDotaRunning, getDotaStartTime } = require('./process-watch');
const { decideStaleAction } = require('./lifecycle');
const { createPresenceClient } = require('./discord');

const POST_GAME_MS = 60000;
const PROCESS_CHECK_INTERVAL_MS = 15000;
const TICK_INTERVAL_MS = 1000;

function logError(err) {
  console.error(`[ERROR] ${err && err.message ? err.message : err}`);
}

async function main() {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    console.error(`[ERROR] ${err.message}`);
    process.exit(1);
  }

  const client = createPresenceClient({ clientId: config.discordClientId });
  const sender = createSender({ sendActivity: (activity) => client.send(activity) });

  let currentActivity = null;
  let cachedSteamProfileUrl = null;
  let lastGsiAt = null;
  let postGameUntil = null;
  let dotaRunning = false;
  let dotaStartedAt = null;
  let lastProcessCheckAt = 0;
  let processCheckInFlight = false;
  let lastAction = null;
  let lastLoggedSnapshot = null;
  let shuttingDown = false;

  client.onReady(() => {
    sender.reset();
    if (currentActivity) {
      sender.update(currentActivity).catch(logError);
    }
  });

  function onPayload(payload) {
    const steamProfileUrl = getSteamProfileUrl(payload);
    if (steamProfileUrl) {
      cachedSteamProfileUrl = steamProfileUrl;
    }

    const activity = buildPresence(payload);
    if (!activity) return;

    currentActivity = activity;
    lastGsiAt = Date.now();
    postGameUntil = payload.map && payload.map.game_state === 'DOTA_GAMERULES_STATE_POST_GAME'
      ? Date.now() + POST_GAME_MS
      : null;

    if (client.isReady()) {
      sender.update(activity).catch(logError);
    }

    const snapshot = `${activity.details}|${activity.state}`;
    if (snapshot !== lastLoggedSnapshot) {
      lastLoggedSnapshot = snapshot;
      console.log(`[INFO] Presence updated: ${activity.details}`);
    }
  }

  function onError(err) {
    console.error(`[ERROR] ${err.message}`);
  }

  client.start();

  let gsi;
  try {
    gsi = await startGsiServer({ port: config.port, onPayload, onError });
  } catch (err) {
    if (err && err.code === 'EADDRINUSE') {
      console.error(
        `[ERROR] Port ${config.port} is in use by another program. Close that program or change "port" in config.json (and update the GSI cfg file too).`
      );
    } else {
      console.error(`[ERROR] Failed to open the GSI server: ${err.message}`);
    }
    client.stop();
    process.exit(1);
  }

  console.log(`[INFO] Waiting for data from Dota 2 at http://127.0.0.1:${config.port} ...`);

  async function refreshDotaRunning(now) {
    if (processCheckInFlight) return;
    if (now - lastProcessCheckAt < PROCESS_CHECK_INTERVAL_MS) return;
    lastProcessCheckAt = now;
    processCheckInFlight = true;
    try {
      const wasRunning = dotaRunning;
      dotaRunning = await isDotaRunning();

      if (dotaRunning && !wasRunning) {
        try {
          dotaStartedAt = await getDotaStartTime();
        } catch (err) {
          dotaStartedAt = null;
          console.error(`[ERROR] Failed to read the Dota 2 start time: ${err.message}`);
        }
      } else if (!dotaRunning) {
        dotaStartedAt = null;
      }
    } catch (err) {
      console.error(`[ERROR] Failed to check the Dota 2 process: ${err.message}`);
    } finally {
      processCheckInFlight = false;
    }
  }

  async function tick() {
    const now = Date.now();
    await refreshDotaRunning(now);

    const action = decideStaleAction({
      nowMs: now,
      lastGsiAt,
      postGameUntil,
      dotaRunning,
      menuPresence: config.menuPresence,
      idleTimeoutSec: config.idleTimeoutSec,
    });

    if (action === 'menu') {
      if (lastAction !== 'menu') {
        console.log('[INFO] Dota 2 is open at the main menu.');
        const activity = buildMenuPresence(dotaStartedAt, cachedSteamProfileUrl);
        currentActivity = activity;
        if (client.isReady()) {
          sender.update(activity).catch(logError);
        }
      }
    } else if (action === 'clear') {
      if (lastAction !== 'clear' && lastAction !== null) {
        console.log('[INFO] Activity cleared.');
        currentActivity = null;
        if (client.isReady()) {
          sender.clear().catch(logError);
        }
      }
    }

    lastAction = action;
  }

  const tickTimer = setInterval(() => {
    tick().catch(logError);
  }, TICK_INTERVAL_MS);

  async function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(tickTimer);
    try {
      await sender.clear();
    } catch (err) {
      // Discord may already be closed; there is no need to fail shutdown.
    }
    try {
      await gsi.close();
    } catch (err) {
      // Ignore server close failures during shutdown.
    }
    client.stop();
    process.exit(0);
  }

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(`[ERROR] ${err.message}`);
  process.exit(1);
});
