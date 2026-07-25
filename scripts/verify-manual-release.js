/**
 * Manual kart release verification — run: node scripts/verify-manual-release.js
 *
 * Proves a kart can be released onto the track on a real (non-isolated,
 * non-demo) venue with zero transponder hardware involved: no AMB decoder
 * instantiated, no transponder ID passed anywhere, and the track slug is
 * outside ISOLATED_TRACKS so this is not the sandbox demo path.
 */
const demoStore = require('../demoStore');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const REAL_TRACK_SLUG = 'northline-karting'; // arbitrary real-venue slug, not in ISOLATED_TRACKS

function freshRealStore(wsId) {
  demoStore.resetStore(REAL_TRACK_SLUG, wsId);
  return demoStore.resolveFromParts(REAL_TRACK_SLUG, wsId);
}

function testNoDecoderModuleLoadedForManualRelease() {
  // ambTranx160 must never be required by this test — confirms the release
  // path below cannot be relying on hardware decoder state under the hood.
  assert(!require.cache[require.resolve('../ambTranx160')], 'AMB decoder module must not be loaded for a manual release test');
}

function testManualReleaseWithNoTransponder() {
  const wsId = 'verify-manual-release-001';
  const store = freshRealStore(wsId);

  store.currentHeat = [{
    kart_number: 12,
    driver_name: 'Walk-in Driver',
    driver_level: 'Amateur',
    registered: false,
    lap_count: 0,
    last_lap_time: null,
    best_lap_time: null,
    lap_times: [],
  }];
  store.pitLines[1].karts = [12];
  store.pitLines[2].karts = [];

  assert(store.onTrack.length === 0, 'kart 12 should start in the pit lane, not on track');

  // No transponder_id anywhere in this call — this is the plain admin
  // "release kart" action (POST /api/admin/kart-launch equivalent).
  const result = demoStore.launchKart(store, 12, 1);

  assert(result.success, `manual release should succeed with no hardware attached (got error: ${result.error})`);
  assert(store.onTrack.some((k) => Number(k.kart_number) === 12), 'kart 12 should now be on track');
  assert(!store.pitLines[1].karts.includes(12), 'kart 12 should be removed from the pit lane queue');
  assert(store.heatRuntime.startedAt, 'heat clock should start once the first kart of the heat launches');
}

function testManualReleaseBlockedWhenNotAtExit() {
  const wsId = 'verify-manual-release-002';
  const store = freshRealStore(wsId);

  store.currentHeat = [
    { kart_number: 3, driver_name: 'A', lap_count: 0, lap_times: [] },
    { kart_number: 9, driver_name: 'B', lap_count: 0, lap_times: [] },
  ];
  store.pitLines[1].karts = [3, 9]; // 9 is queued behind 3, not at the exit

  const blocked = demoStore.launchKart(store, 9, 1);
  assert(!blocked.success && blocked.error === 'not_at_exit', `kart behind the queue should be blocked from release (got ${JSON.stringify(blocked)})`);
  assert(store.onTrack.length === 0, 'no kart should have launched');

  const allowed = demoStore.launchKart(store, 3, 1);
  assert(allowed.success, 'kart at the front of the queue should release normally');
}

function testSecondKartManualReleaseDoesNotRestartClock() {
  const wsId = 'verify-manual-release-003';
  const store = freshRealStore(wsId);

  store.currentHeat = [
    { kart_number: 1, driver_name: 'A', lap_count: 0, lap_times: [] },
    { kart_number: 2, driver_name: 'B', lap_count: 0, lap_times: [] },
  ];
  store.pitLines[1].karts = [1];
  store.pitLines[2].karts = [2];

  demoStore.launchKart(store, 1, 1);
  const startedAt = store.heatRuntime.startedAt;
  assert(startedAt, 'clock should start on first release');

  demoStore.launchKart(store, 2, 2);
  assert(store.heatRuntime.startedAt === startedAt, 'clock should not reset when a second kart is released');
  assert(store.onTrack.length === 2, 'both karts should be on track');
}

function testManualReleaseWorksAlongsideTransponderPath() {
  // Confirms the two release mechanisms (manual launchKart vs.
  // transponder-driven processTransponderPitExit) are interchangeable on
  // the same store — a track can mix a freshly-installed decoder for some
  // lanes with manual release for others during a hardware rollout.
  const wsId = 'verify-manual-release-004';
  const store = freshRealStore(wsId);

  store.currentHeat = [
    { kart_number: 5, driver_name: 'A', lap_count: 0, lap_times: [] },
    { kart_number: 6, driver_name: 'B', lap_count: 0, lap_times: [] },
  ];
  store.pitLines[1].karts = [5];
  store.pitLines[2].karts = [6];

  const manual = demoStore.launchKart(store, 5, 1);
  assert(manual.success, 'manual release (lane 1) should succeed');

  const viaTransponder = demoStore.processTransponderPitExit(store, '6');
  assert(viaTransponder.success, 'transponder-driven release (lane 2) should succeed on the same store');

  assert(store.onTrack.length === 2, 'both karts should be on track regardless of release mechanism');
}

async function main() {
  const results = [];
  const run = async (name, fn) => {
    try {
      await fn();
      results.push({ name, ok: true });
    } catch (err) {
      results.push({ name, ok: false, error: err.message });
    }
  };

  await run('AMB decoder module not loaded for manual release', testNoDecoderModuleLoadedForManualRelease);
  await run('manual release succeeds on real track with no transponder', testManualReleaseWithNoTransponder);
  await run('manual release blocked when kart not at lane exit', testManualReleaseBlockedWhenNotAtExit);
  await run('second manual release does not restart heat clock', testSecondKartManualReleaseDoesNotRestartClock);
  await run('manual release interoperates with transponder release', testManualReleaseWorksAlongsideTransponderPath);

  const failed = results.filter((r) => !r.ok);
  console.log('\n=== HAKAFAST manual kart release verification ===\n');
  results.forEach((r) => {
    console.log(`${r.ok ? '✓' : '✗'} ${r.name}${r.error ? ` — ${r.error}` : ''}`);
  });
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
