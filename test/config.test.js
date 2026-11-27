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

test('missing config.json -> message mentions config.example.json', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-'));
  const missing = path.join(dir, 'does-not-exist.json');
  assert.throws(() => loadConfig(missing), /config\.example\.json/);
});
