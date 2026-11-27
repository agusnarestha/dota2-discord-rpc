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
  let c;
  try {
    const { factory, attempts } = fakeRpc(true);
    let ready = 0;
    c = createPresenceClient({ clientId: '123', rpcFactory: factory, logger: { log() {}, warn() {}, error() {} } });
    c.onReady(() => { ready += 1; });
    c.start();
    await new Promise((r) => setImmediate(r));
    assert.equal(ready, 0);
    mock.timers.tick(10000);
    await new Promise((r) => setImmediate(r));
    assert.equal(attempts(), 2);
    assert.equal(ready, 1);
  } finally {
    if (c) c.stop();
    mock.timers.reset();
  }
});

test('send rejects when not yet connected', async () => {
  const { factory } = fakeRpc(true);
  const c = createPresenceClient({ clientId: '123', rpcFactory: factory, logger: { log() {}, warn() {}, error() {} } });
  try {
    await assert.rejects(() => c.send({}), /not connected/);
  } finally {
    c.stop();
  }
});

test('login failure shows the original error message and the clientId hint', async () => {
  const warnings = [];
  const logger = { log() {}, warn: (message) => warnings.push(message), error() {} };
  const factory = () => ({
    login: async () => { throw new Error('Invalid Client ID'); },
    user: {},
    setActivity: async () => {},
    clearActivity: async () => {},
  });
  const c = createPresenceClient({ clientId: '123', rpcFactory: factory, logger });
  try {
    c.start();
    await new Promise((r) => setImmediate(r));
    assert.ok(warnings.some((message) => message.includes('Invalid Client ID')));
    assert.ok(warnings.some((message) => message.includes('discordClientId')));
  } finally {
    c.stop();
  }
});
