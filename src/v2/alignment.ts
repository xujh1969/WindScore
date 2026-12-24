import { buildTimeline, timelineTicks } from './timeline';
import { secToBeat, tempoCurveFromScore, validWarp } from './tempo';
import { TICKS_PER_BEAT as TPQ } from './ticks';
import type { Score } from './types';

export function scoreGuide(score: Score, duration: number) {
  const timeline = buildTimeline(score);
  const totalTicks = timelineTicks(timeline);
  const count = totalTicks / TPQ;
  const notes = timeline.filter(n => n.midi !== null).map(n => ({
    startTick: n.startTick, endTick: n.endTick, midi: n.midi!,
  }));
  let bpm = score.meta.bpm;
  const curve = (initial: number) => tempoCurveFromScore(score.events, initial, count)?.beatTimes
    ?? Array.from({ length: Math.ceil(count) + 1 }, (_, i) => i * 60 / initial);
  let times = curve(bpm);
  // Older versions overwrote the header only. Test the next section's rate without editing the document.
  for (const event of score.events) {
    if (event.kind !== 'barline' || !event.bpmAfter) continue;
    if (Math.abs(Math.log2(event.bpmAfter / bpm)) > .8) {
      const candidate = curve(event.bpmAfter);
      if (Math.abs(candidate[candidate.length - 1] - duration) < Math.min(duration * .02, Math.abs(times[times.length - 1] - duration))) {
        bpm = event.bpmAfter;
        times = candidate;
      }
    }
    break;
  }
  return { notes, totalTicks, times, bpm };
}

interface AlignmentFile {
  format: string;
  version: number;
  audio: { sha256: string; durationSec: number }[];
  score: { ticksPerQuarter: number; totalTicks: number };
  beats: { beat: number; timeSec: number }[];
  notes: { scoreTick: number; endTick: number; midi: number; startSec: number; endSec: number; source: string }[];
}

export async function readAlignment(text: string, score: Score, audio: File[], duration: number) {
  const data: AlignmentFile = JSON.parse(text);
  if (data?.format !== 'windscore-alignment' || data.version !== 1 || !Array.isArray(data.audio)
    || !Array.isArray(data.beats) || !Array.isArray(data.notes)) throw new Error('请选择 WindScore v1 对拍 JSON');
  const guide = scoreGuide(score, duration);
  if (data.score?.ticksPerQuarter !== TPQ || data.score.totalTicks !== guide.totalTicks ||
    !guide.notes.length || data.notes.length !== guide.notes.length || data.notes.some((n, i) => {
      const ref = guide.notes[i];
      return !n || n.scoreTick !== ref.startTick || n.endTick !== ref.endTick || n.midi !== ref.midi;
    })) throw new Error('对拍文件与当前乐谱的音符或时值不一致');
  if (!audio.length || !globalThis.crypto?.subtle) throw new Error('请在桌面版或安全网页中载入配套音频');
  for (const file of audio) {
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    if (!data.audio.some(a => a?.sha256 === hash && Number.isFinite(a.durationSec) && Math.abs(a.durationSec - duration) < .2))
      throw new Error('对拍文件与音频不匹配，请检查录音版本和分轨');
  }
  const beatTimes = data.beats.map(b => b?.timeSec);
  const last = beatTimes.length - 1;
  if (last !== Math.ceil(guide.totalTicks / TPQ) || last < 1 || beatTimes.some((t, i) =>
    !Number.isFinite(t) || data.beats[i].beat !== i || t < -3 || t > duration + 3 ||
    (i && (t <= beatTimes[i-1] || t - beatTimes[i-1] > 6)))) throw new Error('对拍文件的拍点时间无效');
  const grid = { kind: 'curve' as const, scoreOriginBeat: 0, beatTimes };
  const points = new Map(beatTimes.map((_, i) => [i, i]));
  let matched = 0;
  for (const n of data.notes) {
    const b = n.scoreTick / TPQ;
    if (!Number.isFinite(n.startSec) || !Number.isFinite(n.endSec) || n.endSec <= n.startSec ||
      n.endSec > duration + 3) throw new Error('音符定位时间无效');
    if (n.source === 'observed' || n.source === 'onset') {
      if (b > 0) points.set(b, secToBeat(grid, n.startSec));
      matched++;
    }
  }
  const noteWarp = [...points].sort((a, b) => a[0] - b[0]);
  if (!validWarp(noteWarp, last)) throw new Error('音符定位与拍点冲突');
  const bpm = Math.round(last * 6000 / (beatTimes[last] - beatTimes[0])) / 100;
  return { draft: { bpm, phaseSec: beatTimes[0], originBeat: 0, beatTimes, noteWarp }, matched };
}
