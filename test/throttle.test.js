const { test } = require('node:test');
const assert = require('node:assert/strict');
const { shouldSend, createSender } = require('../src/throttle');

const A = { details: 'Juggernaut - Level 12', state: 'Radiant - 5 / 2 / 7' };
const B = { details: 'Juggernaut - Level 12', state: 'Radiant - 6 / 2 / 7' };
const C = { details: 'Juggernaut - Level 13', state: 'Radiant - 6 / 2 / 7' };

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
