const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = {
  port: 37015,
  menuPresence: true,
  idleTimeoutSec: 30,
};

function loadConfig(filePath = path.join(__dirname, '..', 'config.json')) {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new Error(
        'config.json not found. Copy config.example.json to config.json and fill in discordClientId.'
      );
    }
    throw err;
  }
  const merged = { ...DEFAULTS, ...raw };
  const discordClientId = String(merged.discordClientId ?? '').trim();

  if (!discordClientId || discordClientId === 'PASTE_HERE') {
    throw new Error(
      'discordClientId is not set in config.json. Paste the Application ID from the Discord Developer Portal.'
    );
  }

  return {
    discordClientId,
    port: merged.port,
    menuPresence: merged.menuPresence,
    idleTimeoutSec: merged.idleTimeoutSec,
  };
}

module.exports = { loadConfig };
