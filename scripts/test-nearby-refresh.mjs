import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startNearbyRefreshLoop } from '../src/lib/location/nearby-refresh.ts';

function setup({ visible = true, online = true } = {}) {
  let now = 0, nextId = 0;
  const timers = new Map();
  const listeners = new Set();
  const checks = [], pauses = [];
  const notify = () => listeners.forEach((fn) => fn());
  const stop = startNearbyRefreshLoop({
    availability: {
      canRefresh: () => visible && online,
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    },
    refresh: () => checks.push(now),
    pause: () => pauses.push(now),
    setTimer(fn, delay) {
      const id = ++nextId;
      timers.set(id, { fn, time: now + delay });
      return id;
    },
    clearTimer(id) { timers.delete(id); },
  });
  return {
    setVisible(value) { visible = value; notify(); },
    setOnline(value) { online = value; notify(); },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const pending = [...timers].sort((a, b) => a[1].time - b[1].time)[0];
        if (!pending || pending[1].time > end) break;
        timers.delete(pending[0]);
        now = pending[1].time;
        pending[1].fn();
      }
      now = end;
    },
    timers, listeners, checks, pauses, stop,
  };
}

test('opening Nearby checks now, once again at 6 seconds, then every 30 seconds', () => {
  const loop = setup();
  assert.deepEqual(loop.checks, [0]);
  loop.advance(5999);
  assert.deepEqual(loop.checks, [0]);
  loop.advance(60_001);
  assert.deepEqual(loop.checks, [0, 6000, 36000, 66000]);
  loop.stop();
});

test('a page opened while hidden or offline does not poll until available', () => {
  const loop = setup({ visible: false, online: false });
  loop.advance(100_000);
  assert.equal(loop.timers.size, 0);
  assert.deepEqual(loop.checks, []);
  loop.setOnline(true);
  assert.deepEqual(loop.checks, []);
  loop.setVisible(true);
  assert.deepEqual(loop.checks, [100_000]);
  loop.advance(6000);
  assert.deepEqual(loop.checks, [100_000, 106_000]);
  loop.stop();
});

test('hiding or going offline cancels the timer; recovery refreshes just once immediately', () => {
  const loop = setup();
  loop.advance(6000);
  loop.setVisible(false);
  loop.advance(50_000);
  loop.setOnline(false);
  loop.setVisible(true);
  assert.equal(loop.timers.size, 0);
  assert.deepEqual(loop.checks, [0, 6000]);
  loop.setOnline(true);
  loop.setVisible(true);
  loop.setOnline(true);
  assert.deepEqual(loop.checks, [0, 6000, 56_000]);
  loop.advance(30_000);
  assert.deepEqual(loop.checks, [0, 6000, 56_000, 86_000]);
  assert.deepEqual(loop.pauses, [6000]);
  loop.stop();
});

test('leaving Nearby for Event Zones disposes the loop and listeners', () => {
  const loop = setup();
  loop.stop();
  loop.setVisible(false);
  loop.advance(90_000);
  loop.setVisible(true);
  loop.setOnline(true);
  assert.equal(loop.timers.size, 0);
  assert.equal(loop.listeners.size, 0);
  assert.deepEqual(loop.checks, [0]);
  assert.deepEqual(loop.pauses, [0]);
});
