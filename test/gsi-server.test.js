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
