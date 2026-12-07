import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SwissEphemeris } from '@swisseph/browser';
import { calculateWithEngine, DEFAULT_INPUT, formFromExport, normalize, signed } from '../lib/astrology.ts';
import { calculateTimelineWithEngine, levelOf, monthLevel, timelinePrompt } from '../lib/timeline.ts';
const swe = new SwissEphemeris();
await swe.init('data:application/wasm;base64,' + readFileSync('node_modules/@swisseph/browser/dist/swisseph.wasm').toString('base64'));
const natal = calculateWithEngine(swe, DEFAULT_INPUT);
let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) { await fn(); console.log(`PASS ${name}`); passed++; }
const lon = (ms: number, planet: number) => swe.calculatePosition(swe.dateToJulianDay(new Date(ms)), planet, 4 | 256).longitude;
const birth = Date.parse(natal.metadata.utc);
const t = await calculateTimelineWithEngine(swe, natal, { startYear: 2026, years: 10, timezone: 'Asia/Taipei' });

await test('level scales are monotonic and bounded', () => {
  assert.deepEqual([0.5, 2, 3, 4, 5].map(levelOf), [1, 2, 3, 4, 5]);
  assert.deepEqual([0, 1, 4.5, 6, 7, 9].map(monthLevel), [0, 1, 2, 3, 4, 5]);
  for (const e of t.timeline.events) assert.equal(e.level, levelOf(e.score));
});
await test('transit exact times hit the aspect angle', () => {
  const es = t.timeline.events.filter(e => e.technique === 'transit' && e.exact_times.length);
  assert.ok(es.length > 20);
  const angle: Record<string, number> = { conjunction: 0, sextile: 60, square: 90, trine: 120, opposition: 180 };
  const planet: Record<string, number> = { Jupiter: 5, Saturn: 6, Uranus: 7, Neptune: 8, Pluto: 9 };
  const target = (b: string) => b === 'Ascendant' ? natal.chart_data.ascendant!.absolute_degree : b === 'Midheaven' ? natal.chart_data.midheaven!.absolute_degree : natal.chart_data.placements.find(p => p.body === b)!.absolute_degree;
  for (const e of es) for (const x of e.exact_times) {
    const sep = Math.abs(signed(lon(Date.parse(x), planet[e.mover]) - target(e.target!)));
    assert.ok(Math.abs(sep - angle[e.aspect!]) < 1e-4, `${e.title} ${x} sep ${sep}`);
  }
});
await test('progressions use one day per year; solar arc follows the progressed Sun', () => {
  const p = t.timeline.events.find(e => e.technique === 'progression' && e.kind === 'aspect' && e.exact_times.length)!;
  const x = Date.parse(p.exact_times[0]), progressed = birth + (x - birth) / 365.24219;
  const planet = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars'].indexOf(p.mover);
  assert.ok(Math.abs(signed(lon(progressed, planet) - p.position!.absolute_degree)) < 1e-4);
  const arc = t.timeline.events.find(e => e.technique === 'solar_arc' && e.exact_times.length)!;
  const y = Date.parse(arc.exact_times[0]), py = birth + (y - birth) / 365.24219;
  const mover = arc.mover === 'Ascendant' ? natal.chart_data.ascendant!.absolute_degree : arc.mover === 'Midheaven' ? natal.chart_data.midheaven!.absolute_degree : natal.chart_data.placements.find(q => q.body === arc.mover)!.absolute_degree;
  const directed = normalize(mover + lon(py, 0) - natal.chart_data.placements[0].absolute_degree);
  assert.ok(Math.abs(signed(directed - arc.position!.absolute_degree)) < 1e-4);
  assert.ok(['conjunction', 'square', 'opposition'].includes(arc.aspect!));
});
await test('progressed lunations and ingresses are found at their angles', () => {
  const sign = t.timeline.events.filter(e => e.kind === 'sign');
  for (const e of sign) assert.ok(Math.abs(e.position!.absolute_degree % 30) < 1e-6);
  const moonSigns = sign.filter(e => e.mover === 'Moon');
  assert.ok(moonSigns.length >= 3 && moonSigns.length <= 5, `moon ingresses ${moonSigns.length}`);
  for (const e of t.timeline.events.filter(e => e.kind === 'lunation')) {
    const x = Date.parse(e.peak), pt = birth + (x - birth) / 365.24219;
    const el = normalize(lon(pt, 1) - lon(pt, 0)), want = { new: 0, first_quarter: 90, full: 180, last_quarter: 270 }[e.phase!];
    assert.ok(Math.abs(signed(el - want)) < 1e-4);
  }
});
await test('months, windows and export stay consistent', () => {
  assert.equal(t.timeline.months.length, 120);
  assert.equal(t.timeline.months[0].month, '2026-01');
  assert.ok(t.timeline.windows.length > 0);
  const ids = new Set(t.timeline.events.map(e => e.id));
  assert.equal(ids.size, t.timeline.events.length);
  for (const w of t.timeline.windows) {
    assert.ok(w.start_month <= w.peak_month && w.peak_month <= w.end_month);
    assert.ok(w.level >= 3 && w.level <= 5);
    for (const id of w.event_ids) assert.ok(ids.has(id));
  }
  assert.ok(t.timeline.events.some(e => e.cycle === '土星回歸'));
  assert.equal(t.reading_type, 'life_timeline');
  assert.equal(formFromExport(JSON.parse(JSON.stringify(t))).date, DEFAULT_INPUT.date);
  assert.ok(timelinePrompt(t).includes('人生轉折時間軸'));
});
await test('unknown birth time drops Moon, angles and houses', async () => {
  const u = calculateWithEngine(swe, { ...DEFAULT_INPUT, unknownTime: true });
  const r = await calculateTimelineWithEngine(swe, u, { startYear: 2026, years: 3, timezone: 'UTC' });
  assert.ok(r.timeline.events.every(e => !['Moon', 'Ascendant', 'Midheaven'].includes(e.target ?? '') && e.mover !== 'Moon' && e.kind !== 'house' && e.kind !== 'lunation'));
  assert.ok(r.metadata.warnings.some(w => w.includes('出生時間未知')));
});
await test('rejects ranges before birth or outside 1900–2100 and honours cancellation', async () => {
  await assert.rejects(calculateTimelineWithEngine(swe, natal, { startYear: 1990, years: 5, timezone: 'UTC' }), /早於出生/);
  await assert.rejects(calculateTimelineWithEngine(swe, natal, { startYear: 2095, years: 10, timezone: 'UTC' }), /1900 至 2100/);
  const c = new AbortController(); c.abort();
  await assert.rejects(calculateTimelineWithEngine(swe, natal, { startYear: 2026, years: 2, timezone: 'UTC' }, { signal: c.signal }), (e: Error) => e.name === 'AbortError');
});
console.log(`${passed} timeline checks passed.`);
