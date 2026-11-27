const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  parseTasklist,
  isDotaRunning,
  parseProcessStartTime,
  getDotaStartTime,
} = require('../src/process-watch');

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

test('parseProcessStartTime reads a millisecond number', () => {
  assert.equal(parseProcessStartTime('1795619902361\r\n'), 1795619902361);
});

test('parseProcessStartTime returns null for empty or non-numeric output', () => {
  assert.equal(parseProcessStartTime(''), null);
  assert.equal(parseProcessStartTime('\r\n'), null);
  assert.equal(parseProcessStartTime('error'), null);
});

test('getDotaStartTime uses the injected exec', async () => {
  const fake = (file, args, cb) => cb(null, '1795619902361\r\n', '');
  assert.equal(await getDotaStartTime({ exec: fake }), 1795619902361);
});

test('getDotaStartTime returns null when the process is not found', async () => {
  const fake = (file, args, cb) => cb(null, '', '');
  assert.equal(await getDotaStartTime({ exec: fake }), null);
});

test('getDotaStartTime throws when exec errors', async () => {
  const fake = (file, args, cb) => cb(new Error('boom'), '', '');
  await assert.rejects(() => getDotaStartTime({ exec: fake }), /boom/);
});
