const { test } = require('node:test');
const assert = require('node:assert/strict');
const { decideStaleAction } = require('../src/lifecycle');

const NOW = 1000000;
const base = {
  nowMs: NOW,
  lastGsiAt: NOW - 5000,
  postGameUntil: null,
  dotaRunning: true,
  menuPresence: true,
  idleTimeoutSec: 30,
};

test('GSI data is still fresh -> none', () => {
  assert.equal(decideStaleAction(base), 'none');
});

test('stale + dota running + menuPresence -> menu', () => {
  assert.equal(decideStaleAction({ ...base, lastGsiAt: NOW - 31000 }), 'menu');
});

test('stale + dota running + menuPresence false -> clear', () => {
  assert.equal(decideStaleAction({ ...base, lastGsiAt: NOW - 31000, menuPresence: false }), 'clear');
});

test('dota not running 6 seconds after the last POST -> clear', () => {
  assert.equal(decideStaleAction({ ...base, dotaRunning: false, lastGsiAt: NOW - 6000 }), 'clear');
});

test('dota not running but a POST just happened (<5 seconds) -> none', () => {
  assert.equal(decideStaleAction({ ...base, dotaRunning: false, lastGsiAt: NOW - 3000 }), 'none');
});

test('no GSI ever received + dota not running -> clear', () => {
  assert.equal(decideStaleAction({ ...base, lastGsiAt: null, dotaRunning: false }), 'clear');
});

test('no GSI ever received + dota running -> menu', () => {
  assert.equal(decideStaleAction({ ...base, lastGsiAt: null, dotaRunning: true }), 'menu');
});

test('the post-game window holds off clear even when stale', () => {
  assert.equal(
    decideStaleAction({ ...base, lastGsiAt: NOW - 40000, postGameUntil: NOW + 10000 }),
    'none'
  );
});

test('post-game already over -> normal menu/clear', () => {
  assert.equal(
    decideStaleAction({ ...base, lastGsiAt: NOW - 40000, postGameUntil: NOW - 1000 }),
    'menu'
  );
});
