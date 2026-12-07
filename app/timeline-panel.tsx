import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Check, ChevronDown, Copy, FileJson, Info, LoaderCircle, Milestone, Printer, Sparkles, X } from 'lucide-react';
import { BODY_ZH, fileSlug, formatPosition, type Chart, type FormInput } from '../lib/astrology';
import { calculateTimeline, NATURE_TEXT, NATURE_ZH, TECHNIQUE_ZH, timelinePrompt, type LifeTimeline, type TimelineEvent, type TimelineWindow } from '../lib/timeline';

type Props = { form: FormInput; natal: Chart | null; natalBusy: boolean; calculateNatal: () => Promise<Chart | null> };
const ZONES = ['Asia/Taipei', 'Asia/Hong_Kong', 'Asia/Shanghai', 'Asia/Tokyo', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney', 'UTC'];
const THIS_YEAR = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric' }).format(new Date()));
const SPANS: [string, string][] = [['5', '5 年'], ['10', '10 年'], ['20', '20 年'], ['30', '30 年'], ['life', '一生（出生至 90 歲）']];
const LEVEL_COLORS = ['#f1f2ec', '#e3e8da', '#cbd6bd', '#a9b98f', '#c49a5a', '#a8643f'];
const LEVEL_WORDS = ['', '輕微', '溫和', '明顯', '強烈', '重大'];
const monthText = (m: string) => `${m.slice(0, 4)} 年 ${Number(m.slice(5, 7))} 月`;
const rangeText = (w: TimelineWindow) => w.start_month === w.end_month ? monthText(w.start_month) : `${monthText(w.start_month)} — ${w.start_month.slice(0, 4) === w.end_month.slice(0, 4) ? `${Number(w.end_month.slice(5, 7))} 月` : monthText(w.end_month)}`;
function save(t: LifeTimeline) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(t, null, 2)], { type: 'application/json;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = `${fileSlug(t.natal.metadata.name)}_timeline_${t.timeline.start_year}-${t.timeline.end_year}.json`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
}
function Level({ level }: { level: number }) {
  return <span className="level-dots" aria-label={`強度 ${level} 級（共 5 級）`} title={`強度 ${level}／5`}>{[1, 2, 3, 4, 5].map(i => <i key={i} style={{ background: i <= level ? LEVEL_COLORS[Math.max(3, level)] : undefined }}/>)}</span>;
}

export default function TimelinePanel({ form, natal, natalBusy, calculateNatal }: Props) {
  const [startYear, setStartYear] = useState(String(THIS_YEAR)), [span, setSpan] = useState('10'), [timezone, setTimezone] = useState('Asia/Taipei');
  const [result, setResult] = useState<LifeTimeline | null>(null), [resultKey, setResultKey] = useState('');
  const [running, setRunning] = useState(false), [progress, setProgress] = useState(0), [error, setError] = useState('');
  const [minLevel, setMinLevel] = useState(3), [focusYear, setFocusYear] = useState<number | null>(null);
  const [copied, setCopied] = useState(false), [fallback, setFallback] = useState(false);
  const controller = useRef<AbortController | null>(null), dialog = useRef<HTMLDialogElement>(null);
  const key = JSON.stringify({ startYear, span, timezone, form });
  const currentKey = useRef(key); currentKey.current = key;
  const dirty = !!result && key !== resultKey;
  useEffect(() => { controller.current?.abort(); setRunning(false); setError(''); setCopied(false); setFallback(false); return () => controller.current?.abort(); }, [key]);
  useEffect(() => { if (fallback) dialog.current?.showModal(); else dialog.current?.close(); }, [fallback]);
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(false), 4000); return () => clearTimeout(t); }, [copied]);

  async function run() {
    controller.current?.abort(); const task = new AbortController(); controller.current = task;
    setError(''); setRunning(true); setProgress(0); setCopied(false); setFocusYear(null);
    try {
      const updated = await calculateNatal();
      if (!updated) throw new Error('請先修正左側出生資料，再計算人生轉折。');
      if (task.signal.aborted) return;
      const birthYear = Number(updated.metadata.local_date.slice(0, 4));
      const first = span === 'life' ? birthYear : Number(startYear);
      const years = span === 'life' ? Math.min(91, 2100 - birthYear + 1) : Math.min(Number(span), 2100 - first + 1);
      const t = await calculateTimeline(updated, { startYear: first, years, timezone: timezone.trim() }, { signal: task.signal, onProgress: setProgress });
      if (task.signal.aborted || currentKey.current !== key) return;
      setResult(t); setResultKey(key);
    } catch (e) {
      if (!task.signal.aborted) setError(e instanceof Error ? e.message : '計算未完成，請再試一次。');
    } finally { if (controller.current === task) setRunning(false); }
  }
  async function copy() {
    if (!result || dirty) return;
    try { await navigator.clipboard.writeText(timelinePrompt(result)); setCopied(true); } catch { setFallback(true); }
  }

  const byId = useMemo(() => new Map((result?.timeline.events ?? []).map(e => [e.id, e])), [result]);
  const years = useMemo(() => {
    if (!result) return [];
    const rows = new Map<number, (typeof result.timeline.months[number] | null)[]>();
    for (const m of result.timeline.months) {
      const y = Number(m.month.slice(0, 4));
      if (!rows.has(y)) rows.set(y, Array(12).fill(null));
      rows.get(y)![Number(m.month.slice(5, 7)) - 1] = m;
    }
    return [...rows.entries()];
  }, [result]);
  const windows = useMemo(() => (result?.timeline.windows ?? []).filter(w => w.level >= minLevel && (focusYear === null || (Number(w.start_month.slice(0, 4)) <= focusYear && Number(w.end_month.slice(0, 4)) >= focusYear))), [result, minLevel, focusYear]);
  const top = useMemo(() => [...(result?.timeline.windows ?? [])].sort((a, b) => b.level - a.level || b.peak_intensity - a.peak_intensity).slice(0, 3).sort((a, b) => a.start_month.localeCompare(b.start_month)), [result]);
  const date = (iso: string) => new Intl.DateTimeFormat('zh-TW', { timeZone: result?.timeline.timezone ?? 'Asia/Taipei', year: 'numeric', month: 'numeric', day: 'numeric' }).format(new Date(iso));
  const usable = !!result && !dirty && !running;

  function eventRow(e: TimelineEvent) {
    const when = e.exact_times.length > 1 ? e.exact_times.map(date).join('、') : date(e.peak);
    return <li key={e.id} className="tl-event"><div className="tl-event-top"><span className={`tech-chip tech-${e.technique}`}>{TECHNIQUE_ZH[e.technique]}</span><strong>{e.title}</strong><Level level={e.level}/></div>
      <p>{e.summary}</p>
      <p className="event-meta">{e.kind === 'aspect' ? (e.exact_times.length ? `精確：${when}` : `最接近：${date(e.peak)}（容許度 ${e.min_orb?.toFixed(2)}°）`) : `時間：${when}`}{e.kind === 'aspect' && !e.continues_from_before && !e.continues_after && e.start !== e.end ? ` · 影響期間 ${date(e.start)} — ${date(e.end)}` : ''}{e.position ? ` · ${BODY_ZH[e.mover] ?? ''}${formatPosition(e.position)}` : ''}{e.natal_house ? ` · 本命第 ${e.natal_house} 宮` : ''}{e.motion === 'retrograde' ? ' · 逆行' : ''}</p></li>;
  }

  return <div className={`period-panel${dirty ? ' period-stale' : ''}`}>
    <div className="period-controls chart-card">
      <div className="period-heading"><div><p className="eyebrow">TURNING POINTS OF A LIFE</p><h2>人生轉折<span>什麼時候變、變多大</span></h2></div><Milestone size={25} strokeWidth={1.2} color="#ac935d"/></div>
      <p className="period-intro">交叉比對三套西洋占星推運技法：外行星行運、次限推運、太陽弧。同一段時間被越多技法、越重的星體點到，變化通常越明顯；每段轉折都標出 1–5 級強度與變化性質。</p>
      <form onSubmit={e => { e.preventDefault(); void run(); }}>
        <div className="period-fields">
          <label className="field">觀察範圍<select aria-label="觀察範圍" value={span} onChange={e => setSpan(e.target.value)}>{SPANS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          {span !== 'life' && <label className="field">起始年份<input aria-label="起始年份" type="number" min="1900" max="2100" step="1" value={startYear} required onChange={e => setStartYear(e.target.value)}/></label>}
          <label className="field period-zone">日期顯示時區<input aria-label="日期顯示時區" value={timezone} list="timeline-zones" required onChange={e => setTimezone(e.target.value)} spellCheck={false}/><datalist id="timeline-zones">{ZONES.map(z => <option key={z} value={z}/>)}</datalist></label>
        </div>
        <div className="period-action"><button type="submit" className="primary" disabled={running || natalBusy}>{running ? <LoaderCircle size={16} className="spin"/> : <Sparkles size={16}/>} {running ? `計算中 ${progress}%` : '推算人生轉折'} {!running && <ArrowUpRight size={15}/>}</button><p>會套用左側最新出生資料。<br/>十年約需數秒，一生約需十幾秒。</p>{running && <button type="button" className="text-button" onClick={() => { controller.current?.abort(); setRunning(false); }}>取消計算</button>}</div>
      </form>
      {running && <div className="period-progress" role="progressbar" aria-label="人生轉折計算進度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span style={{ width: `${progress}%` }}/></div>}
      {error && <p className="error-box" role="alert"><Info size={15}/>{error}</p>}
    </div>
    {dirty && <div className="period-dirty" role="status"><Info size={16}/><span>出生資料或觀察範圍已改變，下方是上次結果。請按「推算人生轉折」更新。</span></div>}
    {result ? <div className="period-results" aria-busy={running}>
      <div className="period-result-heading"><div><p className="eyebrow">{result.natal.metadata.name} · {result.natal.metadata.local_date}</p><h2>{result.timeline.start_year}–{result.timeline.end_year} <span>人生轉折時間軸</span></h2><p>{result.timeline.timezone} · 行運＋次限推運＋太陽弧 · 容許度 1°</p></div><span className="system-pill">{result.timeline.windows.length} 段轉折窗口</span></div>
      <p className="period-context">強度是依推運規則加權的參考值，表示「變化的幅度」，不是好壞。可複製完整資料，配合實際經歷深入解讀。</p>

      {top.length > 0 && <div className="theme-grid">{top.map((w, i) => <article className="theme-card" key={w.id}><div className="theme-top"><span>0{i + 1}</span><small>{rangeText(w)}</small></div><h3><Level level={w.level}/> {LEVEL_WORDS[w.level]}轉折 · {w.natures.map(n => NATURE_ZH[n]).join('、')}</h3><p>{NATURE_TEXT[w.natures[0]]}。主要牽動{w.domains.map(d => `「${d}」`).join('')}。</p><div className="theme-house">最重的訊號：{w.headline}{w.techniques.length > 1 ? ` · ${w.techniques.length} 套技法同時指向這段時間` : ''}</div></article>)}</div>}
      {!result.timeline.windows.length && <div className="empty-data"><Milestone size={26}/><h3>這段期間沒有達到門檻的轉折窗口</h3><p>代表相對平穩，不代表沒有任何變化；可在下方熱度圖看各月份的起伏。</p></div>}

      <div className="period-export"><button className="primary" disabled={!usable} onClick={copy}>{copied ? <Check size={15}/> : <Copy size={15}/>} {copied ? '已複製' : '複製轉折解盤資料'}</button><button className="secondary" disabled={!usable} onClick={() => save(result)}><FileJson size={15}/>下載 JSON</button><button className="secondary" disabled={!usable} onClick={() => window.print()}><Printer size={15}/>列印／PDF</button></div>

      <section className="data-card"><div className="period-section-title"><h3>變化幅度熱度圖</h3>{focusYear !== null ? <button className="text-button" onClick={() => setFocusYear(null)}>顯示全部年份 <X size={13}/></button> : <span>點選年份篩選下方窗口</span>}</div>
        <p className="period-section-note">每格是一個月，顏色越深代表當月推運訊號越強。</p>
        <div className="heatmap" role="table" aria-label="每月變化幅度">
          <div className="heat-row heat-head" role="row"><span role="columnheader"/>{Array.from({ length: 12 }, (_, i) => <span role="columnheader" key={i}>{i + 1}</span>)}</div>
          {years.map(([y, cells]) => <div className={`heat-row${focusYear === y ? ' heat-focus' : ''}`} role="row" key={y}><button role="rowheader" aria-pressed={focusYear === y} onClick={() => setFocusYear(focusYear === y ? null : y)}>{y}</button>{cells.map((c, i) => <span role="cell" key={i} className="heat-cell" style={{ background: c ? LEVEL_COLORS[c.level] : 'transparent' }} title={c ? `${monthText(c.month)} · ${c.level ? `${LEVEL_WORDS[c.level]}（${c.level} 級）` : '平穩'} · 強度值 ${c.intensity}` : '不在計算範圍'}/>)}</div>)}
        </div>
        <div className="heat-legend">{[1, 2, 3, 4, 5].map(l => <span key={l}><i style={{ background: LEVEL_COLORS[l] }}/>{l} {LEVEL_WORDS[l]}</span>)}</div>
      </section>

      <section className="transit-timeline data-card"><div className="period-section-title"><h3>{focusYear === null ? '轉折窗口' : `${focusYear} 年的轉折窗口`}</h3><label className="tl-filter">顯示<select aria-label="最低強度" value={minLevel} onChange={e => setMinLevel(Number(e.target.value))}><option value={3}>全部窗口</option><option value={4}>4 級以上</option><option value={5}>只看 5 級</option></select></label></div>
        <p className="period-section-note">連續偏強的月份合併為一段窗口。展開可看組成這段轉折的每個推運事件與精確日期。</p>
        <div className="event-list">{windows.map(w => <article className="event-row tl-window" key={w.id}><div className="event-date"><strong>{w.start_month.slice(0, 4)}</strong><span>{Number(w.start_month.slice(5, 7))} 月起</span></div><div className="event-info">
          <h4><Level level={w.level}/> {rangeText(w)}</h4>
          <p className="tl-chips">{w.natures.map(n => <span key={n} className="nature-chip">{NATURE_ZH[n]}</span>)}{w.techniques.map(t => <span key={t} className={`tech-chip tech-${t}`}>{TECHNIQUE_ZH[t]}</span>)}</p>
          <p className="event-window">{NATURE_TEXT[w.natures[0]]}。牽動{w.domains.map(d => `「${d}」`).join('')}；最強在 {monthText(w.peak_month)}。</p>
          <details><summary>查看 {w.event_ids.filter(id => (byId.get(id)?.level ?? 0) >= 2).length} 個推運事件 <ChevronDown size={12}/></summary><ul className="tl-events">{w.event_ids.map(id => byId.get(id)!).filter(e => e.level >= 2).map(eventRow)}</ul></details>
        </div></article>)}{!windows.length && <p className="empty-events">沒有符合篩選條件的窗口。</p>}</div>
      </section>

      <div className="calculation-note period-method"><Info size={16}/><div>
        <p><strong>三套技法</strong>外行星行運：木星至冥王星對本命行星{result.natal.metadata.local_time === null ? '' : '、上升與天頂'}的五種主要相位（含土星回歸、天王星對分等人生週期）。次限推運：出生後一天代表人生一年，含推運行星相位、推運日月換座{result.natal.metadata.local_time === null ? '' : '換宮、推運月相'}、推運水金火停滯。太陽弧：本命各點依推運太陽移動的弧度前進，只看合、刑、沖。</p>
        <p><strong>強度怎麼算</strong>{result.timeline.scoring}</p>
        {result.metadata.warnings.map((w, i) => <p key={i} className="warning-text">{w}</p>)}
        <p>占星提示用於自我觀察與預先準備，不保證特定事件發生。</p>
      </div></div>
    </div> : <div className="period-empty"><Milestone size={40} strokeWidth={1}/><h3>把人生攤開來看，找出轉彎的地方。</h3><p>{natal ? `沿用「${natal.metadata.name}」的出生資料，` : '確認左側出生資料，'}選擇觀察範圍後，按「推算人生轉折」。</p><p>結果會列出各段轉折窗口的時間、1–5 級強度與變化性質。</p></div>}
    <dialog ref={dialog} className="modal" onCancel={() => setFallback(false)} onClick={e => { if (e.target === e.currentTarget) setFallback(false); }}><button className="modal-close" aria-label="關閉複製視窗" onClick={() => setFallback(false)}><X size={20}/></button><div className="help-content"><h2>手動複製解盤資料</h2><p>瀏覽器未允許直接複製，請選取下方內容後複製。</p><textarea aria-label="人生轉折解盤資料" className="copy-fallback" readOnly value={result ? timelinePrompt(result) : ''} onFocus={e => e.target.select()}/></div></dialog>
  </div>;
}
