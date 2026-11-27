const { Client } = require('@xhayper/discord-rpc');

function defaultFactory(clientId) {
  return new Client({ clientId });
}

function createPresenceClient({
  clientId,
  logger = console,
  retryMs = 10000,
  rpcFactory = defaultFactory,
}) {
  let rpc = null;
  let connected = false;
  let stopped = false;
  let retryTimer = null;
  const readyCallbacks = [];

  function notifyReady() {
    for (const cb of readyCallbacks) {
      try {
        cb();
      } catch (err) {
        logger.error(`[ERROR] ${err && err.message}`);
      }
    }
  }

  function scheduleRetry() {
    if (stopped || retryTimer) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      attemptLogin();
    }, retryMs);
  }

  async function attemptLogin() {
    if (stopped) return;
    try {
      const client = rpcFactory(clientId);
      rpc = client;

      if (typeof client.on === 'function') {
        client.on('disconnected', () => {
          connected = false;
          if (stopped) return;
          logger.warn('[WARN] Connection to Discord lost, trying to reconnect...');
          scheduleRetry();
        });
      }

      await client.login();
      connected = true;
      notifyReady();
    } catch (err) {
      connected = false;
      rpc = null;
      if (stopped) return;
      const detail = err && err.message ? ` (${err.message})` : '';
      logger.warn(
        `[WARN] Failed to connect to Discord${detail}. Make sure Discord desktop is open and discordClientId in config.json is correct. Retrying in ${Math.round(retryMs / 1000)} seconds...`
      );
      scheduleRetry();
    }
  }

  function start() {
    attemptLogin();
  }

  function isReady() {
    return connected;
  }

  async function send(activity) {
    if (!connected || !rpc || !rpc.user) {
      throw new Error('not connected to Discord yet');
    }
    if (activity === null || activity === undefined) {
      await rpc.user.clearActivity();
      return;
    }
    await rpc.user.setActivity(activity);
  }

  function onReady(cb) {
    readyCallbacks.push(cb);
  }

  function stop() {
    stopped = true;
    connected = false;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (rpc && typeof rpc.destroy === 'function') {
      Promise.resolve(rpc.destroy()).catch(() => {});
    }
    rpc = null;
  }

  return { start, isReady, send, onReady, stop };
}

module.exports = { createPresenceClient };
