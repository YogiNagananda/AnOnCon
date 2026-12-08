import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eventInviteUrl, eventSchedule, eventStatus, parseEventPin, parsePastedEventPin, submitEventJoin, venueMapUrl } from '../src/lib/events/zones.ts';

test('copy/share/QR use an on-origin landing page with fragment-only bearer', () => {
  const url = new URL(eventInviteUrl('https://preview.example.com', 'zone-1', 'private_token'));
  assert.equal(url.origin, 'https://preview.example.com');
  assert.equal(url.pathname, '/nearby/invite/zone-1');
  assert.equal(url.search, '');
  assert.equal(url.hash, '#code=private_token');
});

test('venue pin accepts coordinates including zero, but never requires a GPS reading', () => {
  assert.deepEqual(parsePastedEventPin('17.6868, 83.2185'), {latitude:17.6868, longitude:83.2185});
  assert.deepEqual(parseEventPin('0', '-.5'), {latitude:0, longitude:-0.5});
  for (const value of ['', '91,0', '5, 181', '1e1,50', 'missing,0']) assert.equal(parsePastedEventPin(value), null);
});

test('map link uses only pin or public address, not the invite bearer', () => {
  const url = new URL(venueMapUrl({ venue_address: 'Main Rd, Auditorium', venue_name: 'Hall A', invite_token: 'must-not-escape' }));
  assert.equal(url.hostname, 'www.openstreetmap.org');
  assert.equal(url.searchParams.get('query'), 'Main Rd, Auditorium');
  assert(!url.href.includes('must-not-escape'));
  assert.equal(venueMapUrl({venue_name:null,venue_address:null}), null);
});

test('event time rejects bad or reversed dates and marks ongoing/upcoming/closed', () => {
  const start='2026-12-10T10:00:00Z', end='2026-12-10T11:00:00Z';
  assert.equal(eventSchedule(end,start), null);
  assert.equal(eventSchedule(start,'not a time'), null);
  assert.equal(eventSchedule(start,end).ends_at, '2026-12-10T11:00:00.000Z');
  const zone={starts_at:start,ends_at:end};
  assert.equal(eventStatus(zone, Date.parse(start)-1), 'Upcoming');
  assert.equal(eventStatus(zone,Date.parse(start)), 'Ongoing');
  assert.equal(eventStatus(zone,Date.parse(end)), 'Closed');
  assert.equal(eventStatus({...zone,is_active:false},0), 'Closed');
});

test('public join/request sends only the optional passkey and preserves full/closed errors', async (t) => {
  const fetch=t.mock.method(globalThis,'fetch',async (url, options)=>{
    assert.equal(url,'/api/nearby/zones/zone-1/join');
    assert.equal(options.method,'POST');
    assert.deepEqual(JSON.parse(options.body),{passkey:'party'});
    return Response.json({status:'requested'});
  });
  assert.equal(await submitEventJoin('zone-1',{passkey:'party'}),'requested');
  fetch.mock.mockImplementation(async ()=>Response.json({error:'This event zone is full'}, {status:409}));
  await assert.rejects(submitEventJoin('zone-1'), /event zone is full/);
  fetch.mock.mockImplementation(async ()=>Response.json({error:'This event zone has ended'}, {status:410}));
  await assert.rejects(submitEventJoin('zone-1'), /event zone has ended/);
});
