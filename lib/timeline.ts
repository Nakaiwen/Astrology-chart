import type { SwissEphemeris } from '@swisseph/browser';
import { ASPECT_ZH, BODY_NAMES, BODY_ZH, DEFAULT_INPUT, getEngine, houseOf, normalize, signed, SIGN_ZH, SIGNS, VERSION, zodiac, type Chart, type Zodiac } from './astrology.ts';
import { natalTargets, periodRange } from './transits.ts';

/**
 * 人生轉折時間軸：在多年區間內交叉比對三套推運技法，替每個事件與每段「轉折窗口」打 1–5 級強度。
 * - 外行星行運：木星至冥王星對本命點的五種主要相位（含土星回歸、天王星對分等人生週期）。
 * - 次限推運：出生後一天＝人生一年。推運行星對本命的相位、推運日月換座換宮、推運月相、推運行星停滯。
 * - 太陽弧：本命所有點加上「推運太陽 − 本命太陽」的弧度，只取合、刑、沖。
 * 強度是依規則加權的參考值，不是吉凶分數，也不代表事件必然發生。
 */
export type Technique = 'transit' | 'progression' | 'solar_arc';
export type EventKind = 'aspect' | 'sign' | 'house' | 'lunation' | 'station';
export type Nature = 'breakthrough' | 'transformation' | 'dissolution' | 'restructure' | 'expansion' | 'new_chapter' | 'culmination' | 'drive' | 'relationship' | 'mind' | 'emotional' | 'identity';
export type TimelineEvent = {
  id: string; technique: Technique; kind: EventKind; mover: string;
  target?: string; aspect?: string; sign?: string; house?: number; phase?: 'new' | 'first_quarter' | 'full' | 'last_quarter';
  start: string; end: string; peak: string; exact_times: string[]; min_orb?: number;
  continues_from_before: boolean; continues_after: boolean;
  position?: Zodiac; natal_house?: number; motion?: 'direct' | 'retrograde' | 'stationary';
  cycle?: string; nature: Nature; score: number; level: number; title: string; summary: string;
};
export type TimelineMonth = { month: string; intensity: number; level: number; exact_count: number };
export type TimelineWindow = {
  id: string; start_month: string; end_month: string; peak_month: string; level: number; peak_intensity: number;
  techniques: Technique[]; natures: Nature[]; domains: string[]; event_ids: string[]; headline: string;
};
export type TimelineRequest = { startYear: number; years: number; timezone: string };
export type LifeTimeline = {
  reading_type: 'life_timeline'; tradition_mode: Chart['tradition_mode']; tone: 'practical'; language: 'zh-TW';
  user_question?: string; natal: Chart;
  timeline: {
    start_year: number; end_year: number; timezone: string; calculated_start: string; end_exclusive: string;
    techniques: Technique[]; orb: number; events: TimelineEvent[]; windows: TimelineWindow[]; months: TimelineMonth[];
    scoring: string;
  };
  metadata: { version: string; method: string; warnings: string[] };
};
type Engine = Pick<SwissEphemeris, 'calculatePosition' | 'dateToJulianDay'>;
type Options = { signal?: AbortSignal; onProgress?: (percent: number) => void };
type Pos = { lon: number; speed: number };
type Target = { body: string; longitude: number };
type Contact = { target: string; aspect: string; branch: number; a: number; b: number; exact: number[]; closest: number; orb: number; pos: Pos; from: boolean; after: boolean };

const DAY = 86400000;
const YEAR_DAYS = 365.24219;
const ORB = 1;
const EPS = 1e-8;
const ALL_ASPECTS: [string, number][] = [['conjunction', 0], ['sextile', 60], ['square', 90], ['trine', 120], ['opposition', 180]];
const HARD_ASPECTS: [string, number][] = [['conjunction', 0], ['square', 90], ['opposition', 180]];
export const TIMELINE_TRANSIT_BODIES = ['Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
export const PROGRESSED_BODIES = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars'];
export const TECHNIQUE_ZH: Record<Technique, string> = { transit: '行運', progression: '次限推運', solar_arc: '太陽弧' };
export const NATURE_ZH: Record<Nature, string> = { breakthrough: '突破變動', transformation: '深層蛻變', dissolution: '消融轉向', restructure: '責任重整', expansion: '擴張機會', new_chapter: '新階段開啟', culmination: '成果收成', drive: '行動推進', relationship: '關係與價值', mind: '想法與溝通', emotional: '情感重心', identity: '自我方向' };
export const NATURE_TEXT: Record<Nature, string> = {
  breakthrough: '原本的框架容易鬆動，常見突然的決定、轉換跑道或想掙脫束縛',
  transformation: '深層的結構被翻新，舊的模式結束、新的力量成形，過程較緩慢但影響深遠',
  dissolution: '原本清楚的方向變得模糊，適合放下執著、重新感受真正想要的',
  restructure: '責任與現實壓力變重，也是把事情定型、打穩基礎的時候',
  expansion: '機會與視野打開，容易有成長、移動或擴大規模的契機',
  new_chapter: '人生進入新的章節，舊階段告一段落，方向重新設定',
  culmination: '先前努力的成果浮現，也會看清哪些關係與計畫要調整',
  drive: '行動力與競爭心上升，事情被推著往前走',
  relationship: '關係、喜好與價值觀出現調整',
  mind: '想法、學習與溝通的方式改變',
  emotional: '情緒重心與生活需求轉移',
  identity: '自我認同與人生目標被重新檢視',
};
export const DOMAIN_ZH: Record<string, string> = { Sun: '自我與人生方向', Moon: '情緒、家庭與安全感', Mercury: '思考、學習與溝通', Venus: '感情、人際與金錢價值', Mars: '行動、事業衝勁與體力', Jupiter: '成長、信念與機會', Saturn: '責任、結構與長期目標', Uranus: '自由與改變', Neptune: '理想與心靈', Pluto: '權力、深層轉化', Ascendant: '自我形象與生活狀態', Midheaven: '事業方向與社會角色' };
const HOUSE_DOMAIN = ['', '自我與身體', '金錢與資源', '學習與手足', '家庭與根基', '創作與戀愛', '工作與健康', '伴侶與合作', '共同資源與深層連結', '遠行與信念', '事業與名聲', '朋友與群體', '休養與內在'];
const MOVER_NATURE: Record<string, Nature> = { Uranus: 'breakthrough', Pluto: 'transformation', Neptune: 'dissolution', Saturn: 'restructure', Jupiter: 'expansion', Mars: 'drive', Venus: 'relationship', Mercury: 'mind', Moon: 'emotional', Sun: 'identity', Ascendant: 'new_chapter', Midheaven: 'new_chapter' };
const TRANSIT_WEIGHT: Record<string, number> = { Pluto: 5, Uranus: 4.8, Neptune: 4.4, Saturn: 4.2, Jupiter: 2.6 };
const PROGRESSION_WEIGHT: Record<string, number> = { Sun: 4.4, Mars: 3.2, Venus: 3, Mercury: 2.8, Moon: 2.2 };
const ARC_WEIGHT: Record<string, number> = { Sun: 4, Moon: 4, Ascendant: 4, Midheaven: 4, Mars: 3.6, Saturn: 3.6, Uranus: 3.6, Pluto: 3.6 };
const TARGET_WEIGHT: Record<string, number> = { Sun: 1, Moon: 1, Ascendant: 1, Midheaven: 1, Mercury: .78, Venus: .78, Mars: .78, Jupiter: .62, Saturn: .62, Uranus: .45, Neptune: .45, Pluto: .45 };
const ASPECT_WEIGHT: Record<string, number> = { conjunction: 1, opposition: .92, square: .9, trine: .58, sextile: .45 };
const CYCLES: Record<string, string> = {
  'Jupiter-conjunction': '木星回歸', 'Saturn-conjunction': '土星回歸', 'Saturn-opposition': '土星對分', 'Saturn-square': '土星四分',
  'Uranus-conjunction': '天王星回歸', 'Uranus-opposition': '天王星對分（中年轉折）', 'Uranus-square': '天王星四分', 'Neptune-square': '海王星四分', 'Pluto-square': '冥王星四分',
};
export const SCORING_NOTE = '事件強度＝推動星體權重 × 本命點權重 × 相位權重，再依逆行重複觸發與停滯微調，換算為 1–5 級。推動星體：冥王星 5、天王星 4.8、海王星 4.4、土星 4.2、木星 2.6；推運太陽 4.4、推運火金水 2.8–3.2、推運月亮 2.2；太陽弧日月軸點 4、其他 3.2–3.6。本命點：日月與上升天頂 1、水金火 0.78、木土 0.62、天海冥 0.45（人生週期例外 0.95）。相位：合 1、沖 0.92、刑 0.9、拱 0.58、六合 0.45。推運月相、換座、換宮與停滯另有固定權重。月強度＝當月影響中、二級以上事件的貢獻（精確落在當月者全額，其餘 0.45 倍），由大到小依 1、½、¼、⅛ 加權相加，同月每多一套技法出現三級以上的精確事件再加 8%；連續偏高的月份合併為轉折窗口，窗口級數取峰值月份。';

export const levelOf = (score: number) => score >= 4.3 ? 5 : score >= 3.5 ? 4 : score >= 2.7 ? 3 : score >= 1.9 ? 2 : 1;
/** Monthly intensity → level (a window takes the level of its peak month). */
export const monthLevel = (intensity: number) => intensity >= 8 ? 5 : intensity >= 6.8 ? 4 : intensity >= 5.6 ? 3 : intensity >= 4 ? 2 : intensity > 0 ? 1 : 0;
/** Strongest contribution counts in full, then ½, ¼, ⅛: confluence matters, a pile of small hits does not. */
const MONTH_DECAY = [1, .5, .25, .125];
const WINDOW_THRESHOLD = 5.6;
/** Each extra technique with a strong exact hit in the same month adds 8 %. */
const CONFLUENCE = .08;
const iso = (ms: number) => new Date(Math.round(ms)).toISOString();
const unique = (values: number[]) => values.sort((a, b) => a - b).filter((t, i, a) => !i || t - a[i - 1] > 500);
const round2 = (n: number) => Math.round(n * 100) / 100;

function root(fn: (t: number) => number, a: number, b: number) {
  let fa = fn(a);
  const fb = fn(b);
  if (Math.abs(fa) < EPS) return a;
  if (Math.abs(fb) < EPS) return b;
  for (let n = 0; n < 60 && b - a > 1000; n++) {
    const mid = (a + b) / 2, fm = fn(mid);
    if (Math.abs(fm) < EPS) return mid;
    if (fa * fm <= 0) b = mid; else { a = mid; fa = fm; }
  }
  return (a + b) / 2;
}

/** Same partition idea as the monthly/yearly scanner: grid + refined stations give monotonic arcs,
 * on which both ±orb boundaries and the exact angle are solved. */
function scan(position: (t: number) => Pos, targets: Target[], defs: [string, number][], start: number, end: number, step: number, orb = ORB) {
  const grid: number[] = [start];
  for (let t = start + step; t < end; t += step) grid.push(t);
  grid.push(end);
  const stations: number[] = [];
  for (let i = 0; i < grid.length - 1; i++) {
    const a = position(grid[i]).speed, b = position(grid[i + 1]).speed;
    if (a * b < 0) stations.push(root(t => position(t).speed, grid[i], grid[i + 1]));
  }
  const samples = unique([...grid, ...stations]);
  const contacts: Contact[] = [];
  for (const target of targets) for (const [aspect, angle] of defs) {
    for (const branch of angle === 0 || angle === 180 ? [angle] : [angle, -angle]) {
      const delta = (t: number) => signed(position(t).lon - target.longitude - branch);
      const exact: number[] = [], cuts: number[] = [start, end];
      for (let i = 0; i < samples.length - 1; i++) {
        const a = samples[i], b = samples[i + 1], da = delta(a), db = delta(b);
        if (Math.abs(da - db) > 180) continue;
        for (const level of [-orb, 0, orb]) {
          if ((da - level) * (db - level) <= 0 || Math.abs(da - level) < EPS || Math.abs(db - level) < EPS) {
            const t = root(t => delta(t) - level, a, b);
            if (level === 0) exact.push(t); else cuts.push(t);
          }
        }
      }
      const boundaries = unique(cuts), windows: { a: number; b: number }[] = [];
      for (let i = 0; i < boundaries.length - 1; i++) {
        const a = boundaries[i], b = boundaries[i + 1];
        if (Math.abs(delta((a + b) / 2)) > orb + EPS) continue;
        const last = windows.at(-1);
        if (last && Math.abs(last.b - a) <= 1000) last.b = b; else windows.push({ a, b });
      }
      for (const { a, b } of windows) {
        const hits = unique(exact).filter(t => t >= a - 1000 && t <= b + 1000 && t >= start && t < end);
        const candidates = hits.length ? hits : [a, Math.min(b, end - 1), ...stations.filter(t => t >= a && t < b)];
        const closest = candidates.reduce((best, t) => Math.abs(delta(t)) < Math.abs(delta(best)) ? t : best);
        contacts.push({ target: target.body, aspect, branch, a, b, exact: hits, closest, orb: Math.abs(delta(closest)), pos: position(closest), from: a === start && Math.abs(delta(start - DAY)) <= orb, after: b === end && Math.abs(delta(end)) <= orb });
      }
    }
  }
  return { contacts, stations: stations.filter(t => t > start && t < end) };
}

export async function calculateTimelineWithEngine(engine: Engine, natal: Chart, request: TimelineRequest, options: Options = {}): Promise<LifeTimeline> {
  const { startYear, years, timezone } = request;
  if (!Number.isInteger(years) || years < 1 || years > 100) throw new Error('觀察年數請介於 1 至 100 年。');
  if (!Number.isInteger(startYear) || startYear < 1900 || startYear + years - 1 > 2100) throw new Error('觀察區間需落在 1900 至 2100 年。');
  const first = periodRange({ mode: 'yearly', year: startYear, month: 1, timezone });
  const last = periodRange({ mode: 'yearly', year: startYear + years - 1, month: 1, timezone });
  const birth = Date.parse(natal.metadata.utc), requestedStart = Date.parse(first.start), end = Date.parse(last.end_exclusive);
  const start = Math.max(requestedStart, birth + DAY);
  if (start >= end) throw new Error('觀察區間早於出生日期，請選擇出生後的年份。');
  const unknownTime = natal.metadata.local_time === null;
  const check = () => { if (options.signal?.aborted) throw new DOMException('已取消計算', 'AbortError'); };
  const pause = async () => { check(); await new Promise<void>(resolve => setTimeout(resolve, 0)); check(); };
  const report = (p: number) => options.onProgress?.(Math.min(99, Math.round(p)));
  const targets = natalTargets(natal);
  const cusps = natal.chart_data.house_cusps?.map(h => h.absolute_degree);
  const natalLon = (body: string) => targets.find(t => t.body === body)?.longitude ?? natal.chart_data.placements.find(p => p.body === body)!.absolute_degree;
  const ephemeris = (planet: number) => {
    const cache = new Map<number, Pos>();
    return (ms: number) => {
      const key = Math.round(ms), saved = cache.get(key);
      if (saved) return saved;
      const p = engine.calculatePosition(engine.dateToJulianDay(new Date(key)), planet, 4 | 256);
      if (!Number.isFinite(p.longitude) || !Number.isFinite(p.longitudeSpeed)) throw new Error('星曆計算未完成，請重新計算。');
      const value = { lon: p.longitude, speed: p.longitudeSpeed };
      cache.set(key, value);
      return value;
    };
  };
  const progressedTime = (t: number) => birth + (t - birth) / YEAR_DAYS;
  const progressed = (body: string) => { const eph = ephemeris(BODY_NAMES.indexOf(body)); return (t: number) => eph(progressedTime(t)); };
  const events: TimelineEvent[] = [];
  const motionOf = (p: Pos): TimelineEvent['motion'] => Math.abs(p.speed) < .0001 ? 'stationary' : p.speed < 0 ? 'retrograde' : 'direct';
  const push = (e: Omit<TimelineEvent, 'level'>) => events.push({ ...e, score: round2(e.score), level: levelOf(e.score) });
  const aspectEvent = (technique: Technique, mover: string, c: Contact, base: number, prefix: string) => {
    const cycleKey = technique === 'transit' && mover === c.target ? CYCLES[`${mover}-${c.aspect}`] : undefined;
    const targetWeight = cycleKey ? .95 : TARGET_WEIGHT[c.target] ?? .6;
    const repeat = c.exact.length >= 3 ? 1.12 : c.exact.length === 2 ? 1.06 : 1;
    const station = technique === 'transit' && motionOf(c.pos) === 'stationary' ? 1.1 : 1;
    const nature = MOVER_NATURE[mover] ?? 'identity';
    const title = `${prefix}${BODY_ZH[mover]} ${ASPECT_ZH[c.aspect]} 本命${BODY_ZH[c.target]}`;
    push({
      id: `${technique}-${mover}-${c.target}-${c.aspect}-${c.branch}-${Math.round(c.a)}`, technique, kind: 'aspect', mover, target: c.target, aspect: c.aspect,
      start: iso(c.a), end: iso(c.b), peak: iso(c.closest), exact_times: c.exact.map(iso), min_orb: round2(c.orb),
      continues_from_before: c.from, continues_after: c.after,
      position: zodiac(c.pos.lon), ...(cusps ? { natal_house: houseOf(c.pos.lon, cusps) } : {}), motion: motionOf(c.pos),
      ...(cycleKey ? { cycle: cycleKey } : {}), nature, score: base * targetWeight * ASPECT_WEIGHT[c.aspect] * repeat * station,
      title: cycleKey ? `${cycleKey}（${title}）` : title,
      summary: `${NATURE_TEXT[nature]}；牽動「${DOMAIN_ZH[c.target]}」。`,
    });
  };

  // 1. Outer-planet transits: daily grid is ample for Jupiter–Pluto (≤ 0.25°/day).
  for (let i = 0; i < TIMELINE_TRANSIT_BODIES.length; i++) {
    const body = TIMELINE_TRANSIT_BODIES[i];
    const { contacts } = scan(ephemeris(BODY_NAMES.indexOf(body)), targets, ALL_ASPECTS, start, end, DAY);
    for (const c of contacts) aspectEvent('transit', body, c, TRANSIT_WEIGHT[body], '行運');
    report((i + 1) / TIMELINE_TRANSIT_BODIES.length * 60);
    await pause();
  }

  // 2. Secondary progressions. A real week moves the progressed Moon ≈ 0.25°, so a weekly grid is safe.
  const progressedBodies = unknownTime ? PROGRESSED_BODIES.filter(b => b !== 'Moon') : PROGRESSED_BODIES;
  for (const body of progressedBodies) {
    const pos = progressed(body);
    const { contacts, stations } = scan(pos, targets.filter(t => t.body !== body), ALL_ASPECTS, start, end, 7 * DAY);
    for (const c of contacts) aspectEvent('progression', body, c, PROGRESSION_WEIGHT[body], '推運');
    if (body === 'Sun' || body === 'Moon') {
      const signs = scan(pos, SIGNS.map((_, i) => ({ body: String(i), longitude: i * 30 })), [['conjunction', 0]], start, end, 7 * DAY).contacts;
      for (const c of signs) for (const t of c.exact) {
        const sign = Number(c.target), score = body === 'Sun' ? 3.4 : 1.6;
        push({ id: `progression-${body}-sign-${sign}-${Math.round(t)}`, technique: 'progression', kind: 'sign', mover: body, sign: SIGNS[sign], start: iso(t), end: iso(t), peak: iso(t), exact_times: [iso(t)], continues_from_before: false, continues_after: false, position: zodiac(sign * 30), nature: body === 'Sun' ? 'new_chapter' : 'emotional', score, title: `推運${BODY_ZH[body]}進入${SIGN_ZH[sign]}座`, summary: body === 'Sun' ? `約三十年一次的換座，人生重心與做事風格換檔，${NATURE_TEXT.new_chapter}。` : '約兩年半一次，生活節奏與情感需求換一種調性。' });
      }
      if (cusps) {
        const houses = scan(pos, cusps.map((lon, i) => ({ body: String(i + 1), longitude: lon })), [['conjunction', 0]], start, end, 7 * DAY).contacts;
        for (const c of houses) for (const t of c.exact) {
          const house = Number(c.target), angular = [1, 4, 7, 10].includes(house);
          const score = body === 'Sun' ? (angular ? 3.6 : 3) : (angular ? 2.6 : 1.8);
          push({ id: `progression-${body}-house-${house}-${Math.round(t)}`, technique: 'progression', kind: 'house', mover: body, house, start: iso(t), end: iso(t), peak: iso(t), exact_times: [iso(t)], continues_from_before: false, continues_after: false, position: zodiac(pos(t).lon), nature: body === 'Sun' ? 'new_chapter' : 'emotional', score, title: `推運${BODY_ZH[body]}進入第 ${house} 宮`, summary: `接下來幾年的注意力移向「${HOUSE_DOMAIN[house]}」${angular ? '，這是四個角宮之一，變化較容易被看見' : ''}。` });
        }
      }
    }
    if (['Mercury', 'Venus', 'Mars'].includes(body)) for (const t of stations) {
      const after = pos(t + 30 * DAY).speed, score = { Mercury: 2.6, Venus: 3, Mars: 3.4 }[body]!;
      push({ id: `progression-${body}-station-${Math.round(t)}`, technique: 'progression', kind: 'station', mover: body, start: iso(t), end: iso(t), peak: iso(t), exact_times: [iso(t)], continues_from_before: false, continues_after: false, position: zodiac(pos(t).lon), motion: 'stationary', nature: MOVER_NATURE[body], score, title: `推運${BODY_ZH[body]}${after < 0 ? '轉逆行' : '轉順行'}`, summary: `${DOMAIN_ZH[body]}的方向${after < 0 ? '轉向內省、重新檢討' : '由內省轉為向外推進'}，影響會延續多年。` });
    }
    report(60 + (progressedBodies.indexOf(body) + 1) / progressedBodies.length * 25);
    await pause();
  }
  if (!unknownTime) {
    const sun = progressed('Sun'), moon = progressed('Moon');
    const elongation = (t: number) => { const s = sun(t), m = moon(t); return { lon: normalize(m.lon - s.lon), speed: m.speed - s.speed }; };
    const { contacts } = scan(elongation, [{ body: 'phase', longitude: 0 }], [['conjunction', 0], ['square', 90], ['opposition', 180]], start, end, 7 * DAY);
    for (const c of contacts) for (const t of c.exact) {
      const phase = c.branch === 0 ? 'new' : c.branch === 180 ? 'full' : c.branch === 90 ? 'first_quarter' : 'last_quarter';
      const info = { new: ['推運新月', 4, 'new_chapter', '約三十年週期的起點，舊階段結束、新的人生主題播種'], first_quarter: ['推運上弦月', 3, 'drive', '新主題遇到第一次考驗，需要做出決定、付諸行動'], full: ['推運滿月', 3.8, 'culmination', '約十五年前播下的種子開花結果，也是看清關係與方向的時刻'], last_quarter: ['推運下弦月', 3, 'restructure', '整理、淘汰不再適合的部分，為下一個週期騰出空間'] }[phase] as [string, number, Nature, string];
      const where = zodiac(moon(t).lon);
      push({ id: `progression-lunation-${phase}-${Math.round(t)}`, technique: 'progression', kind: 'lunation', mover: 'Moon', target: 'Sun', phase, start: iso(t), end: iso(t), peak: iso(t), exact_times: [iso(t)], continues_from_before: false, continues_after: false, position: where, ...(cusps ? { natal_house: houseOf(where.absolute_degree, cusps) } : {}), nature: info[2], score: info[1], title: `${info[0]}（${SIGN_ZH[SIGNS.indexOf(where.sign)]}座）`, summary: `${info[3]}${cusps ? `；舞台在「${HOUSE_DOMAIN[houseOf(where.absolute_degree, cusps)]}」` : ''}。` });
    }
  }
  report(88);
  await pause();

  // 3. Solar arc directions: every natal point advances by the progressed Sun's arc; hard aspects only.
  const progSun = progressed('Sun'), natalSun = natalLon('Sun');
  for (const mover of targets) {
    const directed = (t: number) => ({ lon: normalize(mover.longitude + normalize(progSun(t).lon - natalSun)), speed: 1 });
    const { contacts } = scan(directed, targets.filter(t => t.body !== mover.body), HARD_ASPECTS, start, end, 14 * DAY);
    for (const c of contacts) aspectEvent('solar_arc', mover.body, c, ARC_WEIGHT[mover.body] ?? 3.2, '太陽弧');
  }
  report(96);
  await pause();

  events.sort((a, b) => a.peak.localeCompare(b.peak) || b.score - a.score || a.id.localeCompare(b.id));

  // Monthly intensity in the observation timezone.
  const months: TimelineMonth[] = [], monthRanges: { key: string; a: number; b: number }[] = [];
  for (let y = startYear; y < startYear + years; y++) for (let m = 1; m <= 12; m++) {
    const r = periodRange({ mode: 'monthly', year: y, month: m, timezone }), a = Date.parse(r.start), b = Date.parse(r.end_exclusive);
    if (b <= start) continue;
    monthRanges.push({ key: `${y}-${String(m).padStart(2, '0')}`, a, b });
  }
  const parsed = events.map(e => ({ e, a: Date.parse(e.start), b: Date.parse(e.end), peak: Date.parse(e.peak), hits: (e.exact_times.length ? e.exact_times : [e.peak]).map(Date.parse) }));
  const monthEvents = new Map<string, typeof parsed>();
  for (const r of monthRanges) {
    let exactCount = 0;
    const list: typeof parsed = [], contributions: number[] = [], techniques = new Set<Technique>();
    for (const p of parsed) {
      const hit = p.hits.some(t => t >= r.a && t < r.b);
      const active = hit || (p.a < r.b && p.b >= r.a);
      if (!active) continue;
      list.push(p);
      if (p.e.level >= 2) contributions.push(p.e.score * (hit ? 1 : .45));
      if (hit && p.e.level >= 3) techniques.add(p.e.technique);
      exactCount += p.e.exact_times.filter(t => { const x = Date.parse(t); return x >= r.a && x < r.b; }).length;
    }
    contributions.sort((a, b) => b - a);
    const intensity = contributions.slice(0, 4).reduce((sum, c, k) => sum + c * MONTH_DECAY[k], 0) * (1 + CONFLUENCE * Math.max(0, techniques.size - 1));
    monthEvents.set(r.key, list);
    months.push({ month: r.key, intensity: round2(intensity), level: monthLevel(intensity), exact_count: exactCount });
  }

  // Windows: runs of months above the threshold; up to two quiet months inside a run (retrograde passes) are bridged.
  const windows: TimelineWindow[] = [];
  let i = 0;
  while (i < months.length) {
    if (months[i].intensity < WINDOW_THRESHOLD) { i++; continue; }
    let j = i;
    const above = (k: number) => k < months.length && months[k].intensity >= WINDOW_THRESHOLD;
    while (above(j + 1) || above(j + 2) || above(j + 3)) j += above(j + 1) ? 1 : above(j + 2) ? 2 : 3;
    const span = months.slice(i, j + 1), peak = span.reduce((a, b) => b.intensity > a.intensity ? b : a);
    const inWindow = new Map<string, TimelineEvent>();
    const exactInWindow = new Set<string>();
    for (const m of span) for (const p of monthEvents.get(m.month)!) {
      const r = monthRanges.find(x => x.key === m.month)!;
      const hit = p.hits.some(t => t >= r.a && t < r.b);
      if (hit) exactInWindow.add(p.e.id);
      if (hit || p.e.level >= 3) inWindow.set(p.e.id, p.e);
    }
    const list = [...inWindow.values()].sort((a, b) => b.score - a.score);
    const strong = list.filter(e => e.level >= 3 && exactInWindow.has(e.id));
    const techniques = [...new Set(strong.map(e => e.technique))] as Technique[];
    const natureScore = new Map<Nature, number>();
    for (const e of list) natureScore.set(e.nature, (natureScore.get(e.nature) ?? 0) + e.score);
    const natures = [...new Set([...(list[0] ? [list[0].nature] : []), ...[...natureScore.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n)])].slice(0, 3);
    const domains = [...new Set(list.slice(0, 6).map(e => e.target ? DOMAIN_ZH[e.target] : e.house ? HOUSE_DOMAIN[e.house] : DOMAIN_ZH[e.mover]).filter(Boolean))].slice(0, 3) as string[];
    const level = monthLevel(peak.intensity);
    windows.push({ id: `window-${span[0].month}`, start_month: span[0].month, end_month: span.at(-1)!.month, peak_month: peak.month, level, peak_intensity: peak.intensity, techniques, natures, domains, event_ids: list.map(e => e.id), headline: list[0]?.title ?? '' });
    i = j + 1;
  }

  const warnings = [...natal.metadata.warnings];
  if (unknownTime) warnings.push('出生時間未知：已排除推運月亮、推運月相、本命月亮、上升、天頂與宮位；太陽弧與推運日期可能前後偏差數個月。');
  else warnings.push('次限推運與太陽弧對出生時間很敏感：出生時間差 4 分鐘，推運軸點約差 1 年；推運月亮的日期約差數週。');
  if (start > requestedStart) warnings.push('觀察區間包含出生前日期，僅計算出生以後。');
  report(100);
  return {
    reading_type: 'life_timeline', tradition_mode: natal.tradition_mode, tone: 'practical', language: 'zh-TW',
    user_question: natal.user_question && natal.user_question !== DEFAULT_INPUT.question ? natal.user_question : '請依時間順序，白話說明這段期間的人生轉折點、變化幅度與可以怎麼準備。',
    natal,
    timeline: { start_year: startYear, end_year: startYear + years - 1, timezone, calculated_start: iso(start), end_exclusive: iso(end), techniques: ['transit', 'progression', 'solar_arc'], orb: ORB, events, windows, months, scoring: SCORING_NOTE },
    metadata: { version: VERSION, method: 'Swiss Ephemeris / Moshier; tropical geocentric. Transits: Jupiter–Pluto to natal planets and angles, five major aspects, daily grid with refined stations. Secondary progressions: day-for-a-year (365.24219 d), progressed Sun–Mars to natal points, progressed Sun/Moon sign and house ingresses, progressed lunation phases, progressed Mercury/Venus/Mars stations. Solar arc: progressed Sun minus natal Sun added to every natal point; conjunction, square, opposition only. All aspects 1° orb with exact-angle roots. Scores are rule-weighted emphasis, not a prediction of events.', warnings },
  };
}
export async function calculateTimeline(natal: Chart, request: TimelineRequest, options: Options = {}) {
  return calculateTimelineWithEngine(await getEngine(), natal, request, options);
}

export function timelinePrompt(t: LifeTimeline) {
  return `請依下方本命盤與「人生轉折時間軸」資料，以繁體中文、白話說明 ${t.timeline.start_year}–${t.timeline.end_year} 年的人生變化時間點與變化幅度。先列出強度最高的三到五個轉折窗口（附年份月份與 1–5 級強度），說明各自可能牽動的生活領域、變化的性質，以及可以如何準備；再依時間順序簡述其他窗口。強度是依推運技法加權的參考值，不是吉凶分數；多套技法同時指向同一段時間時，變化通常較明顯。請把占星象徵與實際生活分開，不保證事件發生，尊重出生時間的不確定性。\n\n${JSON.stringify(t, null, 2)}`;
}
