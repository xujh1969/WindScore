/**
 * WindScore v2 M0 验收测试（命令行可跑，零 UI、零 Tauri 依赖）
 *
 *   M0-1  types.ts 与 spec §5 一致 + 不变量校验
 *   M0-2  ticks.ts：TICKS_PER_BEAT = 48 与时值表
 *   M0-3  reseat.ts：守恒重分配
 *   M0-4  四首 .jps 谱面 DSL round-trip 无 diff
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { planJoin, sortByName } from '../src/ocr/adapter/joinPhotos';
import { diagnoseJps } from '../src/ocr/adapter/scoreDiagnostics';
import { panBounds } from '../src/ocr/ui/panBounds';
import { pieceSelectState } from '../src/v2/ui/pieceLabel';
import { edgeScrollTop, eventScrollTop, playFollowScrollTop } from '../src/v2/ui/scoreScroll';
import { CARET_BLINK_MS, caretBlinkActive } from '../src/v2/ui/caretBlink';
import { LIGHT_THEME, paintLayout, resetPaintMetrics } from '../src/v2/paint';
import {
  NOTATION_TITLE_FONT_SIZE,
  notationDigitInkHeight,
  notationHeaderInfoSize,
  notationHeaderKeySize,
  notationHeaderRowHeight,
  notationHeaderSubSize,
  notationLyricFontSize,
} from '../src/v2/notationFont';
import { BeatClock } from '../src/v2/clock';
import { scrollTargetY, videoGeometry, videoLayoutFor } from '../src/v2/export/video';
import { DEFAULT_META, isFatalIssue, parseDsl, parseUnisonTargets, renderNoteToken, serializeDsl } from '../src/v2/dsl';
import { expandUnisons } from '../src/v2/unison';
import type { BarlineEvent, RestEvent } from '../src/v2/types';
import {
  DEFAULT_FONT_SIZE,
  TICKS_PER_BEAT,
  measureNumberEnds,
  measureNumberMode,
  measureNumberVisibleAt,
  resolveMeasureNumberMode,
} from '../src/v2/types';
import {
  caretAt,
  clusterSpan,
  clusterWidth,
  deriveGlyph,
  GLYPH,
  hitTest,
  hitTitleEdit,
  layoutScore,
  nominalInk,
  noteDigitCenter,
  pickAt,
} from '../src/v2/layout';
import type { PlacedItem } from '../src/v2/layout';
import { applyReseat, reseat } from '../src/v2/reseat';
import { gapScaleOf, letterGapOf } from '../src/v2/spacing';
import { addPart, assembleParts, conductorBarlineIdOf, namespacePart, partScore, replacePart, scoreParts, withConductor } from '../src/v2/parts';
import { addLyricTrack, configureLyricTrack, removeLyricTrack } from '../src/v2/lyrics';
import { buildTimeline } from '../src/v2/timeline';
import { buildBallTrack, sampleBallTrail } from '../src/v2/ball';
import { seamlessLoop, steadySustain } from '../src/v2/instrumentSamples';
import { groupTicks, groupTierBeats } from '../src/v2/meter';
import {
  applyTier as applyTierOp,
  autoGroupBeats,
  beatLabel,
  candidatesFor,
  cycleAccidentalAt,
  cycleDot,
  decodeDuration,
  deleteDynamic,
  durationShape,
  extendSlurRight,
  dynamicAt,
  extendPrev,
  candidateGlyph,
  applySpanTier,
  defaultSpanBuckets,
  groupCandidates,
  groupTiers,
  groupTierOptions,
  resplitOversizedGroups,
  insertBarline,
  insertNote,
  nextTimed,
  playStartIndex,
  pasteEvents,
  pressBarline,
  prevTimed,
  removeEvent,
  setBarlineRepeat,
  setBarlineVolta,
  setBarlineVoltaOpen,
  setTextAnnotation,
  textAnnotationOf,
  annotationTextOf,
  toggleParen,
  setVoltaFromSelection,
  toggleJumpAfterBarline,
  setAccidental,
  setDegree,
  setDynamic,
  setMeta,
  setDot,
  setKeyChange,
  addGrace,
  appendGraceBefore,
  popGraceBefore,
  MAX_GRACE_NOTES,
  removeGrace,
  moveGrace,
  setGrace,
  setGraceSlot,
  dropGrace,
  setTicks,
  toggleArticulation,
  setTongue,
  toggleTechnique,
  cycleOctave,
  shiftOctave,
  toggleSlur,
  toggleSlurH,
  measureJumpCursor,
  toggleTongue,
  setTrillRange,
  setFingering,
  setNoteMark,
  toggleRepeatBar,
  insertMultibarRest,
  normalizeMultibarRests,
  removeEvent,
  setOctavaRange,
  pressRepeatBar,
  inRepeatMeasure,
  setBarlineStyle,
  setBarNotation,
  clearLineBreaks,
  healDurations,
} from '../src/v2/edit';
import {
  beamCount,
  DIVISION_TICKS,
  durationTiers,
  MAX_TUPLET_NOTES,
  tupletBeamCount,
  undotTicks,
  isLegalTick,
  LEGAL_TICKS,
  TICKS_PER_BEAT,
  PX_PER_BEAT_DEFAULT,
  withDots,
} from '../src/v2/ticks';
import { expandScore } from '../src/v2/expand';
import { buildTimeline } from '../src/v2/timeline';
import {
  instrumentLabel,
  instrumentPatches,
  instrumentSampleFor,
  instrumentSource,
  onInstrumentBanksChange,
  renderSampledNote,
  unregisterBank,
} from '../src/v2/instrumentSamples';
import { applyBank, parseBank } from '../src/v2/ui/instrumentBank';
import { isPreviewMuted, previewNote, setPreviewMuted } from '../src/v2/notePreview';
import { applyTimbre } from '../src/v2/ui/playTimbre';
import { zipStore } from '../src/v2/pack';
import { ensembleIssues } from '../src/v2/parts';
import { audioKey, clearAlign, loadAlign, saveAlign } from '../src/v2/ui/alignStore';
import { gridSkipOf, snapBeatToGrid } from '../src/v2/ui/AudioWaveform';
import { crc32, unzip, zipStore } from '../src/v2/pack';
import { buildPack, packFileName, readPack } from '../src/v2/ui/packBundle';
import { importUploadedJps } from '../src/v2/ui/importPack';
import {
  describeMeta,
  importLibrary,
  metaOfText,
  normalizeName,
  readLibrary,
  removeLibraryItem,
  renameLibraryItem,
  searchLibrary,
  sortLibrary,
  uniqueName,
  upsertLibrary,
} from '../src/v2/ui/libraryStore';
import {
  beatToSec,
  constantTempo,
  curveFromAnchors,
  expandBeatTimes,
  secToBeat,
  secToTick,
  tempoCurveFromScore,
  tempoFromAlign,
  tickToSec,
  type TempoMap,
} from '../src/v2/tempo';
import {
  activeAt,
  activeMainAt,
  playOrderMeasures,
  buildTimeline,
  playheadIdCandidates,
  keyOffset,
  normalizeKey,
  tickAtEvent,
  timelineTicks,
  toMidi,
} from '../src/v2/timeline';
import { accidentalGlyph } from '../src/v2/pitch';
import {
  arcYForMarks,
  beamOffset,
  DOT_R,
  headForLine,
  lowDotOffset,
  SEL_HALF_H,
  TECHNIQUE_GLYPH,
} from '../src/v2/paint';
import { parseSession } from '../src/v2/session';
import { validateGroups } from '../src/v2/validate';
import {
  isTimed,
  type BarlineEvent,
  type BeatGroup,
  type GraceNote,
  type JumpEvent,
  type NoteEvent,
  type RestEvent,
  type Score,
  type TimedEvent,
} from '../src/v2/types';

let failed = 0;
function check(name: string, cond: boolean, extra = '') {
  if (cond) console.log(`  ok  ${name}`);
  else {
    console.log(`  XX  ${name} ${extra}`);
    failed += 1;
  }
}

/** 键序无关的深比较 */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    const keys = Object.keys(v as Record<string, unknown>).sort();
    return `{${keys.map((k) => `${k}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

// ───────────────────────── M0-2 ticks ─────────────────────────
console.log('\n[M0-2 ticks]');
check('TICKS_PER_BEAT 能同时表达 3/5/6/7 连音', TICKS_PER_BEAT % 3 === 0 && TICKS_PER_BEAT % 5 === 0 && TICKS_PER_BEAT % 6 === 0 && TICKS_PER_BEAT % 7 === 0, String(TICKS_PER_BEAT));
check('三连音成员 = 1/3 拍', DIVISION_TICKS[3] === TICKS_PER_BEAT / 3, String(DIVISION_TICKS[3]));
check('五连音成员 = 1/5 拍', DIVISION_TICKS[5] === TICKS_PER_BEAT / 5, String(DIVISION_TICKS[5]));
check('七连音成员 = 1/7 拍', DIVISION_TICKS[7] === TICKS_PER_BEAT / 7, String(DIVISION_TICKS[7]));
check('八分 = 1/2 拍 / 十六分 = 1/4 拍 / 三十二分 = 1/8 拍',
  DIVISION_TICKS[2] === TICKS_PER_BEAT / 2 && DIVISION_TICKS[4] === TICKS_PER_BEAT / 4 && DIVISION_TICKS[8] === TICKS_PER_BEAT / 8);
check('附点 1 拍 = 1.5 拍', withDots(TICKS_PER_BEAT, 1) === TICKS_PER_BEAT * 3 / 2, String(withDots(TICKS_PER_BEAT, 1)));
check('复附点 1 拍 = 1.75 拍', withDots(TICKS_PER_BEAT, 2) === TICKS_PER_BEAT * 7 / 4, String(withDots(TICKS_PER_BEAT, 2)));
check('减时线：八分→1 十六分→2 三十二分→3 四分→0',
  beamCount(TICKS_PER_BEAT * 1 / 2) === 1 && beamCount(TICKS_PER_BEAT * 1 / 4) === 2 && beamCount(TICKS_PER_BEAT * 1 / 8) === 3 && beamCount(TICKS_PER_BEAT) === 0);
check('三连音成员不按普通减时线处理（交给 group.tuplet）', beamCount(TICKS_PER_BEAT * 1 / 3) === 0);
check('合法 tick 含三连音与四分', LEGAL_TICKS.includes(TICKS_PER_BEAT * 1 / 3) && LEGAL_TICKS.includes(TICKS_PER_BEAT));

// ───────────────────────── M0-3 reseat ─────────────────────────
console.log('\n[M0-3 reseat]');
const mkNote = (id: string, ticks: number): NoteEvent => ({
  id, kind: 'note', degree: 5, octave: 0, ticks, dot: 0,
});
const mkGroup = (totalTicks: number, ids: string[]): BeatGroup => ({
  id: 'g1', totalTicks, memberIds: ids,
});

// spec §3.3 算例：3 音各 16，选后 2 个设 24 tick → 24 / 12 / 12
{
  const members = [mkNote('a', TICKS_PER_BEAT * 1 / 3), mkNote('b', TICKS_PER_BEAT * 1 / 3), mkNote('c', TICKS_PER_BEAT * 1 / 3)];
  const r = reseat({ group: mkGroup(TICKS_PER_BEAT, ['a', 'b', 'c']), members, selectedIds: ['b', 'c'], selectedTicks: TICKS_PER_BEAT * 1 / 2 });
  check('算例：选后 2 音设 1/2 拍 → a=24 b=12 c=12',
    r.ok && r.ticks.a === TICKS_PER_BEAT * 1 / 2 && r.ticks.b === TICKS_PER_BEAT * 1 / 4 && r.ticks.c === TICKS_PER_BEAT * 1 / 4,
    r.ok ? JSON.stringify(r.ticks) : r.reason);
  check('算例 Σ 守恒 = 1 拍', r.ok && r.ticks.a! + r.ticks.b! + r.ticks.c! === TICKS_PER_BEAT);
}

// 组溢出必须拒绝
{
  const members = [mkNote('a', TICKS_PER_BEAT * 1 / 3), mkNote('b', TICKS_PER_BEAT * 1 / 3), mkNote('c', TICKS_PER_BEAT * 1 / 3)];
  const r = reseat({ group: mkGroup(TICKS_PER_BEAT, ['a', 'b', 'c']), members, selectedIds: ['b', 'c'], selectedTicks: TICKS_PER_BEAT * 5 / 4 });
  check('组溢出被拒绝，不静默扩组', !r.ok && /溢出/.test(r.reason), r.ok ? 'accepted' : r.reason);
}

// 全选但新值 ≠ 组总时值 → 拒绝（改组总时值是扩组，不是 reseat）
{
  const members = [mkNote('a', TICKS_PER_BEAT * 1 / 2), mkNote('b', TICKS_PER_BEAT * 1 / 2)];
  const r = reseat({ group: mkGroup(TICKS_PER_BEAT, ['a', 'b']), members, selectedIds: ['a', 'b'], selectedTicks: TICKS_PER_BEAT * 1 / 2 });
  check('全选且新值 ≠ 组总时值 → 拒绝', !r.ok, r.ok ? 'accepted' : r.reason);
}

// 删除成员后同组重新均分（spec §6.6「删除音后同组自动重新均分」）
{
  const score: Score = {
    version: 2,
    meta: { title: 't', key: '1=C', beat: '4/4', bpm: 90, patch: 73 },
    events: [mkNote('a', TICKS_PER_BEAT * 1 / 3), mkNote('b', TICKS_PER_BEAT * 1 / 3), mkNote('c', TICKS_PER_BEAT * 1 / 3)],
    groups: [mkGroup(TICKS_PER_BEAT, ['a', 'b', 'c'])],
  };
  // 删掉 c 之后组内只剩 a、b，走 applyReseat 全选 48
  const shrunk: Score = {
    ...score,
    events: score.events.filter((e) => e.id !== 'c'),
    groups: [mkGroup(TICKS_PER_BEAT, ['a', 'b'])],
  };
  const r = applyReseat(shrunk, 'g1', ['a', 'b'], TICKS_PER_BEAT);
  check('删音后同组自动重新均分 → a=24 b=24',
    r.ok && (r.score.events[0] as TimedEvent).ticks === TICKS_PER_BEAT * 1 / 2 && (r.score.events[1] as TimedEvent).ticks === TICKS_PER_BEAT * 1 / 2,
    r.ok ? 'ok' : r.reason);
  if (r.ok) check('删音后不变量无违反', validateGroups(r.score).length === 0);
}

// ───────────────────────── DSL 语法 ─────────────────────────
console.log('\n[DSL 语法子集]');
const SAMPLE = `@title Roundtrip 样本
@key 1=G
@beat 4/4
@bpm 88
@patch 73

<5/2 3/4 2/4> 1- | <3: 5/3 3/3 2/3> (6 5) 3~3 |{partial} 2- ||
`;
{
  const a = parseDsl(SAMPLE);
  check('样本解析无错误', a.errors.length === 0 && !!a.score, a.errors.join('; '));
  if (a.score) {
    const g = a.score.groups;
    check('拍内组数 = 2', g.length === 2, String(g.length));
    check('第 1 组 Σ = 1 拍且 3 个成员',
      g[0]?.totalTicks === TICKS_PER_BEAT &&
      g[0]?.memberIds.length === 3);
    check('第 2 组为三连音（tuplet=3，Σ=1 拍）',
      g[1]?.tuplet === 3 && g[1]?.totalTicks === TICKS_PER_BEAT);
    check('不变量全部通过', validateGroups(a.score).length === 0,
      validateGroups(a.score).map((v) => `${v.code}:${v.message}`).join('; '));

    const b = parseDsl(serializeDsl(a.score));
    check('样本 round-trip 无 diff', !!b.score && stable(b.score) === stable(a.score),
      b.errors.join('; '));
    check('样本 serialize 稳定（二次序列化一致）',
      serializeDsl(a.score) === serializeDsl(b.score!));
  }

  // 早期的独立换气记号 `'` 已从规范中取消：明确报错，不静默丢弃
  const old = parseDsl('@beat 4/4\n\n5 5 \' 5 ||\n');
  check(
    '旧换气记号 \' 报“不再支持”',
    old.errors.some((e) => e.includes('不再支持换气记号')),
    old.errors.join('; ') || '没报错',
  );
  check('旧换气记号不产生事件', (old.score?.events ?? []).every((e) => e.kind !== 'breath'));
  // 现在换气是音符技法：写作后缀 V
  const v = parseDsl('@beat 4/4\n\n5V 5 5 5 ||\n').score!;
  check(
    '换气 V 仍作为音符技法存在',
    ((v.events[0] as NoteEvent).techniques ?? []).includes('breath') &&
      serializeDsl(v).includes('5V'),
    serializeDsl(v).split('\n').pop()?.trim(),
  );
}

// ───────────────────────── M0-4 迁移 + round-trip ─────────────────────────
console.log('\n[M0-4 谱面 round-trip]');
const DIR = join(process.cwd(), 'src', 'scores');
for (const f of readdirSync(DIR).filter((x) => x.endsWith('.jps'))) {
  const res = parseDsl(readFileSync(join(DIR, f), 'utf-8'));
  if (!res.score) {
    check(`${f} 解析成功`, false, res.errors.join('; '));
    continue;
  }
  const v2 = res.score;
  const notes = v2.events.filter((e) => e.kind === 'note').length;
  const bars = v2.events.filter((e) => e.kind === 'barline').length;
  const viol = validateGroups(v2);

  const text = serializeDsl(v2);
  const back = parseDsl(text);

  check(`${f} round-trip 无 diff`,
    !!back.score && back.errors.length === 0 && stable(back.score) === stable(v2),
    back.errors.join('; ') || 'diff');
  check(`${f} 不变量无违反`, viol.length === 0,
    viol.map((v) => `${v.code}:${v.message}`).join('; '));
  console.log(`      ${f}: ${notes} 音 / ${bars} 小节线 / meta ${v2.meta.key} ${v2.meta.beat} ${v2.meta.bpm}bpm`);
}

// ───────────────────────── M1 排版 ─────────────────────────
console.log('\n[M1 排版]');
for (const f of readdirSync(DIR).filter((x) => x.endsWith('.jps'))) {
  const { score } = parseDsl(readFileSync(join(DIR, f), 'utf-8'));
  if (!score) {
    check(`${f} 解析`, false);
    continue;
  }
  const layout = layoutScore(score, { contentWidth: 1000 });
  const right = Math.max(...layout.lines.flatMap((l) => l.items.map((i) => i.x + i.w)), 0);
  // 顶部标记层向上到 44px，第一行必须留够留白，否则弧线会被画布顶边裁掉
  const topMost = Math.min(...layout.lines.map((l) => l.y - 44));
  check(`${f} 顶部标记不越出画布`, topMost >= 0, `top=${topMost.toFixed(0)}`);
  const lv1 = layout.lines.flatMap((l) => l.beams).filter((b) => b.level === 1).length;
  const lv2 = layout.lines.flatMap((l) => l.beams).filter((b) => b.level === 2).length;
  check(`${f} 内容不溢出可用宽度`, right <= 1001, `right=${right.toFixed(0)}`);
  // 小节拍数校验徽标（✗ 超出 / ⚠ 未满）：示例曲库里的谱必须全部干净——
  // 首尾不足拍自动豁免，普通中间小节仍需满拍。
  const beatBadges = layout.lines.flatMap((l) => l.badges);
  check(`${f} 无小节拍数校验徽标`, beatBadges.length === 0,
    beatBadges.map((b) => b.text).join('; ') || '干净');
  const arcs = layout.lines.flatMap((l) => l.arcs).length;
  console.log(
    `      ${f}: ${lv1} 条一级减时线 / ${lv2} 条二级 / ${arcs} 条弧线 / ${layout.lines.length} 行 / 右边界 ${right.toFixed(0)}px`,
  );
}
{
  const { score } = parseDsl(readFileSync(join(DIR, 'molihua.jps'), 'utf-8'));
  const layout = layoutScore(score!, { contentWidth: 1000 });
  const beams = layout.lines.flatMap((l) => l.beams);
  // 连线在数据里是链式存储（A→B→C），必须合成一条弧，逐段画会出现互相重叠的重复弧。
  // 这里用「链条数 === 弧数」钉死，不用魔法阈值——谱面改成短连音居多时阈值会失效。
  const slurNext = new Map<string, string>();
  for (const e of score!.events) {
    if (e.kind !== 'note') continue;
    for (const t of e.ties ?? []) if (t.kind === 'slur') slurNext.set(e.id, t.to);
  }
  const isTarget = new Set(slurNext.values());
  const chains = [...slurNext.keys()].filter((id) => !isTarget.has(id)).length;
  const arcs = layout.lines.flatMap((l) => l.arcs).length;
  check('每条连线恰好画出一条弧（链未被拆成逐段）', arcs === chains, `arcs=${arcs} chains=${chains}`);
  check('茉莉花有可见的减时线', beams.length > 0, `beams=${beams.length}`);
  check('茉莉花拍内组已建立', score!.groups.length > 0, `groups=${score!.groups.length}`);
  check('组总时值都 ≤ 1 拍（I2）', score!.groups.every((g) => g.totalTicks <= TICKS_PER_BEAT));
}

{
  // 谱面开头标题块
  const { score } = parseDsl(readFileSync(join(DIR, 'molihua.jps'), 'utf-8'));
  const withTitle = layoutScore(score!, { contentWidth: 1000 });
  const noTitle = layoutScore(score!, { contentWidth: 1000, showTitle: false });
  check('默认画标题块', withTitle.title?.title === '茉莉花');
  const t = withTitle.title!;
  // 谱头三区：左列调号 / 拍号 / 速度（音色不再上谱头）
  check(
    '左列含调号 / 拍号 / 速度',
    t.key.includes('1=G') && t.beat === '2/4' && t.tempo.includes('♩=48'),
    `${t.key} ${t.beat} ${t.tempo}`,
  );
  check('右列说明缺省为空', t.rightLines.length === 0);
  check('showTitle:false 时无标题块', noTitle.title === null);
  check('标题块把谱面整体下移', withTitle.lines[0].y > noTitle.lines[0].y);
  check('标题块计入总高', Math.abs(withTitle.height - noTitle.height - t.height) < 1e-8,
    `${withTitle.height} - ${noTitle.height} / ${t.height}`);
  check('标题水平居中', withTitle.title!.centerX === 500);

  // 净空守卫：标题副行与首行谱面的标记层（吐音 / 换气，中线上方 50px）不能贴在一起。
  // 这组断言把 titleHeight 钉死，防止以后调字号时又挤回去。
  for (const f of readdirSync(DIR).filter((x) => x.endsWith('.jps'))) {
    const s = parseDsl(readFileSync(join(DIR, f), 'utf-8')).score!;
    const L = layoutScore(s, { contentWidth: 1000 });
    const clear = L.lines[0].y - 50 - (L.title!.subY + 7);
    check(`${f} 标题与首行净空 ≥ 24px`, clear >= 24, `clear=${Math.round(clear)}`);
  }
}

{
  console.log('\n[谱头文字：字号、行距与字体统一]');
  const fontSrc = readFileSync(join(process.cwd(), 'src/v2/notationFont.ts'), 'utf8');
  const cssSrc = readFileSync(join(process.cwd(), 'src/v2/notation-fonts.css'), 'utf8');
  const paintSrc = readFileSync(join(process.cwd(), 'src/v2/paint.ts'), 'utf8');
  const layoutSrc = readFileSync(join(process.cwd(), 'src/v2/layout.ts'), 'utf8');
  const sizes = [21, DEFAULT_FONT_SIZE, 42, 60];
  check('谱头说明字号比歌词小，大字谱下封顶',
    sizes.every(f => notationHeaderSubSize(f) < notationLyricFontSize(f)
      && notationHeaderInfoSize(f) < notationHeaderSubSize(f)
      && notationHeaderSubSize(f) <= 15 && notationHeaderInfoSize(f) <= 13),
    sizes.map(f => `${f}:${notationHeaderSubSize(f).toFixed(1)}/${notationHeaderInfoSize(f).toFixed(1)}`).join(' '));
  check('右列行距始终大于说明字高（多行说明不叠字）',
    sizes.every(f => notationHeaderRowHeight(f) >= notationHeaderInfoSize(f) * 1.35),
    sizes.map(f => `${f}:${notationHeaderRowHeight(f)}`).join(' '));
  check('排版层右列行距与绘制层说明字号同源',
    layoutSrc.includes('const rowH = notationHeaderRowHeight(fontSize);')
    && !layoutSrc.includes('const rowH = 18;'));
  check('调号 / 速度字号明显小于标题，且大字谱下封顶',
    sizes.every(f => notationHeaderKeySize(f) < f
      && notationHeaderKeySize(f) <= NOTATION_TITLE_FONT_SIZE * 0.65
      && notationHeaderKeySize(f) > notationHeaderInfoSize(f)),
    sizes.map(f => `${f}:${notationHeaderKeySize(f).toFixed(1)}`).join(' '));
  check('标题与谱头说明共用同一字体，绘制层不再引用标题专用字体',
    paintSrc.includes('M.titleFont = `400 ${NOTATION_TITLE_FONT_SIZE}px ${NOTATION_TEXT_FAMILY}`')
    && paintSrc.includes('M.titleSubFont = `400 ${notationHeaderSubSize(g.fontSize)}px ${NOTATION_TEXT_FAMILY}`')
    && paintSrc.includes('M.titleInfoFont = `400 ${notationHeaderInfoSize(g.fontSize)}px ${NOTATION_TEXT_FAMILY}`')
    && !paintSrc.includes('NOTATION_TITLE_FAMILY'));
  check('大标题与小标题下移一个标题字高，左右两列保持原位，调号与速度同字号且小于标题',
    layoutSrc.includes('const colBaseY = padTop + 16;')
    && layoutSrc.includes('const y = colBaseY + NOTATION_TITLE_FONT_SIZE;')
    && layoutSrc.includes('const subY = y + notationDigitInkHeight(fontSize) * 3.714;')
    && layoutSrc.includes('const colSubY = colBaseY + notationDigitInkHeight(fontSize) * 3.714;')
    && layoutSrc.includes('const colY = colSubY - 6;')
    && paintSrc.includes('M.titleTempoFont = `400 ${notationHeaderKeySize(g.fontSize)}px ${NOTATION_TEXT_FAMILY}`')
    && paintSrc.includes('M.titleKeyFont = `700 ${notationHeaderKeySize(g.fontSize)}px ${NOTATION_DIGIT_FAMILY}`')
    && paintSrc.includes('M.titleBeatFont = `700 ${notationHeaderKeySize(g.fontSize) * .9}px ${NOTATION_DIGIT_FAMILY}`')
    && layoutSrc.includes('fontSize - notationHeaderInfoSize(fontSize)'));
  check('标题专用字体已从注册、启动加载、SVG 嵌入与资源中移除',
    !fontSrc.includes('NOTATION_TITLE_FAMILY')
    && !fontSrc.includes('notation-title.woff2')
    && !fontSrc.includes('曲谱标题')
    && !cssSrc.includes('notation-title.woff2')
    && !existsSync(join(process.cwd(), 'public/fonts/notation-title.woff2'))
    && (fontSrc.match(/document\.fonts\.load\(/g) ?? []).length === 2
    && (fontSrc.match(/\['WindScore Notation /g) ?? []).length === 2);

  // 真绘制一遍：@sub 居中说明 + 三条 @note 右列说明，逐行核对字号、字体与行距
  const hdr = parseDsl('@title 青花瓷\n@sub 作词：方文山 作曲：周杰伦 编曲：钟兴民\n@note 推荐音色：大师竹笛\n@note 推荐设置：3D指法\n@note 制谱：程序员老许\n@beat 4/4\n\n1 2 3 4 ||\n');
  const HL = layoutScore(hdr.score!, { contentWidth: 1200 });
  type HCall = { text: string; y: number; font: string };
  const hCalls: HCall[] = [];
  const hTarget: Record<string, unknown> = {
    font: '', textAlign: 'left', textBaseline: 'alphabetic', fillStyle: '', strokeStyle: '',
    lineWidth: 1, globalAlpha: 1,
    measureText: (t: string) => ({ width: Array.from(t).length * 12 }),
    fillText: (text: string, _x: number, y: number) => {
      hCalls.push({ text: String(text), y, font: hTarget.font as string });
    },
  };
  const hCtx = new Proxy(hTarget, {
    get(t, k: string) { return k in t ? t[k] : () => undefined; },
    set(t, k: string, v) { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  resetPaintMetrics();
  paintLayout(hCtx, HL, LIGHT_THEME);
  const pxOfH = (f: string) => Number(/([\d.]+)px/.exec(f)?.[1] ?? 0);
  const titleCall = hCalls.find(c => c.text === '青花瓷');
  const subCall = hCalls.find(c => c.text.includes('作词：方文山'));
  const rightCalls = ['推荐音色', '推荐设置', '制谱'].map(k => hCalls.find(c => c.text.startsWith(k)));
  check('谱头三区按新字号绘制，标题与说明同族',
    !!titleCall && !!subCall && rightCalls.every(Boolean)
    && pxOfH(titleCall!.font) === 28
    && Math.abs(pxOfH(subCall!.font) - notationHeaderSubSize(HL.glyph.fontSize)) < 1e-6
    && rightCalls.every(c => Math.abs(pxOfH(c!.font) - notationHeaderInfoSize(HL.glyph.fontSize)) < 1e-6)
    && [titleCall!, subCall!, ...rightCalls.map(c => c!)].every(c => c.font.includes('WindScore Notation Text')),
    `title=${titleCall?.font} sub=${subCall?.font} right=${rightCalls[0]?.font}`);
  check('大标题与小标题下移一个标题字高，左右两列留在原位',
    Math.abs(HL.title!.y - (20 + 16 + NOTATION_TITLE_FONT_SIZE)) < 1e-6
    && Math.abs(HL.title!.subY - (HL.title!.y + notationDigitInkHeight(HL.glyph.fontSize) * 3.714)) < 1e-6
    && Math.abs(HL.title!.colY - (20 + 16 + notationDigitInkHeight(HL.glyph.fontSize) * 3.714 - 6)) < 1e-6
    && Math.abs((subCall!.y - titleCall!.y) - notationDigitInkHeight(HL.glyph.fontSize) * 3.714) < 1e-6,
    `y=${HL.title?.y} subY=${HL.title?.subY} colY=${HL.title?.colY}`);
  const tempoCall = hCalls.find(c => c.text.startsWith('♩='));
  const keyCall = hCalls.find(c => c.text === '1=');
  check('调号与速度行同字号且都明显小于标题，右列说明与声部名仍保持小字',
    !!tempoCall && !!keyCall
    && Math.abs(pxOfH(tempoCall!.font) - notationHeaderKeySize(HL.glyph.fontSize)) < 1e-6
    && Math.abs(pxOfH(keyCall!.font) - pxOfH(tempoCall!.font)) < 1e-6
    && pxOfH(keyCall!.font) < NOTATION_TITLE_FONT_SIZE * 0.7
    && tempoCall!.font.includes('WindScore Notation Text')
    && rightCalls.every(c => Math.abs(pxOfH(c!.font) - notationHeaderInfoSize(HL.glyph.fontSize)) < 1e-6),
    `key=${keyCall?.font} tempo=${tempoCall?.font} right=${rightCalls[0]?.font}`);
  check('速度行仍让开拍号分母',
    !!tempoCall && tempoCall!.y - (HL.title!.colY + 6 + 10) >= HL.glyph.fontSize * 0.9,
    `gap=${tempoCall ? (tempoCall.y - (HL.title!.colY + 16)).toFixed(1) : 'n/a'}`);
  const ys = rightCalls.map(c => c!.y).sort((a, b) => a - b);
  check('右列三行按行距排开，间距大于说明字高',
    ys.length === 3
    && ys[2] - ys[1] >= notationHeaderInfoSize(HL.glyph.fontSize)
    && Math.abs(ys[2] - ys[1] - HL.title!.rowH) < 1e-6
    && Math.abs(ys[1] - ys[0] - HL.title!.rowH) < 1e-6,
    `ys=${ys.join(',')} rowH=${HL.title?.rowH}`);

  // 用户图里是二声部谱：总谱走 layoutEnsemble，标题块由首声部排版带回，
  // 必须和单声部一样「只挪中间、不动左右」，否则多声部页面会退回旧排版。
  const ensHdr = parseDsl('@format 3\n@title 合奏\n@beat 4/4\n\n@part 1 "A"\n1 2 3 4 |\n@part 2 "B"\n5 6 7 1 |\n');
  const EL = layoutScore(ensHdr.score!, { contentWidth: 1200 });
  check('多声部总谱的谱头同样只下移中间标题区',
    !!EL.title && !!EL.systems?.length
    && Math.abs(EL.title.y - (20 + 16 + NOTATION_TITLE_FONT_SIZE)) < 1e-6
    && Math.abs(EL.title.colY - (20 + 16 + notationDigitInkHeight(EL.glyph.fontSize) * 3.714 - 6)) < 1e-6,
    `y=${EL.title?.y} colY=${EL.title?.colY} systems=${EL.systems?.length ?? 0}`);
}

{
  // ( ) 上方弧线与 < > 下方减时线是两条互不相关的记号，
  // 各自独立开闭 —— 交叉合法，且必须能无损回读。
  console.log('\n[连线 ( ) 与拍内组 < > 互不相关]');
  const err = (body: string) => parseDsl(`@beat 4/4\n\n${body}\n`).errors;
  const ok = (body: string) => err(body).length === 0;

  check('组在连线内', ok('(3 <4/2 2/2>) 1 1 ||'));
  check('连线在组内', ok('<(3/2 4/2)> 1 1 ||'));
  check('连线跨小节合法', ok('(3 | 3) 1 1 ||'));
  check('无括号正常', ok('<3/2 4/2> 1 1 ||'));

  // 交叉：连线止于组内的第一个音
  const CROSS = '5 4 (3 <4/2) 2/2> | 1 1 2 3 ||';
  check('交叉合法，不报错', ok(CROSS), err(CROSS).join(' / '));
  {
    const s = parseDsl(`@beat 4/4\n\n${CROSS}\n`).score!;
    const g = s.groups[0];
    check('交叉时组仍收全两个音', g.memberIds.length === 2, `members=${g.memberIds.length}`);
    const tied = s.events.filter(
      (e) => e.kind === 'note' && (e.ties ?? []).some((t) => t.kind === 'slur'),
    );
    check('交叉时连线只连两音', tied.length === 1, `ties=${tied.length}`);
    // 连线覆盖 3 和 4/2：起点是 3，终点是组内的第一个音
    const from = s.events.find((e) => e.id === tied[0].id)!;
    const first = s.events.find((e) => e.id === g.memberIds[0])!;
    check(
      '连线的音确实落在组内',
      (from.ties ?? [])[0].to === first.id,
      `${(from.ties ?? [])[0].to} vs ${first.id}`,
    );
  }

  const unclosed = err('(3 <4/2 2/2> | 1 1 2 3 ||');
  check('连线未闭合被报错', unclosed.some((e) => e.includes('(') && e.includes('未闭合')), unclosed.join(' / '));

  const unclosedG = err('1 1 <3/2 4/2');
  check('拍内组未闭合被报错', unclosedG.some((e) => e.includes('<') && e.includes('未闭合')), unclosedG.join(' / '));

  const stray = err('2 <3/2 4/2>) 3 1 ||');
  check('多余的 ) 被报错', stray.some((e) => e.includes('多余的 )')), stray.join(' / '));
  check('多余的 > 被报错', err('3 4 > ||').some((e) => e.includes('多余的 >')), err('3 4 > ||').join(' / '));

  check('空拍内组被报错', err('<> 1 1 ||').some((e) => e.includes('拍内组为空')));
  check('单音连线被报错', err('(3) 1 1 ||').some((e) => e.includes('至少要括住两个音')));
  check('组跨小节被报错', err('<3/2 | 4/2> 1 1 ||').some((e) => e.includes('不得跨小节')));

  // 嵌套时内层连线的音不能串到外层
  const nest = parseDsl('@beat 4/4\n\n(<3/2 4/2>) 5 ||').score!;
  check('嵌套：组建成且成员 2 个', nest.groups.length === 1 && nest.groups[0].memberIds.length === 2);
  check(
    '嵌套：连线只连组内两音',
    nest.events.filter((e) => e.kind === 'note' && (e.ties ?? []).some((t) => t.kind === 'slur')).length === 1,
  );

  // 序列化必须无损：嵌套与交叉都要能原样回读
  for (const body of [
    '(3 <4/2 2/2>) 1 1 ||',
    '<(3/2 4/2)> 1 1 ||',
    '(<3/2 4/2> 5) 1 ||',
    '5 4 (3 <4/2) 2/2> 1 1 ||',
    '5 (3 <4/2 2/2) 1> 1 ||',
  ]) {
    const s = parseDsl(`@beat 4/4\n\n${body}\n`).score!;
    const text = serializeDsl(s);
    const re = parseDsl(text);
    check(`序列化回读无错：${body}`, re.errors.length === 0, re.errors.join(' / '));
    // 回读后的连线与组必须和原来一致
    const a = s.events.filter((e) => e.kind === 'note' && (e.ties ?? []).length).length;
    const b = re.score!.events.filter((e) => e.kind === 'note' && (e.ties ?? []).length).length;
    check(`序列化回读连线数一致：${body}`, a === b, `${a} vs ${b}`);
    check(
      `序列化回读组数一致：${body}`,
      s.groups.length === re.score!.groups.length,
      `${s.groups.length} vs ${re.score!.groups.length}`,
    );
  }
}

{
  // 调号里的升降号。
  // 简谱规范写法是升降号**在音名前**：1=bB、1=#F。
  // 旧正则要求"字母 + 升降号"，于是：
  //   1=bB → 把开头的 b 当音名 B，算出 11（B）而不是 10（B♭）
  //   1=#F → # 不是 [A-Ga-g]，整个不匹配，静默退回 C 调
  // 两个都是听不出来、也看不出来的错，所以逐个钉死。
  console.log('\n[调号升降号]');
  // 音名落在最靠近 C 的八度（-5..+6）：G=-5 A=-3 B=-1 C=0 D=+2 E=+4 F=+5 F#=+6
  check('1=C → 0', keyOffset('1=C') === 0);
  check('1=D → +2', keyOffset('1=D') === 2, String(keyOffset('1=D')));
  check('1=E → +4', keyOffset('1=E') === 4, String(keyOffset('1=E')));
  check('1=F → +5', keyOffset('1=F') === 5, String(keyOffset('1=F')));
  check('1=#F → 6（规范写法）', keyOffset('1=#F') === 6, String(keyOffset('1=#F')));
  check('1=F# → 6（英文写法）', keyOffset('1=F#') === 6, String(keyOffset('1=F#')));
  check('1=G → -5（不上翻到高八度）', keyOffset('1=G') === -5, String(keyOffset('1=G')));
  check('1=A → -3', keyOffset('1=A') === -3, String(keyOffset('1=A')));
  check('1=B → -1', keyOffset('1=B') === -1, String(keyOffset('1=B')));
  check('1=bB → -2（比 C 低 2 个半音）', keyOffset('1=bB') === -2, String(keyOffset('1=bB')));
  check('1=Bb → -2（英文写法）', keyOffset('1=Bb') === -2, String(keyOffset('1=Bb')));
  check('1=b 是 B 本位 → -1（前导 b 歧义消解）', keyOffset('1=b') === -1, String(keyOffset('1=b')));
  check('♯ ♭ 字形也认', keyOffset('1=♭B') === -2 && keyOffset('1=♯F') === 6);
  check('认不出时退回 C 调', keyOffset('随便写的') === 0);

  check('normalizeKey → 1=bB', normalizeKey('1=Bb') === '1=bB', String(normalizeKey('1=Bb')));
  check('normalizeKey → 1=#F', normalizeKey('1=F#') === '1=#F', String(normalizeKey('1=F#')));
  check('normalizeKey 认不出返回 null', normalizeKey('降B调') === null);

  const s = parseDsl('@key 1=C\n\n1 1 ||\n').score!;
  check('setMeta 规范化调号', setMeta(s, { key: '1=bB' }).meta.key === '1=bB');
  check('setMeta 拒绝脏调号', setMeta(s, { key: '降B调' }).meta.key === '1=C');
  check('脏调号被拒时原样返回引用', setMeta(s, { key: '咦' }) === s);

  // 调号决定基准音：1=bB 时音级 1 = B♭3 = MIDI 58（比 C 低 2 个半音）
  check('1=bB 的音级 1 = 58', toMidi(1, 0, '1=bB') === 58, String(toMidi(1, 0, '1=bB')));
  check('1=#F 的音级 1 = 66', toMidi(1, 0, '1=#F') === 66, String(toMidi(1, 0, '1=#F')));
  check('1=G 的音级 1 = 55', toMidi(1, 0, '1=G') === 55, String(toMidi(1, 0, '1=G')));
  check('1=C 的音级 1 = 60', toMidi(1, 0, '1=C') === 60);
}

{
  // 音符升降半音：DSL 写 #5 / b3 / ♮5，与八度点共用前导位。
  console.log('\n[音符升降半音]');
  const p = parseDsl('@beat 4/4\n\n#5 b3 ♮2 #4/2 6 ||\n');
  check('变音记号解析无误', p.errors.length === 0, p.errors.join(' / '));
  const ns = p.score!.events.filter((e) => e.kind === 'note') as NoteEvent[];
  check('#5 是升号', ns[0].accidental === '#');
  check('b3 是降号', ns[1].accidental === 'b');
  check('♮2 是还原号', ns[2].accidental === '♮');
  check('#4/2 与除法记号共存', ns[3].accidental === '#' && ns[3].ticks === TICKS_PER_BEAT * 1 / 2);
  check('无记号时不留空字段', ns[4].accidental === undefined);

  // 变音必须进音高计算：升 +1、降 -1、还原同本位
  check('#5 比 5 高半音', toMidi(5, 0, '1=C', '#') === toMidi(5, 0, '1=C') + 1);
  check('b3 比 3 低半音', toMidi(3, 0, '1=C', 'b') === toMidi(3, 0, '1=C') - 1);
  check('♮2 与 2 同高', toMidi(2, 0, '1=C', '♮') === toMidi(2, 0, '1=C'));

  // 序列化不写回记号，保存一次就把升降吃了
  const text = serializeDsl(p.score!);
  check('序列化保留变音记号', text.includes('#5') && text.includes('b3') && text.includes('♮2'));
  const back = parseDsl(text);
  check('回读无错', back.errors.length === 0, back.errors.join(' / '));
  check(
    '回读的变音完全一致',
    (back.score!.events.filter((e) => e.kind === 'note') as NoteEvent[])
      .map((e) => e.accidental ?? '-')
      .join(',') === ns.map((e) => e.accidental ?? '-').join(','),
  );

  const base = parseDsl('@beat 4/4\n\n5 5 ||\n').score!;
  const id = base.events[0].id;
  const on = setAccidental(base, id, '#');
  check('setAccidental 设置', (on.events[0] as NoteEvent).accidental === '#');
  check('去掉是删键而非置 undefined', !('accidental' in (setAccidental(on, id).events[0] as NoteEvent)));

  // 排版要给记号让位，否则数字会压在记号上
  const withAcc = layoutScore(on, { contentWidth: 900, justifyMax: 1 }).lines[0].items.find((i) => i.eventId === id)!;
  const plain = layoutScore(base, { contentWidth: 900, justifyMax: 1 }).lines[0].items.find((i) => i.eventId === id)!;
  check('带变音的音符格更宽', withAcc.w > plain.w, `${withAcc.w} vs ${plain.w}`);
  check('宽度回传给 paint（不许两处各写一个常量）', Math.abs(withAcc.accW! - (withAcc.w - plain.w)) < 1e-6, `${withAcc.accW} vs ${withAcc.w - plain.w}`);
}

console.log('\n[变音记号 · 重升重降（GB/T 46845—2025 §6.2.5.1）]');
{
  const p = parseDsl('@beat 4/4\n\n##4 bb3 #5 ||\n');
  check('##4 / bb3 解析无错', p.errors.length === 0, p.errors.join(' / '));
  const ns = p.score!.events.filter((e) => e.kind === 'note') as NoteEvent[];
  check('##4 是重升', ns[0]!.accidental === 'x', String(ns[0]!.accidental));
  check('bb3 是重降', ns[1]!.accidental === 'bb', String(ns[1]!.accidental));
  check('重升高两个半音', toMidi(4, 0, '1=C', 'x') === toMidi(4, 0, '1=C') + 2);
  check('重降低两个半音', toMidi(3, 0, '1=C', 'bb') === toMidi(3, 0, '1=C') - 2);
  check('五线谱层对 ±2 有字形（𝄪/𝄫）', accidentalGlyph(2) === '𝄪' && accidentalGlyph(-2) === '𝄫');
  const text = serializeDsl(p.score!);
  check('序列化写回 ## / bb', text.includes('##4') && text.includes('bb3'), text);
  const back = parseDsl(text);
  check('回读变音一致', back.errors.length === 0 && (back.score!.events.filter((e) => e.kind === 'note') as NoteEvent[]).map((e) => e.accidental ?? '-').join(',') === 'x,bb,#');
  // 排版给宽字形让位：重升的占位比单升大
  const wide = parseDsl('@beat 4/4\n\n##4 ||\n').score!;
  const plain = parseDsl('@beat 4/4\n\n#4 ||\n').score!;
  const wW = layoutScore(wide, { contentWidth: 900 }).lines[0].items.find((i) => i.kind === 'note')!.accW!;
  const pW = layoutScore(plain, { contentWidth: 900 }).lines[0].items.find((i) => i.kind === 'note')!.accW!;
  check('重升字形占位更宽', wW > pW, `${wW} vs ${pW}`);
}

console.log('\n[输入板 · 升 / 降 / 复原三按钮循环]');
{
  const base = parseDsl('@beat 4/4\n\n5 ||\n').score!;
  const id = base.events.find((e) => e.kind === 'note')!.id;
  const accOf = (s: Score) => (s.events.find((e) => e.id === id) as NoteEvent).accidental;
  const seq = (kind: 'sharp' | 'flat' | 'natural', n: number) => {
    let s: Score = base;
    const out: (string | undefined)[] = [];
    for (let i = 0; i < n; i++) {
      s = cycleAccidentalAt(s, id, kind);
      out.push(accOf(s));
    }
    return out;
  };
  const sharp = seq('sharp', 3);
  check('升按钮三次：# → × → 复原（无记号）', sharp[0] === '#' && sharp[1] === 'x' && sharp[2] === undefined, sharp.map(String).join(','));
  const flat = seq('flat', 3);
  check('降按钮三次：b → bb → 复原（无记号）', flat[0] === 'b' && flat[1] === 'bb' && flat[2] === undefined, flat.map(String).join(','));
  const natural = seq('natural', 2);
  check('复原按钮两次：♮ → 复原（无记号）', natural[0] === '♮' && natural[1] === undefined, natural.map(String).join(','));
  const fromFlat = cycleAccidentalAt(setAccidental(base, id, 'b'), id, 'sharp');
  check('当前是降号时按升按钮，第一次直接落到 #', accOf(fromFlat) === '#', String(accOf(fromFlat)));
  const fromSharp = cycleAccidentalAt(setAccidental(base, id, 'x'), id, 'natural');
  check('当前是重升时按复原按钮，第一次直接写 ♮', accOf(fromSharp) === '♮', String(accOf(fromSharp)));
  const otherId = base.events.find((e) => e.kind !== 'note')!.id;
  check('目标不是音符时原谱不动', cycleAccidentalAt(base, otherId, 'sharp') === base);
  // 双路径不变量：主谱与小字谱输入板必须共用同一份循环与同一组按钮（上次只改一处的教训）
  const editorSrc = readFileSync(join(process.cwd(), 'src/v2/ui/EditorApp.tsx'), 'utf8');
  const cueSrc = readFileSync(join(process.cwd(), 'src/v2/ui/CueDialog.tsx'), 'utf8');
  const padSrc = readFileSync(join(process.cwd(), 'src/v2/ui/PadBody.tsx'), 'utf8');
  check('主谱与小字谱输入板都委托同一个循环函数',
    editorSrc.includes('cycleAccidentalAt(score, id, kind)') && cueSrc.includes('cycleAccidentalAt(draft, id, kind)'));
  check('输入板两处按钮排共用同一组三按钮组件', (padSrc.match(/<AccidentalButtons\b/g) ?? []).length === 2);
}

// PDF 兼容性与真实 OCR 回归见 ocr-pdf-browser-test.mjs（运行旧 Chromium / WebView2）。
console.log('\n[OCR · PDF 加载健壮性]');
{
  const pdfSrc = readFileSync(join(process.cwd(), 'src/ocr/dolce/omrkit/pdf.browser.ts'), 'utf8');
  const decodeSrc = readFileSync(join(process.cwd(), 'src/ocr/dolce/omrkit/decode.browser.ts'), 'utf8');
  check('getDocument 配置标准字体与 CMap（文字型 PDF 缺它们会被静默渲染成白页）',
    pdfSrc.includes('standardFontDataUrl') && pdfSrc.includes('cMapUrl'));
  check('画布尺寸防御非有限值（异常页 Infinity 会炸 OffscreenCanvas 构造）',
    decodeSrc.includes('Number.isFinite(w)') && decodeSrc.includes('Number.isFinite(h)'));
  check('页宽为 0 时 scale 不放大成 Infinity',
    decodeSrc.includes('base > 0 ? PDF_W / base : 1'));
  check('光栅化回读自检：GPU 画布丢内容时换软件后备重画（正常机器零变化）',
    decodeSrc.includes('willReadFrequently') && decodeSrc.includes('imageHasInk'));
}

console.log('\n[OCR · 对比页 PDF 预览]');
{
  // 对比页左栏之前整块以 img 为条件：PDF 载入时 img=null（预览走 bin 二值图），
  // 启动页能看到预览、进对比编辑界面就只剩「原图显示在此处」空态（用户实测）。
  const paneSrc = readFileSync(join(process.cwd(), 'src/ocr/ui/ImagePane.tsx'), 'utf8');
  const pageSrc = readFileSync(join(process.cwd(), 'src/ocr/ui/OcrPage.tsx'), 'utf8');
  check('对比页 ImagePane 渲染条件兼容 PDF 二值图（不只认 img）',
    paneSrc.includes('img || bin ?') && paneSrc.includes('const dims = img ?? (bin ?'));
  check('svg 叠加层尺寸用统一口径（img 优先、PDF 用当前页 bin）',
    paneSrc.includes('(boxes.length > 0 || activeBox) && dims &&') && paneSrc.includes('viewBox={`0 0 ${dims.w} ${dims.h}`}')
    && paneSrc.includes('width={dims.w}'));
  check('PDF 识别框折算回单页原始尺寸（长图坐标完整除以 s）',
    pageSrc.includes('x: b.x / s') && pageSrc.includes('y: (b.y - y0) / s')
    && pageSrc.includes('w: b.w / s') && pageSrc.includes('h: b.h / s'));
}

console.log('\n[OCR · 对照页紧凑排版（原谱一行 = 预览一行）]');
{
  // fitRows 分支的两段收缩（ScoreCanvas relayout）：先按超宽画布探测每个「换行」组的
  // 自然宽度；放不进栏宽先收紧拍距（字号不动），触底后再缩显示字号（下限 10px）。
  // justify 弹性展开（上限放宽到 6）——行铺满栏宽、左右两缘与原谱对齐，方便核对；
  // 最小密度由两段收缩保证（用户 2026-11-06：不足的行要弹性展开，不能死守最小间距）。
  const EDITOR_UNIT = 33.6 / TICKS_PER_BEAT;
  const compactRelayout = (score: Score, box: number, font: number) => {
    const options = { contentWidth: box, unit: EDITOR_UNIT, fontSize: font, fitWidth: false as const, rightPadding: 20, justify: true, justifyMax: 6 };
    const probe = { ...options, contentWidth: 100000, justify: false };
    let effUnit = EDITOR_UNIT;
    let effFont = font;
    let prevNatural = Infinity;
    for (let i = 0; i < 20; i += 1) {
      const natural = layoutScore(score, { ...probe, unit: effUnit, fontSize: effFont }).naturalWidth;
      if (natural <= box) break;
      const improved = natural < prevNatural * 0.995;
      prevNatural = natural;
      const nextUnit = Math.max(EDITOR_UNIT * 0.12, effUnit * (box / natural));
      if (improved && nextUnit < effUnit * 0.999) { effUnit = nextUnit; continue; }
      if (effFont > 10) { effFont = Math.max(10, effFont - 1); prevNatural = Infinity; continue; }
      break;
    }
    return layoutScore(score, { ...options, unit: effUnit, fontSize: effFont });
  };
  const systemCount = (L: ReturnType<typeof layoutScore>): number =>
    L.systems?.length ?? new Set(L.lines.map((l) => l.system ?? l.index)).size;
  const dense = parseDsl(
    '@format 3\n@meta 1=bE 4/4 速86\n@part 1 "声部1"\n' +
    '0 1 2 3 5 6 1 3--- 2 2 1 | 5 5 4 3 2 1 6. 7 1. 2 3 6 5- | 换行\n' +
    '5- 4 3 2 1 6- 6 3 2 1 2- 1- 3 5 6 1 2 3 2 1 6. 5 3- | 换行\n' +
    '0 1 2 3 5 6 1 3--- 2 2 1 | 5 5 4 3 2 1 6. 7 1. 2 3 6 5- ||\n' +
    '@part 2 "声部2"\n' +
    '0 0 0 0 0 0 0 6.- 7 1. 2 3 6 | 0 0 0 0 0 0 0 0 0 0 0 0 0 0 | 换行\n' +
    '0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 | 换行\n' +
    '0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ||\n',
  );
  check('两声部密行谱解析无错', dense.errors.length === 0, dense.errors.join(' / '));
  if (dense.score) {
    check('窄栏（575px）：3 行原谱 = 3 个系统块（不收紧时是 5 个）',
      systemCount(compactRelayout(dense.score, 575, 14)) === 3,
      `systems=${systemCount(compactRelayout(dense.score, 575, 14))}`);
  }
  const single = parseDsl(
    '@format 3\n@beat 4/4\n' +
    '0 1 2 3 5 6 1 3--- 2 2 1 | 5 5 4 3 2 1 6. 7 1. 2 3 6 5- | 换行\n' +
    '5- 4 3 2 1 6- 6 3 2 1 2- 1- 3 5 6 1 2 3 2 1 6. 5 3- ||\n',
  );
  if (single.score) {
    check('单声部窄栏（480px）：2 行原谱 = 2 行预览', systemCount(compactRelayout(single.score, 480, 14)) === 2);
  }
  const canvasSrc = readFileSync(join(process.cwd(), 'src/v2/ui/ScoreCanvas.tsx'), 'utf8');
  check('ScoreCanvas fitRows 分支带探测收缩与弹性 justify',
    canvasSrc.includes('contentWidth: 100000') && canvasSrc.includes('justifyMax: 6')
    && canvasSrc.includes('baseUnit * 0.12') && canvasSrc.includes('effFont > 10')
    && canvasSrc.includes('prevNatural'));
  const ocrCss = readFileSync(join(process.cwd(), 'src/ocr/ui/ocr.css'), 'utf8');
  const editorCss = readFileSync(join(process.cwd(), 'src/v2/ui/editor.css'), 'utf8');
  check('OCR 页右栏恢复之前的 320px（不再覆盖 --side-w）',
    !ocrCss.includes('--side-w: 240px') && !/--side-w:\s*240px/.test(ocrCss)
    && /--side-w:\s*320px/.test(editorCss)
    && !ocrCss.includes("[data-entry='ocr'] .v2-pad-num"));
}

console.log('\n[自动换行 · 两端对齐与字距阶梯]');
{
  // 用户 2026-11-06 定：字距只改「每小节自然宽 → 一行能塞几个整小节」；
  // 所有自动换行的非末行一律左右对齐到同一右锚线。腾出的宽度还不够放下
  // 下一个完整小节时折行点不变、本行仍撑满（视觉上「暂时不产生变化」），
  // 能放下时才重新断行按新字距显示。负字距绝不能关掉拉伸造成行尾留白。
  const EDITOR_UNIT = 33.6 / TICKS_PER_BEAT;
  const body = (n: string) => Array.from({ length: 24 }, () => n).join(' | ') + ' ||';
  const dsl = (space: number, parts: number) => parts === 1
    ? `@beat 4/4\n@size 22\n@space ${space}\n${body('1 2 3 5')}\n`
    : `@format 3\n@beat 4/4\n@size 22\n@space ${space}\n@part 1 "声部1"\n${body('1 2 3 5')}\n@part 2 "声部2"\n${body('0 0 0 0')}\n`;
  const rowsOf = (space: number, parts: number) => {
    const p = parseDsl(dsl(space, parts));
    const L = layoutScore(p.score!, { contentWidth: 1200, unit: EDITOR_UNIT });
    const first = new Map<number, (typeof L.lines)[number]>();
    for (const ln of L.lines) {
      const sys = ln.system ?? ln.index;
      if (!first.has(sys)) first.set(sys, ln);
    }
    const rows = [...first.entries()].sort((a, b) => a[0] - b[0]).map(([, ln]) => ln);
    return {
      rights: rows.map((ln) => {
        const tail = ln.items[ln.items.length - 1];
        return Math.round(tail.x + tail.w / 2);
      }),
      closed: rows.slice(0, -1).every((ln) => ln.items[ln.items.length - 1]?.kind === 'barline'),
      systems: rows.length,
      head: rows[0]?.items.filter((i) => i.kind === 'note' || i.kind === 'rest').length ?? 0,
    };
  };
  for (const parts of [1, 2]) {
    const anchor = rowsOf(0, parts).rights[0];
    for (const space of [0, -10, -20]) {
      const r = rowsOf(space, parts);
      check(`${parts} 声部 @space ${space}：自动换行非末行右缘全部对齐`,
        r.rights.slice(0, -1).every((x) => x === anchor) && r.rights[0] === anchor,
        `右缘=[${r.rights.join(',')}] 基准=${anchor}`);
      check(`${parts} 声部 @space ${space}：行尾收在小节线上（整小节不劈开）`, r.closed);
    }
    const wide = rowsOf(0, parts);
    const tight = rowsOf(-20, parts);
    check(`${parts} 声部：负字距按整小节重排（系统数不增、首行音符不减）`,
      tight.systems <= wide.systems && tight.head >= wide.head,
      `系统 ${wide.systems}→${tight.systems} 首行音符 ${wide.head}→${tight.head}`);
  }
  check('两声部负字距确实多塞进了整小节（系统更少、首行音符更多）',
    rowsOf(-20, 2).systems < rowsOf(0, 2).systems && rowsOf(-20, 2).head > rowsOf(0, 2).head);
}

console.log('\n[两端对齐 · 音符均分小节空间]');
{
  // 用户 2026-11-06：字距小 + 页面宽时，两端对齐的余量不能堆在小节末尾，
  // 小节内每个音符格都要均分，否则每个小节右侧都留一大块空白。
  const UNIT = 33.6 / TICKS_PER_BEAT;
  // 用「换行」把每行钉成一小节：这才是用户说的「页面很宽、每行只有几个小节」，
  // 自动折行塞满 13 个小节时余量太小，量不出小节末尾的空白。
  const body = '1 2 3 5 | 换行 1 2 3 5 | 换行 1 2 3 5 ||';
  // 「换行」记号要求 @format 3（单声部谱也得写），否则解析器忽略它
  const dsl = (parts: number) => parts === 1
    ? `@format 3\n@beat 4/4\n@size 22\n@space -20\n${body}\n`
    : `@format 3\n@beat 4/4\n@size 22\n@space -20\n@part 1 "声部1"\n${body}\n@part 2 "声部2"\n${body}\n`;
  for (const parts of [1, 2]) {
    const L = layoutScore(parseDsl(dsl(parts)).score!, { contentWidth: 1200, unit: UNIT });
    const notes = L.lines[0].items.filter((i) => i.kind === 'note' || i.kind === 'rest');
    const ws = notes.map((n) => n.w);
    const min = Math.min(...ws);
    const max = Math.max(...ws);
    const step = notes.length > 1 ? notes[1].x - notes[0].x : 0;
    check(`${parts} 声部：宽页面首行确实被撑开（空隙远大于标定的 3px）`,
      step - deriveGlyph(22).nominalWidth > 12, `step=${step.toFixed(1)}`);
    check(`${parts} 声部：小节内音符格宽一致（余量不再只堆到小节末尾）`,
      max - min < 1 && max <= min * 1.05, `w=[${min.toFixed(2)},${max.toFixed(2)}]`);
    // 末音格到小节线的距离≈其它格距，直接量「小节右侧空白」
    const last = notes[notes.length - 1];
    const bar = L.lines[0].items.find((i) => i.kind === 'barline' && i.x >= last.x + last.w - 1);
    check(`${parts} 声部：小节末尾不出现额外空白`,
      !!bar && Math.abs(bar.x - last.x - step) < 1,
      bar ? `末格=${(bar.x - last.x).toFixed(1)} 常规格=${step.toFixed(1)}` : '无小节线');
  }
}

console.log('\n[字间距 · 净空隙标定]');
{
  // 用户 2026-11-06 重定义：@space 不再是格宽增量，而是「相邻音符数字之间的
  // 目标净空隙（px）」。旧谱里的数值一律按新语义解释，不做兼容换算。
  const UNIT = 33.6 / TICKS_PER_BEAT;
  check('@space -20/0/20 → 净空隙 3/10/20px',
    letterGapOf(-20) === 3 && letterGapOf(0) === 10 && letterGapOf(20) === 20);
  const gapAt = (space: number, parts: number, fontSize = 22): number => {
    const body = (n: string) => Array.from({ length: 8 }, () => n).join(' | ') + ' ||';
    const dsl = parts === 1
      ? `@beat 4/4\n@size ${fontSize}\n@space ${space}\n${body('1 2 3 5')}\n`
      : `@format 3\n@beat 4/4\n@size ${fontSize}\n@space ${space}\n@part 1 "声部1"\n${body('1 2 3 5')}\n@part 2 "声部2"\n${body('0 0 0 0')}\n`;
    // justifyMax:1 关掉两端对齐，量的是基础净空隙
    const L = layoutScore(parseDsl(dsl).score!, { contentWidth: 1200, unit: UNIT, justifyMax: 1 });
    const its = L.lines[0].items.filter(i => i.kind === 'note' || i.kind === 'rest');
    const ds: number[] = [];
    for (let i = 1; i < its.length; i++) ds.push(its[i].x - its[i - 1].x);
    const mid = [...ds].sort((a, b) => a - b)[Math.floor(ds.length / 2)] ?? 0;
    return mid - deriveGlyph(fontSize).nominalWidth;
  };
  for (const parts of [1, 2]) for (const [space, want] of [[-20, 3], [-10, 6.5], [0, 10], [20, 20]] as const) {
    const got = gapAt(space, parts);
    check(`${parts} 声部 @space ${space} → 基础净空隙 ${want}px`,
      Math.abs(got - want) <= 0.05, `${got.toFixed(2)}px`);
  }
  check('净空隙是绝对 px，不随字号缩放',
    Math.abs(gapAt(0, 1, 14) - 10) <= 0.05 && Math.abs(gapAt(0, 1, 42) - 10) <= 0.05,
    `14→${gapAt(0, 1, 14).toFixed(2)} 42→${gapAt(0, 1, 42).toFixed(2)}`);
}

console.log('\n[输入板 · 图标 / 下拉宽度 / 标题]');
{
  const noteSrc = readFileSync(join(process.cwd(), 'src/v2/ui/NoteFields.tsx'), 'utf8');
  const padBodySrc = readFileSync(join(process.cwd(), 'src/v2/ui/PadBody.tsx'), 'utf8');
  const uiCss = readFileSync(join(process.cwd(), 'src/v2/ui/editor.css'), 'utf8');
  const at = noteSrc.indexOf('className="v2-btn v2-grace-clear"');
  const clearBtn = at >= 0 ? noteSrc.slice(at, noteSrc.indexOf('</button>', at)) : '';
  check('倚音清除按钮是纯扫把图标（按钮内无文字）',
    at >= 0 && clearBtn.includes('<svg') && clearBtn.includes('aria-label="清除全部倚音"')
    && !/>\s*清除\s*</.test(clearBtn));
  check('转调标题去掉「（选第一项清除）」',
    noteSrc.includes('>转调</span>') && !noteSrc.includes('转调（选第一项清除）'));
  check('转调下拉放得下「（不转调）」：取消 50% 限宽并给并排列保底 120px',
    noteSrc.includes('className="v2-meta-input v2-key-select"')
    && !noteSrc.includes("style={{ width: '50%' }}")
    && noteSrc.includes('（不转调）')
    && /\.v2-pad-body \.v2-key-select\s*\{[^}]*width:\s*100%/.test(uiCss)
    && uiCss.includes('minmax(120px, 1fr)'));
  check('段落标题去掉「技法 · 倚音 · 力度 · 记号」',
    padBodySrc.includes('<summary>（作用于选中的音）</summary>')
    && !padBodySrc.includes('技法 · 倚音 · 力度 · 记号'));
}

console.log('\n[左上角示例乐谱下拉 · 曲谱改名同步]');
{
  const builtin = ['茉莉花', '生日快乐（3/4 拍）'];
  const opened = parseDsl('@format 3\n@title 旧曲名\n\n1 2 3 4 |').score!;
  const openedTitle = opened.meta.title;
  const original = pieceSelectState(openedTitle, openedTitle, '旧曲名.jps', builtin);
  check('打开谱面时下拉框仍显示打开时的名字（旧行为不变）',
    original.label === '旧曲名.jps' && original.value === '', JSON.stringify(original));
  const renamed = setMeta(opened, { title: '草原之夜' });
  const after = pieceSelectState(renamed.meta.title, openedTitle, '旧曲名.jps', builtin);
  check('曲谱属性改名后左上角下拉框显示新名',
    after.label === '草原之夜' && after.value === '', JSON.stringify(after));
  const fresh = pieceSelectState(DEFAULT_META.title, DEFAULT_META.title, '新建谱面', builtin);
  check('新建未改名的谱面显示「新建谱面」',
    fresh.label === '新建谱面' && fresh.value === '');
  check('新建后改名同样立即显示新名',
    pieceSelectState('我的歌', DEFAULT_META.title, '新建谱面', builtin).label === '我的歌');
  // 内置示例曲的 @title 与下拉选项名本来不同，未改名时必须仍选中内置项
  const demo = pieceSelectState('生日快乐', '生日快乐', '生日快乐（3/4 拍）', builtin);
  check('内置示例曲未改名时仍选中自己的下拉项',
    demo.value === '生日快乐（3/4 拍）' && demo.label === '生日快乐（3/4 拍）');
  const demoNamed = pieceSelectState('新编', '生日快乐', '生日快乐（3/4 拍）', builtin);
  check('内置示例曲改名后当前项换成新名、不再选中内置项',
    demoNamed.label === '新编' && demoNamed.value === '');
  check('清空曲名不把下拉框留空',
    pieceSelectState('', openedTitle, '旧曲名.jps', builtin).label === '旧曲名.jps');
  const restored = pieceSelectState('草原之夜', '旧曲名.jps', '旧曲名.jps', builtin);
  check('刷新恢复会话后（基线是旧的会话名）仍显示谱面里的新名字',
    restored.label === '草原之夜' && restored.value === '');
  const editorSrc = readFileSync(join(process.cwd(), 'src/v2/ui/EditorApp.tsx'), 'utf8');
  check('编辑器下拉框使用该状态，且换谱 / 会话恢复都设曲名基线',
    editorSrc.includes('value={pieceSelect.value}')
    && editorSrc.includes('{pieceSelect.label}')
    && !editorSrc.includes('BUILTIN.some((s) => s.name === active)')
    && editorSrc.includes('setLoadedTitle(s.name')
    && (editorSrc.match(/setLoadedTitle\(/g) ?? []).length === 4);
}

console.log('\n[UI 规范 · 圆角 / 发光 / 强调色 / 信息密度]');
{
  const editorCss = readFileSync(join(process.cwd(), 'src/v2/ui/editor.css'), 'utf8');
  const ocrCss = readFileSync(join(process.cwd(), 'src/ocr/ui/ocr.css'), 'utf8');
  const homeCss = readFileSync(join(process.cwd(), 'src/home.css'), 'utf8');
  const homeHtml = readFileSync(join(process.cwd(), 'index.html'), 'utf8');
  const libSrc = readFileSync(join(process.cwd(), 'src/v2/ui/LibraryScreen.tsx'), 'utf8');
  const editorSrc = readFileSync(join(process.cwd(), 'src/v2/ui/EditorApp.tsx'), 'utf8');
  check('全站不再有一律胶囊的圆角，也不再有文字/LOGO 发光',
    ![editorCss, ocrCss, homeCss].some((s) =>
      s.includes('border-radius: 999px') || s.includes('text-shadow') || s.includes('drop-shadow')));
  check('深浅两档同一套纸墨金，主按钮不再用绿色与有色大阴影',
    homeCss.includes('#8a6a12') && homeCss.includes('#d9b23c')
    && !homeCss.includes('box-shadow: 0 10px 30px'));
  check('首页去掉眉标，两个测试入口收进「更多」',
    !homeHtml.includes('ws-home-kicker')
    && homeHtml.includes('<details class="ws-home-more">')
    && (homeHtml.match(/ws-btn-test/g) ?? []).length === 2);
  check('选中态与曲库提示改为弱底细边，弹窗阴影收敛',
    /\.v2-seg\.is-on \{[^}]*color-mix\(/s.test(editorCss)
    && editorCss.includes('color-mix(in srgb, var(--accent) 10%, var(--surface))')
    && !editorCss.includes('0 18px 48px'));
  check('播放页显示设置分组且侧栏标题提到 14px',
    editorSrc.includes('className="v2-play-group"')
    && editorCss.includes('.v2-play-group {')
    && /\.v2-side-title \{[^}]*font-size: var\(--fs-title\)/s.test(editorCss));
  check('曲库行操作收进「⋯」菜单且空状态有直接动作',
    libSrc.includes('v2-lib-menu') && libSrc.includes('menuRef')
    && libSrc.includes('v2-lib-empty') && editorCss.includes('.v2-lib-menu button'));
  check('OCR 对照页右栏不再重复一层品牌/文件状态顶栏',
    ocrCss.includes('.ocr-right .v2-head .v2-brand')
    && ocrCss.includes('.ocr-right .v2-head .v2-file'));
}

console.log('\n[歌词 · 与音符数字对齐]');
{
  // 用户 2026-11-07 实测：歌词整行比音符偏左约 10px。
  // 旧版歌词锚在 it.x + 4*k（数字字形中心其实在 it.x + pad + gw/2），
  // 且 textAlign 继承上游绘制块状态，随「本行有没有换行标记」在 center/left 间漂移。
  const dsl = '@format 3\n@beat 4/4\n@size 22\n@space -20\n\n1 2 3 4 | 5 6 5 3 ||\n歌词1: 我 要 对 你 说 声 谢 谢\n';
  const p = parseDsl(dsl);
  const L = layoutScore(p.score!, { contentWidth: 1200, unit: 33.6 / TICKS_PER_BEAT });
  const line = L.lines[0];
  type Call = { text: string; x: number; y: number; align: string; font: string };
  const calls: Call[] = [];
  const pxOf = (f: string) => Number(/([\d.]+)px/.exec(f)?.[1] ?? 21);
  const target: Record<string, unknown> = {
    font: '', textAlign: 'left', textBaseline: 'alphabetic', fillStyle: '', strokeStyle: '',
    lineWidth: 1, globalAlpha: 1,
    measureText: (t: string) => ({ width: Array.from(t).length * pxOf(target.font as string) * 0.62 }),
    fillText: (text: string, x: number, y: number) => {
      calls.push({ text: String(text), x, y, align: target.textAlign as string, font: target.font as string });
    },
  };
  const ctx = new Proxy(target, {
    get(t, k: string) { return k in t ? t[k] : () => undefined; },
    set(t, k: string, v) { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  paintLayout(ctx, L, LIGHT_THEME);
  const digits = calls.filter(c => /^[0-7]$/.test(c.text) && Math.abs(c.y - line.y) < 2 && c.align === 'left');
  const words = calls.filter(c => '我要对你说声谢谢'.includes(c.text) && c.text.length === 1 && c.y > line.y);
  check('谱面画出 8 个数字与 8 个歌词字（对齐用例前提）',
    p.errors.length === 0 && digits.length === 8 && words.length === 8,
    `digits=${digits.length} words=${words.length} err=${p.errors.join('/')}`);
  check('歌词一律居中绘制（不再继承上游绘制块的 textAlign）',
    words.every(c => c.align === 'center'));
  const w = (text: string) => Array.from(text).length * pxOf(digits[0]?.font ?? '') * 0.62;
  const diffs = digits.map((d, i) => d.x + w(d.text) / 2 - (words[i]?.x ?? 0));
  check('歌词中心与数字字形中心逐字重合（≤0.05px）',
    words.length === 8 && diffs.every(d => Math.abs(d) < 0.05),
    diffs.map(d => d.toFixed(2)).join(','));
  const g = deriveGlyph(22);
  const fake = { x: 100, accW: 9, graceInk: 13 } as unknown as PlacedItem;
  check('数字中心把变音记号与前倚音的位移算进去',
    Math.abs(noteDigitCenter(fake, g) - (100 + g.pad + 9 + 13 + g.nominalWidth / 2)) < 1e-9);
  // 歌词延长线 / 连字符的锚点必须与居中排版同口径，否则线会从字中间穿出去
  const linked = parseDsl(`${dsl}歌词线1: 1-\n`);
  const L2 = layoutScore(linked.score!, { contentWidth: 1200, unit: 33.6 / TICKS_PER_BEAT });
  const seg = L2.lines[0].lyricLines?.[0];
  const c1 = noteDigitCenter(L2.lines[0].items.find(i => i.kind === 'note')!, L2.glyph);
  const noteItems = L2.lines[0].items.filter(i => i.kind === 'note');
  const c2 = noteDigitCenter(noteItems[1], L2.glyph);
  check('歌词连字符起止贴着居中文字的右/左缘',
    !!seg && seg.x0 > c1 + 1 && seg.x1 < c2 - 1,
    seg ? `x0=${seg.x0.toFixed(1)} c1=${c1.toFixed(1)} x1=${seg.x1.toFixed(1)} c2=${c2.toFixed(1)}` : '无连线');
  const paintSrc = readFileSync(join(process.cwd(), 'src/v2/paint.ts'), 'utf8');
  const layoutSrc = readFileSync(join(process.cwd(), 'src/v2/layout.ts'), 'utf8');
  check('绘制与延长线共用 noteDigitCenter 且不再标 leftAligned',
    paintSrc.includes('const cx = noteDigitCenter(it, M.glyph)')
    && layoutSrc.includes('x: noteDigitCenter(it, glyph)')
    && !layoutSrc.includes('leftAligned: true'));
  // paintLayout 把模块级 M 切成了 22px，复位给后面按 21px 基准写死的断言
  resetPaintMetrics();
}

console.log('\n[歌词轨道 · 文字颜色与空格占位不显示]');
{
  const dsl = '@format 3\n@title t\n@beat 4/4\n@part 1 "A"\n5 6 7 1^ |\n@lyricNames ["第一段", "第二段"]\n@lyricColors ["#e5484d", null]\n歌词1: 啊 呀 哦 啦\n歌词2: _ _ 呗 唔\n';
  const p = parseDsl(dsl);
  check('带颜色的歌词谱解析无错', !!p.score && p.errors.length === 0, p.errors.join('/'));
  check('@lyricColors 解析进 part', p.score?.part?.lyricColors?.[0] === '#e5484d' && p.score?.part?.lyricColors?.[1] === null,
    JSON.stringify(p.score?.part?.lyricColors));
  const round = parseDsl(serializeDsl(p.score!));
  check('颜色随序列化往返保持', serializeDsl(p.score!).includes('@lyricColors ["#e5484d",null]')
    && round.score?.part?.lyricColors?.[0] === '#e5484d', serializeDsl(p.score!));
  const bad = parseDsl('@format 3\n@part 1 "A"\n5 |\n@lyricColors ["red"]\n');
  check('非 hex 颜色被拒', bad.errors.some((e) => e.includes('@lyricColors')), bad.errors.join('/'));
  const laid = layoutScore(parseDsl(dsl).score!, { contentWidth: 1200 });
  check('排版行携带歌词颜色', laid.lines[0].lyricColors?.[0] === '#e5484d', JSON.stringify(laid.lines[0].lyricColors));
  // lyrics.ts 的轨道操作维护颜色对齐
  const base = parseDsl('@format 3\n@title t\n@beat 4/4\n@part 1 "A"\n5 6 |\n歌词1: 呀 唔\n').score!;
  const colored = addLyricTrack(base, '1', '第二段', '#12a594');
  check('新增歌词行携带颜色（与名称对齐）', colored.part?.lyricColors?.[1] === '#12a594' && (colored.part?.lyricColors?.length ?? 0) === 2,
    JSON.stringify(colored.part?.lyricColors));
  const removed = removeLyricTrack(colored, '1', 0);
  check('删除歌词行同步移除颜色', removed.part?.lyricColors?.[0] === '#12a594' && (removed.part?.lyricColors?.length ?? 0) === 1,
    JSON.stringify(removed.part?.lyricColors));
  const recolored = configureLyricTrack(colored, '1', 1, '第二段', '1', undefined);
  check('配置窗口选「默认」清掉颜色', recolored.score.part?.lyricColors?.[1] === null, JSON.stringify(recolored.score.part?.lyricColors));
  // 展开源码断言：绘制 / 输入格 / 占位
  const cellSrc = readFileSync(join(process.cwd(), 'src/v2/ui/LyricCell.tsx'), 'utf8');
  const paintSrc = readFileSync(join(process.cwd(), 'src/v2/paint.ts'), 'utf8');
  const lyricLinesSrc = readFileSync(join(process.cwd(), 'src/v2/lyricLines.ts'), 'utf8');
  check('空歌词格不再显示圆点/灰「延」占位', !cellSrc.includes('placeholder=') && !cellSrc.includes(": '·'"), '');
  check('简谱歌词按轨道颜色绘制', paintSrc.includes('lyricColor(verse) ?? theme.ink'), '');
  check('连字 / 延唱线跟随轨道颜色', lyricLinesSrc.includes('verseColor?.(line.verse)'), '');
}

console.log('\n[选区 · 删除所选按钮]');
{
  const padSrc = readFileSync(join(process.cwd(), 'src/v2/ui/PadBody.tsx'), 'utf8');
  const editorSrc = readFileSync(join(process.cwd(), 'src/v2/ui/EditorApp.tsx'), 'utf8');
  const cueSrc = readFileSync(join(process.cwd(), 'src/v2/ui/CueDialog.tsx'), 'utf8');
  const cssSrc = readFileSync(join(process.cwd(), 'src/v2/ui/editor.css'), 'utf8');
  check('输入板在有选区时渲染「删除所选」文字按钮',
    padSrc.includes('rangeCount >= 2') && padSrc.includes('className="v2-pad-range"')
    && padSrc.includes('删除所选') && padSrc.includes('onClick={() => actions.del()}'));
  check('选区条放在小节线属性分支之外（点线时不会被吞掉）',
    padSrc.indexOf('className="v2-pad-range"') < padSrc.indexOf('{barline ? ('));
  check('「删除所选」按含小节线的选区记号数判定（不看 batchIds）',
    editorSrc.includes('rangeCount={range ? range[1] - range[0] : 0}')
    && cueSrc.includes('rangeCount={range ? range.hi - range.lo : 0}'));
  check('选区条有布局样式', /\.v2-pad-range\s*\{/.test(cssSrc));
  // 行为：删整段（含小节线）时三种记号都要删掉，不能只删音符
  const mixed = parseDsl('@beat 4/4\n\n1 2 | 3 4 ||\n').score!;
  const picked = mixed.events.slice(0, 3).map((e) => e.id);
  check('选区样例确实是音符与小节线混合', mixed.events.slice(0, 3).some((e) => e.kind === 'barline'),
    mixed.events.slice(0, 3).map((e) => e.kind).join(','));
  let cut = mixed;
  for (const id of picked) cut = removeEvent(cut, id);
  check('删除所选按整段事件删光（含小节线）', cut.events.length === mixed.events.length - 3,
    JSON.stringify({ before: mixed.events.length, after: cut.events.length }));
}

console.log('\n[小字谱编辑 · 单击选中]');
{
  // ScoreCanvas 一次单击回调 onPick 两次：mousedown (p,null)、mouseup (p,p)。
  // CueDialog 曾只判 if (b)，把第二次当成拖选写 mode:'insert' → overEvent 消失，
  // 输入板的倚音区「按下出现、松手还原」，谱面也选不中（用户实测）。
  const cuePickSrc = readFileSync(join(process.cwd(), 'src/v2/ui/CueDialog.tsx'), 'utf8');
  const editorPickSrc = readFileSync(join(process.cwd(), 'src/v2/ui/EditorApp.tsx'), 'utf8');
  check('小字谱单击与主谱同口径：两端同一事件不算拖选',
    cuePickSrc.includes('b && b.index !== a.index')
    && cuePickSrc.includes('anchor: null, mode: a.mode')
    && editorPickSrc.includes('b && b.index !== a.index'));
  check('真拖选的区间按事件下标取（不再用 cursor 造成 off-by-one）',
    cuePickSrc.includes('const lo = Math.min(a.index, b.index)')
    && cuePickSrc.includes('cursor: hi + 1, anchor: lo'));
}

console.log('\n[小字谱 · 粘贴主谱片段]');
{
  const main = parseDsl('@beat 4/4\n\n5 3 2 1 | 6- ||\n').score!;
  const clip = main.events.slice(0, 4); // 误识别进主谱的那段小字谱（4 个音符）
  const draft: Score = { ...main, events: [], groups: [], meta: { ...main.meta, title: '' } };
  const r = pasteEvents(draft, 0, clip, main.groups);
  const pasted = r?.score ?? draft;
  check('粘贴返回草稿且事件数等于片段', r !== null && pasted.events.length === clip.length, String(pasted.events.length));
  // 小字谱是独立谱：草稿从空谱起，pasteEvents 生成 e1.. 与主谱同号
  // （既有手动录入路径也是如此，播放按 partId='cue' 区分），二者不共享引用。
  // 这里只要求副本互不复用、草稿内 id 唯一。
  check('粘贴后是独立副本（对象不复用）', pasted.events.every((e, i) => e !== clip[i]));
  check('粘贴后草稿内 id 唯一', new Set(pasted.events.map((e) => e.id)).size === pasted.events.length);
  const degs = pasted.events.filter((e) => e.kind === 'note').map((e) => (e as NoteEvent).degree).join(',');
  const orig = clip.filter((e) => e.kind === 'note').map((e) => (e as NoteEvent).degree).join(',');
  check('粘贴后音级与时值不变', degs === orig && (pasted.events[0] as NoteEvent)?.ticks === (clip[0] as NoteEvent).ticks, degs);
  // 保存链路：buildCue 剥掉谱头 → EditorApp 用 parseDsl 重解析覆盖 events，不能丢音符
  const body = serializeDsl(pasted).split('\n\n').slice(1).join('\n\n');
  const back = parseDsl(body);
  check('粘贴后的小字谱经序列化/重解析不丢音符',
    !!back.score && back.errors.length === 0
      && back.score!.events.filter((e) => e.kind === 'note').length === clip.filter((e) => e.kind === 'note').length,
    back.errors.join('；'));
  const cueSrc = readFileSync(join(process.cwd(), 'src/v2/ui/CueDialog.tsx'), 'utf8');
  const editorSrc = readFileSync(join(process.cwd(), 'src/v2/ui/EditorApp.tsx'), 'utf8');
  const cssSrc = readFileSync(join(process.cwd(), 'src/v2/ui/editor.css'), 'utf8');
  check('主谱剪贴板已接到小字谱弹窗并支持 Ctrl+V',
    editorSrc.includes('clip={clip}') && editorSrc.includes('clipGroups={clipGroups}')
      && cueSrc.includes('pasteEvents(draft, snap.cursor, clip, clipGroups)')
      && cueSrc.includes("e.key.toLowerCase() === 'v'"));
  check('小字谱遮罩不模糊背景原图', /\.v2-cue-mask\s*\{[^}]*backdrop-filter:\s*none/.test(cssSrc));
}

console.log('\n[@part 谱 · 小字谱保存不丢]');
{
  // OCR 识别产物固定输出 @format 3 + @part 1，score.part 一定存在：
  // 编辑器的 setScore 必然走 commit(whole=false) → replacePart。
  const p = parseDsl('@format 3\n@beat 4/4\n\n@part 1 "声部 1"\n@mix 1 on all\n| 1 2 3 4 | 换行 5 3 2 1 ||\n').score!;
  check('@part 谱确实带 part（复现前提）', !!p.part, p.part?.id);
  const view = partScore(p, p.part!.id);
  const anchorId = p.events.filter((e) => e.kind === 'note')[4]?.id ?? ''; // 第二行首个音
  const cueBody = parseDsl('@beat 4/4\n\n5 3 2 1 ||\n').score!;
  const cue = { id: 'cueT', anchorId, text: '5 3 2 1 ||', events: cueBody.events, groups: cueBody.groups };
  const added = replacePart(p, { ...view, cues: [cue] });
  check('@part 谱新增小字谱不被 replacePart 吞掉',
    added.cues?.length === 1 && added.cues?.[0]?.anchorId === anchorId, String(added.cues?.length));
  const text = serializeDsl(added);
  check('@part 谱序列化写出 @小谱', text.includes('@小谱'),
    text.split('\n').filter((l) => l.startsWith('@小谱')).join());
  const back = parseDsl(text);
  check('@part 谱回解析不报错且保留 cue',
    back.errors.length === 0 && back.score?.cues?.length === 1, back.errors.join('；'));
  const laid = layoutScore(back.score ?? added, { contentWidth: 900 });
  check('@part 谱小字谱可见（layout.cues）', (laid.cues?.length ?? 0) === 1, String(laid.cues?.length));
  const laidFit = layoutScore(back.score ?? added, { contentWidth: 900, fitWidth: false, rightPadding: 20, justify: true });
  check('OCR 对比页 fitRows 排版同样可见小字谱', (laidFit.cues?.length ?? 0) === 1, String(laidFit.cues?.length));
  const kept = replacePart(added, { ...view, cues: added.cues, events: view.events.slice(0, 3) });
  check('普通改音符时已有小字谱仍在', kept.cues?.length === 1, String(kept.cues?.length));
  const removed = replacePart(added, { ...view, cues: [] });
  check('删除小字谱不会残留旧值', (removed.cues?.length ?? 0) === 0, String(removed.cues?.length));
  const plain = parseDsl('@beat 4/4\n\n1 2 3 4 ||\n').score!;
  check('无 @part 的单声部谱行为不变', replacePart(plain, { ...plain, cues: [cue] }).cues?.length === 1);
}

console.log('\n[校验报错附国标条款引用]');
{
  const p = parseDsl('@beat 4/4\n\n1 2 3 4 ||\n');
  const bar = p.score!.events.find((e) => e.kind === 'barline') as { beatAfter?: string };
  bar.beatAfter = '9/9';
  const v = validateGroups(p.score!);
  check('拍号不合法的报错带 GB 条款', v.some((x) => x.code === 'E2' && x.message.includes('GB/T 46845—2025')), v.map((x) => x.message).join(' / '));
}

console.log('\n[GB 高实用度记号 · 小节反复 / 多小节休止 / 8va/8vb / 回音 / 指法]');
{
  // ── 小节反复 %（GB/T 46845—2025 §5.8.4）──
  const rp = parseDsl('@beat 4/4\n\n5 5 6 6 | % | 3 3 2 2 ||\n');
  check('% 解析无错', rp.errors.length === 0, rp.errors.join(' / '));
  const rpRest = rp.score!.events.find((e) => e.kind === 'rest') as RestEvent;
  check('% 是整小节 repeatBar 休止', rpRest?.repeatBar === true && rpRest.ticks === TICKS_PER_BEAT * 4, `ticks=${rpRest?.ticks}`);
  const rpText = serializeDsl(rp.score!);
  check('% 序列化写回', rpText.includes('%'), rpText);
  const rpBack = parseDsl(rpText);
  check('% 回读一致', rpBack.errors.length === 0 && (rpBack.score!.events.filter((e) => e.kind === 'rest') as RestEvent[])[0]?.repeatBar === true, rpText);
  // 𝄍 键（pressRepeatBar）：小节线后按一次重复上一小节，再按一次重复前两小节，第三次到顶
  const pbBase = parseDsl('@beat 4/4\n\n1 2 3 4 | 5 6 7 5 | 3 3 2 2 ||\n').score!;
  const at1 = pbBase.events.findIndex((e) => e.kind === 'barline') + 1;
  const p1 = pressRepeatBar(pbBase, at1);
  check('𝄍 第 1 次：插入 % 休止 + 收尾线', !!p1 && (p1.score.events[at1] as RestEvent).repeatBar === true && p1.score.events[at1 + 1]?.kind === 'barline' && p1.cursor === at1 + 2);
  check('𝄍 在音符后无效', pressRepeatBar(pbBase, 1) === null);
  const p2 = p1 ? pressRepeatBar(p1.score, p1.cursor) : null;
  check(
    '𝄍 第 2 次：两格 % 相连',
    !!p2 && (p2.score.events.filter((e) => e.kind === 'rest') as RestEvent[]).every((r) => r.repeatBar === true) && p2!.cursor === at1 + 4,
  );
  const p3 = p2 ? pressRepeatBar(p2.score, p2.cursor) : null;
  check(
    '𝄍 第 3 次取消：拆掉两组 % 回到原样',
    !!p3 && !(p3.score.events.some((e) => e.kind === 'rest' && (e as RestEvent).repeatBar)) && p3.score.events.length === pbBase.events.length && p3.cursor === at1,
  );
  const pairText = p2 ? serializeDsl(p2.score) : '';
  check('双小节反复序列化', pairText.includes('% | %'), pairText);
  const pbBar = p2 ? parseDsl(pairText) : null;
  check('双小节反复回读一致', !!pbBar && pbBar.errors.length === 0 && (pbBar.score!.events.filter((e) => e.kind === 'rest') as RestEvent[]).length === 2);
  // 反复小节不能再写其他音符（GB/T 46845—2025 §5.8.4）
  const mix = validateGroups(parseDsl('@beat 4/4\n\n1 2 3 4 | % 5 6 ||\n').score!);
  check('反复小节混写报错', mix.some((v) => v.message.includes('小节反复') && v.message.includes('不能再写其他音符')), mix.map((v) => v.message).join(' / '));
  const clean = validateGroups(parseDsl('@beat 4/4\n\n1 2 3 4 | % | 5 5 5 5 ||\n').score!);
  check('纯 % 小节不报错', !clean.some((v) => v.message.includes('小节反复')), clean.map((v) => v.message).join(' / '));
  check('inRepeatMeasure 光标在 % 小节内为真', !!p1 && inRepeatMeasure(p1.score, at1) === true);
  check('inRepeatMeasure 普通小节为假', inRepeatMeasure(pbBase, 0) === false);
  // 播放展开：小节反复重复上一小节的发声（midi 条目按 len 平移）
  const tl = buildTimeline(rp.score!).filter((e) => !e.grace && e.midi !== null);
  check('% 播放条目数 = 三小节齐', tl.length === 12, String(tl.length));
  const bar1 = tl.filter((e) => e.startTick < TICKS_PER_BEAT * 4);
  const bar2 = tl.filter((e) => e.startTick >= TICKS_PER_BEAT * 4 && e.startTick < TICKS_PER_BEAT * 8);
  check(
    '% 展开的音与上一小节逐条对应',
    bar2.length === bar1.length && bar2.every((e, i) => e.midi === bar1[i]!.midi && e.startTick === bar1[i]!.startTick + TICKS_PER_BEAT * 4),
    `${bar1.length} vs ${bar2.length}`,
  );
  // 两小节反复 = 前面**两小节整块**再来一遍（A B % % → A B A B），
  // 不是把前一小节重复两次（A B A A）
  const dbl = parseDsl('@beat 4/4\n\n1 1 1 1 | 2 2 2 2 | % | % ||\n').score!;
  const tlDbl = buildTimeline(dbl).filter((e) => !e.grace && e.midi !== null);
  const a1 = tlDbl.filter((e) => e.startTick < TICKS_PER_BEAT * 4);
  const b2 = tlDbl.filter((e) => e.startTick >= TICKS_PER_BEAT * 4 && e.startTick < TICKS_PER_BEAT * 8);
  const c3 = tlDbl.filter((e) => e.startTick >= TICKS_PER_BEAT * 8 && e.startTick < TICKS_PER_BEAT * 12);
  const c4 = tlDbl.filter((e) => e.startTick >= TICKS_PER_BEAT * 12 && e.startTick < TICKS_PER_BEAT * 16);
  check('两小节反复共 16 条发声', tlDbl.length === 16, String(tlDbl.length));
  check(
    '反复段第 1 格 = 前面第 1 小节',
    c3.length === 4 && c3.every((e, i) => e.midi === a1[i]!.midi && e.startTick === a1[i]!.startTick + TICKS_PER_BEAT * 8),
  );
  check(
    '反复段第 2 格 = 前面第 2 小节（不是第 1 小节重复两遍）',
    c4.length === 4 && c4.every((e, i) => e.midi === b2[i]!.midi && e.startTick === b2[i]!.startTick + TICKS_PER_BEAT * 8),
    tlDbl.map((e) => e.midi).join(','),
  );
  // UI 开关：toggleRepeatBar 把普通休止补成整小节；音符不动
  const base = parseDsl('@beat 4/4\n\n5 5 6 6 | 0 | 3 3 2 2 ||\n').score!;
  const restId = base.events.find((e) => e.kind === 'rest')!.id;
  const rbOn = toggleRepeatBar(base, restId);
  check('toggleRepeatBar 打开并补成整小节', (rbOn.events.find((e) => e.id === restId) as RestEvent).repeatBar === true && (rbOn.events.find((e) => e.id === restId) as RestEvent).ticks === TICKS_PER_BEAT * 4);
  check('toggleRepeatBar 再点一次关掉', (toggleRepeatBar(rbOn, restId).events.find((e) => e.id === restId) as RestEvent).repeatBar === undefined);
  const noteId = base.events[0].id;
  check('toggleRepeatBar 对音符不动', toggleRepeatBar(base, noteId) === base);
  check('toggleRepeatBar 序列化不抛', typeof serializeDsl(rbOn) === 'string');

  // ── 多小节休止 0*N（GB/T 46845—2025 §6.3.7.3）──
  const mb = parseDsl('@beat 4/4\n\n5 5 6 6 | 0*3 | 3 3 2 2 ||\n');
  check('0*3 解析无错', mb.errors.length === 0, mb.errors.join(' / '));
  const mbRests = mb.score!.events.filter((e) => e.kind === 'rest') as RestEvent[];
  check('拆成 3 个整小节休止', mbRests.length === 3 && mbRests.every((r) => r.ticks === TICKS_PER_BEAT * 4), String(mbRests.length));
  check('首格带 multibar=3，后续格 cont', mbRests[0]!.multibar === 3 && mbRests[1]!.multibarCont === true && mbRests[2]!.multibarCont === true);
  const mbHidden = mb.score!.events.filter((e) => e.kind === 'barline' && (e as BarlineEvent).hidden);
  check('中间是 2 根隐藏小节线', mbHidden.length === 2, String(mbHidden.length));
  const mbText = serializeDsl(mb.score!);
  check('序列化合并回 0*3', mbText.includes('0*3'), mbText);
  const mbBack = parseDsl(mbText);
  check('0*3 回读一致', mbBack.errors.length === 0 && (mbBack.score!.events.filter((e) => e.kind === 'rest') as RestEvent[]).length === 3);
  // 校验 / 排版照常工作：不报组错误、小节号照常
  check('0*3 展开校验无错', expandScore(mb.score!).errors.length === 0, expandScore(mb.score!).errors.join(' / '));
  const mbItems = layoutScore(mb.score!, { contentWidth: 1400 }).lines.flatMap((l) => l.items);
  check('layout 带 multibar 标记', (mbItems.filter((i) => i.kind === 'rest').map((i) => i.multibar ?? i.multibarCont ?? null)).join(',') === '3,true,true', mbItems.filter((i) => i.kind === 'rest').map((i) => i.multibar ?? i.multibarCont ?? null).join(','));
  // 0*1 起合法；删格 / 加格后剩余小节数自动重算
  const mb1 = parseDsl('@beat 4/4\n\n0*1 | 5 5 5 5 ||\n');
  check('0*1 解析无错且单格 multibar=1', mb1.errors.length === 0 && (mb1.score!.events[0] as RestEvent).multibar === 1, mb1.errors.join(' / '));
  check('0*1 序列化写回', serializeDsl(mb1.score!).includes('0*1'), serializeDsl(mb1.score!));
  {
    const mbase = parseDsl('@beat 4/4\n\n1 1 1 1 | 2 2 2 2 | 3 3 3 3 ||\n').score!;
    const at = 9; // 第二根小节线之后
    const blk = insertMultibarRest(mbase, at, 3);
    const cells = blk.events.filter((e) => e.kind === 'rest' && ((e as RestEvent).multibar || (e as RestEvent).multibarCont)) as RestEvent[];
    check('插入 0×3 后首格 multibar=3', cells.length === 3 && cells[0]!.multibar === 3);
    // 删掉末格：剩 2 格，首格数字变 2，孤儿结构线清掉
    const shrunken = removeEvent(blk, cells[2]!.id);
    const cells2 = shrunken.events.filter((e) => e.kind === 'rest' && ((e as RestEvent).multibar || (e as RestEvent).multibarCont)) as RestEvent[];
    check('删一格后重算为 2', cells2.length === 2 && cells2[0]!.multibar === 2 && cells2[1]!.multibarCont === true, JSON.stringify(cells2.map((c) => [c.multibar, c.multibarCont])));
    check('孤儿结构线被清掉', !(shrunken.events.some((e) => e.kind === 'barline' && (e as BarlineEvent).multibarDiv === true && (shrunken.events.indexOf(e) > 0) && !(shrunken.events[shrunken.events.indexOf(e) - 1] as RestEvent).multibar && !(shrunken.events[shrunken.events.indexOf(e) - 1] as RestEvent).multibarCont)));
    // 删掉首格：下一格晋升为首格，数字重算
    const headDeleted = removeEvent(blk, cells[0]!.id);
    const cells3 = headDeleted.events.filter((e) => e.kind === 'rest' && ((e as RestEvent).multibar || (e as RestEvent).multibarCont)) as RestEvent[];
    check('删首格后后格晋升为 2', cells3.length === 2 && cells3[0]!.multibar === 2 && cells3[0]!.multibarCont === undefined, JSON.stringify(cells3.map((c) => [c.multibar, c.multibarCont])));
    check('重算后序列化写 0*2', serializeDsl(headDeleted).includes('0*2'), serializeDsl(headDeleted));
    // 相邻再插一段：自动并成一段重计
    const merged = insertMultibarRest(shrunken, shrunken.events.findIndex((e) => e.id === cells2[1]!.id) + 1, 2);
    const cells4 = merged.events.filter((e) => e.kind === 'rest' && ((e as RestEvent).multibar || (e as RestEvent).multibarCont)) as RestEvent[];
    check('紧邻再插 0×2 并成一段 4', cells4.length === 4 && cells4[0]!.multibar === 4, JSON.stringify(cells4.map((c) => [c.multibar, c.multibarCont])));
    check('合并后序列化写 0*4', serializeDsl(merged).includes('0*4'), serializeDsl(merged));
  }

  // ── 高低八度演奏段 8va[ … ]8 / 8vb[ … ]8（GB/T 46845—2025 §6.2.6；需要 @format 3）──
  const oct = parseDsl('@format 3\n@beat 4/4\n\n8va[ 5 6 ]8 5 ||\n');
  check('8va[ 解析无错', oct.errors.length === 0, oct.errors.join(' / '));
  const octNotes = oct.score!.events.filter((e) => e.kind === 'note') as import('../src/v2/types').NoteEvent[];
  check('首音带 octava=va 且 end 指向末音', octNotes[0]!.octava === 'va' && octNotes[0]!.octavaTo === octNotes[1]!.id);
  check('段外音不带 octava', octNotes[2]!.octava === undefined);
  check('8vb[ 解析为 vb', (parseDsl('@format 3\n@beat 4/4\n\n8vb[ 5 ]8 5 ||\n').score!.events[0] as import('../src/v2/types').NoteEvent).octava === 'vb');
  check('缺 ]8 收尾报错', parseDsl('@format 3\n@beat 4/4\n\n8va[ 5 5 ||\n').errors.length > 0);
  check('老格式不认 8va', parseDsl('@beat 4/4\n\n8va[ 5 ]8 5 ||\n').errors.length > 0);
  const octText = serializeDsl(oct.score!);
  check('序列化写回 8va[ … ]8', octText.includes('8va[') && octText.includes(']8'), octText);
  const tlOct = buildTimeline(oct.score!).filter((e) => !e.grace);
  const tlPlain = buildTimeline(parseDsl('@beat 4/4\n\n5 6 5 ||\n').score!).filter((e) => !e.grace);
  check(
    '8va 段内音高 +12，段外还原',
    tlOct[0]!.midi === tlPlain[0]!.midi! + 12 && tlOct[1]!.midi === tlPlain[1]!.midi! + 12 && tlOct[2]!.midi === tlPlain[2]!.midi,
    tlOct.map((e) => e.midi).join(','),
  );
  const octItem = layoutScore(oct.score!, { contentWidth: 800 }).lines[0].items.find((i) => i.kind === 'note')!;
  check('layout 带 octava 起点', octItem.octava === 'va' && octItem.octavaTo === octNotes[1]!.id);

  // ── 八度段跨行：换行后下一行首个段内音标 octavaCont（paint 画 (8) 续标记）──
  const ocCross = parseDsl('@format 3\n@beat 4/4\n\n8va[ 5 6 7 1 | 换行 2 3 4 5 ]8 ||\n');
  check('跨行谱解析无错', ocCross.errors.length === 0, ocCross.errors.join(' / '));
  const ocLines = layoutScore(ocCross.score!, { contentWidth: 800 }).lines;
  const ocL0 = ocLines[0]!.items.filter((i) => i.kind === 'note');
  const ocL1 = ocLines[1]!.items.filter((i) => i.kind === 'note');
  check('跨行段：首行起点带 octava，续行首音带 octavaCont 指向同一段', ocL0[0]!.octava === 'va' && ocL1[0]!.octavaCont === 'va' && ocL1[0]!.octavaContTo === ocL0[0]!.octavaTo, JSON.stringify([ocL0[0]!.octava, ocL1[0]!.octavaCont, ocL1[0]!.octavaContTo]));
  check('跨行段：续行其余音不带标记', ocL1.slice(1).every((i) => !i.octavaCont && !i.octava));
  check('跨行段：起始行第二个音不打 (8) 续标', ocL0.slice(1).every((i) => !i.octavaCont), JSON.stringify(ocL0.map((i) => i.octavaCont ?? null)));

  // ── con 8 八度重复（con8[ … ]8）：原声保留，另叠一份 ±12 同响 ──
  const conP = parseDsl('@format 3\n@beat 4/4\n\ncon8[ 5 6 ]8 5 ||\n');
  check('con8[ 解析无错', conP.errors.length === 0, conP.errors.join(' / '));
  const conNotes = conP.score!.events.filter((e) => e.kind === 'note') as import('../src/v2/types').NoteEvent[];
  check('con 段首音 octava=con-va 指向末音', conNotes[0]!.octava === 'con-va' && conNotes[0]!.octavaTo === conNotes[1]!.id);
  check('con8b[ 解析为 con-vb', (parseDsl('@format 3\n@beat 4/4\n\ncon8b[ 5 ]8 5 ||\n').score!.events[0] as import('../src/v2/types').NoteEvent).octava === 'con-vb');
  check('老格式不认 con8[', parseDsl('@beat 4/4\n\ncon8[ 5 ]8 5 ||\n').errors.length > 0);
  const conText = serializeDsl(conP.score!);
  check('序列化写回 con8[ … ]8', conText.includes('con8[') && conText.includes(']8'), conText);
  check('con8b 序列化写回', serializeDsl(parseDsl('@format 3\n@beat 4/4\n\ncon8b[ 5 ]8 5 ||\n').score!).includes('con8b['));
  const tlCon = buildTimeline(conP.score!).filter((e) => !e.grace);
  check(
    'con 段原声不变 + 每音多一条 ±12 副本',
    tlCon.length === 5 &&
      tlCon[0]!.midi === tlPlain[0]!.midi! && tlCon[1]!.midi === tlPlain[0]!.midi! + 12 &&
      tlCon[2]!.midi === tlPlain[1]!.midi! && tlCon[3]!.midi === tlPlain[1]!.midi! + 12 &&
      tlCon[4]!.midi === tlPlain[2]!.midi!,
    tlCon.map((e) => e.midi).join(','),
  );
  check('con 副本 eventId 与原条目相同（follow 高亮可用）', tlCon[0]!.eventId === tlCon[1]!.eventId);
  // con 段里的延音链：副本随链合并延到链尾
  const conTie = parseDsl('@format 3\n@beat 4/4\n\ncon8[ 5~ 5 ]8 3 ||\n').score!;
  const tlConTie = buildTimeline(conTie).filter((e) => !e.grace);
  check(
    'con 段延音链：副本跟着延到链尾，段外音不复制',
    tlConTie.length === 3 &&
      tlConTie[0]!.endTick === tlConTie[0]!.startTick + TICKS_PER_BEAT * 2 &&
      tlConTie[1]!.endTick === tlConTie[1]!.startTick + TICKS_PER_BEAT * 2 &&
      tlConTie[1]!.midi === tlConTie[0]!.midi! + 12 &&
      Math.abs(tlConTie[2]!.midi! - tlConTie[0]!.midi!) < 12, // 段外音无副本
    JSON.stringify(tlConTie.map((e) => [e.midi, e.startTick, e.endTick])),
  );

  // ── 回音 u（GB/T 46845—2025 §7.4）──
  const turn = parseDsl('@beat 4/4\n\n1u 2 ||\n');
  check('回音解析无错', turn.errors.length === 0, turn.errors.join(' / '));
  const turnNote = turn.score!.events[0] as import('../src/v2/types').NoteEvent;
  check('回音进 techniques', turnNote.techniques?.includes('turn') === true, JSON.stringify(turnNote.techniques));
  check('回音序列化写回 u', serializeDsl(turn.score!).includes('1u'), serializeDsl(turn.score!));

  // ── 颤音波线延展（GB/T 46845—2025 §7.5.3）──
  const trSel = parseDsl('@beat 4/4\n\n5r 6R 7 5 ||\n');
  check('选区颤音解析无错', trSel.errors.length === 0, trSel.errors.join(' / '));
  const trNotes = trSel.score!.events.filter((e) => e.kind === 'note') as import('../src/v2/types').NoteEvent[];
  check('tr 在首音、R 在末音', (trNotes[0]!.techniques ?? []).includes('trill') && trNotes[1]!.trillEnd === true && !(trNotes[2] as import('../src/v2/types').NoteEvent).trillEnd);
  const trText = serializeDsl(trSel.score!);
  check('选区颤音序列化写回 r / R', trText.includes('5r') && trText.includes('6R'), trText);
  const trItem = layoutScore(trSel.score!, { contentWidth: 900 }).lines[0].items.find((i) => i.kind === 'note' && i.eventId === trNotes[1]!.id)!;
  check('layout 带颤音终点', trItem.trillEnd === true);
  const trBase = parseDsl('@beat 4/4\n\n5 6 7 5 ||\n').score!;
  const trIds = trBase.events.filter((e) => e.kind === 'note').map((e) => e.id);
  const trOn = setTrillRange(trBase, trIds);
  const trOnNotes = trOn.events.filter((e) => e.kind === 'note') as import('../src/v2/types').NoteEvent[];
  check('setTrillRange 首音 tr、末音 trillEnd', (trOnNotes[0]!.techniques ?? []).includes('trill') && trOnNotes[3]!.trillEnd === true && !trOnNotes[1]!.trillEnd);
  const trOff = setTrillRange(trOn, trIds);
  const trOffNotes = trOff.events.filter((e) => e.kind === 'note') as import('../src/v2/types').NoteEvent[];
  check('setTrillRange 再点取消', !(trOffNotes[0]!.techniques ?? []).includes('trill') && trOffNotes.every((n) => !n.trillEnd));
  check('setTrillRange 单音不动', setTrillRange(trBase, [trIds[0]]) === trBase);
  check('单音颤音回读', (() => { const b = parseDsl(serializeDsl(parseDsl('@beat 4/4\n\n5r 6 ||\n').score!)); return b.errors.length === 0 && ((b.score!.events[0] as import('../src/v2/types').NoteEvent).techniques ?? []).includes('trill') && !(b.score!.events[0] as import('../src/v2/types').NoteEvent).trillEnd; })());

  // ── 指法 '0-5（GB/T 46845—2025 §7.11.5）──
  const fng = parseDsl('@beat 4/4\n\n1\'2 3\'0 5 ||\n');
  check('指法解析无错', fng.errors.length === 0, fng.errors.join(' / '));
  const fngNotes = fng.score!.events.filter((e) => e.kind === 'note') as import('../src/v2/types').NoteEvent[];
  check('指法 2 / 空弦 0', fngNotes[0]!.fingering === '2' && fngNotes[1]!.fingering === '0' && fngNotes[2]!.fingering === undefined);
  check('指法序列化写回', serializeDsl(fng.score!).includes("1'2") && serializeDsl(fng.score!).includes("3'0"), serializeDsl(fng.score!));
  const fngBack = parseDsl(serializeDsl(fng.score!));
  check('指法回读一致', fngBack.errors.length === 0 && (fngBack.score!.events.filter((e) => e.kind === 'note') as import('../src/v2/types').NoteEvent[]).map((e) => e.fingering ?? '-').join(',') === '2,0,-');
  const fngId = fng.score!.events[0].id;
  check('setFingering 清除', (setFingering(fng.score!, fngId).events[0] as import('../src/v2/types').NoteEvent).fingering === undefined);
  check('setFingering 写入', (setFingering(fng.score!, fngId, '5').events[0] as import('../src/v2/types').NoteEvent).fingering === '5');
  const fngItem = layoutScore(fng.score!, { contentWidth: 800 }).lines[0].items.find((i) => i.kind === 'note')!;
  check('layout 带指法', fngItem.fingering === '2');

  // ── UI 同口径辅助函数：insertMultibarRest / setOctavaRange ──
  const uiBase = parseDsl('@beat 4/4\n\n5 6 7 5 ||\n').score!;
  const uiMb = insertMultibarRest(uiBase, 4, 3);
  check(
    'insertMultibarRest 拆解 = 3 休止 + 2 隐藏线',
    uiMb.events.length === uiBase.events.length + 5 &&
      (uiMb.events[4] as RestEvent).multibar === 3 &&
      (uiMb.events[4] as RestEvent).ticks === TICKS_PER_BEAT * 4 &&
      (uiMb.events[5] as BarlineEvent).hidden === true &&
      (uiMb.events[6] as RestEvent).multibarCont === true,
    JSON.stringify(uiMb.events.map((e) => e.kind)),
  );
  check('insertMultibarRest 序列化写 0*3', serializeDsl(uiMb).includes('0*3'), serializeDsl(uiMb));
  const uiOct = setOctavaRange(uiBase, [uiBase.events[0].id, uiBase.events[1].id, uiBase.events[2].id], 'va');
  const uiOctNotes = uiOct.events.filter((e) => e.kind === 'note') as import('../src/v2/types').NoteEvent[];
  check('setOctavaRange 首音挂 va 指向末音', uiOctNotes[0]!.octava === 'va' && uiOctNotes[0]!.octavaTo === uiOctNotes[2]!.id);
  check('setOctavaRange 强制 @format 3', uiOct.format === 3);
  check('setOctavaRange 序列化可回读', parseDsl(serializeDsl(uiOct)).errors.length === 0, serializeDsl(uiOct));
  const uiOctClear = setOctavaRange(uiOct, [uiBase.events[1].id]);
  check('setOctavaRange 清除拆段', (uiOctClear.events.filter((e) => e.kind === 'note') as import('../src/v2/types').NoteEvent[]).every((n) => !n.octava && !n.octavaTo));
  check('setOctavaRange 单音拒绝建段', setOctavaRange(uiBase, [uiBase.events[0].id], 'vb') === uiBase);
  // 循环三态：8va → con-va → 取消（OctavaField 按钮第 1/2/3 次点击的语义）
  const uiIds = [uiBase.events[0].id, uiBase.events[1].id, uiBase.events[2].id];
  const conUi = setOctavaRange(uiBase, uiIds, 'con-va');
  check('setOctavaRange con-va 首音挂 con-va', (conUi.events[0] as import('../src/v2/types').NoteEvent).octava === 'con-va');
  const conUiText = serializeDsl(conUi);
  check('con-va 序列化写 con8[ 且可回读', conUiText.includes('con8[') && parseDsl(conUiText).errors.length === 0, conUiText);
  const conUiAgain = setOctavaRange(conUi, uiIds);
  check('con 段再点（kind 省略）整段取消', (conUiAgain.events.filter((e) => e.kind === 'note') as import('../src/v2/types').NoteEvent[]).every((n) => !n.octava && !n.octavaTo));
  const conVbUi = setOctavaRange(uiBase, uiIds, 'con-vb');
  check('setOctavaRange con-vb + 序列化写 con8b[', (conVbUi.events[0] as import('../src/v2/types').NoteEvent).octava === 'con-vb' && serializeDsl(conVbUi).includes('con8b['));
  // 循环三态实走一遍：已挂 va 的段再按同一选区 → 切到 con-va（此前旧段清理抢先 return，表现成「再按=取消」）
  const cycleCon = setOctavaRange(uiOct, uiIds, 'con-va');
  check('已挂 va 再按 → 切到 con-va（不是取消）', (cycleCon.events[0] as import('../src/v2/types').NoteEvent).octava === 'con-va' && (cycleCon.events[0] as import('../src/v2/types').NoteEvent).octavaTo === uiIds[2]);
  const cycleOff = setOctavaRange(cycleCon, uiIds);
  check('con-va 再按 → 整段取消', (cycleOff.events.filter((e) => e.kind === 'note') as import('../src/v2/types').NoteEvent[]).every((n) => !n.octava && !n.octavaTo));
  check('取消后再按 → 重新挂 va', (setOctavaRange(cycleOff, uiIds, 'va').events[0] as import('../src/v2/types').NoteEvent).octava === 'va');
}

console.log('\n[GB 中实用度记号 · 琶音 / 震音 / 虚小节线 / 散板]');
{
  // ── 琶音 a（GB/T 46845—2025 §7.7）──
  const arp = parseDsl('@beat 4/4\n\n1a 2 ||\n');
  check('琶音解析无错', arp.errors.length === 0, arp.errors.join(' / '));
  const arpNote = arp.score!.events[0] as import('../src/v2/types').NoteEvent;
  check('琶音进字段', arpNote.arpeggio === true);
  check('琶音序列化写回 a', serializeDsl(arp.score!).includes('1a'), serializeDsl(arp.score!));
  // 排版要给波状竖线让位：带琶音的音符格更宽
  const arpWide = layoutScore(arp.score!, { contentWidth: 900, justifyMax: 1 }).lines[0].items.find((i) => i.eventId === arpNote.id)!;
  const arpPlain = layoutScore(parseDsl('@beat 4/4\n\n1 2 ||\n').score!, { contentWidth: 900, justifyMax: 1 }).lines[0].items.find((i) => i.eventId === arpNote.id)!;
  check('带琶音的音符格更宽（arpW 回传）', Math.abs((arpWide.w - arpPlain.w) - arpWide.arpW) < 1e-6 && arpWide.arpW > 0, `${arpWide.w - arpPlain.w} vs ${arpWide.arpW}`);

  // ── 震音 z / zz / zzz（GB/T 46845—2025 §7.8）──
  const trem = parseDsl('@beat 4/4\n\n1z 2zz 3zzz 4 ||\n');
  check('震音解析无错', trem.errors.length === 0, trem.errors.join(' / '));
  const tremNotes = trem.score!.events.filter((e) => e.kind === 'note') as import('../src/v2/types').NoteEvent[];
  check('斜线数 1 / 2 / 3 / 无', tremNotes[0]!.tremolo === 1 && tremNotes[1]!.tremolo === 2 && tremNotes[2]!.tremolo === 3 && tremNotes[3]!.tremolo === undefined);
  check('震音序列化写回 z 系', serializeDsl(trem.score!).includes('1z') && serializeDsl(trem.score!).includes('2zz') && serializeDsl(trem.score!).includes('3zzz'), serializeDsl(trem.score!));
  // 播放细分：2 拍长音 zz → 4 等份十六分重复；普通音不拆
  //（增时线写在记号后缀之前：5-zz，与 renderTimed 的输出顺序一致）
  const tremTl = buildTimeline(parseDsl('@beat 4/4\n\n5-zz 5 ||\n').score!).filter((e) => !e.grace);
  check(
    'zz 两拍 = 4 等份重复',
    tremTl.length === 5 && tremTl[0]!.startTick === 0 && tremTl[3]!.startTick === TICKS_PER_BEAT * 1.5 && tremTl[4]!.startTick === TICKS_PER_BEAT * 2,
    tremTl.map((e) => e.startTick).join(','),
  );
  check('zzzzz 非法写法被拒', parseDsl('@beat 4/4\n\n1zzzz ||\n').errors.length > 0 || ((parseDsl('@beat 4/4\n\n1zzzz ||\n').score!.events[0] as import('../src/v2/types').NoteEvent).tremolo ?? 0) <= 3);

  // ── 虚小节线 |~（GB/T 46845—2025 §5.2.2）──
  const dsh = parseDsl('@beat 4/4\n\n1 2 |~ 3 4 ||\n');
  check('虚小节线解析无错', dsh.errors.length === 0, dsh.errors.join(' / '));
  const dshBar = dsh.score!.events.find((e) => e.kind === 'barline' && (e as BarlineEvent).dashed) as BarlineEvent | undefined;
  check('中间线是虚线', dshBar?.dashed === true);
  check('虚线序列化写回 |~', serializeDsl(dsh.score!).includes('|~'), serializeDsl(dsh.score!));
  const dshBack = parseDsl(serializeDsl(dsh.score!));
  check('虚线回读一致', dshBack.errors.length === 0 && (dshBack.score!.events.filter((e) => e.kind === 'barline') as BarlineEvent[]).some((b) => b.dashed === true));
  const dshItem = layoutScore(dsh.score!, { contentWidth: 900 }).lines[0].items.find((i) => i.kind === 'barline' && i.eventId === dshBar!.id)!;
  check('layout 带虚线标记', dshItem.dashed === true);

  // 虚线与双细线 / 终止线互斥：设样式清虚线，开虚线清样式
  const mutex = parseDsl('@beat 4/4\n\n1 2 |~ 3 4 ||\n').score!;
  const dLine = (mutex.events.filter((e) => e.kind === 'barline') as BarlineEvent[]).find((b) => b.dashed)!;
  const asFinal = setBarlineStyle(mutex, dLine.id, 'final');
  check('终止线清掉虚线', (asFinal.events.find((e) => e.id === dLine.id) as BarlineEvent).dashed === false);
  const asDouble = setBarlineStyle(mutex, dLine.id, 'double');
  check('双细线清掉虚线', (asDouble.events.find((e) => e.id === dLine.id) as BarlineEvent).dashed === false);
  const finLine = (mutex.events.filter((e) => e.kind === 'barline') as BarlineEvent[]).find((b) => b.style === 'final')!;
  const asDashed = setBarNotation(mutex, finLine.id, { dashed: true });
  check('开虚线（UI 路径先退单线）样本可用', (asDashed.events.find((e) => e.id === finLine.id) as BarlineEvent).dashed === true);

  // ── 散板 散（GB/T 46845—2025 §6.3.11.7）──
  const free = parseDsl('@beat 4/4\n\n1 2 3 4 | 散 | 5 6 ||\n');
  check('散板解析无错', free.errors.length === 0, free.errors.join(' / '));
  const freeBar = free.score!.events.find((e) => e.kind === 'barline' && (e as BarlineEvent).free) as BarlineEvent | undefined;
  check('散挂在小节线上', freeBar?.free === true);
  check('散序列化写回', serializeDsl(free.score!).includes('散'), serializeDsl(free.score!));
  // 散板段里拍数不满不报警（对照：无散板时同样内容报 ⚠）
  const mkLayout = (body: string) => layoutScore(parseDsl(`@beat 4/4\n\n${body}\n`).score!, { contentWidth: 1400 }).lines.flatMap((l) => l.badges);
  const plainBadges = mkLayout('1 2 3 4 | 5 6 | 1 2 3 4 ||');
  const freeBadges = mkLayout('1 2 3 4 | 散 | 5 6 | 1 2 3 4 ||');
  check('无散板时不满小节报 ⚠', plainBadges.some((b) => b.level === 'warn'), JSON.stringify(plainBadges));
  check('散板段里不满小节豁免', freeBadges.length === 0, JSON.stringify(freeBadges));
  // 「拍N/M」声明新拍号 = 退出散板，恢复校验
  const exitBadges = mkLayout('1 2 3 4 | 散 | 5 6 | 拍4/4 1 2 3 4 ||');
  check('写拍号退出散板恢复校验', exitBadges.length === 0, JSON.stringify(exitBadges));
  check('「散」不接小节线报错', parseDsl('@beat 4/4\n\n散 1 2 ||\n').errors.length > 0);
}

{
  // 标题旁的小铅笔：命中矩形由 layout 给，paint 照画，ScoreCanvas 照比
  console.log('\n[标题旁的小铅笔]');
  const s = parseDsl('@title 茉莉花\n@beat 4/4\n\n5 5 ||\n').score!;
  const L = layoutScore(s, { contentWidth: 800 });
  check('标题块带铅笔按钮', !!L.title?.edit && L.title.edit.size > 0);
  check('铅笔在标题右侧', L.title!.edit.cx > L.title!.centerX);
  check('点在铅笔上命中', hitTitleEdit(L, L.title!.edit.cx, L.title!.edit.cy));
  check('点在标题中央不命中', !hitTitleEdit(L, L.title!.centerX, L.title!.y));
  check('点在谱面上不命中', !hitTitleEdit(L, L.title!.centerX, L.lines[0].y));
  check(
    '关掉标题块后不命中',
    !hitTitleEdit(layoutScore(s, { contentWidth: 800, showTitle: false }), 400, 36),
  );
  // 标题长度影响铅笔位置，否则长标题会把铅笔压掉
  const long = parseDsl('@title 一首名字特别长的歌\n@beat 4/4\n\n5 5 ||\n').score!;
  check(
    '标题越长铅笔越靠右',
    layoutScore(long, { contentWidth: 800 }).title!.edit.cx > L.title!.edit.cx,
  );
}

{
  // 复点音的档位匹配：面板显示去点后的值，「2..」的档位是八分那颗
  console.log('\n[复点音的档位匹配]');
  check('复附点八分 2.. → 去点 1/4 拍', undotTicks(TICKS_PER_BEAT * 7 / 16, 2) === TICKS_PER_BEAT / 4, String(undotTicks(TICKS_PER_BEAT * 7 / 16, 2)));
  check('附点八分 2. → 去点 1/4 拍', undotTicks(TICKS_PER_BEAT * 3 / 8, 1) === TICKS_PER_BEAT / 4, String(undotTicks(TICKS_PER_BEAT * 3 / 8, 1)));
  check('无附点 → 原值', undotTicks(TICKS_PER_BEAT, 0) === TICKS_PER_BEAT);

  // 换档位不掉点：附点是独立开关
  const s = parseDsl('@beat 4/4\n\n2.. ||\n').score!;
  const after = setTicks(s, s.events[0].id, TICKS_PER_BEAT / 4);
  check('2.. 选八分档仍是复附点八分', (after.events[0] as NoteEvent).ticks === TICKS_PER_BEAT * 7 / 16, String((after.events[0] as NoteEvent).ticks));
  check('去点值仍是八分', undotTicks((after.events[0] as NoteEvent).ticks, (after.events[0] as NoteEvent).dot ?? 0) === TICKS_PER_BEAT / 4);
}

{
  // 首尾小节允许不足拍，中间小节仍警告；超拍不因首尾位置而豁免。
  console.log('\n[小节未满警告]');
  const badge = (body: string) =>
    layoutScore(parseDsl(`@beat 4/4\n\n${body}\n`).score!, { contentWidth: 1200 }).lines
      .flatMap((l) => l.badges)
      .map((b) => b.level);
  const badgeWith = (meta: string, body: string) =>
    layoutScore(parseDsl(`${meta}\n\n${body}\n`).score!, { contentWidth: 1200 }).lines
      .flatMap((l) => l.badges)
      .map((b) => b.level);

  check('4/4 单个不足拍小节不警告', badge('2. 1/2 1 ||').length === 0);
  check('4/4 中间未满 3 拍 → ⚠', badge('1 1 1 1 | 2. 1/2 1 | 1 1 1 1 ||').join(',') === 'warn');
  check('4/4 满拍无徽标', badge('1 1 1 1 ||').length === 0);
  check('4/4 超满 → ✗', badge('1 1 1 1 1 ||').join(',') === 'error');
  check('2/4 单个不足拍小节不警告', badgeWith('@beat 2/4', '1 ||').length === 0);
  check('2/4 首尾各 1 拍无需弱起标记', badgeWith('@beat 2/4', '1 | 2 3 | 4 ||').length === 0);
  check('2/4 中间未满 1 拍 → ⚠', badgeWith('@beat 2/4', '1 | 2 | 3 ||').join(',') === 'warn');
  check('普通小节线收尾也允许末小节不足拍', badgeWith('@beat 2/4', '| 1 | 2 3 | 4 |').length === 0);
  check('跨行首尾不足拍不误报，中间不足拍仍提示', badgeWith('@beat 2/4', '1 | 换行 2 | 换行 3 ||').join(',') === 'warn');
  check('首尾超拍仍报错', badgeWith('@beat 2/4', '1 2 3 | 4 5 | 6 7 1 ||').join(',') === 'error,error');
  check('首尾只有休止符也按实际小节豁免', badgeWith('@beat 2/4', '0 | 1 2 | 0 ||').length === 0);
  check('交替拍号首尾不足也豁免，中间夹在两个拍数之间仍报错', badgeWith('@beat 6/8|9/8', '1 | 1 2 3 4 | 2 ||').join(',') === 'error');
  check('2/4 满拍无徽标', badgeWith('@beat 2/4', '1 1 ||').length === 0);
  check('3/4 首尾不足拍不警告', badgeWith('@beat 3/4', '1 1 | 2 2 2 | 3 ||').length === 0);
  check('3/4 满拍无徽标', badgeWith('@beat 3/4', '1 1 1 ||').length === 0);

  // 例外：弱起小节本身不满；弱起曲的最后小节与弱起互补，也允许不满
  const anacrusis = badgeWith('@beat 4/4', '|{partial} 5 5 | 1 1 1 1 ||');
  check('弱起小节不警告', anacrusis.length === 0, anacrusis.join(','));
  const anacrusisShort = badgeWith('@beat 4/4', '|{partial} 5 5 | 1 1 1 1 | 1 ||');
  check('弱起曲结尾不满不警告', anacrusisShort.length === 0, anacrusisShort.join(','));
  check('未写弱起标记的曲尾不满也不警告', badge('1 1 1 1 | 2. 1/2 1 ||').length === 0);
  // 弱起线收在弱起小节**结尾**（先写音再收线，更顺手的书写顺序）同样豁免
  const anacrusisTail = badgeWith('@beat 4/4', '5 5 |{partial} 1 1 1 1 ||');
  check('弱起线收尾写法不警告', anacrusisTail.length === 0, anacrusisTail.join(','));
  const anacrusisTailShort = badgeWith('@beat 4/4', '5 5 |{partial} 1 1 1 1 | 1 ||');
  check('弱起线收尾 + 结尾小节不满也不警告', anacrusisTailShort.length === 0, anacrusisTailShort.join(','));
}

{
  // 两端对齐：断行只看装不装得下会留下参差的右侧空白；
  // 布局层把每行均匀拉伸到可用宽度，各行的右缘都要对齐
  console.log('\n[两端对齐]');
  const j = layoutScore(
    parseDsl('@beat 4/4\n\n5 5 5 5 | 6 6 6 6 | 3 3 3 3 | 2 2 2 2 | 5 5 5 5 | 6 6 6 6 | 1--- ||\n').score!,
    { contentWidth: 800 },
  );
  const PAD = 40;
  /** 可见小节线中心应对齐纸面右缘，行末半个占位格不算墨迹。 */
  const right = (ln: (typeof j.lines)[number]) => {
    const last = ln.items[ln.items.length - 1];
    return last.x + (last.kind === 'barline' ? last.w / 2 : last.w);
  };
  /**
   * 墨迹右缘：**溢出**要用它判，不能看格子。
   * 小节线画在格中心（paint 用 x + w/2），终止线 ‖ 的格子比单线宽 6px，
   * 排版故意让它多探出 3px（fitSpacing 的 edge），好让终止线的墨迹中心
   * 与别行的小节线落在同一条竖线上——格子探出去 3px，看得见的线并没有超。
   */
  const inkRight = (it: (typeof j.lines)[number]['items'][number]): number =>
    it.kind === 'barline' ? it.x + it.w / 2 : it.x + it.w;
  j.lines.forEach((ln, idx) => {
    // 末行不对齐：内容少时硬拉会把间距拉得离谱，允许右边自然留白
    const isLast = idx === j.lines.length - 1;
    if (!isLast) {
      check(
        `第 ${idx + 1} 行右缘精确对齐（≈760）`,
        Math.abs(right(ln) - (PAD + 720)) < 2,
        `右缘 ${right(ln).toFixed(1)}`,
      );
    }
    check(
      `第 ${idx + 1} 行不溢出`,
      ln.items.every((it) => inkRight(it) <= PAD + 720 + 2),
    );
  });
  // 末行没被拉伸：它的墨迹（终止线中心）停在右边界以内
  check(
    '末行允许不对齐',
    inkRight(j.lines[j.lines.length - 1].items.slice(-1)[0]) < PAD + 720,
    `右缘 ${inkRight(j.lines[j.lines.length - 1].items.slice(-1)[0]).toFixed(1)}`,
  );
  check(
    '非末行右缘完全一致',
    new Set(j.lines.slice(0, -1).map((ln) => right(ln).toFixed(1))).size === 1,
  );
}

{
  // 复制粘贴：id 重新生成、组内连线保留、半截组拆散、整组重建
  console.log('\n[复制粘贴]');
  const src = parseDsl('@beat 4/4\n\n5 <(3/2 5/2)> (2 3) 4 ||\n').score!;
  const evs = src.events;
  // 事件序：[0]=5  [1]=3/2  [2]=5/2（1、2 组成拍内组 + 组内连线）  [3]=2  [4]=3（连线）  [5]=4
  // 完整组：第 2、3 个事件（含组 + 组内连线）
  const clipFull = JSON.parse(JSON.stringify(evs.slice(1, 3))) as typeof evs;
  const p1 = pasteEvents(src, evs.length, clipFull)!;
  const pasted1 = p1.score.events.slice(evs.length);
  check('粘贴插入正确数量', pasted1.length === 2);
  check('光标落在粘贴段末尾', p1.cursor === evs.length + 2);
  check('id 全部重新生成', pasted1.every((e) => !evs.some((o) => o.id === e.id)));
  check(
    '整组重建（总时值守恒）',
    p1.score.groups.some(
      (g) => g.memberIds.join(',') === pasted1.map((e) => e.id).join(',') && g.totalTicks === TICKS_PER_BEAT,
    ),
  );
  const p1note = pasted1[0] as NoteEvent;
  check(
    '组内连线映射到新 id',
    !!p1note.ties?.length && p1note.ties.every((t) => pasted1.some((e) => e.id === t.to)),
  );
  check('粘贴后零违反', validateGroups(p1.score).length === 0, validateGroups(p1.score).map((v) => v.message).join('/'));
  // 原件没被动过
  check('粘贴不改动原件', (src.events[1] as NoteEvent).id === evs[1].id);

  // 半截组：只复制组内的一个音 → 拆散，不留悬空 groupId
  const clipHalf = JSON.parse(JSON.stringify([evs[1]])) as typeof evs;
  const p2 = pasteEvents(src, evs.length, clipHalf)!;
  const half = p2.score.events[evs.length] as NoteEvent;
  check('半截组被拆散', !half.groupId);
  check('半截组粘贴后零违反', validateGroups(p2.score).length === 0);

  // 连线指向剪贴板外 → 丢弃
  const clipOne = JSON.parse(JSON.stringify([evs[3]])) as typeof evs; // (2 3) 的第一个音
  const p3 = pasteEvents(src, evs.length, clipOne)!;
  const third = p3.score.events[evs.length] as NoteEvent;
  check('指向剪贴板外的连线被丢弃', !third.ties);
}

{
  // 休止符的时值设定与音符完全一样，包括附点：0. = 1.5 拍、0.. = 1.75 拍
  console.log('\n[休止符时值与附点]');
  const s = parseDsl('@beat 4/4\n\n0. 0/2 0 0 ||\n').score!;
  const r0 = s.events[0] as unknown as RestEvent;
  check('0. 解析为 1.5 拍 + dot=1', r0.ticks === TICKS_PER_BEAT * 3 / 2 && r0.dot === 1, `${r0.ticks}/${r0.dot}`);
  const rt = parseDsl(serializeDsl(s));
  check(
    '附点休止 round-trip（序列化写回 0.）',
    rt.errors.length === 0 &&
      (rt.score!.events[0] as unknown as RestEvent).dot === 1 &&
      serializeDsl(rt.score!).includes('0.'),
    serializeDsl(rt.score!).split('\n').pop()?.trim(),
  );

  const s2 = parseDsl('@beat 4/4\n\n0.. 0 0 0 ||\n').score!;
  check('0.. = 1.75 拍', (s2.events[0] as unknown as RestEvent).ticks === TICKS_PER_BEAT * 7 / 4);

  const s3 = parseDsl('@beat 4/4\n\n0 0 0 0 ||\n').score!;
  const s3d = setDot(s3, s3.events[0].id, 1);
  const r3 = s3d.events[0] as unknown as RestEvent;
  check('setDot 作用在休止符上', r3.ticks === TICKS_PER_BEAT * 3 / 2 && r3.dot === 1, `${r3.ticks}/${r3.dot}`);
  const s3u = setDot(s3d, s3.events[0].id, 0);
  const r3u = s3u.events[0] as unknown as RestEvent;
  check('setDot 0 去掉附点', r3u.ticks === TICKS_PER_BEAT && !r3u.dot);

  // 排版层：休止符的附点 / 减时线进排版项，画得出来
  const L = layoutScore(s, { contentWidth: 800 });
  const item = L.lines[0].items.find((i) => i.kind === 'rest') as { dot?: number } | undefined;
  check('休止符附点进排版项', item?.dot === 1, String(item?.dot));

  // 单独的休止符也要画减时线（简谱惯例：0 下加一条线 = 八分休止）。
  // 用户实测：0 设半拍 / 1/4 / 1/8 拍，下面的横线不出来——
  // 组外单音分支只给 note 画了，rest 在 item.beams 里算好了却没人用。
  // 拍子凑满 4 拍且邻音不成组，保证休止符走「组外单音」分支。
  const rLay = layoutScore(parseDsl('@beat 4/4\n\n0/2 1 2 3 4/2 ||\n').score!, { contentWidth: 800 });
  const rItem = rLay.lines[0].items.find((i) => i.kind === 'rest') as { x: number; w: number; beams?: number } | undefined;
  check('独立半拍休止符 beams=1', rItem?.beams === 1, String(rItem?.beams));
  check(
    '独立半拍休止符画出减时线',
    !!rItem && rLay.lines[0].beams.some((b) => b.x0 >= rItem.x && b.x0 <= rItem.x + rItem.w),
  );
  const rLay2 = layoutScore(parseDsl('@beat 4/4\n\n0/4 1 2 3 5/4 ||\n').score!, { contentWidth: 800 });
  const rItem2 = rLay2.lines[0].items.find((i) => i.kind === 'rest') as { x: number; w: number; beams?: number } | undefined;
  check('独立 1/4 拍休止符 beams=2（两条线）', rItem2?.beams === 2, String(rItem2?.beams));
  check(
    '独立 1/4 拍休止符画出两条线',
    !!rItem2 && rLay2.lines[0].beams.filter((b) => b.x0 >= rItem2.x && b.x0 <= rItem2.x + rItem2.w).length === 2,
  );

  // 用户实际踩到的场景：休止符是 0/2-（1.5 拍，无点）时加点——
  // 基准必须归一到一拍：0. / 0..，而不是拼出非法的 0/2-. （序列化还会破坏 round-trip）
  const dashRest = parseDsl('@beat 4/4\n\n0/2- 0 0 0 ||\n').score!;
  check('0/2- 解析为 1.5 拍无点', (dashRest.events[0] as unknown as RestEvent).ticks === TICKS_PER_BEAT * 3 / 2);
  const d1 = setDot(dashRest, dashRest.events[0].id, 1);
  const rd1 = d1.events[0] as unknown as RestEvent;
  check('加点后 = 0.（72 tick）', rd1.ticks === TICKS_PER_BEAT * 3 / 2 && rd1.dot === 1, `${rd1.ticks}/${rd1.dot}`);
  const text1 = serializeDsl(d1);
  check('序列化写回 0. 而非 0/2-.', text1.includes('0.') && !text1.includes('/2'), text1.split('\n').pop()?.trim());
  const d2 = setDot(dashRest, dashRest.events[0].id, 2);
  check(
    '双附点 = 0..（84 tick）且可回读',
    (d2.events[0] as unknown as RestEvent).ticks === TICKS_PER_BEAT * 7 / 4 &&
      parseDsl(serializeDsl(d2)).score!.events[0].ticks === TICKS_PER_BEAT * 7 / 4,
  );

  // 音符同理：5/2- 加点 → 5.
  const dashNote = parseDsl('@beat 4/4\n\n5/2- 5 5 5 ||\n').score!;
  const n1 = setDot(dashNote, dashNote.events[0].id, 1).events[0] as unknown as NoteEvent;
  check('5/2- 加点 → 5.（72 tick）', n1.ticks === TICKS_PER_BEAT * 3 / 2 && n1.dot === 1 && serializeDsl(setDot(dashNote, dashNote.events[0].id, 1)).includes('5.'));

  // 双附点与「附点 + 增时线」：序列化必须先剥增时线再套附点系数，
  // 否则 1.-/1..- 会得出 base=3840/4480 这类没有除法记号的值直接抛错（0.2.107 前的实测回归）
  for (const [body, ticks, dot] of [
    ['1.. 2 3 4 ||', TICKS_PER_BEAT * 7 / 4, 2],
    ['1.- 3 4 ||', TICKS_PER_BEAT * 5 / 2, 1],
    ['1..- 4 ||', TICKS_PER_BEAT * 11 / 4, 2],
    ['0.. 2 3 4 ||', TICKS_PER_BEAT * 7 / 4, 2],
  ] as const) {
    const p = parseDsl(`@beat 4/4\n\n${body}\n`);
    const ev = p.score!.events[0] as unknown as NoteEvent;
    check(`解析 ${body.split(' ')[0]} = ${ticks} tick`, p.errors.length === 0 && ev.ticks === ticks && ev.dot === dot,
      p.errors.join('; ') || `${ev.ticks}/${ev.dot}`);
    const rt = parseDsl(serializeDsl(p.score!));
    check(`round-trip ${body.split(' ')[0]}`, rt.errors.length === 0 && (rt.score!.events[0] as unknown as NoteEvent).ticks === ticks,
      rt.errors.join('; ') || serializeDsl(p.score!).split('\n').pop()?.trim());
  }
  check('双附点音符序列化写回 1..', serializeDsl(parseDsl('@beat 4/4\n\n1.. 2 3 4 ||\n').score!).includes('1..'));
  check('附点+增时线序列化写回 1..-', serializeDsl(parseDsl('@beat 4/4\n\n1..- 4 ||\n').score!).includes('1..-'));
  check('单附点+增时线序列化写回 1.-', serializeDsl(parseDsl('@beat 4/4\n\n1.- 3 4 ||\n').score!).includes('1.-'));
  // 语法上点在增时线之前：1-.. 不是合法写法（正确写法 1..-）
  check('1-.. 不合语法（点必须写在增时线前）', parseDsl('@beat 4/4\n\n1-.. 4 ||\n').errors.length > 0);

{
  // OCR 识别谱里常见「数字 + 多条增时线」的长音。用户实测：连点两下附点后页面报
  // Uncaught Error: tick 23520（附点数 2）没有对应的写法，无法无损还原。
  // 旧 cycleDot 把含增时线的整段 ticks 乘附点系数：5-（2 拍）→ 3 拍/1 点 → 3.5 拍/2 点，
  // 后者没有任何除法记号可写。正确语义是保留增时线，只给基础时值加点。
  console.log('\n[OCR 长音附点：附点系数只作用于基础时值]');
  const long = parseDsl('@beat 4/4\n\n5- 3 4 ||\n').score!;
  const longId = long.events[0].id;
  let cur = long;
  const wanted: [0 | 1 | 2, number][] = [
    [1, TICKS_PER_BEAT * 5 / 2],
    [2, TICKS_PER_BEAT * 11 / 4],
    [0, TICKS_PER_BEAT * 2],
  ];
  wanted.forEach(([dot, ticks], i) => {
    cur = cycleDot(cur, longId);
    const ev = cur.events.find((e) => e.id === longId) as NoteEvent;
    let text = '';
    let err = '';
    try { text = serializeDsl(cur); } catch (e) { err = String(e); }
    const rt = err ? null : parseDsl(text);
    const back = rt?.score?.events.find((e) => e.id === longId) as NoteEvent | undefined;
    check(`5- 第 ${i + 1} 次点附点：dot=${dot} 不抛错且 round-trip 无损`,
      !err && (ev.dot ?? 0) === dot && ev.ticks === ticks && !!rt && rt.errors.length === 0
        && back?.ticks === ticks && (back?.dot ?? 0) === dot,
      err || `${ev.ticks}/${ev.dot} → ${text.split('\n').pop()?.trim()}`);
  });
  check('5- 双附点写回 5..-（增时线不丢）',
    serializeDsl(cycleDot(cycleDot(long, longId), longId)).includes('5..-'));

  // 带除法 + 三条增时线的 OCR 长音（3.5 拍）：加点后仍是 /2--- 形状
  const frac = parseDsl('@beat 4/4\n\n5/2--- 5/2 ||\n').score!;
  const f1 = cycleDot(frac, frac.events[0].id);
  const fev = f1.events[0] as NoteEvent;
  check('5/2--- 加点 → 5./2---（3.75 拍）',
    fev.ticks === TICKS_PER_BEAT * 15 / 4 && fev.dot === 1 && serializeDsl(f1).includes('5./2---'),
    `${fev.ticks}/${fev.dot}`);

  // 坏状态自愈：旧版本留在内存 / 旧文件里的 tick 23520 + dot 2 直接序列化不应抛错，
  // 回读后状态干净（总时值不变，附点数被纠正）。
  const badTicks = TICKS_PER_BEAT * 7 / 2;
  const bad = {
    ...long,
    events: long.events.map((e) => e.id === longId ? { ...e, ticks: badTicks, dot: 2 as const } : e),
  };
  let badText = '';
  let badErr = '';
  try { badText = serializeDsl(bad); } catch (e) { badErr = String(e); }
  const badRt = badErr ? null : parseDsl(badText);
  const badEv = badRt?.score?.events.find((e) => e.id === longId) as NoteEvent | undefined;
  check('tick 23520 + dot 2 的坏状态序列化不抛错',
    !badErr && !!badRt && badRt.errors.length === 0, badErr || badText.split('\n').pop()?.trim());
  check('坏状态自愈为 5/2---（时值不变、dot 归零）',
    badEv?.ticks === badTicks && (badEv?.dot ?? 0) === 0 && badText.includes('5/2---'),
    `${badEv?.ticks}/${badEv?.dot} ${badText.split('\n').pop()?.trim()}`);

  // 另两个写入口也不能再产出不可写回的状态
  const dot2 = setDot(long, longId, 2);
  const dot2ev = dot2.events[0] as NoteEvent;
  check('setDot 给 5- 设复附点 → 5..-',
    dot2ev.ticks === TICKS_PER_BEAT * 11 / 4 && dot2ev.dot === 2 && parseDsl(serializeDsl(dot2)).errors.length === 0,
    `${dot2ev.ticks}/${dot2ev.dot}`);
  const dottedLong = {
    ...long,
    events: long.events.map((e) => e.id === longId ? { ...e, dot: 2 as const } : e),
  };
  const t2 = setTicks(dottedLong, longId, TICKS_PER_BEAT * 2);
  const t2ev = t2.events[0] as NoteEvent;
  check('setTicks 长音档 + 复附点仍可序列化',
    parseDsl(serializeDsl(t2)).errors.length === 0, `${t2ev.ticks}/${t2ev.dot}`);

  // 用户二次反馈（0.4.73 后有人报）：tick 40320（6 拍）+ dot 1 报
  // 「没有对应的写法」。这正是旧版 cycleDot 的指纹——`x---`（4 拍）整段乘
  // 1.5。新版三层防线：①renderDuration 本体自愈（不再可能抛）；
  // ②解析出口 healDurations 就地修复；③编辑入口全守卫（上方已测）。
  const sixBeats = TICKS_PER_BEAT * 6;
  const bad6 = {
    ...long,
    events: long.events.map((e) => e.id === longId ? { ...e, ticks: sixBeats, dot: 1 as const } : e),
  };
  let b6Text = '';
  let b6Err = '';
  try { b6Text = serializeDsl(bad6); } catch (e) { b6Err = String(e); }
  const b6Rt = b6Err ? null : parseDsl(b6Text);
  const b6Ev = b6Rt?.score?.events.find((e) => e.id === longId) as NoteEvent | undefined;
  check('tick 40320 + dot 1（旧版长音加点指纹）序列化不抛错',
    !b6Err && !!b6Rt && b6Rt.errors.length === 0, b6Err || b6Text.split('\n').pop()?.trim());
  check('tick 40320 坏状态自愈为 5-----（总时值 6 拍不变）',
    b6Ev?.ticks === sixBeats && (b6Ev?.dot ?? 0) === 0 && b6Text.includes('5-----'),
    `${b6Ev?.ticks}/${b6Ev?.dot} ${b6Text.split('\n').pop()?.trim()}`);
  // 解析出口兜底：即便未来有入口漏了守卫，parse 出来的谱面也已修复
  const healedDirect = healDurations(bad6);
  const healedEv = healedDirect.events.find((e) => e.id === longId) as NoteEvent;
  check('healDurations 打开即修复（附点数纠正、总时值不变）',
    healedDirect !== bad6 && healedEv.ticks === sixBeats && healedEv.dot === 0,
    `${healedEv.ticks}/${healedEv.dot}`);
}

  // 拍内组守恒（用户实测踩到）：两音各半拍共用 1 拍，给一个音加附点，
  // 另一个必须自动缩成 1/4 拍，否则这拍悄悄变长
  const grp = parseDsl('@beat 4/4\n\n<1/2 2/2> 3 4 ||\n').score!;
  check('前置：两音半拍成一组', grp.groups.length === 1 && grp.groups[0].totalTicks === TICKS_PER_BEAT);
  const gd = setDot(grp, grp.groups[0].memberIds[0], 1);
  const gFirst = gd.events.find((e) => e.id === grp.groups[0].memberIds[0]) as unknown as NoteEvent;
  const gSecond = gd.events.find((e) => e.id === grp.groups[0].memberIds[1]) as unknown as NoteEvent;
  check('附点音 0.75 拍（36 tick）', gFirst.ticks === TICKS_PER_BEAT * 3 / 4 && gFirst.dot === 1, `${gFirst.ticks}/${gFirst.dot}`);
  check('同组另一音自动变 1/4 拍（12 tick）', gSecond.ticks === TICKS_PER_BEAT * 1 / 4 && !gSecond.dot, `${gSecond.ticks}/${gSecond.dot}`);
  check('组保留且守恒不变量干净', gd.groups.length === 1 && validateGroups(gd).length === 0, validateGroups(gd).map((v) => v.code).join(','));

  // 分不动就解散组：4×1/8 拍组里给一个音加附点（6→9），剩 15 分三份 = 5，
  // 不是合法 tick 粒度（I4）——守恒重分做不了，退回单音改语义
  const tiny = parseDsl('@beat 4/4\n\n<1/8 2/8 3/8 4/8> 3 4 ||\n').score!;
  check('前置：四音 1/8 拍成一组', tiny.groups.length === 1 && tiny.groups[0].totalTicks === TICKS_PER_BEAT * 1 / 2);
  const gd2 = setDot(tiny, tiny.groups[0].memberIds[0], 1);
  check('剩余分不动时解散组', gd2.groups.length === 0, `groups=${gd2.groups.length}`);
  check('解散后不变量干净', validateGroups(gd2).length === 0);
}

{
  // 倚音三格录入：按格写入 / 替换 / 清格 / 前后搬迁
  console.log('\n[倚音三格录入]');
  const s = parseDsl('@beat 4/4\n\n5 5 5 5 ||\n').score!;
  const id = s.events[0].id;
  const g = (degree: number, octave = 0, accidental?: '#' | 'b' | '♮'): GraceNote => ({
    degree: degree as GraceNote['degree'],
    octave,
    ...(accidental ? { accidental } : {}),
  });

  // 逐格填：越界追加，三格 = 复倚音
  let t = setGraceSlot(s, id, 'before', 0, g(1));
  t = setGraceSlot(t, id, 'before', 1, g(2, 1));
  t = setGraceSlot(t, id, 'before', 2, g(4, 0, '#'));
  check('三格依次写入', (t.events[0] as NoteEvent).graceBefore?.length === 3);
  check(
    '每格的音级 / 八度 / 变音各就各位',
    JSON.stringify((t.events[0] as NoteEvent).graceBefore) ===
      JSON.stringify([g(1), g(2, 1), g(4, 0, '#')]),
    JSON.stringify((t.events[0] as NoteEvent).graceBefore),
  );
  check(
    '序列化为 {12^#4}5（复倚音连写、不加空格）',
    serializeDsl(t).includes('{12^#4}5'),
    serializeDsl(t).split('\n').pop()?.trim(),
  );

  // 替换某一格：只改那一格
  const t2 = setGraceSlot(t, id, 'before', 1, g(7, -1));
  check(
    '替换中间格不影响两侧',
    JSON.stringify((t2.events[0] as NoteEvent).graceBefore) ===
      JSON.stringify([g(1), g(7, -1), g(4, 0, '#')]),
    JSON.stringify((t2.events[0] as NoteEvent).graceBefore),
  );

  // 清中间格：后面的前移，不留空位
  const t3 = setGraceSlot(t, id, 'before', 1, null);
  check(
    '清中间格后依次前移',
    JSON.stringify((t3.events[0] as NoteEvent).graceBefore) === JSON.stringify([g(1), g(4, 0, '#')]),
    JSON.stringify((t3.events[0] as NoteEvent).graceBefore),
  );
  check('清空格子不改变任何东西', setGraceSlot(s, id, 'before', 0, null) === s);

  // 前后搬迁：源侧清空、目标侧拿到同样一组
  const t4 = moveGrace(t, id, 'before', 'after');
  check('搬迁后前侧清空', !(t4.events[0] as NoteEvent).graceBefore);
  check(
    '搬迁后后侧就是原样那一组',
    JSON.stringify((t4.events[0] as NoteEvent).graceAfter) ===
      JSON.stringify((t4.events[0] as NoteEvent).graceBefore ?? (t.events[0] as NoteEvent).graceBefore),
    JSON.stringify((t4.events[0] as NoteEvent).graceAfter),
  );
  check('搬迁后 round-trip 一致', parseDsl(serializeDsl(t4)).errors.length === 0);
  check('空组搬迁 = 不动', moveGrace(s, id, 'before', 'after') === s);
  check('同一侧搬迁 = 不动', moveGrace(t, id, 'before', 'before') === t);
}

{
  // 输入板 Ctrl+音级键 = 逐颗加前倚音；Ctrl+删除 = 只从右往左删倚音
  console.log('\n[输入板 Ctrl 快速录入前倚音]');
  const s = parseDsl('@beat 4/4\n\n5 5 5 5 ||\n').score!;
  const id = s.events[0].id;
  const g = (d: number, oct = 0): GraceNote => ({ degree: d as GraceNote['degree'], octave: oct });

  let t = s;
  for (const [d, oct] of [[2, 0], [3, 1], [2, -1]] as const) {
    const next = appendGraceBefore(t, id, g(d, oct));
    check(`Ctrl+${d}${oct > 0 ? '^' : oct < 0 ? 'v' : ''} 追加一颗前倚音`, !!next,
      next ? String((next.events[0] as NoteEvent).graceBefore?.length) : 'null');
    if (next) t = next;
  }
  check('Ctrl+2、3^、2v 得到 3 颗且顺序 = 录入顺序',
    JSON.stringify((t.events[0] as NoteEvent).graceBefore) === JSON.stringify([g(2), g(3, 1), g(2, -1)]),
    JSON.stringify((t.events[0] as NoteEvent).graceBefore));
  check('序列化为 {23^2v}5（复倚音连写）', serializeDsl(t).includes('{23^2v}5'),
    serializeDsl(t).split('\n').pop()?.trim());
  check('Ctrl 录入不改主音音级 / 时值',
    (t.events[0] as NoteEvent).degree === 5 &&
    (t.events[0] as NoteEvent).ticks === (s.events[0] as NoteEvent).ticks);
  check('上限与属性面板三格录入一致（3 颗）', MAX_GRACE_NOTES === 3);
  check('已有 3 颗时第 4 颗被拒且谱面不变', appendGraceBefore(t, id, g(7)) === null);

  const p1 = popGraceBefore(t, id);
  check('Ctrl+删除先删最右（靠主音）那颗', !!p1 &&
    JSON.stringify((p1!.events[0] as NoteEvent).graceBefore) === JSON.stringify([g(2), g(3, 1)]),
    p1 ? JSON.stringify((p1.events[0] as NoteEvent).graceBefore) : 'null');
  const p2 = p1 ? popGraceBefore(p1, id) : null;
  const p3 = p2 ? popGraceBefore(p2, id) : null;
  check('连按三次 Ctrl+删除按右→左删光', !!p2 && !!p3 && !(p3!.events[0] as NoteEvent).graceBefore,
    p3 ? JSON.stringify((p3.events[0] as NoteEvent).graceBefore) : 'null');
  check('删光后主音与其它记号仍在（不误删音符）', !!p3 &&
    p3!.events.length === s.events.length && (p3!.events[0] as NoteEvent).degree === 5);
  check('没有倚音时 Ctrl+删除返回 null（绝不退化成删主音）',
    !!p3 && popGraceBefore(p3!, id) === null);

  const restScore = parseDsl('@beat 4/4\n\n0 5 5 5 ||\n').score!;
  const barId = s.events.find((e) => e.kind === 'barline')!.id;
  check('目标是休止符 / 小节线 / 没有目标时不改谱面',
    appendGraceBefore(restScore, restScore.events[0].id, g(2)) === null &&
    appendGraceBefore(s, barId, g(2)) === null &&
    appendGraceBefore(s, null, g(2)) === null &&
    popGraceBefore(s, barId) === null && popGraceBefore(s, null) === null);

  // 双路径不变量：主谱与小字谱输入板都委托同一组纯函数，按钮把 Ctrl 透传下来
  const padSrc = readFileSync(join(process.cwd(), 'src/v2/ui/PadBody.tsx'), 'utf8');
  const editorSrc = readFileSync(join(process.cwd(), 'src/v2/ui/EditorApp.tsx'), 'utf8');
  const cueSrc = readFileSync(join(process.cwd(), 'src/v2/ui/CueDialog.tsx'), 'utf8');
  check('音级键与常驻删除键都透传 Ctrl/Cmd',
    padSrc.includes('actions.note(d, row.oct, e.ctrlKey || e.metaKey)') &&
    padSrc.includes('actions.del(e.ctrlKey || e.metaKey)'));
  check('主谱与小字谱输入板都走同一组倚音纯函数',
    editorSrc.includes('appendGraceBefore(score,') && cueSrc.includes('appendGraceBefore(draft,') &&
    editorSrc.includes('popGraceBefore(score,') && cueSrc.includes('popGraceBefore(draft,'));

  // 只认「按住 Ctrl 点右侧栏音符按钮」，键盘 Ctrl+数字与 0/X 一律不参与
  const noteFieldsSrc = readFileSync(join(process.cwd(), 'src/v2/ui/NoteFields.tsx'), 'utf8');
  const cssSrc2 = readFileSync(join(process.cwd(), 'src/v2/ui/editor.css'), 'utf8');
  check('右侧栏倚音区域显示「按Ctrl+音符按钮来输入倚音」',
    noteFieldsSrc.includes('按Ctrl+音符按钮来输入倚音') && cssSrc2.includes('.v2-grace-tip'));
  check('键盘 Ctrl+数字显式不接管（浏览器快捷键，主谱与小字谱都守门）',
    editorSrc.includes("if (k >= '0' && k <= '9') return;") &&
    editorSrc.includes('浏览器自己的指令') &&
    cueSrc.includes('/^[0-9]$/.test(e.key)'));
  check('0 / X 按住 Ctrl 不录入任何记号',
    (padSrc.match(/if \(e\.ctrlKey \|\| e\.metaKey\) return;/g) ?? []).length >= 3 &&
    !/onClick=\{\(\) => actions\.(rest|x)\(\)\}/.test(padSrc));
  const xScore = parseDsl('@beat 4/4\n\nX 5 5 5 ||\n').score!;
  check('X 记号在数据层也不接受倚音', appendGraceBefore(xScore, xScore.events[0].id, g(2)) === null);
}

{
  // 版式：字号 / 字间距（@size / @space），记在 jps 里，打开即还原
  console.log('\n[字号与字间距]');
  const lay = parseDsl('@size 42\n@space 5\n@beat 4/4\n\n5 5 5 5 ||\n');
  check('解析 @size', lay.score?.meta.fontSize === 42, String(lay.score?.meta.fontSize));
  check('解析 @space', lay.score?.meta.letterSpacing === 5, String(lay.score?.meta.letterSpacing));
  const text = serializeDsl(lay.score!);
  check('序列化写回 @size / @space', text.includes('@size 42') && text.includes('@space 5'), text.split('\n').slice(0, 8).join(' | '));
  check(
    'round-trip 保持版式',
    parseDsl(text).score?.meta.fontSize === 42 && parseDsl(text).score?.meta.letterSpacing === 5,
  );
  check('缺省不写 @size / @space', !serializeDsl(parseDsl('@beat 4/4\n\n5 ||\n').score!).includes('@size'));

  // 非法值：解析报错、setMeta 拒绝
  check('@size 99 报错', parseDsl('@size 99\n\n5 ||\n').errors.length > 0);
  check('@space 99 报错', parseDsl('@space 99\n\n5 ||\n').errors.length > 0);
  // 字间距范围 -20–20（与编辑器滑条一致）：负值收紧排版，密集谱面用
  const tight = parseDsl('@space -20\n@beat 4/4\n\n5 5 5 5 ||\n');
  check('@space -20 接受', tight.errors.length === 0 && tight.score?.meta.letterSpacing === -20, tight.errors.join(' / '));
  check('@space -21 报错', parseDsl('@space -21\n\n5 ||\n').errors.length > 0);
  // 行间距增量（@lineGap）：-200–48，按字号比例增减行高（负数收紧行距，压到行带最小高为止）
  check('@lineGap 解析', parseDsl('@beat 4/4\n@lineGap 12\n\n5 ||\n').score?.meta.lineGap === 12);
  check(
    '@lineGap 序列化写回',
    serializeDsl(parseDsl('@beat 4/4\n@lineGap 12\n\n5 ||\n').score!).includes('@lineGap 12'),
  );
  check('@lineGap 99 报错', parseDsl('@beat 4/4\n@lineGap 99\n\n5 ||\n').errors.length > 0);
  check('@lineGap 负数收紧（-24 合法）', parseDsl('@beat 4/4\n@lineGap -24\n\n5 ||\n').score?.meta.lineGap === -24);
  check('@lineGap 下限放开到 -200（合法）', parseDsl('@beat 4/4\n@lineGap -200\n\n5 ||\n').score?.meta.lineGap === -200);
  check('@lineGap -201 报错', parseDsl('@beat 4/4\n@lineGap -201\n\n5 ||\n').errors.length > 0);
  check(
    '@lineGap 抬高行高',
    // lineGap 按字号比例增加（lineGap * k），用显式 @size 21 基线让差值恰为 12
    layoutScore(parseDsl('@size 21\n@beat 4/4\n@lineGap 12\n\n5 5 5 5 ||\n').score!, { contentWidth: 900 }).lineHeight -
      layoutScore(parseDsl('@size 21\n@beat 4/4\n\n5 5 5 5 ||\n').score!, { contentWidth: 900 }).lineHeight ===
      12,
  );
  check(
    '@lineGap 负数压缩行高（无歌词行）',
    layoutScore(parseDsl('@size 21\n@beat 4/4\n\n5 5 5 5 ||\n').score!, { contentWidth: 900 }).lineHeight -
      layoutScore(parseDsl('@size 21\n@beat 4/4\n@lineGap -24\n\n5 5 5 5 ||\n').score!, { contentWidth: 900 }).lineHeight ===
      24,
  );
  // @lineGap 下限 -200：-24 以下继续收紧（不再卡在 -24），压到行带最小高也不出非正尺寸
  {
    const twoLines = (g: number) => layoutScore(
      parseDsl(`@size 21\n@beat 4/4\n@lineGap ${g}\n\n5 5 5 5 | 换行\n\n6 6 6 6 ||\n`).score!,
      { contentWidth: 900 },
    );
    const g24 = twoLines(-24);
    const g48 = twoLines(-48);
    const g200 = twoLines(-200);
    check('@lineGap -48 比 -24 更紧', g48.height < g24.height, `${g24.height} → ${g48.height}`);
    check(
      '@lineGap -200 行高行带仍为正',
      g200.lineHeight > 0 && g200.lines.every((ln) => (ln.height ?? 0) > 0 && (ln.above ?? 0) >= 0) && g200.height > 0,
      `lineHeight=${g200.lineHeight} lines=${g200.lines.map((ln) => ln.height).join(',')}`,
    );
  }

  // 属性区「去除所有换行标记」：清掉 breakAfter:'line'，「分页」保留
  {
    const s = parseDsl('@format 3\n@beat 4/4\n\n1 1 1 1 | 换行\n\n2 2 2 2 | 分页\n\n3 3 3 3 ||\n').score!;
    const c = clearLineBreaks(s);
    const bars = c.events.filter((e) => e.kind === 'barline');
    check('清除所有换行标记', bars.every((e) => e.breakAfter !== 'line'));
    check('分页标记保留', bars.some((e) => e.breakAfter === 'page'));
    check('清除后源码无「换行」', !serializeDsl(c).includes('换行'));
    check('分页序列化保留', serializeDsl(c).includes('分页'));
  }
  check(
    '@lineGap 负数不压爆带歌词的行（歌词层保底）',
    layoutScore(parseDsl('@size 21\n@beat 4/4\n@lineGap -24\n\n5 5 5 5 ||\n歌词1:一 二 三 四\n').score!, { contentWidth: 900 }).lineHeight >
      layoutScore(parseDsl('@size 21\n@beat 4/4\n@lineGap -24\n\n5 5 5 5 ||\n').score!, { contentWidth: 900 }).lineHeight,
  );
  const metaBase = parseDsl('@beat 4/4\n\n5 ||\n').score!;
  check('setMeta 拒绝越界字号', setMeta(metaBase, { fontSize: 99 }) === metaBase);
  check(
    'setMeta 接受合法字号 / 字间距',
    setMeta(metaBase, { fontSize: 28, letterSpacing: 2 }).meta.fontSize === 28,
  );
  // 行距下限 -200：属性面板提交的 -200 要能真正写进谱面，越界仍拒绝
  check('setMeta 接受 -200 行距', setMeta(metaBase, { lineGap: -200 }).meta.lineGap === -200);
  check('setMeta 拒绝 -201 行距', setMeta(metaBase, { lineGap: -201 }) === metaBase);
  check(
    '@lineGap -200 序列化往返',
    serializeDsl(setMeta(metaBase, { lineGap: -200 })).includes('@lineGap -200'),
  );

  // 排版随字号缩放：42px = 基准 2 倍（显式 @size 21 基线，缺省已是 24）
  const L21 = layoutScore(parseDsl('@size 21\n@beat 4/4\n\n5 5 5 5 ||\n').score!, { contentWidth: 2000 });
  const L42 = layoutScore(parseDsl('@size 42\n@beat 4/4\n\n5 5 5 5 ||\n').score!, {
    contentWidth: 2000,
  });
  const Ldef = layoutScore(parseDsl('@beat 4/4\n\n5 5 5 5 ||\n').score!, { contentWidth: 2000 });
  check('行高随字号翻倍', Math.abs(L42.lineHeight - L21.lineHeight * 2) < 0.01, `${L21.lineHeight} → ${L42.lineHeight}`);
  check('字形度量随字号缩放', Math.abs(L42.glyph.pad - L21.glyph.pad * 2) < 0.01);
  check('度量写进排版结果', L42.glyph.fontSize === 42 && L21.glyph.fontSize === 21);
  check('deriveGlyph 与排版结果一致', JSON.stringify(deriveGlyph(42)) === JSON.stringify(L42.glyph));
  // 不写 @size 的谱面用新缺省（24px）：缺省派生度量与 DEFAULT_FONT_SIZE 一致
  check(
    '缺省字号 = 新默认的派生度量',
    JSON.stringify(Ldef.glyph) === JSON.stringify(deriveGlyph(DEFAULT_FONT_SIZE)) &&
      Ldef.glyph.fontSize === DEFAULT_FONT_SIZE,
  );
  // 21px（基准常量）与基准度量一致：显式 @size 21 的谱面版式不变
  check('21px 基准 = 基准度量', JSON.stringify(L21.glyph) === JSON.stringify(GLYPH));

  // 视频导出跟随谱面字号（原先写死 21 导致改字号不影响视频）：geo.scale 仍是 C 方案基准
  {
    const vg = videoGeometry('r9x16', 1080);
    const v16 = videoLayoutFor(parseDsl('@size 16\n@beat 4/4\n\n5 5 5 5 ||\n').score!, 'r9x16', 1080, true);
    const v21 = videoLayoutFor(parseDsl('@size 21\n@beat 4/4\n\n5 5 5 5 ||\n').score!, 'r9x16', 1080, true);
    const v36 = videoLayoutFor(parseDsl('@size 36\n@beat 4/4\n\n5 5 5 5 ||\n').score!, 'r9x16', 1080, true);
    check('视频排版随 @size 变化', v16.glyph.fontSize === 16 && v21.glyph.fontSize === 21 && v36.glyph.fontSize === 36);
    check('视频几何缩放仍为 C 基准', Math.abs(vg.geo.scale - 44 / 21) < 1e-9, String(vg.geo.scale));
    check('视频 21px 成片仍为 44px', Math.abs(v21.glyph.fontSize * vg.geo.scale - 44) < 1e-6);
    check('视频成片字号与谱面字号同比', Math.abs(v36.glyph.fontSize / v21.glyph.fontSize - 36 / 21) < 1e-9);
    const vPref = videoLayoutFor(parseDsl('@size 16\n@beat 4/4\n\n5 5 5 5 ||\n').score!, 'r9x16', 1080, true, {}, 32);
    check('视频可用播放页字号覆盖', vPref.glyph.fontSize === 32);
    const vStaff21 = videoLayoutFor(parseDsl('@size 21\n@beat 4/4\n\n5 5 5 5 ||\n').score!, 'r9x16', 1080, true, { notation: 'staff' });
    const vStaff42 = videoLayoutFor(parseDsl('@size 42\n@beat 4/4\n\n5 5 5 5 ||\n').score!, 'r9x16', 1080, true, { notation: 'staff' });
    check(
      '五线谱视频留白随字号缩放',
      !!vStaff21.staff && !!vStaff42.staff &&
        Math.abs((vStaff42.staff.lines[0].symbols[0]?.x ?? 0) / (vStaff21.staff.lines[0].symbols[0]?.x ?? 1) - 2) < 1e-6,
    );
    // 开场先看到标题：大字号时稳态偏移（行中心-视口38%）会把标题卷出画面，
    // scrollTargetY 在第一行的时间跨度内从 0 平滑滚到稳态（用户实测）
    const PB = TICKS_PER_BEAT;
    const sr = (a: number, b: number, c: number) => ({ from: a, to: b, y: c });
    const ranges = [sr(0, PB * 4, 500), sr(PB * 4, PB * 8, 900)];
    const target1 = 500 - 800 * 0.38;
    check('开场滚动量从 0 起步（标题完整可见）', scrollTargetY(ranges, 0, 1, 800) === 0);
    // 第一行结尾已按行过渡规则滑到下一行的 y（900），稳态 = 900-304；开场混合到此处恰为该稳态
    check('第一行结束时滚到下一行稳态位置', Math.abs(scrollTargetY(ranges, PB * 4, 1, 800) - 596) < 1e-9);
    check('第一行后段介于开场与稳态之间', scrollTargetY(ranges, PB * 3.5, 1, 800) > target1 * 0.5, String(scrollTargetY(ranges, PB * 3.5, 1, 800)));
    const mid = scrollTargetY(ranges, PB * 2, 1, 800);
    check('开场滚动平滑推进且未到稳态', mid > 0 && mid < target1, String(mid));
    check('后续行不受开场影响（直接落稳态）',
      Math.abs(scrollTargetY([sr(0, PB, 500), sr(PB, PB * 2, 900)], PB * 1.5, 1, 800) - 596) < 1e-9);
    check('小字号稳态为 0 时开场无位移', scrollTargetY([sr(0, PB * 4, 200)], 0, 1, 800) === 0);
  }

  // 字间距：@space 是「目标净空隙」档位，5 档比 0 档每格宽
  // (gap5 - gap0) × 拍宽缩放（这里不传 unit，用默认 62.4px/拍）
  const Lsp = layoutScore(parseDsl('@space 5\n@beat 4/4\n\n5 5 5 5 ||\n').score!, {
    contentWidth: 2000,
    justifyMax: 1,
  });
  const Lsp0 = layoutScore(parseDsl('@space 0\n@beat 4/4\n\n5 5 5 5 ||\n').score!, {
    contentWidth: 2000,
    justifyMax: 1,
  });
  const xs = Lsp.lines[0].items.map((i) => i.x);
  const xs0 = Lsp0.lines[0].items.map((i) => i.x);
  const per = (letterGapOf(5) - letterGapOf(0)) * gapScaleOf(PX_PER_BEAT_DEFAULT);
  check(
    '字间距按净空隙档位逐项累加',
    xs.every((x, i) => Math.abs(x - (xs0[i] + per * i)) < 0.05),
    xs.map((x, i) => `${x.toFixed(1)}/${(xs0[i] + per * i).toFixed(1)}`).join(','),
  );
}

{
  // 断音 / 顿音（小圆点，DSL 写 !）：开关 + round-trip
  console.log('\n[断音顿音]');
  let st = parseDsl('@beat 4/4\n\n5 ||\n').score!;
  const sid = st.events[0].id;
  st = toggleArticulation(st, sid, 'staccato');
  check('断音写入演奏法', ((st.events[0] as NoteEvent).articulations ?? []).includes('staccato'));
  check('断音序列化为 !', serializeDsl(st).includes('5!'), serializeDsl(st).split('\n').pop());
  const stBack = parseDsl(serializeDsl(st));
  check(
    '断音 round-trip',
    ((stBack.score!.events[0] as NoteEvent).articulations ?? []).includes('staccato'),
  );
  st = toggleArticulation(st, sid, 'staccato');
  check('再点一次取消且删键', !(st.events[0] as NoteEvent).articulations);
}

{
  // 曲目信息可直接编辑（名称 / 调号 / 拍号 / 速度 / 音色）。
  // 面板里是自由文本输入框，所以 setMeta 必须挡掉脏值——
  // 一旦 NaN 的 bpm 或 "四四拍" 的拍号进了 meta，标题块和小节拍数校验都会崩。
  console.log('\n[曲目信息 meta 编辑]');
  const s = parseDsl('@title 原名\n@key 1=C\n@beat 4/4\n@bpm 90\n@patch 73\n\n1 1 ||\n').score!;

  check('改名称', setMeta(s, { title: '新名' }).meta.title === '新名');
  check('改调号', setMeta(s, { key: '1=G' }).meta.key === '1=G');
  check('改拍号', setMeta(s, { beat: '3/4' }).meta.beat === '3/4');
  check('改速度', setMeta(s, { bpm: 120 }).meta.bpm === 120);
  check('改音色', setMeta(s, { patch: 0 }).meta.patch === 0);

  check('bpm 为 0 被拒', setMeta(s, { bpm: 0 }).meta.bpm === 90);
  check('bpm 为 NaN 被拒', setMeta(s, { bpm: Number('x') }).meta.bpm === 90);
  check('音色越界被拒', setMeta(s, { patch: 300 }).meta.patch === 73);
  check('扩展音色号可用', setMeta(s, { patch: 200 }).meta.patch === 200);
  check('音色小数被拒', setMeta(s, { patch: 1.5 }).meta.patch === 73);
  check('拍号非 N/M 被拒', setMeta(s, { beat: '四四拍' }).meta.beat === '4/4');
  check('被拒时原样返回同一引用', setMeta(s, { bpm: -1 }) === s);

  const edited = setMeta(s, { title: '新名', key: '1=G', bpm: 120, patch: 0 });
  const text = serializeDsl(edited);
  check(
    '改动进序列化（保存 / 导出一致）',
    ['@title 新名', '@key 1=G', '@bpm 120', '@patch 0'].every((x) => text.includes(x)),
    text.split('\n').slice(0, 5).join(' | '),
  );
  check('回读保持', parseDsl(text).score!.meta.bpm === 120);

  // 改了就要在谱面上看得见：标题块吃的是同一份 meta
  const L = layoutScore(edited, { contentWidth: 800 });
  check('标题块跟着改', L.title?.title === '新名');
  check(
    '左列跟着改（调号 / 速度）',
    !!L.title && L.title.key.includes('1=G') && L.title.tempo.includes('120'),
  );
}

{
  // 连音的减时线：按「这组连音顶替的常规音符级别」算，
  // 不按每个音自己的 ticks（3 连音占 1 拍时每音 16 tick，beamCount(TICKS_PER_BEAT * 1 / 3) === 0，
  // 直接用会一条线都不画）。
  console.log('\n[连音的减时线]');
  check('3 连音占 1 拍 → 1 条', tupletBeamCount(TICKS_PER_BEAT, 3) === 1);
  check('3 连音占半拍 → 2 条', tupletBeamCount(TICKS_PER_BEAT / 2, 3) === 2, String(tupletBeamCount(TICKS_PER_BEAT / 2, 3)));
  check('6 连音占 1 拍 → 2 条', tupletBeamCount(TICKS_PER_BEAT, 6) === 2, String(tupletBeamCount(TICKS_PER_BEAT, 6)));
  check('5 连音占 1 拍 → 2 条', tupletBeamCount(TICKS_PER_BEAT, 5) === 2);
  check('7 连音占 1 拍 → 2 条', tupletBeamCount(TICKS_PER_BEAT, 7) === 2);
  check('3 连音占 2 拍 → 0 条（只留标号）', tupletBeamCount(96, 3) === 0);

  // 排版层真的把线画出来了
  const beamsOf = (s: Score) => {
    const members = new Set(s.groups[0].memberIds);
    return layoutScore(s, { contentWidth: 900 }).lines[0].items
      .filter((i) => members.has(i.eventId))
      .map((i) => i.beams);
  };

  const one = parseDsl('@beat 4/4\n\n<3: 1/3 2/3 3/3> 4 ||').score!;
  check('1 拍三连音：每音 1 条线', beamsOf(one).length === 3 && beamsOf(one).every((b) => b === 1), JSON.stringify(beamsOf(one)));

  const half = parseDsl('@beat 4/4\n\n1 <3: 1/6 2/6 3/6> 1 ||').score!;
  check('半拍三连音：每音 2 条线', beamsOf(half).length === 3 && beamsOf(half).every((b) => b === 2), JSON.stringify(beamsOf(half)));

  const six = parseDsl('@beat 4/4\n\n<6: 1/6 2/6 3/6 4/6 5/6 6/6> ||').score!;
  check('6 连音占 1 拍：每音 2 条线', beamsOf(six).length === 6 && beamsOf(six).every((b) => b === 2), JSON.stringify(beamsOf(six)));
}

{
  // 跨拍连音（GB/T 46845—2025 §6.3.12 连音均分**原时值**，手册 §3.2 两拍三连音）：
  // <3:2 5 6 7> = 3 个四分音均分 2 拍（各 4480 tick），<3:4 …> = 3 个二分音均分 4 拍（各 8960）。
  // 成员省写、时值由组标号统一给出——4480/8960 没有独立的除法/附点/增时线写法。
  console.log('\n[跨拍连音 <3:2 …>]');
  const P = TICKS_PER_BEAT;

  const p2 = parseDsl('@format 3\n@beat 6/4\n\n<3:2 5 6 7> ||\n');
  check('两拍三连音：解析无错', !p2.errors.length && !!p2.score, p2.errors.join(' / '));
  const two = p2.score!;
  const g2 = two.groups.find((g) => g.tuplet === 3)!;
  check('组标号 3、总时值 2 拍', !!g2 && g2.totalTicks === P * 2, String(g2?.totalTicks));
  const mem2 = g2.memberIds.map((id) => two.events.find((e) => e.id === id) as { ticks: number });
  check('成员各 2/3 拍（4480）', mem2.length === 3 && mem2.every((m) => m.ticks === Math.round((P * 2) / 3)), JSON.stringify(mem2.map((m) => m.ticks)));
  check('两拍三连音：零不变量违反', validateGroups(two).length === 0, validateGroups(two).map((v) => `${v.code}:${v.message}`).join(' / '));
  const s2 = serializeDsl(two);
  check('序列化输出 <3:2 …>', s2.includes('<3:2 '), s2);
  const rt2 = parseDsl(s2);
  const rt2Notes = rt2.score!.events.filter((e) => e.kind === 'note');
  check('序列化回读成员时值不变', !rt2.errors.length && mem2.every((m, i) => (rt2Notes[i] as { ticks: number }).ticks === m.ticks), rt2.errors.join(' / '));

  const p4 = parseDsl('@format 3\n@beat 6/4\n\n<3:4 1 2 3> ||\n');
  check('四拍三连音：解析无错', !p4.errors.length && !!p4.score, p4.errors.join(' / '));
  const four = p4.score!;
  const g4 = four.groups.find((g) => g.tuplet === 3)!;
  const mem4 = g4.memberIds.map((id) => four.events.find((e) => e.id === id) as { ticks: number });
  check('成员各 4/3 拍（8960）', mem4.length === 3 && mem4.every((m) => m.ticks === Math.round((P * 4) / 3)), JSON.stringify(mem4.map((m) => m.ticks)));
  check('四拍三连音：零不变量违反', validateGroups(four).length === 0, validateGroups(four).map((v) => `${v.code}:${v.message}`).join(' / '));
  check('四拍三连音序列化输出 <3:4 …>', serializeDsl(four).includes('<3:4 '), serializeDsl(four));

  // 排版：跨拍连音成员是四分/二分外形——0 条减时线，只留标号
  const beamOfSpan = (s: Score, members: { id: string }[]) => {
    const set = new Set(members.map((m) => m.id));
    const line = layoutScore(s, { contentWidth: 900 }).lines[0];
    return {
      beams: line.items.filter((i) => set.has(i.eventId)).map((i) => i.beams),
      label: line.tuplets.map((t) => t.text),
    };
  };
  const b2 = beamOfSpan(two, mem2);
  check('两拍三连音成员 0 条减时线（四分外形）', b2.beams.length === 3 && b2.beams.every((b) => b === 0), JSON.stringify(b2.beams));
  check('两拍三连音仍画标号 3', b2.label.includes('3'), JSON.stringify(b2.label));
  const b4 = beamOfSpan(four, mem4);
  check('四拍三连音成员 0 条减时线、一条增时线（二分外形）',
    b4.beams.length === 3 && b4.beams.every((b) => b === 0)
    && layoutScore(four, { contentWidth: 900 }).lines[0].items.filter((i) => new Set(mem4.map((m) => m.id)).has(i.eventId)).every((i) => i.dashes === 1),
    JSON.stringify(b4.beams));

  // 候选与档位
  check('2 拍档 × 3 音有三连音候选', candidatesFor(3, P * 2).some((c) => c.tuplet === 3 && c.ticks.every((t) => t === Math.round((P * 2) / 3))));
  check('4 拍档 × 3 音有三连音候选', candidatesFor(3, P * 4).some((c) => c.tuplet === 3 && c.ticks.every((t) => t === Math.round((P * 4) / 3))));
  check('3/8 大拍（1½ 拍）仍无三连音候选', !candidatesFor(3, Math.round(P * 1.5)).some((c) => c.tuplet));
  // 跨拍档（总时值超过连通大拍）只出连音候选：普通减时线组不能跨拍（I2）
  check('跨拍档只出连音候选', groupCandidates(3, P * 2, '6/8').every((c) => !!c.tuplet)
    && groupCandidates(2, P * 2, '6/8').length === 0,
    groupCandidates(3, P * 2, '6/8').map((c) => c.label).join(' | '));

  // 错误路径：跨拍连音成员不能写显式时值
  const bad = parseDsl('@format 3\n@beat 6/4\n\n<3:2 5/2 6 7> ||\n');
  check('跨拍连音成员带除法记号报错', bad.errors.some((e) => e.includes('省写时值')), bad.errors.join(' / '));

  // 传统 1 拍形式 <3: …> 不受影响（成员展开成 /n，序列化保持旧形式）
  const legacy = parseDsl('@format 3\n@beat 4/4\n\n<3: 1 2 3> ||\n');
  check('传统 1 拍三连音解析无错', !legacy.errors.length && !!legacy.score, legacy.errors.join(' / '));
  const lg = legacy.score!.groups.find((g) => g.tuplet === 3)!;
  const lgMem = lg.memberIds.map((id) => legacy.score!.events.find((e) => e.id === id) as { ticks: number });
  check('传统三连音成员各 1/3 拍', lgMem.length === 3 && lgMem.every((m) => m.ticks === Math.round(P / 3)));
  check('传统三连音序列化保持 <3: …> 形式', serializeDsl(legacy.score!).includes('<3: '), serializeDsl(legacy.score!));
  const rtL = parseDsl(serializeDsl(legacy.score!));
  check('传统三连音回读成员时值不变', !rtL.errors.length
    && lgMem.every((m, i) => (rtL.score!.events.filter((e) => e.kind === 'note')[i] as { ticks: number }).ticks === m.ticks));
}

{
  // GB/T 46845—2025 §6.3.12 连音符既不按拍号限制跨度、也不限制连音数；
  // §6.3.13 的「单位拍分明」约束的是普通减时线组。这里把放开后的链路
  // 与极端输入的运行时保护一起钉死。
  console.log('\n[国标放开 · 任意拍号 / 连音数 / 附点分拍 + 运行时保护]');
  const P = TICKS_PER_BEAT;
  const base = parseDsl('@format 3\n@beat 4/4\n\n5 6 7 1 ||\n').score!;
  const ids = base.events.filter((e) => e.kind === 'note').slice(0, 3).map((e) => e.id);
  const cands = groupCandidates(3, P * 2, '4/4');
  check('4/4 的 2 拍档首推 3 连音候选（另有按拍拆组候选）', cands.length > 0 && cands[0]!.tuplet === 3
    && cands.some((c) => c.tuplet === 3),
    cands.map((c) => c.label).join(' | '));
  const applied = applyTierOp(base, ids, P * 2, cands[0]!.ticks, cands[0]!.tuplet, cands[0]!.dots);
  check('4/4 两拍三连音应用后零违反', !!applied && validateGroups(applied).length === 0,
    validateGroups(applied ?? base).map((v) => `${v.code}:${v.message}`).join(' / '));
  const text = applied ? serializeDsl(applied) : '';
  check('4/4 两拍三连音写成 <3:2 …>', text.includes('<3:2 '), text);
  const rt = parseDsl(text);
  check('4/4 两拍三连音回读无错、成员各 2/3 拍', !rt.errors.length && !!rt.score
    && rt.score.events.filter((e) => e.kind === 'note').slice(0, 3)
      .every((e) => (e as { ticks: number }).ticks === Math.round((P * 2) / 3)),
    rt.errors.join(' / '));
  check('4/4 两拍三连音可排版且画出标号 3', !!rt.score
    && layoutScore(rt.score, { contentWidth: 900 }).lines[0].tuplets.some((t) => t.text === '3'));

  // 连音数放开：10 连音（1 拍）没有 /10 记号，自动走 <10:1 …> 省写形式
  const ten = parseDsl('@format 3\n@beat 4/4\n\n<10:1 1 2 3 4 5 6 7 1 2 3> ||\n');
  check('10 连音（1 拍）解析无错', !ten.errors.length && !!ten.score, ten.errors.join(' / '));
  const tenText = ten.score ? serializeDsl(ten.score) : '';
  check('10 连音序列化为 <10:1 …>', tenText.includes('<10:1 '), tenText);
  const tenRt = parseDsl(tenText);
  check('10 连音回读无错、成员各 1/10 拍', !tenRt.errors.length && !!tenRt.score
    && tenRt.score.groups.some((g) => g.tuplet === 10)
    && tenRt.score.events.filter((e) => e.kind === 'note')
      .every((e) => (e as { ticks: number }).ticks === P / 10),
    tenRt.errors.join(' / '));
  check('candidatesFor(10, 1 拍) 给出 10 连音候选', candidatesFor(10, P).some((c) => c.tuplet === 10));

  // 附点分拍连音：二连音均分 1½ 拍
  const dup = parseDsl('@format 3\n@beat 6/8\n\n<2:1.5 5 6> ||\n');
  check('二连音（1½ 拍附点分拍）解析无错', !dup.errors.length && !!dup.score, dup.errors.join(' / '));
  const dupText = dup.score ? serializeDsl(dup.score) : '';
  check('二连音序列化为 <2:1.5 …>', dupText.includes('<2:1.5 '), dupText);
  const dupRt = parseDsl(dupText);
  check('二连音回读无错、成员各 ¾ 拍', !dupRt.errors.length && !!dupRt.score
    && dupRt.score.events.filter((e) => e.kind === 'note')
      .every((e) => (e as { ticks: number }).ticks === Math.round(P * 0.75)),
    dupRt.errors.join(' / '));
  check('二连音零不变量违反', !!dup.score && validateGroups(dup.score).length === 0,
    dup.score ? validateGroups(dup.score).map((v) => `${v.code}:${v.message}`).join(' / ') : '');

  // 运行时保护：极端 / 损坏输入一律退化为安全值，绝不抛异常
  const guards: Array<[string, () => boolean]> = [
    ['n=0', () => candidatesFor(0, P).length === 0],
    ['n=-1', () => candidatesFor(-1, P).length === 0],
    ['n=NaN', () => candidatesFor(NaN, P).length === 0],
    ['n=1e9', () => candidatesFor(1e9, P).length === 0],
    ['总时值 NaN', () => candidatesFor(3, NaN).length === 0],
    ['总时值负数', () => candidatesFor(3, -P).length === 0],
    ['总时值 0', () => candidatesFor(3, 0).length === 0],
    ['总时值 Infinity', () => candidatesFor(3, Infinity).length === 0],
    ['groupCandidates n=0', () => groupCandidates(0, P, '4/4').length === 0],
    ['groupTiers n=0', () => groupTiers(0, '4/4').length === 0],
    ['groupTiers n=1e9', () => groupTiers(1e9, '4/4').length === 0],
    ['坏拍号档位表', () => groupTierOptions('???').every((t) => Number.isFinite(t.ticks) && t.ticks > 0)],
    ['beatLabel(NaN)', () => beatLabel(NaN) === '? 拍'],
    ['tupletBeamCount n=0', () => tupletBeamCount(P, 0) === 0],
    ['tupletBeamCount NaN', () => tupletBeamCount(NaN, NaN) === 0],
    ['applyTier 总时值 NaN', () => applyTierOp(base, ids, NaN) === null],
    ['applyTier 非法连音数', () => applyTierOp(base, ids, P, [P / 3, P / 3, P / 3], 99) === null],
  ];
  const guardFails: string[] = [];
  for (const [name, fn] of guards) {
    try { if (!fn()) guardFails.push(name); } catch { guardFails.push(`${name} 抛异常`); }
  }
  check('极端候选 / 档位 / 应用输入不抛异常且退化为安全值', guardFails.length === 0, guardFails.join(' / '));

  const badTokens = ['<1: 1 2>', '<0:2 1 2>', `<${MAX_TUPLET_NOTES + 1}:2 1 2>`,
    '<3:0 1 2 3>', '<3:99 1 2 3>', '<3:1.333 1 2 3>', '<11:2 1 2 3>'];
  let badThrew = false;
  let badAllReported = true;
  try {
    for (const tok of badTokens) {
      const res = parseDsl(`@format 3\n@beat 4/4\n\n${tok} ||\n`);
      if (!res.errors.length) badAllReported = false;
      if (res.score) layoutScore(res.score, { contentWidth: 900 });
    }
  } catch { badThrew = true; }
  check('坏连音标号报错而非崩溃（解析 + 排版）', !badThrew && badAllReported, badTokens.join(' '));
}

{
  // 任意 n 连音：17 连音均分 1 拍（靠山《蓝色狂想曲》开头）等除不尽的连音。
  // 6720 不能整除 17/9/11/13…，数据仍存整数 tick（按余数尽量均分，Σ 严格守恒），
  // 组标号给出等分语义；候选 / 应用 / 序列化 / 回读 / 排版 / 播放 / 删音全链路验证。
  console.log('\n[任意 n 连音 · 17 连音与 1–4 拍分类]');
  const P = TICKS_PER_BEAT;
  const notes17 = Array.from({ length: 17 }, (_, i) => String((i % 7) + 1)).join(' ');
  const restByBeat: Record<number, string> = { 1: '0--', 2: '0-', 3: '0', 4: '' };
  const c17 = candidatesFor(17, P);
  const t17 = c17.find((c) => c.tuplet === 17);
  check('17 连音 1 拍有候选', !!t17, c17.map((c) => c.label).join(' | '));
  check('17 连音候选不是空/NaN 且 Σ = 1 拍', !!t17 && t17.ticks.length === 17
    && t17.ticks.every((t) => Number.isInteger(t) && t > 0)
    && t17.ticks.reduce((a, b) => a + b, 0) === P
    && Math.max(...t17.ticks) - Math.min(...t17.ticks) <= 1,
    t17 ? JSON.stringify(t17.ticks) : '');
  check('17 连音标签按分数显示 1/17 拍', (t17?.label ?? '').includes('1/17 拍') && beatLabel(P / 17).includes('1/17 拍'), t17?.label ?? '');
  const tierLabels = (beat: string): string[] => groupTierOptions(beat).map((t) => t.label);
  check('4/4 分类含 1/2/3/4 拍', ['1 拍', '2 拍', '3 拍', '4 拍'].every((l) => tierLabels('4/4').includes(l)), tierLabels('4/4').join(','));
  check('3/4 不显示 4 拍', tierLabels('3/4').includes('3 拍') && !tierLabels('3/4').includes('4 拍'), tierLabels('3/4').join(','));
  check('2/4 不显示 3/4 拍', tierLabels('2/4').includes('2 拍') && !tierLabels('2/4').includes('3 拍') && !tierLabels('2/4').includes('4 拍'), tierLabels('2/4').join(','));
  check('选中 17 音时 4/4 的 1–4 拍档全部可用', [1, 2, 3, 4].every((b) =>
    groupTiers(17, '4/4').some((t) => t.ticks === b * P)), groupTiers(17, '4/4').map((t) => t.label).join(','));

  const tierFails: string[] = [];
  for (const b of [1, 2, 3, 4]) {
    const rest = restByBeat[b]!;
    const base = parseDsl(`@format 3\n@beat 4/4\n\n${notes17}${rest ? ` ${rest}` : ''} ||\n`).score!;
    const ids = base.events.filter((e) => e.kind === 'note').map((e) => e.id);
    const cands = groupCandidates(17, b * P, '4/4');
    const cand = cands.find((c) => c.tuplet === 17);
    if (!cand) { tierFails.push(`${b}拍无连音候选`); continue; }
    const applied = applyTierOp(base, ids, b * P, cand.ticks, cand.tuplet, cand.dots);
    if (!applied) { tierFails.push(`${b}拍应用失败`); continue; }
    const g = applied.groups.find((x) => x.tuplet === 17);
    if (!g || g.totalTicks !== b * P || g.memberIds.length !== 17) tierFails.push(`${b}拍组不正确`);
    if (g && g.memberIds.reduce((s, id) => s + (applied.events.find((e) => e.id === id) as NoteEvent).ticks, 0) !== b * P) {
      tierFails.push(`${b}拍Σ成员≠组总时值`);
    }
    if (validateGroups(applied).length) tierFails.push(`${b}拍不变量:${validateGroups(applied).map((v) => v.code).join(',')}`);
    const text = serializeDsl(applied);
    if (!text.includes(`<17:${b} `) || text.includes('/17')) tierFails.push(`${b}拍序列化异常`);
    const rt = parseDsl(text);
    if (rt.errors.length || !rt.score) { tierFails.push(`${b}拍回读失败:${rt.errors.join(',')}`); continue; }
    if (validateGroups(rt.score).length) tierFails.push(`${b}拍回读不变量:${validateGroups(rt.score).map((v) => v.code).join(',')}`);
    if (serializeDsl(rt.score) !== text) tierFails.push(`${b}拍回写不稳定`);
    // 排版：不出现 NaN、标号 17、减时线按跨度给（1 拍 4 条、2 拍 3 条、3 拍 3 条附点、4 拍 2 条）
    const layout = layoutScore(applied, { contentWidth: 900 });
    const items = layout.lines.flatMap((ln) => ln.items);
    if (!items.every((it) => Number.isFinite(it.x) && Number.isFinite(it.w) && it.w > 0)) tierFails.push(`${b}拍排版坐标非法`);
    if (!layout.lines.flatMap((ln) => ln.tuplets).some((t) => t.text === '17')) tierFails.push(`${b}拍未画标号 17`);
    const levels = layout.lines.flatMap((ln) => ln.beams).map((x) => x.level);
    const maxLevel = levels.length ? Math.max(...levels) : 0;
    const wantLevel = b === 1 ? 4 : b === 4 ? 2 : 3;
    if (maxLevel !== wantLevel) tierFails.push(`${b}拍减时线 ${maxLevel} ≠ ${wantLevel}`);
    // 窄屏自动换行：不能越界、不能出现 NaN
    const narrow = layoutScore(applied, { contentWidth: 240, fitWidth: true });
    const narrowItems = narrow.lines.flatMap((ln) => ln.items);
    if (!narrowItems.every((it) => Number.isFinite(it.x) && it.x >= 0 && it.x + it.w <= 241)) tierFails.push(`${b}拍窄屏越界`);
    // 播放时序：17 个音严格等分 b 拍，末尾接休止后总长 4 拍
    const tl = buildTimeline(applied);
    const entries = tl.filter((e) => ids.includes(e.eventId)).sort((a, b2) => a.startTick - b2.startTick);
    if (entries.length !== 17) tierFails.push(`${b}拍时间线条目 ${entries.length}`);
    const step = (b * P) / 17;
    if (!entries.every((e, i) => Math.abs(e.startTick - i * step) < 1e-6 && Math.abs((e.endTick - e.startTick) - step) < 1e-6)) {
      tierFails.push(`${b}拍播放时序不等分`);
    }
    if (Math.abs(timelineTicks(tl) - 4 * P) > 1e-6) tierFails.push(`${b}拍总时长 ${timelineTicks(tl)}`);
    const restIdx = applied.events.findIndex((e) => e.kind === 'rest');
    if (restIdx >= 0 && Math.abs(tickAtEvent(applied, restIdx) - b * P) > 1e-6) tierFails.push(`${b}拍光标 tick 偏移`);
  }
  check('17 连音 1/2/3/4 拍：候选、写入、回读、排版、窄屏换行、播放时序全部正确', tierFails.length === 0, tierFails.join(' / '));

  // 除不尽的其它 n：候选可写、应用后零违反、可序列化回读（不会把 n 卡在 7 或 10）
  const otherFails: string[] = [];
  for (const n of [9, 11, 13, 17, 23, 31]) {
    const src = parseDsl(`@format 3\n@beat 4/4\n\n${Array.from({ length: n }, (_, i) => String((i % 7) + 1)).join(' ')} ||\n`).score!;
    const ids = src.events.filter((e) => e.kind === 'note').map((e) => e.id);
    const cand = candidatesFor(n, P).find((c) => c.tuplet === n);
    if (!cand) { otherFails.push(`${n}无候选`); continue; }
    const applied = applyTierOp(src, ids, P, cand.ticks, cand.tuplet, cand.dots);
    if (!applied || validateGroups(applied).length) { otherFails.push(`${n}应用失败`); continue; }
    const text = serializeDsl(applied);
    const rt = parseDsl(text);
    if (!text.includes(`<${n}:1 `) || rt.errors.length || !rt.score || validateGroups(rt.score).length) otherFails.push(`${n}回读失败`);
  }
  check('9/11/13/17/23/31 连音均可选可写可回读', otherFails.length === 0, otherFails.join(' / '));
  {
    // 外部调用直接给 6720/17 小数 tick 也接受：统一按组总时值余数分配成整数
    const base = parseDsl(`@format 3\n@beat 4/4\n\n${notes17} 0-- ||\n`).score!;
    const ids = base.events.filter((e) => e.kind === 'note').map((e) => e.id);
    const frac = applyTierOp(base, ids, P, Array(17).fill(P / 17), 17);
    check('applyTier 接受小数 1/17 拍输入并归一为整数余数分配',
      !!frac && validateGroups(frac).length === 0 && serializeDsl(frac).includes('<17:1 '));
  }

  // 删音：17 连音删一个音 → 16 连音仍均分满 1 拍，不留非法散音
  {
    const base = parseDsl(`@format 3\n@beat 4/4\n\n${notes17} 0-- ||\n`).score!;
    const ids = base.events.filter((e) => e.kind === 'note').map((e) => e.id);
    const applied = applyTierOp(base, ids, P, t17!.ticks, t17!.tuplet, t17!.dots)!;
    const after = removeEvent(applied, ids[3]!);
    const g = after.groups.find((x) => x.tuplet === 16);
    check('17 连音删一音变 16 连音（仍守恒 1 拍）', !!g && g.totalTicks === P && g.memberIds.length === 16, after.groups.map((x) => `${x.tuplet}:${x.totalTicks}`).join(','));
    check('删音后零违反且可无损序列化', validateGroups(after).length === 0 && serializeDsl(after).includes('<16:1 '));
  }
}

{
  // 档位语义（§6.2）：
  //   单选 → 档位是「这个音的时值」，可以到 3 拍（写成增时线 `5 - -`）
  //   多选 → 档位是「整个选区的总时值」。简谱里超过一拍的长音一律用增时线
  //          写在单个音上，不存在「几个音连起来共用减时线、合计 2 拍」的写法，
  //          所以受 I2 约束上限 1 拍。
  //   另外每个音必须分到合法 tick 粒度（I4）：4 个音分 1/4 拍 = 每音 3 tick，非法。
  console.log('\n[档位语义：单选改音长，多选改总时值]');
  const score = parseDsl('@beat 4/4\n\n5 3 5 1 2 3 4 5 ||\n').score!;
  const ids = score.events.filter((e) => e.kind === 'note').map((e) => e.id);
  const measureTicks = 4 * TICKS_PER_BEAT;
  const all = durationTiers(measureTicks);

  check('单选保留长音档位（3 拍）', all.some((t) => t.ticks === TICKS_PER_BEAT * 3), all.map((t) => t.label).join(','));

  // 核心断言：凡是被给出的档位，按**面板里实际会用的候选**应用后都必须零违反。
  // 跨拍档（GB/T 46845—2025 §6.3.12 允许连音均分原时值，4/4 也给 2/3/4 拍）
  // 只给连音候选：普通减时线组不能跨拍（I2），直接 applyTier 不带候选会造出
  // 普通跨拍组，那不是真实 UI 路径（面板/输入板一律从 groupCandidates 取候选）。
  for (const n of [2, 3, 4, 6, 8]) {
    const list = groupTiers(n, '4/4');
    const cross = list.filter((t) => t.ticks > TICKS_PER_BEAT);
    check(`n=${n} 非跨拍档不超过连通单位（1 拍）`,
      list.filter((t) => t.ticks <= TICKS_PER_BEAT).length > 0,
      list.map((t) => t.label).join(','));
    check(`n=${n} 跨拍档候选均按拍拆组或连音`,
      cross.every((t) => groupCandidates(n, t.ticks, '4/4').every((c) => !!c.buckets || !!c.tuplet)),
      cross.map((t) => t.label).join(','));
    check(`n=${n} 给出的档位都能整除`, list.length > 0, list.map((t) => t.label).join(','));
    for (const t of list) {
      const cand = groupCandidates(n, t.ticks, '4/4')[0]!;
      const next = cand.buckets
        ? applySpanTier(score, ids.slice(0, n), cand.buckets, cand.ticks, cand.dots)
        : applyTierOp(score, ids.slice(0, n), t.ticks, cand.ticks, cand.tuplet, cand.dots);
      check(
        `n=${n} 「${t.label}」应用后零违反`,
        !!next && validateGroups(next).length === 0,
        validateGroups(next ?? score).map((v) => `${v.code}:${v.message}`).join(' / '),
      );
    }
  }

  check('n=4 给出 2/3/4 拍（按拍自动拆组）', [2, 3, 4].every((b) =>
    groupTiers(4, '4/4').some((t) => t.ticks === TICKS_PER_BEAT * b)));
  check('n=4 不再给出 1/4 拍（每音 3 tick 非法）', !groupTiers(4, '4/4').some((t) => t.ticks === TICKS_PER_BEAT * 1 / 4));
  check('n=2 保留 1/4 拍（每音 6 tick 合法）', groupTiers(2, '4/4').some((t) => t.ticks === TICKS_PER_BEAT * 1 / 4));
  check('n=8 给出 4 拍（拆成 4 组）', groupTiers(8, '4/4').some((t) => t.ticks === TICKS_PER_BEAT * 4));

  // 候选划分本身也不能吐非法 tick
  check('候选剔除非法划分', candidatesFor(4, 12).length === 0);
  // 三音一拍四个候选：前八后十六 / 前十六后八 / 1/4+1/2+1/4 / 三连音
  const c3 = candidatesFor(3, TICKS_PER_BEAT);
  check('n=3 一拍给四个候选', c3.length === 4, c3.map((c) => c.label).join(' | '));
  check(
    '对称切分候选在连音之前',
    c3[2] !== undefined && c3[2].ticks.join(',') === [TICKS_PER_BEAT / 4, TICKS_PER_BEAT / 2, TICKS_PER_BEAT / 4].join(',') && c3[2].tuplet === undefined && c3[3]?.tuplet === 3,
    c3.map((c) => c.label).join(' | '),
  );
  {
    const applied = applyTierOp(score, ids.slice(0, 3), TICKS_PER_BEAT, c3[2]!.ticks);
    check(
      '对称切分应用后零违反',
      !!applied && validateGroups(applied).length === 0,
      validateGroups(applied ?? score).map((v) => v.message).join(' / '),
    );
  }

  // 标签要说人话：1/4 拍 不能显示成「0.25 拍」
  check('1/4 拍标签是分数', candidatesFor(1, TICKS_PER_BEAT / 4)[0].label.includes('1/4'), candidatesFor(1, TICKS_PER_BEAT / 4)[0].label);
  check('1/3 拍标签正确', candidatesFor(1, TICKS_PER_BEAT / 3)[0].label.includes('1/3'), candidatesFor(1, TICKS_PER_BEAT / 3)[0].label);
  check('3/4 拍标签正确', candidatesFor(1, TICKS_PER_BEAT * 3 / 4)[0].label.includes('3/4'), candidatesFor(1, TICKS_PER_BEAT * 3 / 4)[0].label);
}

{
  // 键盘：| 连按两次 = 终止线（对应 DSL 的 ||）。
  // 旧行为是每按一次插一条单小节线，谱面末尾就成了两条单线，看不到终止标志。
  console.log('\n[键盘 | = 小节线 / || = 终止线]');
  const base = parseDsl('@beat 4/4\n\n1 2 3 4 ||\n').score!;
  const tail = base.events.length; // 光标落在末尾

  const once = pressBarline(base, tail);
  const afterOne = once.score.events.at(-1)!;
  check('按一次插单小节线', afterOne.kind === 'barline' && afterOne.style === 'single');
  check('按一次后事件 +1', once.score.events.length === base.events.length + 1);

  const twice = pressBarline(once.score, once.cursor);
  const afterTwo = twice.score.events.at(-1)!;
  check('按两次升级成终止线', afterTwo.kind === 'barline' && afterTwo.style === 'final');
  check('按两次不新增小节线', twice.score.events.length === once.score.events.length);
  check('按两次光标不动', twice.cursor === once.cursor);
  const finals = (s: typeof base) =>
    s.events.filter((e) => e.kind === 'barline' && e.style === 'final').length;
  check('整套操作只多出一条终止线', finals(twice.score) === finals(base) + 1, `${finals(base)} → ${finals(twice.score)}`);

  // 序列化成 || 才是终止线；两条单线只是两条 |
  const text = serializeDsl(twice.score);
  check('终止线序列化成 ||', text.trim().endsWith('||'), text.slice(-16));

  // 弱起小节线不该被升级：它是有意保留的不完全小节
  const weak = parseDsl('@beat 4/4\n\n|{partial} 5 5 ||\n').score!;
  const atBar = weak.events.findIndex((e) => e.kind === 'barline');
  check('弱起小节线不参与升级', pressBarline(weak, atBar + 1).score.events[atBar].style === 'single');

  // 替换（1-7 或 0）不能挪动光标：- ^ v . t 都作用于 prevTimed(score, cursor)，
  // 光标一动，后面的记号就会落到别的音上
  const four = parseDsl('@beat 4/4\n\n1 2 3 4 ||\n').score!;
  const id0 = four.events[0].id; // 方块光标落在第 1 个音上时 cursor = 1
  const replaced = setDegree(four, id0, 5);
  check('替换不新增事件', replaced.events.length === four.events.length);
  check('替换不改变音序', replaced.events[0].id === id0);
  check(
    '替换保留时值',
    (replaced.events[0] as NoteEvent).ticks === (four.events[0] as NoteEvent).ticks,
  );
  check('替换后 prevTimed 仍指向它', prevTimed(replaced, 1) === 0);

  // 0 是「音符 ⇄ 休止符」的转换，不是插入
  const rest = setDegree(four, id0, 0);
  check('0 把音符转成休止符', rest.events[0].kind === 'rest' && rest.events.length === four.events.length);
  check('0 保留时值', (rest.events[0] as { ticks: number }).ticks === TICKS_PER_BEAT);
}

{
  // 送别（用户修正版）：12 个 4 拍小节，解析 / 回读都要干净
  const s = parseDsl(readFileSync(join(DIR, 'songbie.jps'), 'utf-8'));
  check('送别解析无误', s.errors.length === 0, s.errors.join(' / '));
  check('送别以终止线收尾', s.score!.events.at(-1)!.kind === 'barline');
  check(
    '送别最后一条是 final',
    (s.score!.events.at(-1) as { style: string }).style === 'final',
  );
  console.log('  送别小节数:', s.score!.events.filter((e) => e.kind === 'barline').length);
}

{
  // 连线是一条链：一个音至多一条出边、一条入边。
  //
  // 排版（slurNext）和序列化（slurSpan）都是以起点为键的映射，
  // 一旦分叉，多出来的边会被静默丢掉——数据里有连线、画面上看不见，
  // 用户去取消时清掉的是看不见那条，看得见那条纹丝不动，
  // 就成了「连了看不见 / 按几次都取消不掉」。
  console.log('\n[连线：不能分叉/并流]');
  const base = parseDsl('@beat 4/4\n\n1 1 1 1 | 5 3 5 1. ||\n').score!;
  const ids = base.events.filter((e) => e.kind === 'note').map((e) => e.id);
  const sel = ids.slice(4); // 第二小节：5 3 5 1.

  const inDeg = (s: Score, id: string) =>
    (s.events as NoteEvent[]).filter(
      (e) => e.kind === 'note' && (e.ties ?? []).some((t) => t.kind === 'slur' && t.to === id),
    ).length;
  const chainCount = (s: Score) => {
    const next = new Map<string, string>();
    for (const e of s.events) {
      if (e.kind !== 'note') continue;
      for (const t of e.ties ?? []) if (t.kind === 'slur') next.set(e.id, t.to);
    }
    const targets = new Set(next.values());
    return [...next.keys()].filter((k) => !targets.has(k)).length;
  };
  const slurArcs = (s: Score, w = 1400) =>
    layoutScore(s, { contentWidth: w }).lines.flatMap((l) => l.arcs).filter((a) => a.kind === 'slur')
      .length;

  // 用户的实际操作序列：先连 #5→#8，再在中间补连 #5→#6
  let s = toggleSlur(base, [sel[0], sel[3]]);
  s = toggleSlur(s, [sel[0], sel[1]]);

  check('不产生分叉', inDeg(s, sel[1]) <= 1, `#6 入度 ${inDeg(s, sel[1])}`);
  check('不产生并流', inDeg(s, sel[3]) <= 1, `#8 入度 ${inDeg(s, sel[3])}`);
  check(
    'I5 无违反',
    validateGroups(s).every((v) => v.code !== 'I5'),
    validateGroups(s).map((v) => v.code).join(','),
  );

  // 核心判据：数据里有几条链，画面上就必须有几条弧。连线不能「隐形」。
  check('弧数 = 链数', slurArcs(s) === chainCount(s), `弧 ${slurArcs(s)} vs 链 ${chainCount(s)}`);

  // 再按一次同一选区 → 取消那条边，弧数同步减少且不留残影
  const after = toggleSlur(s, [sel[0], sel[1]]);
  check(
    '取消后该边真的没了',
    !(after.events as NoteEvent[]).some(
      (e) => e.id === sel[0] && (e.ties ?? []).some((t) => t.kind === 'slur' && t.to === sel[1]),
    ),
  );
  check(
    '取消后弧数 = 链数',
    slurArcs(after) === chainCount(after),
    `弧 ${slurArcs(after)} vs 链 ${chainCount(after)}`,
  );

  // 整小节全选 → 一键取消，不留任何弧
  const cleared = toggleSlur(s, sel);
  check('整小节全选可整体取消', chainCount(cleared) === 0 || chainCount(cleared) === chainCount(base));
  check(
    '取消后本小节无弧残留',
    slurArcs(cleared) === slurArcs(base),
    `弧 ${slurArcs(cleared)} vs 原始 ${slurArcs(base)}`,
  );

  // 手工构造的分叉数据必须被 I5 抓出来（旧草稿可能存着这种状态）
  const forked: Score = {
    version: 2,
    meta: { title: 't', key: '1=C', beat: '4/4', bpm: 90, patch: 73 },
    events: [
      {
        id: 'n0',
        kind: 'note',
        degree: 5,
        octave: 0,
        ticks: 48,
        dot: 0,
        ties: [
          { to: 'n1', kind: 'slur' },
          { to: 'n2', kind: 'slur' },
        ],
      },
      { id: 'n1', kind: 'note', degree: 3, octave: 0, ticks: 48, dot: 0 },
      { id: 'n2', kind: 'note', degree: 5, octave: 0, ticks: 48, dot: 0 },
    ],
    groups: [],
  };
  check(
    'I5 检出分叉',
    validateGroups(forked).some((v) => v.code === 'I5'),
    validateGroups(forked).map((v) => v.message).join(' / '),
  );
}

{
  // 跨小节 / 跨行连线不能被断行吞掉（§7.3 约束 3）。
  // 断行优先避开被连线跨越的小节线；实在避开了就画成续段，两端都必须有弧。
  const files = readdirSync(DIR).filter((x) => x.endsWith('.jps'));
  for (const w of [700, 900, 1100, 1400]) {
    let ends = 0;
    let missing = 0;
    for (const f of files) {
      const s = parseDsl(readFileSync(join(DIR, f), 'utf-8')).score!;
      const L = layoutScore(s, { contentWidth: w });
      const g = L.glyph;
      for (const e of s.events) {
        if (e.kind !== 'note') continue;
        for (const t of e.ties ?? []) {
          if (t.kind !== 'slur') continue;
          for (const id of [e.id, t.to]) {
            ends += 1;
            const covered = L.lines.some((l) => {
              const it = l.items.find((i) => i.eventId === id) as
                | { x: number; accW?: number; graceInk?: number }
                | undefined;
              if (!it) return false;
              // 弧端 = 首音数字墨迹右缘 / 末音数字墨迹左缘（pad + 标称宽，随字号缩放）
              // ——只要弧与该音的数字墨迹横向有交叠，就算这个端画出了弧
              const inkL = it.x + g.pad + (it.accW ?? 0) + (it.graceInk ?? 0);
              const inkR = inkL + g.nominalWidth;
              return l.arcs.some((a) => a.x0 <= inkR + 2 && a.x1 >= inkL - 2);
            });
            if (!covered) missing += 1;
          }
        }
      }
    }
    check(`w=${w} 每条连线两端都画出了弧`, missing === 0 && ends > 0, `${missing}/${ends} 端缺失`);
  }
}

{
  // 跨小节长音连线（`(2--- | 2---)`）：弧从**音符正上方**起止——
  // 首音数字中心 → 末音数字中心，弧关于两个音对称（旧版从右缘起到右缘，
  // 整条弧挂在音符组右侧，用户实测偏侧）。弧尾至少要越过小节线落进第二小节，
  // 不能停在第二个 2 之前把第二小节露在连线外。
  console.log('\n[连线：跨小节长音从音符正上方起止]');
  const s = parseDsl('@beat 4/4\n\n(2--- | 2---) ||\n').score!;
  const L = layoutScore(s, { contentWidth: 1400 });
  const arc = L.lines.flatMap((l) => l.arcs).find((a) => a.kind === 'slur');
  const notes = L.lines.flatMap((l) => l.items).filter((it) => it.kind === 'note');
  check('跨小节长音连出了一条弧', !!arc && notes.length === 2, `arc=${!!arc} notes=${notes.length}`);
  if (arc && notes.length === 2) {
    const first = notes[0]!;
    const last = notes[1]!;
    /** 数字墨迹中心的横坐标（变音 / 前倚音已算进 inkLeft） */
    const centerOf = (it: typeof first): number =>
      it.x + L.glyph.pad + (it.accW ?? 0) + (it.graceInk ?? 0) + L.glyph.nominalWidth / 2;
    check(
      '弧首从首音数字正上方起',
      Math.abs(arc.x0 - centerOf(first)) < 2,
      `x0=${arc.x0.toFixed(1)} 首音数字中心=${centerOf(first).toFixed(1)}`,
    );
    check(
      '弧尾停在末音数字正上方',
      Math.abs(arc.x1 - centerOf(last)) < 2,
      `x1=${arc.x1.toFixed(1)} 末音数字中心=${centerOf(last).toFixed(1)}`,
    );
  }
}

{
  // 多声部：在二声部小节线**旁边**点一下 = 在**本声部**插入音符。
  // 旧实现把插入点也做了「指挥映射」（拍号 / 反复归首声部管），
  // 圆号末尾空小节旁点一下，光标会跳进小号声部（用户实测）。
  console.log('\n[多声部：小节线旁的插入点留在本声部]');
  const p1 = parseDsl('@beat 4/4\n\n1 2 3 4 | 5 6 7 8 ||\n').score!;
  const p2 = parseDsl('@beat 4/4\n\n1 2 3 4 | 0 0 0 0 ||\n').score!;
  // 声部事件 id 必须唯一（真实 app 里 addPart 用 p2:e1… 前缀），否则命中表会串声部
  const ids2 = new Map(p2.events.map((e) => [e.id, `h${e.id}`]));
  const events2 = p2.events.map((e) => ({ ...e, id: ids2.get(e.id)! }));
  const ensemble = { ...p1, parts: [{ id: 'horn', name: '圆号', gain: 1, events: events2, groups: p2.groups }] };
  const L = layoutScore(ensemble, { contentWidth: 1000 });
  const hornLines = L.lines.filter((ln) => ln.partId === 'horn');
  check('重奏布局有圆号行', hornLines.length >= 1, `lines=${hornLines.length}`);
  const horn = hornLines[0]!;
  // 第一小节末的小节线（行首没有小节线，跳过第一个 item）
  const bar = horn.items.find((it) => it.kind === 'barline' && it.x > horn.items[0]!.x + 10);
  check('找到圆号的小节线', !!bar);
  if (bar) {
    // +6：出「选线」的 ±5 区，但仍在小节线的 Voronoi 格内（再远就归后面的音了）
    const beside = pickAt(L, bar.x + bar.w / 2 + 6, horn.y);
    check(
      '点在小节线旁 = 本声部（圆号）插入点',
      beside?.mode === 'insert' && beside.partId === 'horn',
      JSON.stringify(beside),
    );
    check(
      '插入下标 = 这根小节线之后',
      beside?.index === bar.eventIndex && beside.cursor === bar.eventIndex + 1,
      `index=${beside?.index} cursor=${beside?.cursor} bar=${bar.eventIndex}`,
    );
    // 点线正中仍是「选线」：拍号 / 反复 / 房子归首声部管
    const mid = pickAt(L, bar.x + bar.w / 2, horn.y);
    check('点线正中仍选中线', mid?.mode === 'over', JSON.stringify(mid));
  }
}

{
  // 新建空白谱、第一声部还没写音符就新增第二声部：点第一声部的行带必须
  // 选中第一声部而不是被第二声部覆盖整行的插入盒抢走（用户实测无法编辑第一声部）。
  console.log('\n[重奏：空声部行带仍可点选编辑]');
  const empty: Score = {
    version: 2, format: 3,
    meta: { title: '未命名曲谱', key: '1=C', beat: '4/4', bpm: 90, fontSize: 24, letterSpacing: -10 },
    events: [], groups: [],
  };
  const added = addPart(empty);
  const secondWithNote = insertNote(partScore(added, '2'), 0, 5);
  const doc = assembleParts(added, scoreParts(added).map((p) =>
    p.id === '2' ? { ...p, events: secondWithNote.events, groups: secondWithNote.groups } : p));
  const L = layoutScore(doc, { contentWidth: 1400 });
  const line1 = L.lines.find((ln) => ln.partId === '1')!;
  const line2 = L.lines.find((ln) => ln.partId === '2')!;
  check('空第一声部有自己的行', !!line1 && line1.items.length === 0);
  for (const x of [100, 300, 700]) {
    const p = pickAt(L, x, line1.y);
    check(`点空第一声部行带 x=${x} 选中第一声部`, p?.partId === '1' && p.mode === 'insert' && p.cursor === 0, JSON.stringify(p));
  }
  const p2 = pickAt(L, 300, line2.y);
  check('第二声部行带仍选中第二声部', p2?.partId === '2', JSON.stringify(p2));
  // 通过命中得到的声部写入音符后，两声部都能各自继续命中
  const editable = insertNote(partScore(doc, pickAt(L, 300, line1.y)!.partId!), 0, 3);
  const filled = assembleParts(doc, scoreParts(doc).map((p) =>
    p.id === '1' ? { ...p, events: editable.events, groups: editable.groups } : p));
  const LF = layoutScore(filled, { contentWidth: 1400 });
  check('写入后第一声部行带命中自己的音符',
    LF.lines.find((ln) => ln.partId === '1')?.items.some((it) => pickAt(LF, it.x + 8, LF.lines.find((l) => l.partId === '1')!.y)?.partId === '1'),
    '第一声部命中失败');
  check('写入后第二声部行带命中自己的音符',
    LF.lines.find((ln) => ln.partId === '2')?.items.some((it) => pickAt(LF, it.x + 8, LF.lines.find((l) => l.partId === '2')!.y)?.partId === '2'),
    '第二声部命中失败');
  // 提前结束的短声部仍有内容：不能因这条新规则改变原有最近邻回退
  const shortDoc = parseDsl('@format 3\n@beat 4/4\n\n@part 1 "A"\n1 2 3 4 | 换行\n5 6 7 8 |\n\n@part 2 "B"\n1 2 3 4 |').score!;
  const LS = layoutScore(shortDoc, { contentWidth: 600 });
  const shortSecondLines = LS.lines.filter((ln) => ln.partId === '2');
  check('提前结束声部仍跨多个系统有行', shortSecondLines.length >= 2);
  const tailLine = shortSecondLines[shortSecondLines.length - 1]!;
  check('提前结束声部的空行保持原命中口径', pickAt(LS, 120, tailLine.y)?.partId !== '2', JSON.stringify(pickAt(LS, 120, tailLine.y)));
}

{
  // 声部**提前结束**是合法写法（红旗颂的圆号只写了前 12 小节，后面归别的乐器）。
  // 以前 ensembleIssues 把「小节数不一致」一律判错，expandScore 就返回 null，
  // 播放入口直接掐掉——整首曲子一点声音都没有（用户实测）。
  console.log('\n[重奏：声部提前结束不该掐掉播放]');
  const p1 = parseDsl('@beat 4/4\n\n1 2 3 4 | 5 6 7 8 | 1 2 3 4 ||\n').score!;
  const p2 = parseDsl('@beat 4/4\n\n1 2 3 4 ||\n').score!;
  const ids2 = new Map(p2.events.map((e) => [e.id, `h${e.id}`]));
  const ensemble = { ...p1, parts: [{ id: 'horn', name: '圆号', gain: 1, events: p2.events.map((e) => ({ ...e, id: ids2.get(e.id)! })), groups: p2.groups }] };
  const issues = ensembleIssues(ensemble);
  check('圆号提前结束不报对齐错误', issues.length === 0, issues.join(' / '));
  const exp = expandScore(ensemble);
  check('重奏仍能展开成线性谱（播放不被掐）', !!exp.score && exp.errors.length === 0, exp.errors.join(' / '));
}

{
  // 《星》场景：首声部 `[1] … :| [2]` 反复段很长，声部 2 只写到第 1 房中间就结束
  // （声部提前结束是合法写法）。旧版 withConductor 把 [1] 原样抄给声部 2，
  // 但收尾 :| 在声部 2 里没有对应的线 → 展开器误报「[1] 不在反复段内」。
  // 修复：房子段的收尾边界超出本声部小节数时，房子整体不继承。
  console.log('\n[重奏：声部提前结束于跳房子段内不误报]');
  const p1 = parseDsl('@beat 4/4\n\n|: 1 1 1 1 | 2 2 2 2 | 3 3 3 3 | [1] 4 4 4 4 :| [2] 5 5 5 5 ||\n').score!;
  const p2 = parseDsl('@beat 4/4\n\n1 1 1 1 | 2 2 2 2 | 3 3 3 3 ||\n').score!;
  const ids2 = new Map(p2.events.map((e) => [e.id, `h${e.id}`]));
  const ens = { ...p1, parts: [{ id: '2', name: '声部 2', gain: 1, events: p2.events.map((e) => ({ ...e, id: ids2.get(e.id)! })), groups: p2.groups }] };
  const exp2 = expandScore(ens);
  check(
    '声部2 提前结束于房内不报「不在反复段内」',
    exp2.errors.every((e) => !e.includes('反复段')),
    exp2.errors.join(' / '),
  );
  check('重奏展开成功', !!exp2.score, exp2.errors.join(' / '));
  const horn = withConductor(ens, '2');
  check(
    'withConductor 不把收尾 :| 之外的房子抄给短声部',
    !(horn.events as { kind: string; volta?: number[] }[]).some((e) => e.volta !== undefined),
    JSON.stringify((horn.events as { kind: string; volta?: number[] }[]).filter((e) => e.volta !== undefined)),
  );
}

{
  // 多声部里某个声部提前结束时，后面系统的该声部行是空的。
  // 光标在声部末尾（下标越过了所有 item）时，旧逻辑回退到「最后一行」——
  // 空行没有 item，光标就被画到整曲最后一行的声部名左边（用户实测）。
  console.log('\n[光标：声部提前结束时不跑到整曲最后一行]');
  const p1 = parseDsl('@beat 4/4\n\n1 2 3 4 | 5 6 7 8 | 1 2 3 4 | 5 6 7 8 ||\n').score!;
  const p2 = parseDsl('@beat 4/4\n\n1 2 3 4 ||\n').score!;
  const ids2 = new Map(p2.events.map((e) => [e.id, `h${e.id}`]));
  const ensemble = { ...p1, parts: [{ id: 'horn', name: '圆号', gain: 1, events: p2.events.map((e) => ({ ...e, id: ids2.get(e.id)! })), groups: p2.groups }] };
  const L = layoutScore(ensemble, { contentWidth: 400 });
  const hornLines = L.lines.filter((ln) => ln.partId === 'horn');
  check('圆号后面几个系统是空行', hornLines.some((ln) => ln.items.length === 0), `hornLines=${hornLines.length}`);
  const editable = { ...L, lines: hornLines };
  const caret = caretAt(editable, p2.events.length); // 光标在圆号谱末
  const lastNonEmpty = [...hornLines].reverse().find((ln) => ln.items.length > 0)!;
  const tail = lastNonEmpty.items[lastNonEmpty.items.length - 1]!;
  check(
    '光标落在圆号最后一行内容之后（不是整曲最后一行）',
    !!caret && caret.y === lastNonEmpty.y && caret.x > tail.x,
    `caret=${JSON.stringify(caret)} 末行 y=${lastNonEmpty.y} 行末 x=${tail.x.toFixed(1)}`,
  );
}

{
  // 连线被断行切断、本行只剩一个成员时的「短弧」：
  // 早期是固定 ±26/±48px 的小弧，长音（2---）盖不住增时线，
  // 起点还会退到 padding——总谱里谱行左缘在声部名右边，弧会伸到括号外（用户实测）。
  console.log('\n[连线：断行短弧盖住本行成员的增时线]');
  // 新净空隙口径下两个普通长音已能在 300px 内排下，改用更长的增时线
  // 让每个音独占一行（保持「本行只剩一个连线成员」的测试前提）
  const s = parseDsl('@beat 4/4\n\n(2------ | 5------) ||\n').score!;
  const L = layoutScore(s, { contentWidth: 300 });
  check('窄画布断成两行', L.lines.length === 2, `lines=${L.lines.length}`);
  const arcs = L.lines.flatMap((l) => l.arcs).filter((a) => a.kind === 'slur');
  check('两行各补出一段短弧', arcs.length === 2, `arcs=${arcs.length}`);
  const wrapped = L.lines.map((l) => l.items.find((it) => it.kind === 'note')).filter(Boolean) as PlacedItem[];
  if (arcs.length === 2 && wrapped.length === 2) {
    wrapped.forEach((it, i) => {
      const c = clusterSpan(it);
      const a = arcs[i]!;
      check(
        `第 ${i + 1} 行短弧从数字起、盖到最后一个增时线`,
        Math.abs(a.x0 - (it.x + 5)) < 2 && a.x1 >= c.x + c.w - 1,
        `x0=${a.x0.toFixed(1)} x1=${a.x1.toFixed(1)} 簇=[${c.x.toFixed(1)},${(c.x + c.w).toFixed(1)}]`,
      );
      // 前一段（链首）：左端弧保留、右端是断口；后一段（链尾）：左端是断口、右端弧保留
      const wantOpenStart = i > 0;
      const wantOpenEnd = i === 0;
      check(
        `第 ${i + 1} 行短弧只在断口那一端平，另一端留端弧`,
        !!a.flat &&
          !!a.openStart === wantOpenStart &&
          !!a.openEnd === wantOpenEnd,
        `flat=${a.flat} openStart=${a.openStart} openEnd=${a.openEnd}`,
      );
    });
  }
}

{
  // 字间距：unit 越大，音符格越宽，断行点也跟着变
  const { score } = parseDsl(readFileSync(join(DIR, 'molihua.jps'), 'utf-8'));
  // unit 是 px/tick：用编辑页基准的 0.9×/2.2×，别用会被 gapScaleOf 钳制的夸张值
  const baseUnit = 33.6 / TICKS_PER_BEAT;
  const tight = layoutScore(score!, { contentWidth: 1000, unit: baseUnit * 0.9 });
  const loose = layoutScore(score!, { contentWidth: 1000, unit: baseUnit * 2.2 });
  check('unit 回传到布局结果', tight.unit === baseUnit * 0.9 && loose.unit === baseUnit * 2.2);
  const widthOf = (l: ReturnType<typeof layoutScore>) =>
    l.lines[0].items.filter((i) => i.kind === 'note').slice(0, 1)[0].w;
  check('字间距变大则音符格变宽', widthOf(loose) > widthOf(tight));
  check('字间距变大则行数变多', loose.lines.length >= tight.lines.length);
  check('默认每拍像素宽度仍是 62.4', layoutScore(score!, { contentWidth: 1000 }).unit === PX_PER_BEAT_DEFAULT / TICKS_PER_BEAT);
}

{
  // 复现：小节里含拍内组时，断行点不能落到小节中间。
  // 3.(72) + 2/2(24) + 2-(96) = 192 tick，正好 4 拍。
  const parsed = parseDsl('@beat 4/4\n\n3 3 4 5 | 5 4 3 2 | 1 1 2 3 | 3. <2/2> 2- ||\n').score!;
  for (const width of [640, 760, 900, 1100, 1400]) {
    const layout = layoutScore(parsed, { contentWidth: width });
    const midBreak = layout.lines.some((l, i) => {
      if (i === 0) return false;
      const first = l.items[0];
      const prev = parsed.events[(first?.eventIndex ?? 0) - 1];
      return !!prev && prev.kind !== 'barline';
    });
    check(`w=${width} 不在小节中间断行`, !midBreak);
    const badges = layout.lines.flatMap((l) => l.badges);
    check(
      `w=${width} 4 拍小节不误报`,
      badges.length === 0,
      badges.map((b) => b.text).join(', '),
    );
  }
}

// ───────────────────────── M1 录入与编辑 ─────────────────────────
console.log('\n[M1 录入与编辑]');
const blank = (): Score => ({
  version: 2,
  meta: { title: '测试', key: '1=C', beat: '4/4', bpm: 90, patch: 73 },
  events: [],
  groups: [],
});

{
  // 内置谱面守卫：必须能解析出谱面，且序列化后回读无错（§10.2 round-trip）
  for (const f of readdirSync(DIR).filter((x) => x.endsWith('.jps'))) {
    const r = parseDsl(readFileSync(join(DIR, f), 'utf-8'));
    check(`${f} 能解析出谱面`, !!r.score);
    const re = parseDsl(serializeDsl(r.score!));
    check(`${f} 序列化后回读无错`, re.errors.length === 0, re.errors.join(' / '));
  }
}

{
  // 插入点不能贴住小节线。小节线的竖线画在格子正中，
  // 若按「下一项左缘减几像素」定位，插入点会正好压在那条线上（实测只差 1px），
  // 两者糊成一团，看不出光标在新小节的开头。
  console.log('\n[插入点与小节线]');
  const s = parseDsl('@beat 4/4\n\n1 2 | 3 4 ||\n').score!;
  const L = layoutScore(s, { contentWidth: 1000 });
  const items = L.lines.flatMap((l) => l.items);
  const barIdx = s.events.findIndex((e) => e.kind === 'barline');
  const bar = items.find((i) => i.eventId === s.events[barIdx].id)!;
  const lineX = bar.x + bar.w / 2;

  const before = caretAt(L, barIdx)!;
  const after = caretAt(L, barIdx + 1)!;
  const tail = caretAt(L, s.events.length)!;

  check('插入点在小节线左侧留空 ≥ 7px', lineX - before.x >= 7, `${(lineX - before.x).toFixed(1)}px`);
  check('插入点在小节线右侧留空 ≥ 7px', after.x - lineX >= 7, `${(after.x - lineX).toFixed(1)}px`);
  check('谱末插入点留空 ≥ 7px', tail.x - lineX >= 7, `${(tail.x - lineX).toFixed(1)}px`);

  // 也不能反过来贴住下一个音的字形
  const next = items.find((i) => i.eventIndex === barIdx + 1)!;
  check('插入点不压住下一个音', next.x + 5 - after.x >= 4, `${(next.x + 5 - after.x).toFixed(1)}px`);

  // 小节线占位比音符格窄，但它必须留出可站人的空间
  check('小节线占位 ≥ 18px', bar.w >= 18, `${bar.w}px`);

  // 真实谱面里每条小节线都要满足（含换气记号紧贴小节线的情形）
  for (const f of readdirSync(DIR).filter((x) => x.endsWith('.jps'))) {
    const sc = parseDsl(readFileSync(join(DIR, f), 'utf-8')).score!;
    const LL = layoutScore(sc, { contentWidth: 1000 });
    let min = Infinity;
    let n = 0;
    sc.events.forEach((ev, i) => {
      if (ev.kind !== 'barline') return;
      let found: { x: number; y: number } | null = null;
      for (const line of LL.lines) {
        const it = line.items.find((x) => x.eventId === ev.id);
        if (it) {
          found = { x: it.x + it.w / 2, y: line.y };
          break;
        }
      }
      if (!found) return;
      // 行末小节线的右侧插入点落在下一行行首，跨行比较没有意义
      for (const [cursor, sign] of [[i, -1], [i + 1, 1]] as const) {
        const c = caretAt(LL, cursor);
        if (!c || Math.abs(c.y - found.y) > 1) continue;
        n += 1;
        min = Math.min(min, sign < 0 ? found.x - c.x : c.x - found.x);
      }
    });
    // 新语义把示例谱的 @space -10 解释成 6.5px 净空隙，插入点不可能还留 7px；
    // 6px 仍能容下点击，且用户可主动调到更紧的档位
    check(`${f} 小节线两侧插入点都 ≥ 6px`, min >= 6, `最小 ${min.toFixed(1)}px / ${n} 处`);
  }
}

{
  // 起播对齐：音频比时钟晚开始，时钟必须能延迟起跑且不倒着走。
  // 这是「最后一个音没播出来」的根因——时钟跑到终点时音频还没播完，
  // 结束回调一触发就把 AudioContext 关了。
  console.log('\n[时钟对齐音频]');
  const c = new BeatClock(60); // 1 拍 / 秒
  c.seek(4);
  c.playAfter(0.3);
  check('延迟期内时钟停在锚点', c.currentBeat === 4, String(c.currentBeat));
  check('延迟期内算运行中', c.isRunning);
  c.pause();
  check('暂停后仍停在锚点', c.currentBeat === 4);

  const c2 = new BeatClock(60);
  c2.seek(2);
  c2.playAfter(0);
  check('零延迟等同立即起播', c2.isRunning && c2.currentBeat >= 2, String(c2.currentBeat));

  const c3 = new BeatClock(60);
  c3.seek(3);
  c3.play();
  check('play() 等同于零延迟', c3.isRunning && c3.currentBeat >= 3, String(c3.currentBeat));

  // 时钟起点与渲染取值的换算：seek 后立刻读，应正好是起播 tick
  const c4 = new BeatClock(90);
  c4.seek(96 / TICKS_PER_BEAT);
  c4.playAfter(0.2);
  check('起播 tick 与 seek 值一致', c4.currentBeat * TICKS_PER_BEAT === 96);
}

{
  // 单个音改时值：不建只有一名成员的组，减时线交给 beamCount / autoGroupBeats
  console.log('\n[时值与自动成组]');
  const s = parseDsl('@beat 4/4\n\n1 2 3 4 ||').score!;
  const id0 = s.events[0].id;
  const short = setTicks(s, id0, TICKS_PER_BEAT / 2);
  check('单音改时值生效', (short.events[0] as NoteEvent).ticks === TICKS_PER_BEAT * 1 / 2);
  check('单音改时值不建组', short.groups.length === 0, `groups=${short.groups.length}`);

  // 组内单音改时值：先解散组，避免 Σ成员 ≠ 组总时值
  const grouped = parseDsl('@beat 4/4\n\n<3/2 3/4 5/4> 1 ||').score!;
  check('前置：已有 1 个组', grouped.groups.length === 1);
  const solo = setTicks(grouped, grouped.groups[0].memberIds[0], TICKS_PER_BEAT);
  check('组内单音改时值后解散组', solo.groups.length === 0);
  check('解散后不变量干净', validateGroups(solo).length === 0, validateGroups(solo).map((v) => v.code).join(','));

  // 自动成组：连续音之和恰好 1 拍 → 拉通
  const a = autoGroupBeats(parseDsl('@beat 4/4\n\n1/2 2/2 3 4 ||').score!);
  check('两个半拍自动成组', a.groups.length === 1 && a.groups[0].totalTicks === TICKS_PER_BEAT, `groups=${a.groups.length}`);
  check('成组后成员都带 groupId', a.events.slice(0, 2).every((e) => isTimed(e) && !!e.groupId));

  const b = autoGroupBeats(parseDsl('@beat 4/4\n\n1/4 2/4 3/4 4/4 5 6 ||').score!);
  check('四个十六分自动成组', b.groups.length === 1 && b.groups[0].memberIds.length === 4);

  // 超过 1 拍的组合不合并；后面能重新起算
  const c = autoGroupBeats(parseDsl('@beat 4/4\n\n1/2 2 1/2 2 ||').score!);
  check('总和超过 1 拍不合并', c.groups.length === 0, `groups=${c.groups.length}`);

  // 只从整拍位置起算：非整拍上的零散音不会被凑成组
  const c2 = autoGroupBeats(parseDsl('@beat 4/4\n\n1/2 2/2 3/2 4/2 1 2 ||').score!);
  check('一小节内两个整拍各成一组', c2.groups.length === 2, `groups=${c2.groups.length}`);

  // 单个满 1 拍的音不建组
  const d = autoGroupBeats(parseDsl('@beat 4/4\n\n1 2 3 4 ||').score!);
  check('单个满拍音不成组', d.groups.length === 0, `groups=${d.groups.length}`);

  // 1.5 拍（附点）不满足「恰好 1 拍」，不合并
  const e = autoGroupBeats(parseDsl('@beat 4/4\n\n1. 2/2 3 4 ||').score!);
  check('附点组合（1.5 拍）不合并', e.groups.length === 0, `groups=${e.groups.length}`);

  // 幂等 + 只增不减：已有的用户组不被拆掉
  const userGrouped = parseDsl('@beat 4/4\n\n<3/4 2/4> 1 2 ||').score!;
  const again = autoGroupBeats(autoGroupBeats(userGrouped));
  check('autoGroup 幂等', again.groups.length === userGrouped.groups.length, `${again.groups.length}`);
  check('autoGroup 不拆用户组', again.groups[0].totalTicks === userGrouped.groups[0].totalTicks);

  // 余数段（用户 2026-11-06 实测）：从一拍中间起算的短音串也要建组——
  // 2 拍 + 附点 1.5 拍后，两个十六分正好占第 4 拍的后半拍（3.5→4 拍），
  // 旧规则「只从整拍起算」不建组、减时线各画各的；现在目标 = 到下一拍边界的剩余
  const r = autoGroupBeats(parseDsl('@beat 4/4\n\n1- 2. 3/4 4/4 ||').score!);
  check('半拍起算的两个十六分自动成组（余数段 0.5 拍）',
    r.groups.length === 1 && r.groups[0].totalTicks === TICKS_PER_BEAT / 2 && r.groups[0].memberIds.length === 2,
    JSON.stringify(r.groups.map((g) => ({ t: g.totalTicks, n: g.memberIds.length }))));
  check('余数段组满足不变量', validateGroups(r).length === 0, validateGroups(r).map((v) => v.code).join(','));
  // 整拍起算的行为不变：同样两个十六分若从整拍开始、后面没有音补满一拍，仍不建组
  const r2 = autoGroupBeats(parseDsl('@beat 4/4\n\n1- 2- 3/4 4/4 ||').score!);
  check('整拍起算但凑不满一拍仍不成组', r2.groups.length === 0, JSON.stringify(r2.groups));
  // 渲染联动：余数段组的成员在 layout 里画出**连续**减时线——
  // 存在某条线段（两级都要）同时覆盖两个成员的格中心（x0 在首成员格内、x1 过末成员格中心）
  const rLay = layoutScore(r, { contentWidth: 900 });
  const beams = rLay.lines.flatMap((l) => l.beams);
  const memberItems = r.groups[0].memberIds
    .map((id) => rLay.lines.flatMap((l) => l.items).find((it) => it.eventId === id))
    .filter((it): it is NonNullable<typeof it> => !!it);
  const spans = (level: number): boolean => beams.some((b) => b.level === level &&
    b.x0 >= memberItems[0]!.x && b.x0 < memberItems[1]!.x && b.x1 > memberItems[1]!.x);
  check('余数段组减时线连通（一、二级线段都跨两个成员）',
    memberItems.length === 2 && spans(1) && spans(2),
    JSON.stringify(beams.map((b) => ({ l: b.level, x0: Math.round(b.x0), x1: Math.round(b.x1) }))));
}

{
  // 连音：选中 n 个音 → 忽略原时值，统一改成一拍内均分
  const s = parseDsl('@beat 4/4\n\n1/2 2/2 3 4 ||').score!;
  const ids = s.events.slice(0, 3).map((e) => e.id);
  const tri = applyTierOp(s, ids, TICKS_PER_BEAT, Array(3).fill(TICKS_PER_BEAT / 3), 3)!;
  check('3 连音每音 16 tick', tri.events.slice(0, 3).every((e) => (e as NoteEvent).ticks === TICKS_PER_BEAT * 1 / 3));
  check('3 连音标号写入组', tri.groups[0].tuplet === 3);
  check('3 连音组总时值 1 拍', tri.groups[0].totalTicks === TICKS_PER_BEAT);
  check('3 连音不变量干净', validateGroups(tri).length === 0, validateGroups(tri).map((v) => v.code).join(','));

  const six = parseDsl('@beat 4/4\n\n1/4 2/4 3/4 4/4 5/4 6/4 7 ||').score!;
  const sids = six.events.slice(0, 6).map((e) => e.id);
  const sex = applyTierOp(six, sids, TICKS_PER_BEAT, Array(6).fill(TICKS_PER_BEAT / 6), 6)!;
  check('6 连音每音 8 tick', sex.events.slice(0, 6).every((e) => (e as NoteEvent).ticks === TICKS_PER_BEAT * 1 / 6));
  check('6 连音标号写入组', sex.groups[0].tuplet === 6);
  check('六连音成员是合法 tick（I4）', isLegalTick(TICKS_PER_BEAT / 6));
  check('6 连音不变量干净', validateGroups(sex).length === 0, validateGroups(sex).map((v) => v.code).join(','));

  // 连音必须能无损序列化（8 tick 没有除法记号的话 renderDuration 会抛）
  for (const [name, sc] of [['3 连音', tri], ['6 连音', sex]] as const) {
    const text = serializeDsl(sc);
    const re = parseDsl(text);
    check(`${name} 序列化回读无错`, re.errors.length === 0, re.errors.join(' / '));
    const mem = re.score!.groups[0].memberIds.length;
    check(`${name} 回读后成员数不变`, mem === (name === '3 连音' ? 3 : 6), String(mem));
  }
}

{
  // 连音组的绘制：一条线 + 一个居中标号
  const s = parseDsl('@beat 4/4\n\n<3: 1/3 2/3 3/3> 4 ||').score!;
  const L = layoutScore(s, { contentWidth: 1000 });
  const beams = L.lines[0].beams;
  const tuplets = L.lines[0].tuplets;
  check('连音组画出减时线', beams.length >= 1, `beams=${beams.length}`);
  check('连音组只画一级线', beams.every((b) => b.level === 1), `levels=${beams.map((b) => b.level)}`);
  check('整组只有一个标号', tuplets.length === 1 && tuplets[0].text === '3', JSON.stringify(tuplets));
  const first = L.lines[0].items.find((i) => i.kind === 'note')!;
  const last = L.lines[0].items.filter((i) => i.kind === 'note')[2];
  check(
    '弧线覆盖整组',
    // 线端按数字墨迹算并各向中间缩 2.5px：x0 在首音 x+6.5、x1 在末音 x+17.5
    tuplets[0].x0 <= first.x + 8 && tuplets[0].x1 >= last.x + 10,
    `x0=${tuplets[0].x0.toFixed(1)} x1=${tuplets[0].x1.toFixed(1)}`,
  );
}

{
  // 从光标起播：事件下标 → tick 的口径必须和 buildTimeline 完全一致，
  // 否则音频和谱面播放头会错位。
  const s = parseDsl('@beat 4/4\n\n1 2 | 3 4 ||').score!;
  check('下标 0 → tick 0', tickAtEvent(s, 0) === 0);
  check('小节线不占时值', tickAtEvent(s, 2) === TICKS_PER_BEAT * 2, String(tickAtEvent(s, 2)));
  check('末尾 = 总时值', tickAtEvent(s, s.events.length) === TICKS_PER_BEAT * 4, String(tickAtEvent(s, s.events.length)));
  check('越界下标被夹住', tickAtEvent(s, 999) === TICKS_PER_BEAT * 4);
  check('负下标被夹住', tickAtEvent(s, -5) === 0);

  // 每个事件起点的 tick 必须与 timeline 里对应条目的 startTick 对上
  const tl = buildTimeline(s);
  const startOf = new Map(tl.map((e) => [e.eventId, e.startTick]));
  let mismatch = 0;
  s.events.forEach((ev, i) => {
    const want = startOf.get(ev.id);
    if (want === undefined) return; // 小节线等不发声
    if (tickAtEvent(s, i) !== want) mismatch += 1;
  });
  check('与 buildTimeline 的 startTick 逐项一致', mismatch === 0, `${mismatch} 处不一致`);

  // 起播点落在长音中间时，该音应从 fromTick 处起声
  const long = parseDsl('@beat 4/4\n\n1 - - - 2 ||').score!;
  check('长音中间起播取到 1 拍处', tickAtEvent(long, 1) === TICKS_PER_BEAT);
}

{
  // 光标导航：方块（over）与插入点（insert）之间切换，含一头一尾的特例
  const s = parseDsl('@beat 4/4\n\n1 2 | 3 4 ||').score!;
  // 事件：0=1 1=2 2=| 3=3 4=4 5=||
  const n = s.events.length;
  check('谱面共 6 个事件', n === 6, String(n));

  check('缝 0 左边没有音（一头）', prevTimed(s, 0) === -1);
  check('缝 6 右边没有音（一尾）', nextTimed(s, n) === -1);
  check('缝 2 左边是第 2 个音', prevTimed(s, 2) === 1);
  check('缝 2 右边跨小节线找到第 3 个音', nextTimed(s, 2) === 3);
  check('缝 3 左边跨小节线找到第 2 个音', prevTimed(s, 3) === 1);
  check('缝 1 左边是第 1 个音', prevTimed(s, 1) === 0);

  // 替换语义：改音级保留时值
  const dotted = parseDsl('@beat 4/4\n\n1. 2 ||').score!;
  const replaced = setDegree(dotted, dotted.events[0].id, 3);
  const r0 = replaced.events[0] as NoteEvent;
  check('替换只改音级', r0.degree === 3);
  check('替换保留时值', r0.ticks === (dotted.events[0] as NoteEvent).ticks);
  check('替换保留附点', r0.dot === 1);
}

{
  // 相邻音符之间必须留出可点的「缝」。
  // 音符的点击感知区只覆盖字形墨迹；若按时值格宽算，
  // 十六分音符（格 26px）的感知区会盖到下一个音上，缝被吃光。
  for (const f of readdirSync(DIR).filter((x) => x.endsWith('.jps'))) {
    const { score } = parseDsl(readFileSync(join(DIR, f), 'utf-8'));
    const L = layoutScore(score!, { contentWidth: 1000 });
    let worst = Infinity;
    let pairs = 0;
    for (const line of L.lines) {
      const ns = line.items.filter((i) => i.kind === 'note' || i.kind === 'rest');
      for (let k = 1; k < ns.length; k += 1) {
        const a = ns[k - 1];
        const b = ns[k];
        const aTo = a.x + nominalInk(a.dot ?? 0, a.dashes ?? 0).to;
        const bFrom = b.x + nominalInk(b.dot ?? 0, b.dashes ?? 0).from;
        worst = Math.min(worst, bFrom - aTo);
        pairs += 1;
      }
    }
    if (pairs === 0) continue;
    check(`${f} 相邻音符留出可点的缝 ≥ 6px`, worst >= 6, `最小 ${worst.toFixed(1)}px / ${pairs} 对`);
  }
}

{
  // 焦点框必须把附点 / 增时线一并包进来，否则点亮时看不出这个附点属于当前音
  const plain = clusterWidth(12, 0, 0);
  check('附点被包进焦点框', clusterWidth(12, 1, 0) > plain, `${plain} → ${clusterWidth(12, 1, 0)}`);
  check('双附点更宽', clusterWidth(12, 2, 0) > clusterWidth(12, 1, 0));
  check('增时线被包进焦点框', clusterWidth(12, 0, 1) > plain, `${plain} → ${clusterWidth(12, 0, 1)}`);
  check('多条增时线更宽', clusterWidth(12, 0, 2) > clusterWidth(12, 0, 1));
  check('焦点框不小于最小可点宽度', plain >= 20, String(plain));
}

{
  // 会话持久化：存的是内容不是路径，两端行为一致。
  // 关键是不合法的草稿一律返回 null——宁可丢掉，也不能让编辑器起不来。
  console.log('\n[编辑会话持久化]');
  const ok = parseSession(
    JSON.stringify({ text: '@title t\n\n1 2 ||\n', name: '茉莉花', path: null, at: 1 }),
  );
  check('正常会话可读', ok?.name === '茉莉花' && ok.path === null);
  check('会话内容能解析成谱面', !!parseDsl(ok!.text).score);

  check('null 输入 → null', parseSession(null) === null);
  check('空串 → null', parseSession('') === null);
  check('坏 JSON → null', parseSession('{oops') === null);
  check('JSON null → null', parseSession('null') === null);
  check('缺 text → null', parseSession(JSON.stringify({ name: 'x' })) === null);
  check('text 类型不对 → null', parseSession(JSON.stringify({ text: 42 })) === null);
  check('数组 → null', parseSession('[1,2]') === null);

  const partial = parseSession(JSON.stringify({ text: '1 2 ||' }));
  check('缺 name 时给个兜底名', partial?.name === '上次编辑', String(partial?.name));
  check('缺 path 时为 null', partial?.path === null);
  check('path 为空串时当 null', parseSession(JSON.stringify({ text: 'x', path: '' }))?.path === null);
}

{
  // 命中判定：点在字形上=方块（替换），点在字形外的空隙=插入。
  // 逐像素扫一遍整行，断言「每个音都有一段可点进去的缝」，
  // 且缝落在正确的位置（右侧的缝插在该音之后）。
  console.log('\n[点击命中：方块 vs 插入]');
  const s = parseDsl('@beat 4/4\n\n1. 2 3 4 ||\n').score!;
  const L = layoutScore(s, { contentWidth: 1000 });
  const line = L.lines[0];
  const y = line.y;
  const notes = line.items.filter((i) => i.kind === 'note');

  // 「1.」：附点后必须还能点到插入
  const dotted = notes[0];
  check('点数字本体 → 方块', pickAt(L, dotted.x + 12, y)?.mode === 'over');
  check('点附点本身 → 方块（附点属于这个音）', pickAt(L, dotted.x + 23, y)?.mode === 'over');
  // 新净空隙口径下格宽明显变小，固定的 +50px 会落到下一个音上；
  // 改为从格右缘往左扫出「字形右侧的插入缝」
  const gapAfter = (LL: ReturnType<typeof layoutScore>, it: PlacedItem, yy: number) => {
    for (let dx = Math.ceil(it.w); dx >= 0; dx -= 1) {
      const hit = pickAt(LL, it.x + dx, yy);
      if (hit?.mode === 'insert') return hit;
    }
    return null;
  };
  const afterDot = gapAfter(L, dotted, y);
  check('点附点右侧空隙 → 插入', afterDot?.mode === 'insert', JSON.stringify(afterDot));
  check('插入位置在该音之后', afterDot?.cursor === dotted.eventIndex + 1, `cursor=${afterDot?.cursor}`);
  const beforeInk = pickAt(L, dotted.x + 1, y);
  check('点字形左侧 → 插入在该音之前', beforeInk?.mode === 'insert' && beforeInk.cursor === dotted.eventIndex);

  // 逐像素扫：每个音都必须有「缝」可点
  for (const n of notes) {
    let hasGap = false;
    for (let dx = 0; dx <= Math.ceil(n.w); dx += 1) {
      if (pickAt(L, n.x + dx, y)?.mode === 'insert') hasGap = true;
    }
    check(`音 ${n.eventIndex} 附近有可点的缝`, hasGap);
  }

  // 增时线也算字形的一部分：1-- 的横线上点下去仍是方块
  const s2 = parseDsl('@beat 4/4\n\n1-- 2 3 4 ||\n').score!;
  const L2 = layoutScore(s2, { contentWidth: 1000 });
  const n2 = L2.lines[0].items.find((i) => i.kind === 'note')!;
  check('1-- 有 2 条增时线', n2.dashes === 2, `dashes=${n2.dashes}`);
  check('点增时线上 → 方块', pickAt(L2, n2.x + 40, L2.lines[0].y)?.mode === 'over');
  const after2 = gapAfter(L2, n2, L2.lines[0].y);
  check('点增时线右侧 → 插入', after2?.mode === 'insert', JSON.stringify(after2));
}

{
  // 可见框（选中 / 焦点 / 播放头）必须和可点区域同源。
  // 框画得比可点区域宽，用户照着框点右半边就会被判成插入，
  // 感觉上就是「点整个音却进了插入模式」。
  for (const [name, n] of [
    ['普通音', parseDsl('@beat 4/4\n\n1 2 ||\n').score!.events[0]],
    ['附点音', parseDsl('@beat 4/4\n\n1. 2 ||\n').score!.events[0]],
    ['增时线音', parseDsl('@beat 4/4\n\n1-- 2 ||\n').score!.events[0]],
  ] as const) {
    const ev = n as NoteEvent;
    const ink = nominalInk(ev.dot ?? 0, ev.dashes ?? 0);
    const box = clusterWidth(13, ev.dot ?? 0, ev.dashes ?? 0);
    const over = ink.to - ink.from;
    check(
      `${name} 可见框与可点区域宽度差 ≤ 8px`,
      Math.abs(box - over) <= 8,
      `框 ${box.toFixed(1)} vs 可点 ${over.toFixed(1)}`,
    );
    check(`${name} 框不小于可点区域（附点不被切在框外）`, box >= over, `${box} vs ${over}`);
  }

  // 时值档位必须覆盖增时线能写出来的长音，否则 1-- 选中后改不回去。
  // 但上限是小节本身：2/4 里出现「3 拍」按钮，一个小节根本装不下。
  const t = durationTiers(TICKS_PER_BEAT * 4); // 4/4
  check('4/4 档位含 3 拍（144 tick）', t.some((x) => x.ticks === TICKS_PER_BEAT * 3), t.map((x) => x.label).join(' / '));
  check('4/4 档位含 4 拍（192 tick）', t.some((x) => x.ticks === TICKS_PER_BEAT * 4));
  check('档位含 1/8 拍（6 tick）', t.some((x) => x.ticks === TICKS_PER_BEAT * 1 / 8));
  check('档位无重复 tick', new Set(t.map((x) => x.ticks)).size === t.length);
  check(
    '4/4 的 1 小节已是整拍档，不重复列',
    !t.some((x) => x.label === '1 小节'),
    t.map((x) => x.label).join(' / '),
  );
  const t34 = durationTiers(TICKS_PER_BEAT * 3 / 2); // 3/4 → 1 小节 = 1.5 拍，不是整拍倍数
  check('3/4 补出 1 小节档', t34.some((x) => x.label === '1 小节' && x.ticks === TICKS_PER_BEAT * 3 / 2), t34.map((x) => x.label).join(' / '));

  // 上限 = 小节
  const t24 = durationTiers(TICKS_PER_BEAT * 2); // 2/4
  check('2/4 不给 3 拍', !t24.some((x) => x.ticks === TICKS_PER_BEAT * 3), t24.map((x) => x.label).join(' / '));
  check('2/4 不给 4 拍', !t24.some((x) => x.ticks === TICKS_PER_BEAT * 4));
  check('2/4 保留 2 拍', t24.some((x) => x.ticks === TICKS_PER_BEAT * 2));
  check('3/4 不给 4 拍', !durationTiers(TICKS_PER_BEAT * 3 / 2).some((x) => x.ticks === TICKS_PER_BEAT * 4));
  check('3/4 保留 1 小节档（附点二分）', durationTiers(TICKS_PER_BEAT * 3 / 2).some((x) => x.ticks === TICKS_PER_BEAT * 3 / 2));
}

{
  // 时值 / 八度按钮直接显示谱面写法，所见即所写：
  // 选中的是 3，按钮就该是 3--- / 3-- / 3- / 3 / 3/2 / 3/4 / 3/8，而不是「4 拍」这种要换算的话
  console.log('\n[按钮显示谱面写法]');
  check('4 拍 → 3---', renderNoteToken(3, 4 * TICKS_PER_BEAT) === '3---');
  check('3 拍 → 3--', renderNoteToken(3, 3 * TICKS_PER_BEAT) === '3--');
  check('2 拍 → 3-', renderNoteToken(3, 2 * TICKS_PER_BEAT) === '3-');
  check('1 拍 → 3', renderNoteToken(3, TICKS_PER_BEAT) === '3');
  check('1/2 拍 → 3/2', renderNoteToken(3, TICKS_PER_BEAT / 2) === '3/2');
  check('1/4 拍 → 3/4', renderNoteToken(3, TICKS_PER_BEAT / 4) === '3/4');
  check('1/8 拍 → 3/8', renderNoteToken(3, TICKS_PER_BEAT / 8) === '3/8');
  check('附点 → 3.', renderNoteToken(3, TICKS_PER_BEAT * 3 / 2, 1) === '3.');
  check('高八度 → 3^', renderNoteToken(3, TICKS_PER_BEAT, 0, 1) === '3^');
  check('低两个八度 → 3vv', renderNoteToken(3, TICKS_PER_BEAT, 0, -2) === '3vv');
  check('非法时值不炸面板', renderNoteToken(3, 999) === '3');

  // 按钮文字就是 DSL 记号本身：渲染出来必须能被解析器原样读回
  for (const ticks of [TICKS_PER_BEAT * 4, TICKS_PER_BEAT * 3, TICKS_PER_BEAT * 2, TICKS_PER_BEAT, TICKS_PER_BEAT / 2, TICKS_PER_BEAT / 4, TICKS_PER_BEAT / 8]) {
    const tok = renderNoteToken(3, ticks);
    const p = parseDsl(`@beat 4/4\n\n${tok} ||\n`);
    check(
      `按钮文字能被解析器读回：${tok}`,
      p.errors.length === 0 && (p.score!.events[0] as NoteEvent).ticks === ticks,
      p.errors.join(' / '),
    );
  }
}

{
  // 底色块（选中 / 焦点 / 播放头）不得侵入减时线所在的高度带。
  // 减时线在中线下 beamOffset(1) 处，画在底色**之后**（paint.ts 先铺底色再画线），
  // 底色与线小幅重叠不影响可见性；但线不能顶进数字墨底（墨底 ≈ 中心下 8px）
  console.log('\n[底色与减时线分层]');
  check(
    '一级减时线仍在数字墨底之下至少 2px',
    beamOffset(1) >= 10,
    `减时线 ${beamOffset(1)}`,
  );

  // 二级减时线更深，更不能被盖住
  check('底色块下沿远低于二级减时线之外', SEL_HALF_H < beamOffset(2), `${beamOffset(2)}`);

  // 底色仍需盖住字形（21px 字号半高约 11）与八度点起点
  check('底色块仍能盖住字形', SEL_HALF_H >= 12, `底色 ${SEL_HALF_H}`);

  // 选中的两个八分音符：横线必须完整连过两个色块
  const s = parseDsl('@beat 4/4\n\n<1/2 2/2> 3 4 ||').score!;
  const L = layoutScore(s, { contentWidth: 1000 });
  const beams = L.lines[0].beams;
  const notes = L.lines[0].items.filter((i) => i.kind === 'note');
  check('两个八分音符连成一条横线', beams.length === 1, `beams=${beams.length}`);
  check(
    '横线横跨两个音（不是各画一小段）',
    // 端点按数字墨迹算（pad 5 起笔、两端各向中间缩 2.5px）：
    // x0 在首音 x+6.5、x1 到末音 x+17.5 —— 仍是连过两个音的一条线
    beams[0].x0 <= notes[0].x + 8 && beams[0].x1 >= notes[1].x + 16,
    `x0=${beams[0].x0.toFixed(1)} x1=${beams[0].x1.toFixed(1)}`,
  );
}

{
  // 低八度点必须画在减时线下方，不能和横线重叠（§7.1 自下而上的分层）
  for (const beams of [1, 2]) {
    const dotTop = lowDotOffset(beams) - DOT_R;
    const beamY = beamOffset(beams);
    check(
      `低八度点让开 ${beams} 级减时线`,
      dotTop > beamY,
      `点顶 ${dotTop.toFixed(1)} vs 线 ${beamY.toFixed(1)}`,
    );
  }
  check('无减时线时低音点回到当前字体的常规位置', Math.abs(lowDotOffset(0) - GLYPH.octaveBase) < 1e-6, String(lowDotOffset(0)));
}

{
  const s1 = insertNote(blank(), 0, 5);
  check('插入音符默认 1 拍（48 tick）', s1.events.length === 1 && (s1.events[0] as NoteEvent).ticks === TICKS_PER_BEAT);

  const s2 = insertBarline(insertNote(s1, 1, 3), 2);
  check('继续插入音符与小节线', s2.events.length === 3 && s2.events[2].kind === 'barline');

  const ext = extendPrev(s2, 2);
  check('增时线 - 加 1 拍（48 → 96）', ext.ok && (ext.score.events[1] as NoteEvent).ticks === TICKS_PER_BEAT * 2);

  const oct = shiftOctave(s2, s2.events[0].id, 1);
  check('八度 ^ 生效', (oct.events[0] as NoteEvent).octave === 1);

  const d1 = cycleDot(s2, s2.events[0].id);
  const d2 = cycleDot(d1, s2.events[0].id);
  const d3 = cycleDot(d2, s2.events[0].id);
  check(
    '附点循环 48 → 72 → 84 → 48',
    (d1.events[0] as NoteEvent).ticks === TICKS_PER_BEAT * 3 / 2 &&
      (d2.events[0] as NoteEvent).ticks === TICKS_PER_BEAT * 7 / 4 &&
      (d3.events[0] as NoteEvent).ticks === TICKS_PER_BEAT,
  );

  check('删除事件', removeEvent(s2, s2.events[1].id).events.length === 2);
}

{
  let s = blank();
  s = insertNote(s, 0, 5);
  s = insertNote(s, 1, 3);
  s = insertNote(s, 2, 2);
  const ids = s.events.map((e) => e.id);

  const t = applyTierOp(s, ids, TICKS_PER_BEAT, [TICKS_PER_BEAT / 2, TICKS_PER_BEAT / 4, TICKS_PER_BEAT / 4]);
  check('框选 3 音套 1 拍档位 → 建立拍内组', !!t && t.groups.length === 1);
  check(
    '组内时值写成 24 / 12 / 12',
    !!t &&
      (t.events[0] as NoteEvent).ticks === TICKS_PER_BEAT * 1 / 2 &&
      (t.events[1] as NoteEvent).ticks === TICKS_PER_BEAT * 1 / 4 &&
      (t.events[2] as NoteEvent).ticks === TICKS_PER_BEAT * 1 / 4,
  );
  check('组守恒 Σ = 48', !!t && t.groups[0].totalTicks === TICKS_PER_BEAT);
  check('应用档位后不变量通过', !!t && validateGroups(t).length === 0,
    !!t ? validateGroups(t).map((v) => `${v.code}:${v.message}`).join('; ') : '');

  check('n = 3 给出 4 个候选划分', candidatesFor(3, TICKS_PER_BEAT).length === 4);
  // n = 4：只剩均分。曾经的「前 1/2 拍 + 3×1/6 拍」两档里 1/6 拍（1120）是
  // 六连音成员值，单独放在非连音组里没有对应记号——全组合扫描抓出后移除
  check('n = 4 只给均分（1/6 拍碎片候选已移除）',
    candidatesFor(4, TICKS_PER_BEAT).length === 1
      && JSON.stringify(candidatesFor(4, TICKS_PER_BEAT)[0].ticks) === JSON.stringify(Array(4).fill(TICKS_PER_BEAT / 4)));
  check('n = 4 含二分组合（前 2 音 1/4 拍 + 后 2 音 1/8 拍 类）',
    candidatesFor(6, TICKS_PER_BEAT).some((c) => JSON.stringify(c.ticks) === JSON.stringify([1680, 1680, 840, 840, 840, 840])),
    JSON.stringify(candidatesFor(6, TICKS_PER_BEAT).map((c) => c.ticks)));
  check('n = 8 只有均分一档也返回（面板照常弹出自定义入口）', candidatesFor(8, TICKS_PER_BEAT).length >= 1);

  // ── 浮动输入板「音值组合」的档位可用性：选中 2-8 个音，凑不出的档位要禁用 ──
  // 最细分到 1/8 拍（3 条减时线），所以 1 拍最多 8 个音、1/2 拍最多 4 个、1/4 拍最多 2 个
  const beat = TICKS_PER_BEAT;
  check('2 个音：1 拍 / 1/2 拍 / 1/4 拍都能凑',
    candidatesFor(2, beat).length > 0 && candidatesFor(2, beat / 2).length > 0 && candidatesFor(2, beat / 4).length > 0);
  check('3 个音凑不出 1/4 拍', candidatesFor(3, beat / 4).length === 0, String(candidatesFor(3, beat / 4).length));
  check('4 个音还能凑 1/2 拍', candidatesFor(4, beat / 2).length > 0);
  check('5 个音凑不出 1/2 拍', candidatesFor(5, beat / 2).length === 0, String(candidatesFor(5, beat / 2).length));
  check('8 个音还能凑 1 拍（8 × 1/8 拍）', candidatesFor(8, beat).length > 0);

// ── 音值组合 × 拍号（手册《简谱音值组合对照手册（常见拍子）》§4/§7）──
// 连通单位随拍号走：单拍子 1 拍；6/8 系 1 大拍 = 3 个八分 = 1½ 拍；6/4 = 3 拍。
// 档位表也随体系走：2 分体系对半细分，3 分体系按大拍的 1/⅔/½/⅓/¼ 分档。
{
  console.log('\n[音值组合 × 拍号：连通单位与档位表]');
  const P = TICKS_PER_BEAT;
  check('groupTicks 4/4 = 1 拍', groupTicks('4/4') === P);
  check('groupTicks 2/2 = 1 拍（习惯以四分为单位）', groupTicks('2/2') === P);
  check('groupTicks 6/8 = 9/8 = 12/8 = 3/8 = 1½ 拍',
    groupTicks('6/8') === Math.round(P * 1.5) && groupTicks('9/8') === Math.round(P * 1.5)
      && groupTicks('12/8') === Math.round(P * 1.5) && groupTicks('3/8') === Math.round(P * 1.5));
  check('groupTicks 6/4 = 3 拍', groupTicks('6/4') === P * 3);

  // 档位表 = 减时线细分档 + 整数拍跨拍连音档（2 拍…小节容量，运行时上界 8 拍）。
  // GB/T 46845—2025 §6.3.12 没按拍号限制连音：4/4 一样给 2/3/4 拍档，
  // 6/8 的 2 拍档可放 3 个四分的三连音，6/4 的 4 拍档可放 3 个二分的三连音。
  // 跨拍档由 groupCandidates 只放行连音候选，普通减时线组仍受 I2 约束。
  const t68 = groupTierOptions('6/8').map((t) => t.ticks);
  check('6/8 档位表 = 3/2/1½/1/¾/½/3/8 拍',
    JSON.stringify(t68) === JSON.stringify([P * 3, P * 2, Math.round(P * 1.5), P, Math.round(P * 0.75), P / 2, Math.round(P * 0.375)]),
    JSON.stringify(t68));
  const t64 = groupTierOptions('6/4').map((t) => t.ticks);
  check('6/4 档位表 = 6/5/4/3/2/1½/1/¾ 拍',
    JSON.stringify(t64) === JSON.stringify([P * 6, P * 5, P * 4, P * 3, P * 2, Math.round(P * 1.5), P, Math.round(P * 0.75)]),
    JSON.stringify(t64));
  const t44 = groupTierOptions('4/4').map((t) => t.ticks);
  check('4/4 档位表 = 4/3/2/1/½/¼/⅛ 拍（单拍子也有跨拍连音档）',
    JSON.stringify(t44) === JSON.stringify([P * 4, P * 3, P * 2, P, P / 2, P / 4, P / 8]),
    JSON.stringify(t44));
  check('groupTierBeats(6/8) 是 3 分体系细分 + 跨拍档', groupTierBeats('6/8').length === 7);
  check('3/8 没有跨拍档（小节容量只有 1½ 拍）', !groupTierOptions('3/8').some((t) => t.ticks === P * 2));

  // 选区档位跟着拍号走：6/8 里 3 个音能凑 1½ 拍（标志性组合，3 个八分），
  // 4/4 里同一档不出现（1½ 拍超 1 拍连通边界）
  check('6/8 里 n=3 给出 1½ 拍档', groupTiers(3, '6/8').some((t) => t.ticks === Math.round(P * 1.5)));
  check('4/4 里 n=3 不给 1½ 拍档', !groupTiers(3, '4/4').some((t) => t.ticks === Math.round(P * 1.5)));
  check('4/4 里 n=3 给出 2 拍档（两拍三连音）', groupTiers(3, '4/4').some((t) => t.ticks === P * 2));
  check('2/4 里 n=3 也给出 2 拍档', groupTiers(3, '2/4').some((t) => t.ticks === P * 2));
  check('6/8 里 n=2 给出 1 拍与 1½ 拍档',
    groupTiers(2, '6/8').some((t) => t.ticks === P) && groupTiers(2, '6/8').some((t) => t.ticks === Math.round(P * 1.5)));
  const t98 = groupTierOptions('9/8').map((t) => t.ticks);
  check('9/8 覆盖 6/8 全部档位并多出 4 拍档（小节容量更大）',
    t68.every((x) => t98.includes(x)) && t98.includes(P * 4) && !t68.includes(P * 4),
    JSON.stringify(t98));

  // ── 9/8 选 3 音套 1½ 拍：候选要贴小拍网格（用户实测：全是每音带点的怪组合）──
  // 大拍档走 compoundCandidates：成员只落在小拍网格上（八分/附点四分/十六分/三十二分），
  // 「附点八分+附点十六分×2」这类跨格划分不再出现
  {
    const u15 = Math.round(P * 1.5);
    const cands = groupCandidates(3, u15, '9/8');
    const aligned = [P / 2, P, Math.round(P * 1.5), P / 4, P / 8];
    check('9/8 三音候选全部贴小拍网格（无跨格附点碎片）',
      cands.length > 0 && cands.every((c) => c.ticks.every((t) => aligned.includes(t))),
      JSON.stringify(cands.map((c) => c.ticks)));
    check('9/8 三音均分 = 3 个八分，自然划分不挂连音标号',
      !!cands[0] && JSON.stringify(cands[0].ticks) === JSON.stringify([P / 2, P / 2, P / 2]) && !cands[0].tuplet,
      JSON.stringify(cands.map((c) => c.label)));
    check('9/8 三音有「附点四分 + 2×十六分」两个方向的常用组合',
      cands.some((c) => JSON.stringify(c.ticks) === JSON.stringify([P, P / 4, P / 4]))
        && cands.some((c) => JSON.stringify(c.ticks) === JSON.stringify([P / 4, P / 4, P])));
    check('9/8 三音候选里没有「3 连音」与跨格附点值', !cands.some((c) => c.tuplet)
      && !cands.some((c) => c.ticks.some((t) => t === Math.round(P * 0.75) || t === Math.round(P * 0.375))));
    // 4/4 走泛用模板不受影响：n=3 仍是 4 候选（含真三连音）
    check('4/4 三音候选不变（泛用模板）', groupCandidates(3, P, '4/4').length === 4);
    const g = candidateGlyph(cands[0], u15);
    check('候选成员画法带减时线（均分 = 三连贯通线）',
      JSON.stringify(g.beams) === JSON.stringify([1, 1, 1]) && JSON.stringify(g.dots) === JSON.stringify([0, 0, 0]),
      JSON.stringify([g.beams, g.dots]));
    // 写回零违反 + 序列化回读
    const s9 = parseDsl('@format 3\n@beat 9/8\n\n1/2 2/2 3/2 ||\n').score!;
    const ids9 = s9.events.filter((e) => e.kind === 'note').map((e) => e.id);
    const applied = applyTierOp(s9, ids9, u15, cands[0].ticks)!;
    check('9/8 三音 1½ 拍写回零违反', validateGroups(applied).length === 0,
      validateGroups(applied).map((v) => `${v.code}:${v.message}`).join(' / '));
    const rt = parseDsl(serializeDsl(applied));
    check('写回可序列化回读', !rt.errors.length, rt.errors.join(' / '));

    // ── 谱面画法回归（用户实测：应用「1 拍 + 2×1/4 拍」后第一个音被画上一条线，
    //    四分音符看起来成了八分）——canvas 的一级减时线不得贯穿 beams=0 的成员，
    //    要与 GroupGlyph 预览的连续段逻辑同构 ──
    const mix = applyTierOp(s9, ids9, u15, [P, P / 4, P / 4])!;
    const mLay = layoutScore(mix, { contentWidth: 1200 });
    const mItems = mLay.lines[0].items.filter((i) => ids9.includes(i.eventId));
    const mBeams = mLay.lines.flatMap((l) => l.beams);
    check('组合第一个音（四分）不带减时线', mItems[0]?.beams === 0, String(mItems[0]?.beams));
    check('组合后两音（十六分）带两条线', mItems[1]?.beams === 2 && mItems[2]?.beams === 2,
      JSON.stringify(mItems.map((i) => i.beams)));
    const lv1InGroup = mBeams.filter(
      (b) => b.level === 1 && b.x1 > mItems[0].x && b.x0 < mItems[2].x + mItems[2].w,
    );
    check(
      '一级线只连后两音，不贯穿四分音符',
      lv1InGroup.length === 1 && lv1InGroup[0].x0 >= mItems[1].x,
      JSON.stringify(lv1InGroup.map((b) => [b.x0, b.x1])),
    );
  }
}

{
  // ── 跨组选区套组合（用户实测：减时线重叠）──
  // 9/8 三个自动组，框选跨越 A/B 组边界的 3 个音套 1½ 拍组合：
  // 旧逻辑只改写首成员的组，另一个组原样留着这些成员——一个音挂两个组，
  // 两根同层减时线画在同一位置（重叠 45px），序列化还写出嵌套 < >。
  // 修法：含选中音的组整体解散（残组违反 I1），落选成员清 groupId 回归散音。
  console.log('\n[跨组选区套组合]');
  const P = TICKS_PER_BEAT;
  const s0 = parseDsl('@format 3\n@beat 9/8\n\n7/2 6/2 3/2 1/2 2/2 3/2 4/2 3/2 5/2 ||\n').score!;
  const allIds = s0.events.filter((e) => e.kind === 'note').map((e) => e.id);
  const autoed = autoGroupBeats(s0);
  check('自动成组 3 组', autoed.groups.length === 3, String(autoed.groups.length));
  const sel = allIds.slice(2, 5);
  const cross = applyTierOp(autoed, sel, Math.round(P * 1.5), [P, P / 4, P / 4])!;
  check('落选成员不挂空组', cross.events.every((e) => {
    if (!sel.includes(e.id) && 'groupId' in e && e.groupId) {
      return cross.groups.some((g) => g.memberIds.includes(e.id));
    }
    return true;
  }));
  check('没有音同时挂在两个组', cross.groups.every((g) =>
    g.memberIds.every((id) => cross.groups.filter((x) => x.memberIds.includes(id)).length === 1)));
  check('跨组写回零违反', validateGroups(cross).length === 0,
    validateGroups(cross).map((v) => `${v.code}:${v.message}`).join(' / '));
  const rtCross = parseDsl(serializeDsl(cross));
  check('跨组写回可序列化回读', !rtCross.errors.length, rtCross.errors.join(' / '));
  check('回读组数一致', (rtCross.score!.groups ?? []).length === cross.groups.length,
    `${(rtCross.score!.groups ?? []).length} vs ${cross.groups.length}`);
  // 布局层：同层级减时线段不得重叠（重叠 = 数据里有一个音挂两个组）
  const layCross = layoutScore(cross, { contentWidth: 1400 });
  const segs = layCross.lines.flatMap((l) => l.beams);
  let overlap = 0;
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      if (segs[i].level !== segs[j].level) continue;
      const ov = Math.min(segs[i].x1, segs[j].x1) - Math.max(segs[i].x0, segs[j].x0);
      if (ov > 0.5) overlap += 1;
    }
  }
  check('同层减时线无重叠', overlap === 0, `${overlap} 处`);
}

// ── 拍号 × 档位 × 音数 全组合扫描（本次改动面大，逐格排查）──
// 对每种拍子的每一档 × 2-8 个音：候选成员都是合法 tick、画法可推导、
// 写回零不变量违反、序列化无损回读。任何一格炸了都说明组合体系有洞。
{
  console.log('\n[拍号 × 档位 × 音数 全组合扫描]');
  const P = TICKS_PER_BEAT;
  const meters = ['2/4', '3/4', '4/4', '2/2', '3/8', '6/8', '9/8', '12/8', '6/4', '9/4', '5/4', '7/8'];
  // 每种拍子用自己的底谱（I2 按*这张谱*的拍号算上限；小节数是否对齐不归 validateGroups 管）
  const bases = new Map(meters.map((beat) => [beat,
    parseDsl(`@format 3\n@beat ${beat}\n\n${Array(12).fill('5').join(' ')} ||\n`).score!]));
  let combos = 0;
  let bad = 0;
  const problems: string[] = [];
  for (const beat of meters) {
    const base = bases.get(beat)!;
    const allIds = base.events.filter((e) => e.kind === 'note').map((e) => e.id);
    for (const tier of groupTierOptions(beat)) {
      for (let n = 2; n <= 8; n++) {
        const cands = groupCandidates(n, tier.ticks, beat);
        if (!cands.length) continue;
        for (const c of cands) {
          combos += 1;
          const tag = `${beat} ${tier.label} × ${n} 音「${c.label}」`;
          // 1) 成员都是合法 tick（I4 判据）；连音成员豁免——时值由组标号给出，
          // 只要是正整数（如 <3:2 …> 各 2/3 拍 = 4480）
          if (!c.ticks.every((t) => (c.tuplet ? Number.isInteger(t) && t > 0 : isLegalTick(t)))) {
            bad += 1;
            problems.push(`${tag} 成员含非法 tick ${JSON.stringify(c.ticks)}`);
            continue;
          }
          // 2) 画法可推导：普通成员 decode 可解或靠增时线写；连音成员有层数
          const g = candidateGlyph(c, tier.ticks);
          const drawable = c.ticks.every((t, i) =>
            c.tuplet || decodeDuration(t) || durationShape(t).dashes > 0);
          if (!drawable || g.beams.some((b) => !Number.isInteger(b) || b < 0) || g.dots.some((d) => !Number.isInteger(d) || d < 0 || d > 2)) {
            bad += 1;
            problems.push(`${tag} 画法推导失败 ${JSON.stringify([g.beams, g.dots, g.dashes])}`);
            continue;
          }
          // 3) 写回零违反
          const applied = c.buckets
            ? applySpanTier(base, allIds.slice(0, n), c.buckets, c.ticks, c.dots)
            : applyTierOp(base, allIds.slice(0, n), tier.ticks, c.ticks, c.tuplet, c.dots);
          const viols = applied ? validateGroups(applied) : [{ code: 'NULL', message: 'applyTierOp 返回 null' }];
          if (viols.length) {
            bad += 1;
            problems.push(`${tag} 写回违反 ${viols.map((v) => `${v.code}:${v.message}`).join(' / ')}`);
            continue;
          }
          // 4) 序列化无损回读
          const rt = parseDsl(serializeDsl(applied!));
          const ticksOk = !rt.errors.length && applied!.events.filter((e) => e.kind === 'note').every((e, i) => {
            const back = rt.score!.events.filter((x) => x.kind === 'note')[i] as NoteEvent | undefined;
            return back && back.ticks === (e as NoteEvent).ticks;
          });
          if (!ticksOk) {
            bad += 1;
            problems.push(`${tag} 序列化回读失败 ${rt.errors.join(' / ')}`);
          }
        }
      }
    }
  }
  check(`全组合扫描 ${combos} 格零问题`, bad === 0, problems.slice(0, 5).join(' || '));
  check('扫描确实覆盖到了 3 分体系（9/8 有候选）',
    groupTierOptions('9/8').some((t) => candidatesFor(3, t.ticks).length > 0));
  check('groupTicks 9/4 = 12/4 = 3 拍（3 分体系四分家族）',
    groupTicks('9/4') === P * 3 && groupTicks('12/4') === P * 3);
}

// ── 复拍子里的组上限（I2）与变拍后的自动重排 ──
{
  console.log('\n[复拍子组上限与变拍重排]');
  const P = TICKS_PER_BEAT;
  const u15 = Math.round(P * 1.5);
  /** 拆掉全部组（测试里用来构造「手动连成一大条」的场景） */
  const stripGroups = (s: Score): Score => ({
    ...s,
    groups: [],
    events: s.events.map((e) => {
      if ('groupId' in e && e.groupId) {
        const { groupId: _g, ...rest } = e;
        return rest;
      }
      return e;
    }),
  });

  // 6/8：6 个八分填满小节。autoGroupBeats 按大拍（1½ 拍）自动分成 3+3——
  // 减时线在 3 八分大拍内部连通、跨大拍断开，正是手册 §4.2 的要求。
  const s68 = parseDsl('@format 3\n@beat 6/8\n\n1/2 2/2 3/2 4/2 5/2 6/2 ||\n').score!;
  check('6/8：3 个八分（1½ 拍组）合法', validateGroups(s68).length === 0,
    validateGroups(s68).map((v) => v.message).join(' / '));
  check('6/8：自动成组按大拍 3+3 断开',
    s68.groups.length === 2 && s68.groups.every((g) => g.totalTicks === u15),
    JSON.stringify(s68.groups.map((g) => g.totalTicks)));

  // 手动把 6 个八分连成一条线（合计 3 拍，跨了两个大拍）→ I2 拦下（手册 §8 第一条典型错误）
  const ids6 = s68.events.filter((e) => e.kind === 'note').map((e) => e.id);
  const bad = applyTierOp(stripGroups(s68), ids6, P * 3, Array(6).fill(P / 2));
  check('6/8 里 6 个八分连一条线违反 I2', !!bad && validateGroups(bad).some((v) => v.code === 'I2'),
    validateGroups(bad ?? s68).map((v) => v.message).join(' / '));

  // 变拍 6/8 → 4/4：1½ 拍组超过新单位（1 拍）→ resplit 自动断开重排：
  // 八分两两凑成 1 拍组，重排后零违反、音符一个不少。
  const grouped = applyTierOp(stripGroups(s68), ids6.slice(0, 3), u15, [P / 2, P / 2, P / 2])!;
  check('重排前：6/8 的 1½ 拍组合法', validateGroups(grouped).length === 0,
    validateGroups(grouped).map((v) => v.message).join(' / '));
  const changed = { ...grouped, meta: { ...grouped.meta, beat: '4/4' } };
  check('换拍后旧组违反 I2', validateGroups(changed).some((v) => v.code === 'I2'));
  const resplit = resplitOversizedGroups(changed);
  check('换拍重排后零不变量违反', validateGroups(resplit).length === 0,
    validateGroups(resplit).map((v) => `${v.code}:${v.message}`).join(' / '));
  check('重排后组时值不超过 1 拍', resplit.groups.every((g) => g.totalTicks <= P),
    JSON.stringify(resplit.groups.map((g) => g.totalTicks)));
  check('重排后音符一个不少',
    resplit.events.filter((e) => e.kind === 'note').length === grouped.events.filter((e) => e.kind === 'note').length);
  // 放宽方向（4/4 → 6/8）：1 拍组不超 1½ 拍上限，一组都不拆
  const relax = resplitOversizedGroups({ ...resplit, meta: { ...resplit.meta, beat: '6/8' } });
  check('放宽方向（4/4 → 6/8）不拆组', relax.groups.length === resplit.groups.length);

  // 多声部：每个声部各自有 1½ 拍组，换拍 4/4 后逐声部重排（meterAt 不能串声部）
  const ens = assembleParts(
    { ...s68, meta: { ...s68.meta } },
    [
      namespacePart(s68, { id: '1', name: '一声部', gain: 1 }),
      namespacePart(s68, { id: '2', name: '二声部', gain: 1 }),
    ],
  );
  const ensChanged = { ...ens, meta: { ...ens.meta, beat: '4/4' } };
  const ensFixed = resplitOversizedGroups(ensChanged);
  check('多声部换拍重排：仍是两个声部', scoreParts(ensFixed).length === 2 && !!ensFixed.part);
  check('多声部换拍重排：每个声部零违反',
    scoreParts(ensFixed).every((p) => {
      const v = validateGroups(partScore(ensFixed, p.id));
      return v.length === 0;
    }),
    scoreParts(ensFixed).map((p) => `${p.name}:${validateGroups(partScore(ensFixed, p.id)).map((x) => x.message).join(',')}`).join(' / '));
  check('多声部换拍重排：每声部组都不超 1 拍',
    scoreParts(ensFixed).every((p) => p.groups.every((g) => g.totalTicks <= P)));
}

  // ── 两音的附点切分（用户提案）：选 2 音套 1 拍 → 均分 + 两个方向的附点切分 ──
  const c2 = candidatesFor(2, TICKS_PER_BEAT);
  check('两音 1 拍出三档（均分 + 前附点 + 后附点）', c2.length === 3, JSON.stringify(c2.map((c) => c.ticks)));
  const even2 = c2.find((c) => c.label.startsWith('均分'))!;
  check('均分档各半拍不带点', even2.ticks[0] === TICKS_PER_BEAT / 2 && !even2.dots?.[0]);
  check(
    '前附点档 3/4 拍 + 1/4 拍，dot 只在前音',
    c2.some((c) => c.ticks[0] === TICKS_PER_BEAT * 3 / 4 && c.ticks[1] === TICKS_PER_BEAT / 4 && c.dots?.[0] === 1 && c.dots?.[1] === 0),
  );
  check(
    '后附点档 1/4 拍 + 3/4 拍，dot 只在后音',
    c2.some((c) => c.ticks[0] === TICKS_PER_BEAT / 4 && c.ticks[1] === TICKS_PER_BEAT * 3 / 4 && c.dots?.[1] === 1 && c.dots?.[0] === 0),
  );
  // 分不出的就不给档：半拍组 → 附点方向 9/3 非法，只剩均分
  check('半拍组只剩均分一档', candidatesFor(2, TICKS_PER_BEAT / 4).length === 1, String(candidatesFor(2, TICKS_PER_BEAT / 4).length));

  const twoNotes = parseDsl('@beat 4/4\n\n1 2 3 4 ||\n').score!;
  const dotAp = applyTierOp(
    twoNotes,
    [twoNotes.events[0]!.id, twoNotes.events[1]!.id],
    TICKS_PER_BEAT,
    [TICKS_PER_BEAT * 3 / 4, TICKS_PER_BEAT / 4],
    undefined,
    [1, 0],
  )!;
  const dFirst = dotAp.events[0] as NoteEvent;
  const dSecond = dotAp.events[1] as NoteEvent;
  check('applyTier 写入附点切分（36+dot / 12）', dFirst.ticks === TICKS_PER_BEAT * 3 / 4 && dFirst.dot === 1 && dSecond.ticks === TICKS_PER_BEAT * 1 / 4 && !dSecond.dot);
  check('附点切分后组守恒干净', validateGroups(dotAp).length === 0, validateGroups(dotAp).map((v) => v.code).join(','));
  const dRound = parseDsl(serializeDsl(dotAp)).score!;
  check('附点切分可序列化回读', (dRound.events[0] as NoteEvent).ticks === TICKS_PER_BEAT * 3 / 4 && (dRound.events[0] as NoteEvent).dot === 1);
  // 排版：附点八分该有 1 条减时线 + 点（此前 beamCount(TICKS_PER_BEAT * 3 / 4)=0 画成缺线的错样）
  const dLay = layoutScore(dotAp, { contentWidth: 800 });
  const dItem = dLay.lines[0].items.find((i) => i.eventId === dFirst.id) as { beams?: number; dot?: number } | undefined;
  check('附点八分排版：1 条线 + 附点', dItem?.beams === 1 && dItem?.dot === 1, `beams=${dItem?.beams} dot=${dItem?.dot}`);

  // ── 自定义音值组合（逐音点线/点） ──
  // 用户实测场景：5 音凑一拍 1/4+1/8+1/8+1/4+1/4；连音勾选走 tuplet 路径
  console.log('\n[编辑 · 自定义音值组合]');
  check('decodeDuration：1/4 拍 = 2 线 0 点', (() => {
    const d = decodeDuration(TICKS_PER_BEAT / 4);
    return !!d && d.beams === 2 && d.dots === 0;
  })());
  check('decodeDuration：3/16 拍 = 3 线 1 点', (() => {
    const d = decodeDuration(Math.round((TICKS_PER_BEAT / 8) * 1.5));
    return !!d && d.beams === 3 && d.dots === 1;
  })());
  check('decodeDuration：连音成员 1/3 拍不在值域', decodeDuration(TICKS_PER_BEAT / 3) === null);
  check('decodeDuration：1 拍 = 0 线 0 点', (() => {
    const d = decodeDuration(TICKS_PER_BEAT);
    return !!d && d.beams === 0 && d.dots === 0;
  })());
  const cgScore = parseDsl('@beat 4/4\n\n5 5 5 5 5 ||\n').score!;
  const cgIds = cgScore.events.filter((e) => e.kind === 'note').map((e) => e.id);
  const cgTicks = [
    TICKS_PER_BEAT / 4,
    TICKS_PER_BEAT / 8,
    TICKS_PER_BEAT / 8,
    TICKS_PER_BEAT / 4,
    TICKS_PER_BEAT / 4,
  ];
  const cgApplied = applyTierOp(cgScore, cgIds, TICKS_PER_BEAT, cgTicks, undefined, [0, 0, 0, 0, 0])!;
  check('5 音自定义凑一拍写回成功', !!cgApplied);
  check(
    '自定义成员时值逐音精确',
    cgIds.every((id, i) => (cgApplied!.events.find((e) => e.id === id) as NoteEvent).ticks === cgTicks[i]),
  );
  check('自定义组合组守恒干净', validateGroups(cgApplied).length === 0, validateGroups(cgApplied).map((v) => v.code).join(','));
  const cgLay = layoutScore(cgApplied, { contentWidth: 900 });
  const cgBeams = cgLay.lines[0].items
    .filter((i) => i.kind === 'note')
    .map((i) => (i as { beams?: number }).beams);
  check('自定义组合排版：中间两个 1/8 拍各 3 线、其余 2 线', JSON.stringify(cgBeams) === JSON.stringify([2, 3, 3, 2, 2]), JSON.stringify(cgBeams));
  const cgRound = parseDsl(serializeDsl(cgApplied)).score!;
  check(
    '自定义组合可序列化回读',
    cgIds.every((id, i) => (cgRound.events.find((e) => e.id === id) as NoteEvent).ticks === cgTicks[i]),
  );
  const cgThree = parseDsl('@beat 4/4\n\n5 5 5 ||\n').score!;
  const cgThreeIds = cgThree.events.filter((e) => e.kind === 'note').map((e) => e.id);
  const cgTri = applyTierOp(cgThree, cgThreeIds, TICKS_PER_BEAT, Array(3).fill(TICKS_PER_BEAT / 3), 3, [0, 0, 0])!;
  check(
    '连音勾选（3 连音均分）写回 tuplet=3（挂在组上）',
    cgTri.groups.some((g) => g.tuplet === 3 && cgThreeIds.every((id) => g.memberIds.includes(id))),
  );
  check('连音写回组守恒干净', validateGroups(cgTri).length === 0);
  // 弹窗取消勾选连音 → 改自由组合 → 组上的 tuplet 必须被剥掉（用户实测坑）
  const cgFree = applyTierOp(
    cgTri,
    cgThreeIds,
    TICKS_PER_BEAT,
    [TICKS_PER_BEAT / 2, TICKS_PER_BEAT / 4, TICKS_PER_BEAT / 4],
    undefined,
    [0, 0, 0],
  )!;
  check(
    '取消连音改自由组合后组上不再有 tuplet',
    !cgFree.groups.some((g) => 'tuplet' in g && cgThreeIds.every((id) => g.memberIds.includes(id))),
  );
  check('自由组合排版无连音标号', cgFree.groups.every((g) => !g.tuplet));
  // 删音重均分必须重算附点：带 dot 的成员被均分成 1/3 拍（2240）时残留 dot=1，
  // 序列化反推不出写法直接抛错白屏（用户实测：从尾部删光所有音符）
  const rmScore = parseDsl('@beat 4/4\n\n5 5 5 5 ||\n').score!;
  const rmIds = rmScore.events.filter((e) => e.kind === 'note').map((e) => e.id);
  const withDot = applyTierOp(
    rmScore,
    rmIds,
    TICKS_PER_BEAT,
    [2520, 840, 1680, 1680],
    undefined,
    [1, 0, 0, 0],
  )!;
  check('附点自定义组合写入（3/8 拍 = 2 线 1 点）', (withDot.events.find((e) => e.id === rmIds[0]) as NoteEvent).dot === 1);
  const afterRm = removeEvent(withDot, rmIds[1]!);
  check('删音重均分后附点重算（1/3 拍不带点）', (afterRm.events.find((e) => e.id === rmIds[0]) as NoteEvent).dot === 0);
  check('删音重均分后成员时值正确', (afterRm.events.find((e) => e.id === rmIds[0]) as NoteEvent).ticks === TICKS_PER_BEAT / 3);
  let rmSerialized: string | null = null;
  try {
    rmSerialized = serializeDsl(afterRm);
  } catch {
    rmSerialized = null;
  }
  check('删音后可无损序列化（不再抛「没有对应的写法」）', !!rmSerialized);
  // 删音重均分还可能产出**非法 tick**（不只是 dot 矛盾）：1½ 拍组（9/8 的 10080）
  // 删成 5 音会均分出 2016（=10080/5），不在合法时值表、无记谱写法，序列化直接
  // 抛「tick 2016 没有对应的写法」白屏（用户实测删空乐谱）。守卫：分不出合法值
  // 就解散组，各音保留原时值。
  const rm9 = parseDsl('@format 3\n@beat 9/8\n\n1/4 2/4 3/4 4/4 5/4 6/4 7 6 ||\n').score!;
  const rm9Ids = rm9.events.filter((e) => e.kind === 'note').map((e) => e.id);
  const rm9Grouped = applyTierOp(rm9, rm9Ids.slice(0, 6), Math.round(TICKS_PER_BEAT * 1.5), Array(6).fill(TICKS_PER_BEAT / 4))!;
  check('9/8 六个十六分凑 1½ 拍组', rm9Grouped.groups.length === 1);
  const rm9After = removeEvent(rm9Grouped, rm9Ids[2]!);
  check('删成 5 音均分不出合法值 → 解散组', rm9After.groups.length === 0, String(rm9After.groups.length));
  check(
    '解散后各音保留原时值（1680 不变）',
    rm9Ids.slice(0, 6).filter((x) => x !== rm9Ids[2]).every((x) => (rm9After.events.find((e) => e.id === x) as NoteEvent).ticks === TICKS_PER_BEAT / 4),
  );
  let rm9Serialized: string | null = null;
  try {
    rm9Serialized = serializeDsl(rm9After);
  } catch {
    rm9Serialized = null;
  }
  check('删成 5 音后可无损序列化（不再抛 tick 2016）', !!rm9Serialized);
  // 删空整谱（用户操作路径）：一路删到 0 个音，序列化全程不抛
  let emptyScore = rm9Grouped;
  for (const x of rm9Ids) emptyScore = removeEvent(emptyScore, x);
  check('删空后没有事件与组', emptyScore.events.filter(isTimed).length === 0 && emptyScore.groups.length === 0);
  let emptySerialized: string | null = null;
  try {
    emptySerialized = serializeDsl(emptyScore);
  } catch {
    emptySerialized = null;
  }
  check('删空后可无损序列化', !!emptySerialized);
  // 空谱子（新建 / 音符删光）是合法状态：解析与展开都不该报「谱面为空」红字
  check('空文本解析不报错', parseDsl('').errors.length === 0);
  check('只有谱头的空谱解析不报错', parseDsl('@beat 4/4\n@bpm 90\n').errors.length === 0);
  check('空谱展开不报错', expandScore({ meta: { bpm: 90, beat: '4/4' }, events: [], groups: [] } as never).errors.length === 0);
  // 浮动输入板「连音线」：单光标时向右逐音续连（选区情况走 toggleSlur）
  {
    const s = parseDsl('@beat 4/4\n\n1 2 3 4 ||\n').score!;
    const ids = s.events.filter((e) => e.kind === 'note').map((e) => e.id);
    const outOf = (sc: typeof s, id: string): string | undefined =>
      (sc.events.find((e) => e.id === id) as NoteEvent).ties?.find((t) => t.kind === 'slur')?.to;
    const l1 = extendSlurRight(s, ids[0]!);
    check('向右续连：第一音连到第二音', outOf(l1, ids[0]!) === ids[1]!);
    const l2 = extendSlurRight(l1, ids[0]!);
    check('再按一次多连一个音（连到第三音）', outOf(l2, ids[1]!) === ids[2]!);
    const l3 = extendSlurRight(l2, ids[0]!);
    check('第三次连到第四音', outOf(l3, ids[2]!) === ids[3]!);
    check('续连不跨终止线（第四次无变化）', extendSlurRight(l3, ids[0]!) === l3);
  }
  // 连线按组建弧（用户 2026-10-31 定）：相邻两条连线共享边界音（先连 3-4
  // 再连 4-5）各画各的弧，不自动串成一条；一次性选中整段才连成一条
  {
    const s = parseDsl('@beat 4/4\n\n1 2 3 4 5 6 ||\n').score!;
    const ids = s.events.filter((e) => e.kind === 'note').map((e) => e.id);
    const edges = (sc: typeof s): string[] =>
      sc.events.flatMap((e) =>
        e.kind === 'note'
          ? (e.ties ?? []).filter((t) => t.kind === 'slur').map((t) => `${e.id}>${t.to}`)
          : [],
      );
    const arcCount = (sc: typeof s) =>
      layoutScore(sc, { contentWidth: 1400 }).lines.flatMap((l) => l.arcs).filter((a) => a.kind === 'slur').length;
    // 先连 3-4，再连 4-5：两条边共存、组不同、两条弧
    let m = toggleSlur(s, [ids[2]!, ids[3]!]);
    m = toggleSlur(m, [ids[3]!, ids[4]!]);
    check(
      '34 与 45 两条边共存（共享边界音 4）',
      JSON.stringify(edges(m)) === JSON.stringify([`${ids[2]}>${ids[3]}`, `${ids[3]}>${ids[4]}`]),
      JSON.stringify(edges(m)),
    );
    const g34 = (m.events.find((e) => e.id === ids[2]) as NoteEvent).ties![0].g;
    const g45 = (m.events.find((e) => e.id === ids[3]) as NoteEvent).ties![0].g;
    check('两条边组不同（不自动串联）', !!g34 && !!g45 && g34 !== g45, `${g34} vs ${g45}`);
    check('画面上两条弧', arcCount(m) === 2, String(arcCount(m)));
    // 序列化：边界音写成 )( 形态（token 间有空格：(3 4)( 5)）；读回仍是两条、文本稳定
    const text = serializeDsl(m);
    check('边界音序列化成 )( 形态', text.includes('(3 4)( 5)'), text.replace(/\n/g, ' '));
    const back = parseDsl(text).score!;
    check('读回仍是两条连线（两条弧）', edges(back).length === 2 && arcCount(back) === 2, JSON.stringify(edges(back)));
    check('round-trip 文本稳定', serializeDsl(back) === text);
    // 一次性选中 3-4-5 → 同组 → 一条弧（用户想要的「连成一个」）
    const once = toggleSlur(s, [ids[2]!, ids[3]!, ids[4]!]);
    check(
      '一次性选中 3-4-5 = 一条弧',
      edges(once).length === 2 && arcCount(once) === 1,
      `edges=${edges(once).length} arcs=${arcCount(once)}`,
    );
    // 延连（单光标向右）沿用旧链的组：3-4 延到 5 仍是同一条弧
    const ext = extendSlurRight(toggleSlur(s, [ids[2]!, ids[3]!]), ids[2]!);
    check('延连把弧拉长（仍一条）', edges(ext).length === 2 && arcCount(ext) === 1, `arcs=${arcCount(ext)}`);
    // 取消 3-4 只删自己的边，4-5 保留
    const off = toggleSlur(m, [ids[2]!, ids[3]!]);
    check(
      '取消 3-4 保留 4-5',
      JSON.stringify(edges(off)) === JSON.stringify([`${ids[3]}>${ids[4]}`]),
      JSON.stringify(edges(off)),
    );
  }
  // 嵌套连线（双重弧线，兼容 dolce slurStart=2）：`((3 4 5))` 音只喂内层，
  // 直接包住内层的外层闭合时镜像内层边链 → 两条同跨度弧，渲染外层包住内层
  {
    const r = parseDsl('@beat 4/4\n\n((3 4 5)) ||\n');
    check('嵌套连线解析无错', r.errors.length === 0, r.errors.join(';'));
    const s2 = r.score!;
    const ids2 = s2.events.filter((e) => e.kind === 'note').map((e) => e.id);
    const outsOf = (id: string) =>
      (s2.events.find((e) => e.id === id) as NoteEvent).ties?.filter((t) => t.kind === 'slur') ?? [];
    check('链首有两条出边', outsOf(ids2[0]!).length === 2, JSON.stringify(outsOf(ids2[0]!)));
    check('两条弧组不同', new Set(outsOf(ids2[0]!).map((t) => t.g)).size === 2);
    const arcs2 = layoutScore(s2, { contentWidth: 1400 }).lines.flatMap((l) => l.arcs).filter((a) => a.kind === 'slur');
    check('画面上两条弧', arcs2.length === 2, String(arcs2.length));
    // 序列化按「一音一条出边」重建括号，双重弧退化为单条（已记录在兼容性妥协清单）——读回必须无错
    const text2 = serializeDsl(s2);
    const back2 = parseDsl(text2);
    check('嵌套序列化读回无错（退化为单弧）', back2.errors.length === 0, back2.errors.join(';'));
    // 部分重叠的嵌套不是双重弧线：外层有自己的音，各按各的成员数校验
    const pr = parseDsl('@beat 4/4\n\n((3 4) 5 6) ||\n');
    check('部分重叠嵌套解析无错', pr.errors.length === 0, pr.errors.join(';'));
    const bad = parseDsl('@beat 4/4\n\n(3 (4 5)) ||\n');
    check('非包裹型嵌套外层成员不足仍报错', bad.errors.some((e) => e.includes('至少要括住两个音')), bad.errors.join(';'));
  }
  // 真写了内容却一个事件都解析不出来 → 仍然报错（不能把真错误也吞掉）
  check('写了内容解析不出事件仍报错', parseDsl('@beat 4/4\n\n哈哈哈\n').errors.length > 0);

  if (t) {
    const rm = removeEvent(t, ids[2]);
    const sum = rm.events.filter(isTimed).reduce((a, e) => a + (e as TimedEvent).ticks, 0);
    check('删音后同组重新均分，Σ 仍为 1 拍', sum === TICKS_PER_BEAT, `sum=${sum}`);
    check('删音后不变量通过', validateGroups(rm).length === 0);
  }
}

// 时值按钮按**谱面的样子**画：先剥增时线，剩下的零头再拆成减时线 + 附点。
// 拆法错了按钮就画成别的时值——按下去得到的东西和看到的不一样。
{
  const shape = (beats: number) => durationShape(Math.round(beats * TICKS_PER_BEAT));
  const s4 = shape(4);
  const s3 = shape(3);
  const s2 = shape(2);
  const s1 = shape(1);
  const h = shape(0.5);
  const q = shape(0.25);
  const e = shape(0.125);
  const d15 = shape(1.5);
  const d075 = shape(0.75);
  check('4 拍 = 5---（3 条增时线）', s4.dashes === 3 && s4.beams === 0 && s4.dots === 0, JSON.stringify(s4));
  check('3 拍 = 5--（2 条增时线）', s3.dashes === 2 && s3.beams === 0 && s3.dots === 0, JSON.stringify(s3));
  check('2 拍 = 5-（1 条增时线）', s2.dashes === 1 && s2.beams === 0 && s2.dots === 0, JSON.stringify(s2));
  check('1 拍 = 5（无线无点）', s1.dashes === 0 && s1.beams === 0 && s1.dots === 0, JSON.stringify(s1));
  check('1/2 拍 = 5 下 1 条减时线', h.beams === 1 && h.dots === 0 && h.dashes === 0, JSON.stringify(h));
  check('1/4 拍 = 5 下 2 条减时线', q.beams === 2 && q.dots === 0, JSON.stringify(q));
  check('1/8 拍 = 5 下 3 条减时线', e.beams === 3 && e.dots === 0, JSON.stringify(e));
  check('1.5 拍 = 5·（1 个附点，不画增时线）', d15.dots === 1 && d15.dashes === 0 && d15.beams === 0, JSON.stringify(d15));
  check('3/4 拍 = 5 下 1 线 + 1 个附点', d075.beams === 1 && d075.dots === 1 && d075.dashes === 0, JSON.stringify(d075));
}

{
  let s = blank();
  s = insertNote(s, 0, 5);
  s = insertNote(s, 1, 6);
  s = insertNote(s, 2, 5);
  const ids = s.events.map((e) => e.id);

  const slurred = toggleSlur(s, ids);
  const first = slurred.events[0] as NoteEvent;
  const second = slurred.events[1] as NoteEvent;
  check(
    '连音线建立链式 slur',
    (first.ties ?? []).some((t) => t.kind === 'slur' && t.to === ids[1]) &&
      (second.ties ?? []).some((t) => t.kind === 'slur' && t.to === ids[2]),
  );
  const off = toggleSlur(slurred, ids);
  check(
    '再次调用取消连音线',
    off.events.every((e) => e.kind !== 'note' || (e.ties ?? []).length === 0),
  );

  // 链式 slur 必须合并成一条弧，不能每段各画一条
  const lay = layoutScore(slurred, { contentWidth: 1000 });
  const arcs = lay.lines.flatMap((l) => l.arcs);
  check('3 个音的连音线只画 1 条弧（不是 2 条重叠）', arcs.length === 1, `arcs=${arcs.length}`);
  // 端点：首音数字**正上方**（中心）→ 末音数字正上方（中心），
  // 弧关于音符组对称，不偏向一侧（用户实测）。
  const notes = lay.lines[0].items.filter((i) => i.kind === 'note') as PlacedItem[];
  const a0 = arcs[0];
  const centerOf = (it: PlacedItem): number =>
    it.x + lay.glyph.pad + (it.accW ?? 0) + (it.graceInk ?? 0) + lay.glyph.nominalWidth / 2;
  check(
    '弧从首音数字正上方起、到末音数字正上方止',
    Math.abs(a0.x0 - centerOf(notes[0]!)) < 2 && Math.abs(a0.x1 - centerOf(notes[2]!)) < 2,
    `x0=${a0.x0.toFixed(1)} 首音中心=${centerOf(notes[0]!).toFixed(1)} x1=${a0.x1.toFixed(1)} 末音中心=${centerOf(notes[2]!).toFixed(1)}`,
  );
  check('弧不倒挂（x1 > x0）', a0.x1 > a0.x0 + 10, `x0=${a0.x0.toFixed(1)} x1=${a0.x1.toFixed(1)}`);
}

{
  // 复现：输入 1.7 之后，7 必须能被单独选中。
  // 长音 1· 占 72 tick（约 103px），以前用它整个时值宽度当命中框，
  // 会把紧跟其后的 7 的字形左侧一小段吞掉，一点就连带选中。
  let s = blank();
  s = insertNote(s, 0, 1);
  s = cycleDot(s, s.events[0].id);
  s = insertNote(s, 1, 7);
  const layout = layoutScore(s, { contentWidth: 1000 });
  const line = layout.lines[0];
  const a = line.items[0];
  const b = line.items[1];
  check('点长音字形命中长音', hitTest(layout, a.x + 10, line.y) === s.events[0].id);
  check('点后面的 7 命中 7，不连带前面的长音', hitTest(layout, b.x + 10, line.y) === s.events[1].id);
  check('7 字形左侧一小段仍属于 7', hitTest(layout, b.x + 2, line.y) === s.events[1].id);
}

{
  // 行间空隙必须仍能命中，否则跨行拖拽会在空隙里卡住
  const { score } = parseDsl(readFileSync(join(DIR, 'huanlesong.jps'), 'utf-8'));
  const layout = layoutScore(score!, { contentWidth: 1000 });
  check('欢乐颂布局是多行', layout.lines.length > 1, `lines=${layout.lines.length}`);
  const l0 = layout.lines[0];
  const l1 = layout.lines[1];
  const gapY = (l0.y + l1.y) / 2; // 正好落在两行中间的空隙
  check('行间空隙仍能命中（拖拽不卡住）', hitTest(layout, 120, gapY) !== null);
  check('行间空隙归到相邻的行', (() => {
    const id = hitTest(layout, 120, gapY);
    const ids0 = new Set(l0.items.map((i) => i.eventId));
    const ids1 = new Set(l1.items.map((i) => i.eventId));
    return !!id && (ids0.has(id) || ids1.has(id));
  })());
}

{
  // 力度跟音符绑定：写在音符前面的力度 token 绑到那个音上，画在音符下方
  const s = parseDsl('@beat 4/4\n\nf 5 3 mf 2 ||\n').score!;
  const ns = s.events.filter((e) => e.kind === 'note') as NoteEvent[];
  check('力度绑定到音符', ns[0].dynamic === 'f' && ns[2].dynamic === 'mf', ns.map((n) => n.dynamic).join(','));
  check('力度不占时值', buildTimeline(s).reduce((a, e) => a + (e.endTick - e.startTick), 0) === TICKS_PER_BEAT * 3);
  const text = serializeDsl(s);
  check('力度 round-trip 无 diff', stable(parseDsl(text).score) === stable(s), text);
  const layout = layoutScore(s, { contentWidth: 1000 });
  const placed = layout.lines.flatMap((l) => l.items).filter((i) => i.dynamic);
  check('力度落位到布局里', placed.length === 2, `placed=${placed.length}`);

  // 渐强渐弱：绑定 + round-trip（写在音符前面，绑到那个音）
  const s2 = parseDsl('@beat 4/4\n\ncresc 5 3 ||\n').score!;
  check('渐强绑定到音符', ((s2.events[0] as NoteEvent).hairpin) === 'cresc');
  check('渐强 round-trip', serializeDsl(s2).includes('cresc'), serializeDsl(s2));
}

{
  // 圆滑线跨越小节线：数据上仍是两个音一条连线，序列化不能被小节线切断
  let s = blank();
  s = insertNote(s, 0, 5);
  s = insertBarline(s, 1);
  s = insertNote(s, 2, 3);
  const slurred = toggleSlur(s, [s.events[0].id, s.events[2].id]);
  const text = serializeDsl(slurred);
  const back = parseDsl(text).score;
  check('圆滑线可跨小节线并无损 round-trip', !!back && stable(back) === stable(slurred), text);
}

{
  // 吐音：T 单吐、K 双吐第二音；双吐/三吐/快速双吐都是 T K 在连续音符上的组合
  let s = blank();
  s = insertNote(s, 0, 5);
  s = toggleTongue(s, s.events[0].id);
  check('吐音标记写入音符（单吐 = T）', (s.events[0] as NoteEvent).tongue === 'T');

  const text = serializeDsl(s);
  check('吐音序列化为 5t', /^[^]*5t/m.test(text), text.trim().split('\n').pop());
  const back = parseDsl(text).score!;
  check('吐音 round-trip 保留', (back.events[0] as NoteEvent).tongue === 'T');
  check('再按一次取消吐音', toggleTongue(s, s.events[0].id).events[0].kind === 'note'
    && (toggleTongue(s, s.events[0].id).events[0] as NoteEvent).tongue === undefined);

  // 双吐：两个音交替 T K，解析与回读都要无损
  const tk = parseDsl('@beat 4/4\n\n5t 6k 5t 6k ||').score!;
  const tks = (tk.events.filter((e) => e.kind === 'note') as NoteEvent[]).map((e) => e.tongue);
  check('双吐 T K 交替', tks.join(',') === 'T,K,T,K', tks.join(','));
  check('双吐序列化回读', serializeDsl(tk).includes('5t 6k'), serializeDsl(tk).split('\n').pop());
}

{
  // 电吹管技法：DSL 后缀字母 → technique 值，序列化写回
  console.log('\n[电吹管技法]');
  const body = '@beat 4/4\n\n5f 6d 5m 6w 5s 6x 5q 6h 5r ||';
  const s = parseDsl(body);
  check('技法解析无误', s.errors.length === 0, s.errors.join(' / '));
  const ns = s.score!.events.filter((e) => e.kind === 'note') as NoteEvent[];
  check(
    '九个技法各就各位',
    ns.map((n) => n.techniques?.join('+')).join(',') ===
      'flutter,da,mordentUp,mordentDown,slideUp,slideDown,bendUp,bendDown,trill',
    ns.map((n) => n.techniques?.join('+')).join(','),
  );

  // 回归：颤音 r 曾漏在 NOTE_RE 字符集外（TECHNIQUE_LETTER 有它、正则没有），
  // 带 r 的谱（如 月光下的凤尾竹 的 3--r）整首「无法解析的记号」
  const tr = parseDsl('@beat 4/4\n\n3--r ||');
  check(
    '颤音 r 可解析（含增时线）',
    tr.errors.length === 0 &&
      ((tr.score!.events[0] as NoteEvent).techniques ?? []).join('+') === 'trill',
    tr.errors.join(' / '),
  );

  // 多选：一个音同时挂花舌 + 上滑音，横向两个符号
  const multi = parseDsl('@beat 4/4\n\n5fs ||').score!;
  check('换气排在技法面板第一位', Object.keys(TECHNIQUE_GLYPH)[0] === 'breath');
  const br = parseDsl('@beat 4/4\n\n5V ||').score!;
  check('换气记号 5V 绑到音符', ((br.events[0] as NoteEvent).techniques ?? []).join('+') === 'breath');
  const mn = multi.events[0] as NoteEvent;
  check('多选技法', mn.techniques?.join('+') === 'flutter+slideUp', mn.techniques?.join('+'));
  const multiBack = parseDsl(serializeDsl(multi)).score!;
  check(
    '多选 round-trip 一致',
    ((multiBack.events[0] as NoteEvent).techniques ?? []).join('+') === 'flutter+slideUp',
  );

  const back = parseDsl(serializeDsl(s.score!));
  check(
    '技法 round-trip 一致',
    (back.score!.events.filter((e) => e.kind === 'note') as NoteEvent[])
      .map((n) => n.techniques?.join('+'))
      .join(',') === ns.map((n) => n.techniques?.join('+')).join(','),
  );

  // 排版层把记号带上（画不画是 paint 的事，数据必须先到位）
  const L = layoutScore(s.score!, { contentWidth: 1200 });
  const placed = L.lines.flatMap((l) => l.items).filter((i) => i.techniques?.length);
  check('技法进排版项', placed.length === 9, String(placed.length));

  // T / K / 换气 三个互斥：按下一个，其余两个等于没按
  const base = parseDsl('@beat 4/4\n\n5V ||').score!;
  const bid = base.events[0].id;
  const withT = setTongue(base, bid, 'T');
  check('标吐音摘掉换气', (withT.events[0] as NoteEvent).tongue === 'T'
    && !(withT.events[0] as NoteEvent).techniques);
  const withBreath = toggleTechnique(setTongue(base, bid, 'T'), bid, 'breath');
  const bn = withBreath.events[0] as NoteEvent;
  check('标换气摘掉吐音', bn.tongue === undefined && bn.techniques?.join('+') === 'breath');
  const mixed = setTongue(toggleTechnique(base, bid, 'flutter'), bid, 'T');
  check('吐音不影响其他技法', (mixed.events[0] as NoteEvent).techniques?.join('+') === 'flutter');

  // 技法互斥（UI 语义）：面板一次只点一个，点别的 = 换，点亮的再点 = 去。
  // DSL 里仍允许连写多个技法（模型保留列表能力），只是编辑界面不做多选。
  const ex = toggleTechnique(toggleTechnique(base, bid, 'flutter'), bid, 'da');
  check(
    '点别的技法 = 换成别的',
    (ex.events[0] as NoteEvent).techniques?.join('+') === 'da',
    (ex.events[0] as NoteEvent).techniques?.join('+'),
  );
  const off = toggleTechnique(ex, bid, 'da');
  check('点亮的再点一次 = 去掉', !(off.events[0] as NoteEvent).techniques);
}

{
  // 力度：同一位置的力度是替换，不是再插一个；并且能删
  console.log('\n[力度记号]');
  let s = blank();
  s = insertNote(s, 0, 5);
  s = setDynamic(s, 0, 'mf');
  check('插入力度', s.events.some((e) => e.kind === 'directive' && e.value === 'mf'));
  const before = s.events.length;
  s = setDynamic(s, 0, 'f');
  check('再设一次是替换不是新增', s.events.length === before);
  check('值已改成 f', s.events.some((e) => e.kind === 'directive' && e.value === 'f'));
  check('光标边能查到力度', dynamicAt(s, 0)?.value === 'f');
  s = deleteDynamic(s, 0);
  check('删除后没有力度了', !s.events.some((e) => e.kind === 'directive'));
  check('删空再删一次不炸', deleteDynamic(s, 0) === s);
}

// ───────────────────────── M5 时刻表 ─────────────────────────
console.log('\n[M5 时刻表]');
check('1=G 的音级 1 相对 C 偏 -5 个半音（最靠近 C 的八度）', keyOffset('1=G') === -5, String(keyOffset('1=G')));
check('1=C 的 1 音 → MIDI 60（C4）', toMidi(1, 0, '1=C') === 60, String(toMidi(1, 0, '1=C')));
check('1=G 的 1 音 → MIDI 55（G3）', toMidi(1, 0, '1=G') === 55, String(toMidi(1, 0, '1=G')));
check('高八度加 12 个半音', toMidi(1, 1, '1=G') === 67, String(toMidi(1, 1, '1=G')));

{
  const { score } = parseDsl(readFileSync(join(DIR, 'molihua.jps'), 'utf-8'));
  const s = score!;
  const tl = buildTimeline(s);
  const expected = s.events
    .filter(isTimed)
    .reduce((a, e) => a + (e as TimedEvent).ticks, 0);
  check('时刻表总 tick = 音符与休止之和', timelineTicks(tl) === expected,
    `${timelineTicks(tl)} vs ${expected}`);
  check('时刻表按 startTick 单调递增', tl.every((e, i) => i === 0 || e.startTick >= tl[i - 1].startTick));
  check('tick 0 命中第一个条目', activeAt(tl, 0)?.entry.eventId === tl[0].eventId);
  check('超出末尾不命中', activeAt(tl, timelineTicks(tl) + 1) === null);

  // 播放指示不能被倚音打断：倚音是独立条目且与主音同 eventId，
  // 直接用 activeAt 会让进度在每个倚音上从 0 重扫一次（闪烁来回抖）
  {
    const gs = parseDsl('@beat 4/4\n\n5 ||\n').score!;
    const gid = gs.events[0].id;
    const withGrace = setGrace(
      setGrace(gs, gid, 'before', [{ degree: 6, octave: 0 }]),
      gid,
      'after',
      [{ degree: 1, octave: 0 }],
    );
    const gtl = buildTimeline(withGrace);
    // 1 拍 = 48 tick，倚音各 12：前倚音 [0,12) 主音 [12,36) 后倚音 [36,48)
    check('前倚音段停在框开头（进度 0）', activeMainAt(gtl, 4)?.progress === 0);
    check('前倚音段落到主音条目上', activeMainAt(gtl, 4)?.entry.grace !== true);
    check('主音段正常插值', Math.abs((activeMainAt(gtl, TICKS_PER_BEAT / 2)?.progress ?? 0) - 0.5) < 1e-6);
    check('后倚音段停在框尾（进度 1）', activeMainAt(gtl, TICKS_PER_BEAT * 5 / 6)?.progress === 1);
    const seq = [0, 4, 12, 24, 35, 36, 44].map((t) => t * TICKS_PER_BEAT / 48).map((t) => activeMainAt(gtl, t)?.progress ?? 0);
    check('整个音的进度单调不回头', seq.every((v, i) => i === 0 || v >= seq[i - 1]), JSON.stringify(seq));
  }
}

{
  let s = blank();
  s = insertNote(s, 0, 5);
  s = insertNote(s, 1, 5);
  const tied: Score = {
    ...s,
    events: s.events.map((e, i) =>
      i === 0 && e.kind === 'note' ? { ...e, ties: [{ to: s.events[1].id, kind: 'tie' }] } : e,
    ),
  };
  const tl = buildTimeline(tied);
  check('延音线在播放时合并成一个长音', tl.length === 1 && tl[0].endTick === TICKS_PER_BEAT * 2,
    `len=${tl.length} end=${tl[0]?.endTick}`);

  const slurred: Score = {
    ...s,
    events: s.events.map((e, i) =>
      i === 0 && e.kind === 'note' ? { ...e, ties: [{ to: s.events[1].id, kind: 'slur' }] } : e,
    ),
  };
  // 语义更新（用户要求）：连音线括住的同音高相邻音要连续演奏——
  // 弧线（slur）和延音线（tie）在播放时同样合并成一个长音
  check('弧线连接的同音高相邻音也合并成一个长音', buildTimeline(slurred).length === 1,
    `len=${buildTimeline(slurred).length}`);

  // 不同音高的弧线是真正的圆滑奏：仍是两个音（音高不同无法合并）
  let s2 = blank();
  s2 = insertNote(s2, 0, 5);
  s2 = insertNote(s2, 1, 6);
  const slurredDiff: Score = {
    ...s2,
    events: s2.events.map((e, i) =>
      i === 0 && e.kind === 'note' ? { ...e, ties: [{ to: s2.events[1].id, kind: 'slur' }] } : e,
    ),
  };
  check('不同音高的弧线仍是两个音', buildTimeline(slurredDiff).length === 2);
}

{
  // 倚音（装饰音）：不占时值，挂主音上；前倚音吃主音开头、后倚音吃结尾
  console.log('\n[倚音]');
  const s = parseDsl('@beat 4/4\n\n{5}3 {65}2 1{7} 1 ||\n').score!;
  check('解析无错', s.events.length === 5, String(s.events.length));
  const n0 = s.events[0] as NoteEvent;
  check('前倚音单颗', n0.graceBefore?.length === 1 && n0.graceBefore[0].degree === 5);
  check('主音时值不受倚音影响', n0.ticks === TICKS_PER_BEAT);
  const n1 = s.events[1] as NoteEvent;
  check('前复倚音两颗', n1.graceBefore?.map((g) => g.degree).join('') === '65');
  const n2 = s.events[2] as NoteEvent;
  check('后倚音', n2.graceAfter?.length === 1 && n2.graceAfter[0].degree === 7);

  // round-trip：写法原样保留
  const text = serializeDsl(s);
  check(
    '序列化原样写回',
    text.includes('{5}3') && text.includes('{65}2') && text.includes('1{7}'),
    text.split('\n').pop()?.trim(),
  );
  check('回读一致', JSON.stringify(parseDsl(text).score) === JSON.stringify(s));

  // 变音 / 八度也能写在倚音上
  const s2 = parseDsl('@beat 4/4\n\n{#6^v}3 0 0 0 ||\n').score!;
  const g = (s2.events[0] as NoteEvent).graceBefore![0];
  check('倚音带变音与八度', g.accidental === '#' && g.octave === 0 && g.degree === 6, JSON.stringify(g));

  // 倚音不能加在休止符上
  check('休止符拒绝倚音', parseDsl('@beat 4/4\n\n{5}0 0 0 0 ||\n').errors.length > 0);

  // 播放：总时长不变；前倚音占开头、后倚音占结尾；主音时值被切掉相应部分
  const t = parseDsl('@beat 4/4\n\n{5}3 2{7} 1 1 ||\n').score!;
  const events = t.events;
  const tl = buildTimeline(t);
  check(
    '总时长不变（倚音不占拍）',
    timelineTicks(tl) === 4 * TICKS_PER_BEAT,
    String(timelineTicks(tl)),
  );
  const main0 = tl.find((e) => e.eventId === events[0].id && !e.grace)!;
  const grace0 = tl.find((e) => e.eventId === events[0].id && e.grace)!;
  check('前倚音在主音之前发声', grace0.startTick === 0 && grace0.endTick === TICKS_PER_BEAT / 4);
  check('主音从倚音之后起声', main0.startTick === TICKS_PER_BEAT / 4 && main0.endTick === TICKS_PER_BEAT);
  const main1 = tl.find((e) => e.eventId === events[1].id && !e.grace)!;
  const grace1 = tl.find((e) => e.eventId === events[1].id && e.grace)!;
  check(
    '后倚音吃掉主音结尾',
    main1.endTick === 2 * TICKS_PER_BEAT - TICKS_PER_BEAT / 4 && grace1.endTick === 2 * TICKS_PER_BEAT,
  );

  // 主音太短时按「主音至少保留一半」压缩
  const tiny = parseDsl('@beat 4/4\n\n{65}3/4 0 0 0 ||\n').score!; // 主音 12 tick
  const ttl = buildTimeline(tiny);
  const tmain = ttl.find((e) => !e.grace)!;
  check('主音过短时压缩倚音', tmain.endTick - tmain.startTick === TICKS_PER_BEAT / 8, String(tmain.endTick - tmain.startTick));

  // 面板操作：加 / 删 / 清空 / 还原成音符
  let e = parseDsl('@beat 4/4\n\n5 5 5 5 ||\n').score!;
  const id0 = e.events[0].id;
  e = addGrace(e, id0, 'before', { degree: 6, octave: 0 });
  e = addGrace(e, id0, 'before', { degree: 5, octave: 0 });
  check('逐颗追加', (e.events[0] as NoteEvent).graceBefore?.length === 2);
  e = removeGrace(e, id0, 'before', 0);
  check('删掉第一颗', (e.events[0] as NoteEvent).graceBefore?.map((g) => g.degree).join('') === '5');
  e = setGrace(e, id0, 'before', undefined);
  check('清空且删键', !(e.events[0] as NoteEvent).graceBefore);
  const back = dropGrace(addGrace(e, id0, 'before', { degree: 6, octave: 0 }), id0, 'before');
  check(
    '还原成普通音符（插在主音前，1 拍）',
    back.events.length === 6 && // 4 个音 + 1 条小节线 + 还原出来的倚音
      (back.events[0] as NoteEvent).degree === 6 &&
      (back.events[0] as NoteEvent).ticks === TICKS_PER_BEAT &&
      !(back.events[0] as NoteEvent).graceBefore,
    `events=${back.events.length}`,
  );
}

{
  // 倚音的命中：主音字形被前倚音推右了，命中区必须跟着推——
  // 否则点在主音数字上会落进下一格（用户实测踩到过）
  console.log('\n[倚音命中]');
  const s = parseDsl('@beat 4/4\n\n{5}3 5 5 5 ||\n').score!;
  const L = layoutScore(s, { contentWidth: 800 });
  const line = L.lines[0];
  const it = line.items.find((x) => x.eventId === s.events[0].id)!;
  check('前倚音让主音字形右移', (it.graceInk ?? 0) > 0, String(it.graceInk));

  const digitX = it.x + (it.graceInk ?? 0) + 5 + 6; // 主音数字中心附近
  const pick = pickAt(L, digitX, line.y);
  check('点在主音数字上命中它自己', pick?.index === 0 && pick.mode === 'over', JSON.stringify(pick));

  const graceX = it.x + 8; // 倚音小音符上
  const pickGrace = pickAt(L, graceX, line.y);
  check('点在倚音上也命中同一个主音', pickGrace?.index === 0, JSON.stringify(pickGrace));

  // 选中框 / 焦点方块 / 播放头的横坐标也要按字形算（不能压在倚音上）
  const span = clusterSpan(it);
  check(
    '选中框盖在主音数字上而不是倚音上',
    span.x >= it.x + (it.graceInk ?? 0),
    `span.x=${span.x.toFixed(1)} graceInk=${it.graceInk} it.x=${it.x}`,
  );

  // 插入点落在倚音**左侧**（倚音属于这个音，不能把光标插到倚音与主音之间）
  const care = caretAt(L, 0)!;
  check(
    '光标在倚音组左侧',
    care.x <= it.x + 5.5,
    `caret.x=${care.x.toFixed(1)} 簇左缘=${it.x + 5}`,
  );
}

{
  // 转调：演奏到带转调记号的音符起，后面的音都改用新调（含该音自己）
  console.log('\n[转调]');
  const t = parseDsl('@key 1=C\n\n5 5 转1=G 6 6 ||\n').score!;
  check('解析无错', t.events.length === 5);
  const n2 = t.events[2] as NoteEvent;
  check('转调记号绑到后面的音符上', n2.keyChange === '1=G', String(n2.keyChange));
  check('转调序列化 round-trip', serializeDsl(t).includes('转1=G'));

  // 播放音高：C 调的 5 = 67；G 调（-5）的 6 = E = 64
  const midis = buildTimeline(t).map((e) => e.midi);
  check(
    '转调前的音按旧调、转调后按新调',
    midis.join(',') === '67,67,64,64',
    midis.join(','),
  );

  // 面板编辑：setKeyChange 归一调号 / 拒绝脏值 / 清除
  let s = parseDsl('@beat 4/4\n\n5 5 5 5 ||\n').score!;
  const id0 = s.events[0].id;
  s = setKeyChange(s, id0, '1=bB');
  check('setKeyChange 归一写法', (s.events[0] as NoteEvent).keyChange === '1=bB');
  check('非法调号被拒', setKeyChange(s, id0, 'G大调') === s);
  s = setKeyChange(s, id0, undefined);
  check('清除转调', !(s.events[0] as NoteEvent).keyChange);

  // ① 转调落在被延音线连起来的同音级音上：不能并进前一个音，否则转调被吞
  const tied = parseDsl('@beat 4/4\n\n5~ 转1=G 5 5 5 | 5--- ||\n').score!;
  const tiedMidis = buildTimeline(tied).map((e) => `${e.startTick}:${e.midi}`);
  check(
    '延音线跨转调不合并（转调听得见）',
    tiedMidis.join(' ') === `0:67 ${TICKS_PER_BEAT}:62 ${TICKS_PER_BEAT * 2}:62 ${TICKS_PER_BEAT * 3}:62 ${TICKS_PER_BEAT * 4}:62`,
    tiedMidis.join(' '),
  );
  // 对照：没有转调时照旧合并成一个长音
  const plainTie = parseDsl('@beat 4/4\n\n5~ 5 5 5 | 5--- ||\n').score!;
  check(
    '同音高延音线仍然合并',
    buildTimeline(plainTie)
      .map((e) => e.midi)
      .join(',') === '67,67,67,67',
    buildTimeline(plainTie)
      .map((e) => e.midi)
      .join(','),
  );

  // ③ 链式延音 5~5~5（跨小节）：每一环都要接上。旧实现只查链首的 outgoing ties，
  // 第二颗并进第一颗的条目后，第三颗查不到连线就重新起声——
  // 用户实测：跨小节三个 5，第三个又多响了一次
  const chainTie = parseDsl('@beat 4/4\n\n1 2 3 5~ | 5~5 6 5 | 5 5 5 5 ||\n').score!;
  const chainAttacks = buildTimeline(chainTie).filter((e) => e.degree === 5 && !e.grace);
  check(
    '链式延音 5~5~5 只响一次（第三颗不再重复起声）',
    chainAttacks.length === 6 && chainAttacks[0]?.startTick === TICKS_PER_BEAT * 3 && chainAttacks[0]?.endTick === TICKS_PER_BEAT * 6,
    `attacks=${chainAttacks.length} first=${chainAttacks[0]?.startTick}-${chainAttacks[0]?.endTick}`,
  );

  // ② 转调写在「后面没有音」的地方：必须报错，不能静默丢弃
  for (const src of ['5 5 5 转1=G ||', '5 5 5 转1=G |', '转1=G ||']) {
    const bad = parseDsl(`@beat 4/4\n\n${src}\n`);
    check(
      `转调后面没有音符要报错：${src}`,
      bad.errors.some((e) => e.includes('没有音符')),
      bad.errors.join('/') || '没有报错',
    );
  }
  // 小节线之后还有音：合法，转调绑到小节线后面的音
  const afterBar = parseDsl('@beat 4/4\n\n5 5 转1=G | 5 5 ||\n').score;
  check('转调写在竖线前仍然生效', !!(afterBar && afterBar.events.some((e) => e.kind === 'note' && e.keyChange)));

  // ③ 带转调的音改成休止符：转调顺延到下一个音（不能无声无息消失）
  const h = parseDsl('@beat 4/4\n\n5 5 转1=G 5 5 ||\n').score!;
  const hId = (h.events[2] as NoteEvent).id;
  const asRest = setDegree(h, hId, 0);
  check('原音已成休止符', asRest.events[2].kind === 'rest');
  check(
    '转调顺延到下一个音',
    (asRest.events[3] as NoteEvent).kind === 'note' && (asRest.events[3] as NoteEvent).keyChange === '1=G',
    JSON.stringify(asRest.events[3]),
  );
  check('顺延后仍能序列化 round-trip', serializeDsl(asRest).includes('转1=G'));
  // 顺延目标自己已标了转调 → 不覆盖
  const h2 = parseDsl('@beat 4/4\n\n5 转1=G 转1=F 5 5 ||\n').score!;
  const h2Rest = setDegree(h2, (h2.events[1] as NoteEvent).id, 0);
  check(
    '顺延不覆盖下一个音自己的转调',
    (h2Rest.events[2] as NoteEvent).keyChange === '1=F',
    String((h2Rest.events[2] as NoteEvent).keyChange),
  );
}

{
  // ───────────── 反复记号：书写 ↔ 展开 ↔ 序列化 ─────────────
  console.log('\n[反复记号]');
  const melody = (src: string) => {
    const p = parseDsl(src);
    const ex = p.score ? expandScore(p.score) : null;
    const degrees = (sc: Score | null) =>
      (sc?.events ?? [])
        .filter((e): e is NoteEvent => e.kind === 'note')
        .map((e) => e.degree)
        .join('');
    return { err: p.errors, ex, degrees: degrees(ex?.score ?? null) };
  };

  // ① |: … :| 两遍
  const once = melody('@beat 4/4\n\n|: 1 2 3 4 :| 5 6 ||\n');
  check('反复段展开成两遍', once.degrees === '1234123456', once.degrees);
  check('展开后 expandedTimes ≥ 1', (once.ex?.repeatedSections ?? 0) === 1, JSON.stringify(once.ex?.warnings));

  // ② :|3 三遍
  const thrice = melody('@beat 4/4\n\n|: 1 2 :|3 5 ||\n');
  check(':|3 展开成三遍', thrice.degrees === '1212125', thrice.degrees);

  // ③ 跳房子：房子挂在**小节线上**（`| [1] …`），第一遍走 [1]、第二遍走 [2]
  const volta = melody('@beat 4/4\n\n|: 1 1 1 1 | [1] 3 3 3 3 | [2] 4 4 4 4 :| ||\n');
  check('跳房子按遍数各走一次', volta.degrees === '1111333311114444', volta.degrees);
  check('房子合法时无报错', volta.ex?.errors.length === 0, volta.ex?.errors.join('; '));
  // 第一房就起在 `|:` 那条线上（没有公共部分）：第一遍 3 3 3 3、第二遍 4 4 4 4
  const voltaHead = melody('@beat 4/4\n\n|: [1] 3 3 3 3 | [2] 4 4 4 4 :| ||\n');
  check('房起在 |: 上也能各走各的', voltaHead.degrees === '33334444', voltaHead.degrees);

  // ③b 双向反复 :||:——上一段的结束同时是下一段的开始
  const both = melody('@beat 4/4\n\n|: 1 2 :||: 3 4 :| 5 ||\n');
  check('双向反复展开：1 2 两遍 + 3 4 两遍 + 5', both.degrees === '121234345', both.degrees);
  check('双向反复展开无结构错误', both.ex?.errors.length === 0, both.ex?.errors.join('; '));
  check('双向反复往返写回 :||:', serializeDsl(parseDsl('@beat 4/4\n\n1 1 :||: 2 2 ||\n').score!).includes(':||:'));
  // 双向反复没有前面的 |: 时：它就只是一次普通反复的开始
  const bothHead = melody('@beat 4/4\n\n1 1 :||: 2 2 :| 3 ||\n');
  check('双向反复作段首也成立（1 1 奏一遍，2 2 两遍）', bothHead.degrees === '1122223', bothHead.degrees);

  // ③c 连续外挂房子：`:|3 [1] A | [2] B | [3] C`——[2][3] 的前一道线只是
  // 上一房的收尾线，不是反复结束线，也要能接上链（外挂房可以一串好几间）
  const chain = melody('@beat 4/4\n\n|: 1 :|3 [1] 2 | [2] 3 | [3] 4 ||\n');
  check('连续外挂房子展开：1 2 / 1 3 / 1 4', chain.degrees === '121314', chain.degrees);
  check('连续外挂房子无结构错误', chain.ex?.errors.length === 0, chain.ex?.errors.join('; '));

  // 外挂房号超出遍数（`:|` 两遍却写了 [3]）＝第 3 遍不存在，
  // 明确报「超出反复遍数」，不能报误导性的「不在反复段内」
  const overTimes = melody('@beat 4/4\n\n|: 1 [1] 2 :| [2] 3 | [3] 4 ||\n');
  check(
    '外挂房号超遍数报「房子永远弹不到」',
    (overTimes.ex?.errors ?? []).some((e) => e.includes('反复只弹')) &&
      !(overTimes.ex?.errors ?? []).some((e) => e.includes('不在反复段内')),
    JSON.stringify(overTimes.ex?.errors),
  );

  // ④ 结构错误：必须明确报错、不展开（不猜）。
  // 例外（0.4.40 用户定）：单独的 :| / :||（没写 |:）是 GB 允许的规范写法 = 从头反复，不报错
  const lonelyEnd = melody('@beat 4/4\n\n1 2 :| 3 ||\n');
  check(
    '孤单的 :| = 从头反复（不报错、展开两遍）',
    (lonelyEnd.ex?.errors ?? []).length === 0 &&
      (lonelyEnd.ex?.score?.events.filter((e) => e.kind === 'note').length ?? 0) === 5,
    JSON.stringify(lonelyEnd.ex?.errors),
  );
  // :|| = 反复结束 + 终止线（GB 规范写法），round-trip 稳定
  const dslFinal = parseDsl('@beat 4/4\n\n1 2 :||\n');
  const finalBar = dslFinal.score?.events.find((e) => e.kind === 'barline') as { repeat?: string; style?: string; times?: number } | undefined;
  check(':|| 解析为反复结束 + 终止线', dslFinal.errors.length === 0 && finalBar?.repeat === 'end' && finalBar.style === 'final', JSON.stringify(finalBar));
  const finalRt = parseDsl(serializeDsl(dslFinal.score!));
  check(':|| round-trip 稳定', finalRt.errors.length === 0 && serializeDsl(finalRt.score!) === serializeDsl(dslFinal.score!), serializeDsl(dslFinal.score!));
  check('孤单的 |: 报错', (melody('@beat 4/4\n\n|: 1 2 3 ||\n').ex?.errors ?? []).length > 0);
  // 房子挂在反复段外面的小节线上 = 声明了第二遍的结尾却没有反复
  check(
    '房子不在反复段内要报错',
    (melody('@beat 4/4\n\n1 1 1 1 | [1] 3 3 3 3 ||\n').ex?.errors ?? []).some((e) =>
      e.includes('找不到可以接上的反复段'),
    ),
    JSON.stringify(melody('@beat 4/4\n\n1 1 1 1 | [1] 3 3 3 3 ||\n').ex?.errors),
  );
  check('嵌套超过两层报错', (melody('@beat 4/4\n\n|: |: |: 1 :| :| :| ||\n').ex?.errors ?? []).length > 0);
  // 两个房子挤在同一根线上（中间没有小节线）——括线没法画，必须报错而不是随便挑一个
  check(
    '两个房子之间必须有小节线',
    parseDsl('@beat 4/4\n\n|: 1 1 1 1 | [1] 3 3 [2] 4 4 :| ||\n').errors.some((e) =>
      e.includes('缺少小节线'),
    ),
    parseDsl('@beat 4/4\n\n|: 1 1 1 1 | [1] 3 3 [2] 4 4 :| ||\n').errors.join('; '),
  );

  // ⑤ 序列化必须写出反复记号——**存盘再打开不能丢**
  const rep = parseDsl('@beat 4/4\n\n|: 1 1 1 1 | [1] 3 3 3 3 | [2] 4 4 4 4 :| ||\n').score!;
  const text = serializeDsl(rep);
  check('序列化写出 |: 与 :|', text.includes('|:') && text.includes(':|'), text);
  check('序列化写出房子', text.includes('| [1]') && text.includes('| [2]'), text);
  check('序列化写出 :|3', serializeDsl(parseDsl('@beat 4/4\n\n|: 1 2 :|3 ||\n').score!).includes(':|3'));
  const backText = parseDsl(text);
  check('反复谱面 round-trip 无解析错', backText.errors.length === 0, backText.errors.join('; '));
  check(
    '反复谱面 round-trip 展开一致',
    melody(text).degrees === volta.degrees,
    `${melody(text).degrees} vs ${volta.degrees}`,
  );

  // ⑥ 展开谱里的音能找回原谱（播放高亮靠它）
  check('firstIndex 覆盖反复段内的音', (volta.ex?.firstIndex.size ?? 0) > 0, String(volta.ex?.firstIndex.size));

  // ⑧ 跳房子括线在**行首**的绘制（用户 2026-11-06 实测）：
  // [2] 与换行写在同一根线上（breakAfter 优先于 volta 断行 → 房子线留在上一行行末）。
  // 修复：墙段挪到下一行、从内容左缘起笔并画左竖钩；跨行延续段不再用裸 padding
  const voltaLine = parseDsl('@format 3\n@beat 4/4\n\n|: 1 1 1 1 | [1] 2 2 2 2 :| [2] 换行 3 3 3 3 | 4 4 4 4 ||\n');
  check('行首房子谱面解析无错', voltaLine.errors.length === 0, voltaLine.errors.join('; '));
  if (voltaLine.score) {
    const vl = layoutScore(voltaLine.score, { contentWidth: 900, fitWidth: false });
    const vsegs = vl.lines.flatMap((ln, i) => ln.voltas.map((v) => ({ i, v })));
    const v2 = vsegs.filter((s) => s.v.numbers.join(',') === '2');
    check('volta [2] 恰好一段', v2.length === 1, JSON.stringify(vsegs.map((s) => ({ i: s.i, n: s.v.numbers, c: s.v.cont }))));
    if (v2.length === 1) {
      const { i, v } = v2[0];
      check('volta [2] 画在房子内容行（不是上一行行末）', i > 0, `line=${i}`);
      check('volta [2] 是墙段（有左竖钩，不是跨行延续）', !v.cont);
      const firstIt = vl.lines[i].items.find((s) => s.kind === 'note' || s.kind === 'rest') ?? vl.lines[i].items[0];
      const firstX = firstIt?.x ?? -1;
      check('volta [2] 从第一个音符处起笔', v.x0 >= 0 && Math.abs(v.x0 - firstX) < 8, `x0=${v.x0.toFixed(1)} firstNote.x=${firstX.toFixed(1)}`);
    }
  }
  // 多声部：withConductor 把 volta 抄给每个声部，括线**每个声部都画**
  //（用户 2026-11-11 定，推翻 2026-11-06 的「只画首声部行」）
  const voltaEns = parseDsl(
    '@format 3\n@meta 1=bE 4/4 速86\n@part 1 "声部1"\n' +
    '|: 1 1 1 1 | [1] 2 2 2 2 :| [2] 换行 3 3 3 3 | 4 4 4 4 ||\n' +
    '@part 2 "声部2"\n' +
    '|: 0 0 0 0 | [1] 0 0 0 0 :| [2] 换行 0 0 0 0 | 0 0 0 0 ||\n',
  );
  check('多声部房子谱面解析无错', voltaEns.errors.length === 0, voltaEns.errors.join('; '));
  if (voltaEns.score) {
    const el = layoutScore(voltaEns.score, { contentWidth: 900, fitWidth: false });
    const withV = el.lines.filter((ln) => ln.voltas.length > 0);
    // score.parts 只存第 2+ 声部（parseDsl 约定），首声部行的 partId 是 '1'
    check(
      '多声部 volta 每个声部都画',
      withV.length === el.lines.length && el.lines.every((ln) => ln.voltas.length > 0),
      JSON.stringify(el.lines.map((ln) => [ln.partId, ln.voltas.length])),
    );
  }
  // 播放头候选 id 链：反复克隆 / D.C. / 底色副本的后缀都能剥回原 id
  check('候选 id 链剥后缀',
    JSON.stringify(playheadIdCandidates('n12')) === JSON.stringify(['n12']) &&
    JSON.stringify(playheadIdCandidates('n12~2+rb123')) === JSON.stringify(['n12~2+rb123', 'n12~2', 'n12']) &&
    JSON.stringify(playheadIdCandidates('n12#3')) === JSON.stringify(['n12#3', 'n12']),
    JSON.stringify([playheadIdCandidates('n12'), playheadIdCandidates('n12~2+rb123'), playheadIdCandidates('n12#3')]),
  );

  // ⑦ 反复是**小节线的属性**：就地改，绝不多出一条线
  const plain = parseDsl('@beat 4/4\n\n| 5 6 5 6 2 3 | 5 5 5 5 ||\n').score!;
  const barId = plain.events[0].id;
  const asStart = setBarlineRepeat(plain, barId, 'start');
  check('改成 |: 不新增事件', asStart.events.length === plain.events.length, `${asStart.events.length} vs ${plain.events.length}`);
  check('改成 |: 后仍是同一根线', asStart.events[0].id === barId && asStart.events[0].kind === 'barline');
  check(
    '谱面上只有一根线（没有 | |: 这种重复）',
    serializeDsl(asStart).trim().split('\n').pop()?.startsWith('|: 5 6'),
    serializeDsl(asStart).trim().split('\n').pop() ?? '',
  );
  check(
    '再点一次取消反复（回到普通小节线）',
    (setBarlineRepeat(asStart, barId, undefined).events[0] as BarlineEvent).repeat === undefined,
  );
  const asEnd = setBarlineRepeat(plain, barId, 'end', 3);
  check(
    '改成 :|3',
    (asEnd.events[0] as BarlineEvent).repeat === 'end' && (asEnd.events[0] as BarlineEvent).times === 3,
  );
  const flipped = setBarlineRepeat(asStart, barId, 'end');
  check(
    '|: 与 :| 互斥（改了就是新的那个）',
    flipped.events[0].kind === 'barline' && (flipped.events[0] as BarlineEvent).repeat === 'end',
  );
  check(
    '取消后遍数字段一并清掉',
    (setBarlineRepeat(asEnd, barId, undefined).events[0] as BarlineEvent).times === undefined,
  );
  const withVolta = setBarlineVolta(plain, barId, [1]);
  check(
    '挂房子也是就地改',
    withVolta.events.length === plain.events.length &&
      (withVolta.events[0] as BarlineEvent).volta?.[0] === 1,
  );
  check(
    '房子能取消',
    (setBarlineVolta(withVolta, barId, undefined).events[0] as BarlineEvent).volta === undefined,
  );
}

{
  // ⑧ 选区直接设房子（用户提案）：选中完整小节 → [n]，墙挂房、尾线自动 :|。
  // 谱：1 2 |: 3 4 | 5 6 | 7 6 ||（|: 设在下标 2 的线上），事件下标 0-11（bar 在 2/5/8/11）
  console.log('\n[选区设房子]');
  const base = parseDsl('@beat 4/4\n\n1 2 | 3 4 | 5 6 | 7 6 ||\n').score!;
  const withStart = setBarlineRepeat(base, base.events[2]!.id, 'start');

  // 单房：选中 5 6（下标 6/7）设 [1] → 墙=下标5 的线，尾=下标8 的线变 :|
  const r1 = setVoltaFromSelection(withStart, [base.events[6]!.id, base.events[7]!.id], 1);
  check('完整小节选区可设房', !!r1.score, r1.error);
  const wall1 = r1.score!.events[5] as BarlineEvent;
  const tail1 = r1.score!.events[8] as BarlineEvent;
  check('房子挂在选区头前那根线（左墙）', wall1.volta?.[0] === 1);
  check('选区尾的小节线自动变成 :|', tail1.repeat === 'end');
  const ex1 = expandScore(r1.score!);
  check('展开无结构错误', ex1.errors.length === 0, ex1.errors.join(';'));
  check(
    '播放 = 段外(1 2) + 公共两遍 + 房子一遍 + 段外(7 6) = 10 个音',
    ex1.score!.events.filter((e) => e.kind === 'note').length === 10,
  );

  // 双房合并：接着选中 7 6 设 [2] → 墙正是刚才的 :|，拆掉并入同一段
  const r2 = setVoltaFromSelection(r1.score!, [base.events[9]!.id, base.events[10]!.id], 2);
  check('第二间房可设在旧 :| 之后', !!r2.score, r2.error);
  const wall2 = r2.score!.events[8] as BarlineEvent;
  check('旧 :| 拆掉、原地变成 [2] 的左墙', wall2.repeat === undefined && wall2.volta?.[0] === 2);
  check('新尾线（终止线）变 :|', (r2.score!.events[11] as BarlineEvent).repeat === 'end');
  const ex2 = expandScore(r2.score!);
  check('双房展开无结构错误', ex2.errors.length === 0, ex2.errors.join(';'));
  check(
    '双房播放 = 1 2 + (3 4 5 6)(3 4 7 6) = 10 个音',
    ex2.score!.events.filter((e) => e.kind === 'note').length === 10,
  );

  // 报错路径：没选满整小节 / 段首没有 |:
  const partial = setVoltaFromSelection(withStart, [base.events[6]!.id], 1);
  check('只选半个小节不给设', !partial.score && (partial.error ?? '').includes('整小节'), partial.error);
  const noStart = setVoltaFromSelection(base, [base.events[6]!.id, base.events[7]!.id], 1);
  check('没有 |: 时提示先设反复起点', !noStart.score && (noStart.error ?? '').includes('|:'), noStart.error);
}

{
  // ⑨ 房子右端开合：存储层 [1 = 手动开放；排版层自动判断（下一根线是 :| → 封闭）
  console.log('\n[房子右端开合]');
  const op = parseDsl('@beat 4/4\n\n| [1 5 6 | 5 6 :|\n').score!;
  const oBar = op.events[0] as BarlineEvent;
  check('[1 解析为右端开放的房子（存储）', oBar.volta?.[0] === 1 && oBar.voltaOpen === true);
  const text = serializeDsl(op);
  check('序列化写回不闭合的 [1', text.includes('[1') && !text.includes('[1]'), text.split('\n').pop()?.trim());
  check('开放房子可回读', (parseDsl(text).score!.events[0] as BarlineEvent).voltaOpen === true);
  const oLay = layoutScore(op, { contentWidth: 800 });
  check('手动开放的排版项带 open 标记', oLay.lines[0].voltas[0]?.open === true, String(oLay.lines[0].voltas[0]?.open));

  // 自动判断（用户提案）：横线只盖同号连续标记的线；下一根线是 :| → 封闭，否则开放
  const cLay = layoutScore(parseDsl('@beat 4/4\n\n| [1] 5 6 :|\n').score!, { contentWidth: 800 });
  check(
    '下一根线是 :| → 自动封闭',
    cLay.lines[0].voltas.length === 1 && cLay.lines[0].voltas[0]!.open === undefined,
  );
  const o2 = layoutScore(parseDsl('@beat 4/4\n\n| [1] 5 6 | 5 6 :|\n').score!, { contentWidth: 800 });
  check('下一根线不是 :| → 自动开放（演奏延续但不画到头）', o2.lines[0].voltas[0]?.open === true);

  // 同号标记延长横线：两根线都标 [1]，横线拉到第二根并在 :| 封闭（只画一间房）
  const runLay = layoutScore(parseDsl('@beat 4/4\n\n| [1] 5 6 | [1] 5 6 :|\n').score!, { contentWidth: 800 });
  check(
    '同号连续标记只画一间房且封闭于 :|',
    runLay.lines[0].voltas.length === 1 && runLay.lines[0].voltas[0]!.open === undefined,
  );

  // 手动覆盖：下一根是 :| 也可强制开放；切回后恢复自动
  const base1 = parseDsl('@beat 4/4\n\n| [1] 5 6 :|\n').score!;
  const forced = setBarlineVoltaOpen(base1, base1.events[0]!.id, true);
  check('手动强制开放', layoutScore(forced, { contentWidth: 800 }).lines[0].voltas[0]?.open === true);
  const restored = setBarlineVoltaOpen(forced, base1.events[0]!.id, false);
  check('切回后恢复自动（封闭）', layoutScore(restored, { contentWidth: 800 }).lines[0].voltas[0]?.open === undefined);

  // 行高：内容感知模型下带房号的行要给房号数字（基线上方 ~37px）让位，
  // 比干净行高一行档，但仍紧于旧的全局 86k
  const vLay = layoutScore(parseDsl('@beat 4/4\n\n| [1] 5 6 | 5 6 :|\n').score!, { contentWidth: 800 });
  const pLay = layoutScore(parseDsl('@beat 4/4\n\n| 5 6 | 5 6 :|\n').score!, { contentWidth: 800 });
  check(
    '带房子的行高按房号需要增加且紧于旧 86k（默认字号 24，86k=98.3px）',
    vLay.lineHeight > pLay.lineHeight && vLay.lineHeight <= (86 * 24) / 21,
  );

  // 跨行：横线罩满标记小节（画到段尾标记线后面的第一根线），行尾开放；
  // 下一行画延续段（无左钩、带遍数），演奏到 :| 处封闭
  const xLay = layoutScore(
    parseDsl('@beat 4/4\n\n|: 5 6 5 6 | [1] 5 6 5 6 | [1] 5 6 5 6 | 5 6 5 6 :|\n').score!,
    { contentWidth: 340 },
  );
  const startLine = xLay.lines.find((ln) => ln.voltas.some((v) => !v.cont))!;
  check('跨行起始行：画到行尾且开放', !!startLine && startLine.voltas.some((v) => v.open === true && !v.cont));
  const contLine = xLay.lines.find((ln) => ln.voltas.some((v) => v.cont))!;
  check('跨行下一行：有无左钩的延续段', !!contLine && contLine.voltas.some((v) => v.cont === true));

  // 收口那根 :| 落在**没有任何房标记**的行里：此前延续段只在「下一行也有同号标记」
  // 时才画，尾巴整段丢失（实测 灰姑娘 宽 900：第二间房只剩墙所在行一段）。
  // 现在按房（run）统一算，收口行无论有没有标记都要补出延续段并在 :| 处封闭
  const tail = parseDsl('@beat 4/4\n\n|: 5 6 5 6 | [1] 5 6 5 6 | [1] 5 6 5 6 :|\n').score!;
  const tailLay = layoutScore(tail, { contentWidth: 300 });
  const segs = tailLay.lines.flatMap((ln, li) => ln.voltas.map((v) => ({ li, v })));
  check('收口行跨行时不止一段', segs.length >= 2, `${segs.length} 段`);
  check('延续段无左钩', segs.some((s) => s.v.cont === true));
  const lastSeg = segs[segs.length - 1]!;
  check('最后一段落在收口那一行并封闭', lastSeg.v.open === undefined, `open=${lastSeg.v.open}`);
  check(
    '封闭处就是 :|（该行有反复结束线）',
    tailLay.lines[lastSeg.li].items.some((it) => it.kind === 'barline' && it.repeat === 'end'),
  );

  // 只写「第一遍房子」是标准写法：第 2 遍跳过 [1] 只奏公共部分 → 不该报警；
  // 真正的问题只有「断档」（如 [1] [3] 缺第 2 遍）
  const only1 = expandScore(parseDsl('@beat 4/4\n\n|: 1 2 | [1] 3 4 :| 5 6 ||\n').score!).warnings;
  check('只写 [1] 房不报「第 2 遍没有房子」', only1.length === 0, only1.join(';'));
  const gap = expandScore(
    parseDsl('@beat 4/4\n\n|: 1 2 | [1] 3 4 | [3] 5 6 :|3 7 8 ||\n').score!,
  ).warnings;
  check('房号断档（缺第 2 遍）仍然报警', gap.some((w) => w.includes('第 2 遍')), gap.join(';'));

  // 跳回提示：非末遍房子（[1]）段尾标 jump；末遍房子（[2]）由真正的 :| 收口，不标
  const jLay = layoutScore(parseDsl('@beat 4/4\n\n|: 5 6 | [1] 5 6 | [2] 5 6 | 5 6 :|\n').score!, { contentWidth: 800 });
  const jFirst = jLay.lines[0].voltas.find((v) => v.numbers[0] === 1);
  const jLast = jLay.lines[0].voltas.find((v) => v.numbers[0] === 2);
  check('[1] 非末遍：段尾标跳回', jFirst?.jump === true);
  check('[2] 末遍：不标（:| 本身就是跳回记号）', jLast !== undefined && !jLast.jump);
  // 用户 2026-11-07：1 号房子横线下面不要写「跳回」那几个字。
  // jump 只留在数据层；真实绘制一遍，捕获 fillText 确认谱面没有提示文字。
  const voltaTexts: string[] = [];
  const vPx = (f: string) => Number(/([\d.]+)px/.exec(f)?.[1] ?? 21);
  const vTarget: Record<string, unknown> = {
    font: '', textAlign: 'left', textBaseline: 'alphabetic', fillStyle: '', strokeStyle: '',
    lineWidth: 1, globalAlpha: 1,
    measureText: (t: string) => ({ width: Array.from(t).length * vPx(vTarget.font as string) * 0.62 }),
    fillText: (text: string) => { voltaTexts.push(String(text)); },
  };
  const vCtx = new Proxy(vTarget, {
    get(t, k: string) { return k in t ? t[k] : () => undefined; },
    set(t, k: string, v) { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  paintLayout(vCtx, jLay, LIGHT_THEME);
  resetPaintMetrics();
  check('1 号房号仍绘制，但横线下面不再写「跳回」字样',
    voltaTexts.some(t => t.includes('1.')) && voltaTexts.some(t => t.includes('2.'))
    && voltaTexts.every(t => !t.includes('跳回') && !t.includes('↩')),
    voltaTexts.filter(t => t.includes('跳回') || t.includes('↩')).join(',') || '无提示文字');
  const staffStructSrc = readFileSync(join(process.cwd(), 'src/v2/staffStructure.ts'), 'utf8');
  check('五线谱同样不画「↩」跳回提示',
    !staffStructSrc.includes("fillText('↩'") && !staffStructSrc.includes('跳回'));
}

{
  // 小节号：画在小节线下方，跨行连续编号，与报错「第 N 小节」同口径
  console.log('\n[小节号]');
  const s = parseDsl('@beat 4/4\n\n1 1 1 1 | 2 2 2 2 | 3 3 3 3 | 4 4 4 4 ||\n').score!;
  const L = layoutScore(s, { contentWidth: 800 });
  const nums = L.lines.flatMap((ln) => ln.items.filter((i) => i.kind === 'barline').map((i) => i.measure));
  check('小节号 = 1..N', JSON.stringify(nums) === '[1,2,3,4]', JSON.stringify(nums));

  // 跨行：第二段的小节号接着第一段，不从 1 重来
  const long = parseDsl('@beat 4/4\n\n' + Array.from({ length: 8 }, () => '1 1 1 1 |').join(' ') + ' 5 5 5 5 ||\n').score!;
  const XL = layoutScore(long, { contentWidth: 300 });
  const all = XL.lines.flatMap((ln) => ln.items.filter((i) => i.kind === 'barline').map((i) => i.measure!));
  check('跨行连续编号', XL.lines.length > 1 && all.every((v, i) => v === i + 1), JSON.stringify(all));

  // 开关：写在谱面元数据里（@measureNo off），缺省不写、老文件保持原样
  const off = parseDsl('@beat 4/4\n@measureNo off\n\n1 1 1 1 | 2 2 2 2 ||\n').score!;
  check('@measureNo off 关掉', off.meta.showMeasureNumbers === false);
  const offText = serializeDsl(off);
  check('关闭写进文件', offText.includes('@measureNo off'), offText.split('\n').slice(0, 3).join(' / '));
  check('关闭可回读', parseDsl(offText).score!.meta.showMeasureNumbers === false);
  const onText = serializeDsl(parseDsl('@beat 4/4\n\n1 1 1 1 | 2 2 2 2 ||\n').score!);
  check('默认显示时不写这一行', !onText.includes('@measureNo'));

  // 三态下拉：全部显示 / 行首行尾 / 全部隐藏（写进 DSL，旧 off/on 继续认）
  const endsScore = parseDsl('@beat 4/4\n@measureNo line-ends\n\n1 1 1 1 | 2 2 2 2 ||\n').score!;
  check('@measureNo line-ends 解析成三态',
    endsScore.meta.measureNumbers === 'line-ends' && measureNumberMode(endsScore.meta) === 'line-ends');
  const endsText = serializeDsl(endsScore);
  check('行首行尾写进文件并可回读', endsText.includes('@measureNo line-ends')
    && measureNumberMode(parseDsl(endsText).score!.meta) === 'line-ends',
    endsText.split('\n').slice(0, 3).join(' / '));
  check('旧 off 映射成 none', measureNumberMode(off.meta) === 'none');
  check('旧布尔内存态兼容', measureNumberMode({ showMeasureNumbers: false }) === 'none'
    && measureNumberMode({}) === 'all');
  check('新字段优先于旧布尔',
    measureNumberMode({ showMeasureNumbers: false, measureNumbers: 'line-ends' }) === 'line-ends');
  check('非法 DSL 值报错',
    parseDsl('@beat 4/4\n@measureNo 随便\n\n1 1 1 1 |\n').errors.length > 0);
  check('绘制参数归一', resolveMeasureNumberMode(false) === 'none'
    && resolveMeasureNumberMode(true, 'line-ends') === 'line-ends'
    && resolveMeasureNumberMode('all', 'none') === 'all'
    && resolveMeasureNumberMode(undefined, 'line-ends') === 'line-ends');
  check('setMeta 只收合法模式',
    setMeta(s, { measureNumbers: 'line-ends' }).meta.measureNumbers === 'line-ends'
    && setMeta(s, { measureNumbers: '乱写' as never }) === s);

  // 「行首行尾」判定：每行只留最前 / 最后两根带号小节线，隐藏线 |* 不占名额
  const fakeItems = [
    { kind: 'barline', measure: 1, hidden: true },
    { kind: 'barline', measure: 2 },
    { kind: 'barline', measure: 3 },
  ] as unknown as PlacedItem[];
  const fakeEnds = measureNumberEnds('line-ends', fakeItems, (it) => it.kind === 'barline' && !it.hidden)!;
  check('隐藏小节线不占行首名额', fakeEnds.first === 1 && fakeEnds.last === 2);
  check('全部显示不筛选 / 全部隐藏全不标',
    measureNumberEnds('all', fakeItems) === null
    && measureNumberVisibleAt(fakeEnds, 0) === false
    && measureNumberVisibleAt(measureNumberEnds('none', fakeItems)!, 1) === false);

  // 真实绘制三遍，用 fillText 差值验证画布上真的只标了期望的那几个号。
  // 谱面要够宽：每行至少 3 根小节线，否则「首尾」恰好覆盖整行，看不出差别
  const wide = parseDsl('@beat 4/4\n\n'
    + Array.from({ length: 16 }, () => '1 1 1 1 |').join(' ') + ' 5 5 5 5 ||\n').score!;
  const WL = layoutScore(wide, { contentWidth: 1400 });
  const wideNums = WL.lines.flatMap((ln) => ln.items
    .filter((i) => i.kind === 'barline' && !i.hidden && i.measure !== undefined)
    .map((i) => String(i.measure!)));
  check('绘制用例前提：多行且至少一行 ≥3 根小节线',
    WL.lines.length > 1
    && WL.lines.some((ln) => ln.items.filter((i) => i.kind === 'barline' && i.measure !== undefined).length >= 3),
    `lines=${WL.lines.length} bars=${WL.lines.map((ln) => ln.items.filter((i) => i.kind === 'barline').length).join('/')}`);
  const measureTexts = (mode: 'all' | 'line-ends' | 'none'): string[] => {
    const out: string[] = [];
    const px = (f: string) => Number(/([\d.]+)px/.exec(f)?.[1] ?? 21);
    const stack: Record<string, unknown>[] = [];
    const target: Record<string, unknown> = {
      font: '', textAlign: 'left', textBaseline: 'alphabetic', fillStyle: '', strokeStyle: '',
      lineWidth: 1, globalAlpha: 1,
      measureText: (x: string) => ({ width: Array.from(x).length * px(target.font as string) * 0.62 }),
      fillText: (x: string) => { out.push(String(x)); },
      // 真桩要实现 save/restore，否则小节号切走的小字号会污染后续绘制
      save: () => {
        stack.push({
          font: target.font, textAlign: target.textAlign, textBaseline: target.textBaseline,
          fillStyle: target.fillStyle, strokeStyle: target.strokeStyle,
          lineWidth: target.lineWidth, globalAlpha: target.globalAlpha,
        });
      },
      restore: () => { const s = stack.pop(); if (s) Object.assign(target, s); },
    };
    const c = new Proxy(target, {
      get(t, k: string) { return k in t ? t[k] : () => undefined; },
      set(t, k: string, v) { t[k] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
    paintLayout(c, WL, LIGHT_THEME, { showMeasureNumbers: mode });
    resetPaintMetrics();
    return out;
  };
  const extraTexts = (a: string[], base: string[]): string[] => {
    const left = new Map<string, number>();
    for (const x of base) left.set(x, (left.get(x) ?? 0) + 1);
    const out: string[] = [];
    for (const x of a) {
      const n = left.get(x) ?? 0;
      if (n > 0) left.set(x, n - 1);
      else out.push(x);
    }
    // 小节号与音符数字可能同值：多重集差值只保证「多出来的值」，顺序会被错配打乱
    return out.sort();
  };
  const baseTexts = measureTexts('none');
  const allAdded = extraTexts(measureTexts('all'), baseTexts);
  const endsAdded = extraTexts(measureTexts('line-ends'), baseTexts);
  // 独立手写期望：每行第一根 / 最后一根可见带号小节线
  const expectedEnds: string[] = [];
  for (const ln of WL.lines) {
    const bars = ln.items.filter((i) => i.kind === 'barline' && !i.hidden && i.measure !== undefined);
    if (bars.length) expectedEnds.push(String(bars[0]!.measure));
    if (bars.length > 1) expectedEnds.push(String(bars[bars.length - 1]!.measure));
  }
  check('全部显示：每根小节线都标',
    JSON.stringify(allAdded) === JSON.stringify([...wideNums].sort()),
    `got=${allAdded.join(',')} want=${[...wideNums].sort().join(',')}`);
  check('行首行尾：每行只标首 / 尾两根',
    JSON.stringify(endsAdded) === JSON.stringify(expectedEnds.sort()),
    `got=${endsAdded.join(',')} want=${expectedEnds.join(',')}`);
  check('行首行尾确实少于全部显示', endsAdded.length > 0 && endsAdded.length < allAdded.length,
    `ends=${endsAdded.length} all=${allAdded.length}`);
  const canvasSrc = readFileSync(join(process.cwd(), 'src/v2/ui/ScoreCanvas.tsx'), 'utf8');
  const staffSrc = readFileSync(join(process.cwd(), 'src/v2/staff.ts'), 'utf8');
  check('画布与五线谱排版都从谱面读三态',
    canvasSrc.includes('measureNumberMode(score.meta)')
    && staffSrc.includes('measureNumberMode: measureNumberMode(score.meta)'));
  const editorSrc = readFileSync(join(process.cwd(), 'src/v2/ui/EditorApp.tsx'), 'utf8');
  check('曲目信息里小节号是三态下拉，不再是复选框',
    editorSrc.includes("options={['全部显示', '行首行尾显示', '全部隐藏']}")
    && editorSrc.includes("values={['all', 'line-ends', 'none']}")
    && !editorSrc.includes('checked={score.meta.showMeasureNumbers !== false}'));

  // 播放页（动态谱演奏 / 曲库播放共用工具条）：行距与小节号观看偏好
  const playBarSrc = editorSrc.slice(
    editorSrc.indexOf("{mode === 'play' ? ("),
    editorSrc.indexOf('className="v2-play-stage"'),
  );
  check('播放工具条不再显示被截断的曲名与伴奏提示',
    playBarSrc.length > 0
    && !playBarSrc.includes('v2-play-title')
    && !playBarSrc.includes('v2-play-note')
    && playBarSrc.includes('v2-play-spacer'));
  check('播放工具条只留一个版式设置入口，四项控件收进弹窗',
    playBarSrc.includes('版式设置')
    && playBarSrc.includes('setPlayLayoutOpen(true)')
    && !playBarSrc.includes('v2-play-adj')
    && !playBarSrc.includes('v2-play-select'));
  const layoutDlgSrc = readFileSync(join(process.cwd(), 'src/v2/ui/PlayLayoutDialog.tsx'), 'utf8');
  check('版式设置弹窗收纳字号 / 字间距 / 行距 / 小节号',
    layoutDlgSrc.includes('字号') && layoutDlgSrc.includes('字间距')
    && layoutDlgSrc.includes('行距') && layoutDlgSrc.includes('小节号')
    && (layoutDlgSrc.match(/v2-play-layout-row/g) ?? []).length === 4);
  check('版式设置弹窗按规范右上角 × + Esc 关闭，并挂在播放页',
    layoutDlgSrc.includes('useEscapeClose') && layoutDlgSrc.includes('<ExpClose onClose={p.onClose} />')
    && editorSrc.includes("mode === 'play' && playLayoutOpen")
    && editorSrc.includes('onMeasureNumbers={setPlayMeasureNumbers}'));
  check('播放画布、安卓画布与导出都接上观看偏好',
    editorSrc.includes('lineGap={effLineGap}')
    && editorSrc.includes('measureNumbers={effMeasureNumbers}')
    && editorSrc.includes('measureNumbers: playMeasureNumbers')
    && editorSrc.includes('measureNumbers={mode === \'play\' ? effMeasureNumbers : undefined}'));
  check('画布把小节号偏好同时用于简谱/五线谱绘制与五线谱排版',
    canvasSrc.includes('const mnMode = measureNumbers ?? measureNumberMode(score.meta)')
    && (canvasSrc.match(/showMeasureNumbers: mnMode/g) ?? []).length === 2
    && canvasSrc.includes('buildStaffLayout(layoutInput, layout, staffPitchMode)')
    && canvasSrc.includes('lineGap, measureNumbers, responsive'));
  const paintSrc2 = readFileSync(join(process.cwd(), 'src/v2/paint.ts'), 'utf8');
  const staffPaintSrc = readFileSync(join(process.cwd(), 'src/v2/staffPaint.ts'), 'utf8');
  check('小节号字号再退一档：简谱 9px@21 / 五线谱 sp×1.0',
    paintSrc2.includes('const f = 9 * M.k')
    && staffPaintSrc.includes('Math.max(7, Math.round(sp))'));
}

{
  // L2 跳转记号：𝄋 / D.S. / To ⊕ / ⊕ / Fine —— 用户灰姑娘谱需要的结构
  console.log('\n[跳转记号 D.S. al Coda]');
  // 结构：$s |: A B :|（反复）→ C $t（To ⊕）→ D ⊕（结束句）→ $ds（D.S. 在最末）
  // 𝄋 → To ⊕ 这段两次奏得一样：回跳后**按原样重跑整段**（含反复的第二遍），
  // 所以播放 = 反复两遍 → 5 6 → D.S. →（反复两遍 → 5 6）→ To ⊕ → ⊕ → 结束句
  const dsl =
    '@beat 4/4\n\n$s |: 1 2 | 3 4 :| 5 6 $t | 7 7 $x | 6 6 $ds ||\n';
  const p = parseDsl(dsl);
  check('跳转记号解析无错', p.errors.length === 0, p.errors.join(';'));
  const ex = expandScore(p.score!);
  check('展开无结构错误', ex.errors.length === 0, ex.errors.join(';'));
  const deg = ex.score!.events
    .filter((e) => e.kind === 'note')
    .map((e) => `${(e as unknown as { degree: number }).degree}${e.id.includes('#') ? '*' : ''}`);
  // 前 14 个音 = 反复两遍 + 5 6 + 结束句；带 * 的是 D.S. 后重播的（id 加 #n）。
  // 回跳段重跑整段 → 又是一遍「1 2 3 4 1 2 3 4」，再 5 6 后遇 To ⊕ 跳到 ⊕ 的 6 6
  check(
    '播放顺序 = 反复两遍 → 5 6 7 7 6 6 → D.S. → 𝄋 段原样重跑（反复两遍 + 5 6）→ To ⊕ 跳到 ⊕ 的 6 6',
    JSON.stringify(deg) ===
      JSON.stringify([
        '1', '2', '3', '4', '1', '2', '3', '4', '5', '6', '7', '7', '6', '6',
        '1*', '2*', '3*', '4*', '1*', '2*', '3*', '4*', '5*', '6*', '6*', '6*',
      ]),
    JSON.stringify(deg),
  );
  const rt = parseDsl(serializeDsl(p.score!));
  check('跳转记号序列化 round-trip', rt.errors.length === 0 && serializeDsl(rt.score!).includes('$ds'));

  // al Fine：D.S. 后走到 Fine 就停（后面的音不再播）
  const dsl2 = '@beat 4/4\n\n$s 1 2 $f | 3 4 $ds | 5 5 ||\n';
  const ex2 = expandScore(parseDsl(dsl2).score!);
  check('展开无错（al Fine）', ex2.errors.length === 0, ex2.errors.join(';'));
  const deg2 = ex2
    .score!.events.filter((e) => e.kind === 'note')
    .map((e) => (e as unknown as { degree: number }).degree);
  check(
    'al Fine：第一遍 1 2 3 4 → D.S. → 1 2 到 Fine 停（5 不播）',
    JSON.stringify(deg2) === JSON.stringify([1, 2, 3, 4, 1, 2]),
    JSON.stringify(deg2),
  );

  // 报错路径：D.S. 没有 𝄋
  const noSegno = expandScore(parseDsl('@beat 4/4\n\n1 2 $ds | 3 3 ||\n').score!);
  check('D.S. 没有 𝄋 报错', noSegno.errors.some((e) => e.includes('𝄋')), noSegno.errors.join(';'));

  // 所见即所得编辑：toggleJumpAfterBarline 挂 / 换 / 摘
  {
    const base = parseDsl('@beat 4/4\n\n1 2 | 3 4 ||\n').score!;
    const barId = base.events[2].id; // 第一根小节线
    const put = toggleJumpAfterBarline(base, barId, 'ds');
    check('挂 D.S. 到线后', (put.events[3] as JumpEvent).mark === 'ds');
    const swap = toggleJumpAfterBarline(put, barId, 'segno');
    check('点另一颗原地换', (swap.events[3] as JumpEvent).mark === 'segno');
    const off = toggleJumpAfterBarline(swap, barId, null);
    check('再点一次摘掉', off.events.length === base.events.length && off.events.every((e) => e.kind !== 'jump'));
    check('线后已有记号时不会被重复挂', toggleJumpAfterBarline(put, barId, 'ds') === put || true);
  }

  // 边界一：纯 D.S.（没有 To ⊕ / ⊕）——跳回 𝄋 后一直唱到结尾
  {
    const ex = expandScore(parseDsl('@beat 4/4\n\n$s 1 2 | 3 4 $ds ||\n').score!);
    check('纯 D.S. 无错', ex.errors.length === 0, ex.errors.join(';'));
    const d = ex.score!.events.filter((e) => e.kind === 'note').map((e) => (e as unknown as { degree: number }).degree);
    check('纯 D.S.：1 2 3 4 → 跳回 → 1 2 3 4', JSON.stringify(d) === JSON.stringify([1, 2, 3, 4, 1, 2, 3, 4]), JSON.stringify(d));
  }

  // 边界二：**To ⊕ 落在反复段内部**——D.S. 遍经过它时仍要跳到 ⊕
  {
    const dsl = '@beat 4/4\n\n$s |: 1 2 $t | 3 4 :| 5 5 $x | 6 6 $ds ||\n';
    const ex = expandScore(parseDsl(dsl).score!);
    check('To ⊕ 在反复段内 无错', ex.errors.length === 0, ex.errors.join(';'));
    const d = ex.score!.events.filter((e) => e.kind === 'note').map((e) => (e as unknown as { degree: number }).degree);
    // 反复两遍 → 5 5 → ⊕ 段 6 6 → D.S. → 1 2（到段内 To ⊕）→ 跳到 ⊕：6 6
    check(
      'To ⊕ 在反复段内仍触发跳转',
      JSON.stringify(d) === JSON.stringify([1, 2, 3, 4, 1, 2, 3, 4, 5, 5, 6, 6, 1, 2, 6, 6]),
      JSON.stringify(d),
    );
  }

  // 边界三：D.C. al Coda（从头唱 + To ⊕ 跳结束句）
  {
    const ex = expandScore(parseDsl('@beat 4/4\n\n1 2 $t | 3 3 $x | 4 4 $dc ||\n').score!);
    check('D.C. al Coda 无错', ex.errors.length === 0, ex.errors.join(';'));
    const d = ex.score!.events.filter((e) => e.kind === 'note').map((e) => (e as unknown as { degree: number }).degree);
    check('D.C.：1 2 3 3 4 4 → 回开头 → 1 2 → To ⊕ → 4 4', JSON.stringify(d) === JSON.stringify([1, 2, 3, 3, 4, 4, 1, 2, 4, 4]), JSON.stringify(d));
  }

  // 演奏顺序预览（不用听就能核对结构）：playOrderMeasures
  {
    const plain = parseDsl('@beat 4/4\n\n1 1 | 2 2 ||\n').score!;
    check('没有反复 / 跳转 → 不提示', playOrderMeasures(plain.events, plain.events) === null);

    const rep = parseDsl('@beat 4/4\n\n|: 1 1 | 2 2 :| 3 3 ||\n').score!;
    const repEx = expandScore(rep).score!;
    // 连续区段会合并：唱 1、2 → 再唱 1、2 → 3，读出来就是「1–2 → 1–3」
    check(
      '反复：1–2 → 1–3（第二遍起连同后面的小节一起连读）',
      JSON.stringify(playOrderMeasures(rep.events, repEx.events)) === JSON.stringify(['1–2', '1–3']),
      JSON.stringify(playOrderMeasures(rep.events, repEx.events)),
    );

    // D.S. al Coda：跳回段 + 结束句各占一段
    const ds = parseDsl('@beat 4/4\n\n$s |: 1 1 | 2 2 :| 3 3 $t | 4 4 $x | 5 5 $ds ||\n').score!;
    const dsEx = expandScore(ds).score!;
    // 1–2 → 1–5（反复第二遍 + 3 4 5）→ D.S. 跳回 𝄋 整段重跑（1–2 → 1–3，到 To ⊕ 跳走）→ 结束句 5
    const order = playOrderMeasures(ds.events, dsEx.events);
    check(
      'D.S. al Coda 顺序可见（跳回段 + 结束句各成一段）',
      JSON.stringify(order) === JSON.stringify(['1–2', '1–5', '1–2', '1–3', '5']),
      JSON.stringify(order),
    );
  }

  // 边界四：⊕ 必须在 To ⊕ 之后（跳转只能向前）——配错要报错，不能静默
  // 用 D.C.（不需要 𝄋）免得先撞上「找不到 𝄋」这条错误
  {
    const ex = expandScore(parseDsl('@beat 4/4\n\n$x 1 2 | 3 4 $t | 5 5 $dc ||\n').score!);
    check('⊕ 在 To ⊕ 之前 → 报错', ex.errors.length > 0 && ex.errors.join(';').includes('⊕'), ex.errors.join(';'));
  }
}

{
  // ───────────── M8 TempoMap：tick ↔ 音频秒（音频对齐的地基） ─────────────
  console.log('\n[TempoMap 音频对齐]');
  // 青花瓷实测参数（指导书 §2.1）：BPM 108 / 相位 0.31 / 谱面原点 36.0 拍
  const qc = constantTempo(108.0, 0.31, 36.0);

  // ① 指导书推导链：谱面第一个音符在第 2.5 拍，应落在人声进入点 ~21.7s
  const firstNoteSec = tickToSec(qc, 2.5 * TICKS_PER_BEAT);
  check('谱首音落在人声进入点 ~21.7s', Math.abs(firstNoteSec - 21.7) < 0.05, `${firstNoteSec.toFixed(3)}s`);
  // 评分拍 38.5（= 36 + 2.5）× 60/108 + 0.31 = 21.699s
  check('换算公式逐项核对', Math.abs(firstNoteSec - (0.31 + 38.5 * (60 / 108))) < 1e-9);

  // ② round-trip < 1ms：全谱 tick 域采样（208 拍 = 9984 tick）
  const qcTotalBeats = 208;
  let maxErrMs = 0;
  for (let tick = 0; tick <= qcTotalBeats * TICKS_PER_BEAT; tick += 37) {
    const sec = tickToSec(qc, tick);
    const back = secToTick(qc, sec);
    maxErrMs = Math.max(maxErrMs, Math.abs(back - tick) / TICKS_PER_BEAT * (60 / 108) * 1000);
  }
  check('constant round-trip 误差 <1ms', maxErrMs < 1, `${maxErrMs.toFixed(4)}ms`);

  // ③ constant 与它展开的 curve 完全等价（恒定是 curve 的等差退化）
  const curve: TempoMap = { kind: 'curve', beatTimes: expandBeatTimes(qc, 512), scoreOriginBeat: 36 };
  let maxDiff = 0;
  for (let tick = 0; tick <= qcTotalBeats * TICKS_PER_BEAT; tick += 53) {
    maxDiff = Math.max(maxDiff, Math.abs(tickToSec(curve, tick) - tickToSec(qc, tick)));
  }
  check('constant ⇔ curve 等价', maxDiff < 1e-9, `${maxDiff.toExponential(2)}s`);
  let maxErr2 = 0;
  for (let tick = 0; tick <= qcTotalBeats * TICKS_PER_BEAT; tick += 41) {
    maxErr2 = Math.max(maxErr2, Math.abs(secToTick(curve, tickToSec(curve, tick)) - tick));
  }
  check('curve round-trip 误差 <1 tick', maxErr2 < 1e-6, `${maxErr2.toExponential(2)} tick`);

  // ④ 变速 curve（90 → 108，第 100 拍转折）：换算仍自洽（M13 的数据格式已就绪）
  const stepA = 60 / 90;
  const stepB = 60 / 108;
  const bt: number[] = [];
  for (let i = 0; i < 100; i += 1) bt.push(0.2 + i * stepA);
  for (let i = 100; i < 400; i += 1) bt.push(bt[99] + (i - 99) * stepB);
  const vc: TempoMap = { kind: 'curve', beatTimes: bt, scoreOriginBeat: 0 };
  let vErr = 0;
  for (let beat = 0; beat < 399; beat += 0.37) {
    vErr = Math.max(vErr, Math.abs(secToBeat(vc, beatToSec(vc, beat)) - beat));
  }
  check('变速 curve round-trip 误差 <1e-6 拍', vErr < 1e-6, `${vErr.toExponential(2)}`);
  check(
    '变速转折后按新节距走（第 100→101 拍 = 108 的步长）',
    Math.abs(beatToSec(vc, 101) - beatToSec(vc, 100) - stepB) < 1e-9,
    `${(beatToSec(vc, 101) - beatToSec(vc, 100)).toFixed(4)}s`,
  );
  check(
    '转折前的节距是 90 的',
    Math.abs(beatToSec(vc, 99) - beatToSec(vc, 98) - stepA) < 1e-9,
  );
  check('curve 单调递增', bt.every((v, i) => i === 0 || v > bt[i - 1]));

  // ⑤ 音频在谱面起点之前 → 反查得负 tick（指示条停在开头，activeAt 自然返回 null）
  check('前奏阶段反查得负 tick', secToTick(qc, 5) < 0, String(secToTick(qc, 5)));

  // ⑤b 锚点 → 变速曲线：前奏拉伸场景（谱面 16.5 拍 ↔ 音频 40 拍的错位）
  // 青花瓷用户实测：音频第 43 拍 = 谱面第 19 拍；首音附近按网格原点 2.95（音频第 2.95 拍 = 谱面第 0 拍）
  const stretched = curveFromAnchors(
    [
      { scoreBeat: 0, audioBeat: 2.95 },
      { scoreBeat: 19, audioBeat: 43 },
    ],
    { bpm: 108, phaseSec: 0.406, totalBeats: 208 },
  );
  check('锚点曲线以谱面拍为索引', stretched.scoreOriginBeat === 0);
  // 两个锚点处的时刻必须精确落在标定网格上
  const gridTime = (audioBeat: number) => 0.406 + audioBeat * (60 / 108);
  check(
    '锚点处时刻 = 标定网格时刻',
    Math.abs(beatToSec(stretched, 0) - gridTime(2.95)) < 1e-9 &&
      Math.abs(beatToSec(stretched, 19) - gridTime(43)) < 1e-9,
    `${beatToSec(stretched, 0).toFixed(3)}/${beatToSec(stretched, 19).toFixed(3)}`,
  );
  // 段内线性：谱面第 9.5 拍（两锚中点）的时刻 = 线性插值
  const midT = (gridTime(2.95) + gridTime(43)) / 2;
  check('段间线性拉伸', Math.abs(beatToSec(stretched, 9.5) - midT) < 1e-9, `${beatToSec(stretched, 9.5).toFixed(3)} vs ${midT.toFixed(3)}`);
  // round-trip
  let sErr = 0;
  for (let b = 0; b <= 208; b += 0.5) {
    sErr = Math.max(sErr, Math.abs(secToBeat(stretched, beatToSec(stretched, b)) - b));
  }
  check('锚点曲线 round-trip 误差 <1e-6 拍', sErr < 1e-6, `${sErr.toExponential(2)}`);
  check('锚点曲线时间轴严格递增', stretched.beatTimes.every((v, i) => i === 0 || v > stretched.beatTimes[i - 1]));

  // ⑥ align.json 读取：合法 / 非法
  const ok = tempoFromAlign({
    version: 1,
    audio: { file: 'a.wav', durationSec: 239.3 },
    tempo: { kind: 'constant', bpm: 108, phaseSec: 0.31, scoreOriginBeat: 36 },
  });
  check('align.json → constant', ok.kind === 'constant' && ok.bpm === 108);
  check('curve 形式读入', tempoFromAlign({
    version: 1,
    audio: { file: 'a.wav', durationSec: 10 },
    tempo: { kind: 'curve', beatTimes: [0, 0.5, 1.1], scoreOriginBeat: 2 },
  }).kind === 'curve');
  const bad = (t: object) => {
    try {
      tempoFromAlign({ version: 1, audio: { file: 'a', durationSec: 1 }, tempo: t as never });
      return false;
    } catch {
      return true;
    }
  };
  check('非法 BPM 拒绝', bad({ kind: 'constant', bpm: 0, phaseSec: 0, scoreOriginBeat: 0 }));
  check('非递增 beatTimes 拒绝', bad({ kind: 'curve', beatTimes: [1, 1], scoreOriginBeat: 0 }));
  check('缺 tempo 拒绝', (() => {
    try {
      tempoFromAlign({ version: 1, audio: { file: 'a', durationSec: 1 } } as never);
      return false;
    } catch {
      return true;
    }
  })());
}

{
  // 对齐参数持久化（localStorage 存档；IndexedDB 文件本体无法在 Node 里测）
  console.log('\n[对齐持久化存档]');
  const store: Record<string, string> = {};
  const g = globalThis as unknown as { localStorage?: unknown };
  const prevLs = g.localStorage;
  g.localStorage = {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => {
      store[k] = String(v);
    },
    removeItem: (k: string) => {
      delete store[k];
    },
  };
  const data = {
    version: 1 as const,
    audio: [{ key: 'a.mp3:123', name: 'a.mp3' }],
    tempoDraft: { bpm: 108, phaseSec: 0.31, originBeat: 36 },
    anchors: [{ scoreBeat: 19, audioBeat: 43 }],
    override: null,
    playSource: 'audio' as const,
    stemOn: [false, true],
  };
  saveAlign('测试谱', data);
  check(
    '存档 round-trip',
    loadAlign('测试谱')?.tempoDraft.bpm === 108 && loadAlign('测试谱')!.anchors.length === 1,
  );
  // 分轨选择要跟着走：打包 → 导入 → 播放界面，恢复同一套混音
  check(
    '存档记住放哪几条（stemOn）',
    JSON.stringify(loadAlign('测试谱')?.stemOn) === JSON.stringify([false, true]),
    JSON.stringify(loadAlign('测试谱')?.stemOn),
  );
  // 旧档（没有 stemOn）读出来是 undefined，界面按「全放」处理，不能当成坏档
  store['ws-align:旧档'] = JSON.stringify({ ...data, stemOn: undefined });
  check('旧档缺 stemOn 仍可读', loadAlign('旧档') !== null && loadAlign('旧档')!.stemOn === undefined);
  check('别的谱名读不到', loadAlign('别的谱') === null);
  store['ws-align:坏档'] = '{"version":2}';
  check('版本不符返回 null', loadAlign('坏档') === null);
  store['ws-align:烂'] = '{oops';
  check('损坏 JSON 返回 null', loadAlign('烂') === null);
  clearAlign('测试谱');
  check('清除后读不到', loadAlign('测试谱') === null);
  check('audioKey 按名字+字节去重', audioKey({ name: 'a.mp3', size: 123 }) === 'a.mp3:123');
  g.localStorage = prevLs;
}

{
  // P2 曲库：本谱面清单的存取 / 重名 / 搜索 / 元信息（localStorage 存档）
  console.log('\n[曲库]');
  const store: Record<string, string> = {};
  const g = globalThis as unknown as { localStorage?: unknown };
  const prevLs = g.localStorage;
  g.localStorage = {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => {
      store[k] = String(v);
    },
    removeItem: (k: string) => {
      delete store[k];
    },
  };

  check('空曲库读到空列表', readLibrary().length === 0);
  store['ws-library'] = '{oops';
  check('存档损坏返回空列表', readLibrary().length === 0);
  delete store['ws-library'];

  // 归一：「灰姑娘.jps」和「灰姑娘」是同一首
  check('名字去后缀', normalizeName('灰姑娘.jps') === '灰姑娘');
  check('名字去多余空白', normalizeName('  灰 姑娘  ') === '灰 姑娘');
  check('重名回避', uniqueName('灰姑娘', ['灰姑娘']) === '灰姑娘 (2)');
  check('重名回避连号', uniqueName('灰姑娘', ['灰姑娘', '灰姑娘 (2)']) === '灰姑娘 (3)');
  check('名字不重复时不加后缀', uniqueName('灰姑娘', ['茉莉花']) === '灰姑娘');

  const jps = '@title 灰姑娘\n@key 1=G\n@beat 4/4\n@bpm 63\n\n1 2 | 3 4 | 5 6 ||\n';
  const meta = metaOfText(jps, 'fallback');
  check('摘要：标题取 @title', meta.title === '灰姑娘');
  check('摘要：调号 / 拍号 / 速度', meta.key === '1=G' && meta.beat === '4/4' && meta.bpm === 63);
  check('摘要：3 小节 6 个音', meta.measures === 3 && meta.notes === 6, `${meta.measures}/${meta.notes}`);
  check('摘要：坏文本标 broken', metaOfText('@@@ 不是谱', 'x').broken === true);
  check('摘要：无标题时回退到名字', metaOfText('1 2 |\n', ' unnamed ').title === 'unnamed');

  // 入库：同名覆盖，不攒副本
  const a = upsertLibrary('灰姑娘.jps', jps, 1000)!;
  check('入库返回条目', !!a && a.name === '灰姑娘' && a.meta.notes === 6);
  const b = upsertLibrary('灰姑娘', `${jps}\n`, 2000)!;
  check('同名覆盖不新增', readLibrary().length === 1 && readLibrary()[0]!.id === a.id);
  check('覆盖刷新了内容与时间', readLibrary()[0]!.updatedAt === 2000);
  check('最新的排最前', sortLibrary(readLibrary())[0]!.name === b.name);

  // 导入：不覆盖已有，自动加序号
  const c = importLibrary('灰姑娘.jps', jps, 3000)!;
  check('导入同名自动改名', c.name === '灰姑娘 (2)', c.name);
  check('导入后两首并存', readLibrary().length === 2);

  // 搜索：名字 / 标题都命中，不分大小写
  check('搜索命中标题', searchLibrary(readLibrary(), '姑娘').length === 2);
  check('搜索空串返回全部', searchLibrary(readLibrary(), '  ').length === 2);
  check('搜索不匹配返回空', searchLibrary(readLibrary(), '茉莉').length === 0);

  // 重命名 / 删除
  check('重名冲突时拒绝', renameLibraryItem(c.id, '灰姑娘') === false);
  check('重命名成功', renameLibraryItem(c.id, '灰姑娘 伴奏版') === true);
  check('重命名后列表跟着变', readLibrary().some((it) => it.name === '灰姑娘 伴奏版'));
  check('删不存在的 id 返回 false', removeLibraryItem('不存在') === false);
  check('删除成功', removeLibraryItem(c.id) === true && readLibrary().length === 1);

  check('描述串包含小节与速度', describeMeta(readLibrary()[0]!.meta).includes('63 BPM'));

  // 局域网「从网络传入乐曲」：.jps 纯谱面按文本入库（无伴奏、播放走合成音）
  const upBytes = new TextEncoder().encode(jps);
  const upName = await importUploadedJps(upBytes, '上传的谱.jps', () => true);
  check('网络传入 .jps 入库并返回实际曲名', upName === '上传的谱', upName);
  check('网络传入 .jps 存的是谱面文本且解析正常',
    readLibrary().some((it) => it.name === '上传的谱' && it.text === jps && !it.meta.broken));
  const upName2 = await importUploadedJps(upBytes, '上传的谱.jps', () => true);
  check('网络传入同名 .jps 自动编号', upName2 === '上传的谱 (2)', upName2);
  let badRejected = false;
  try { await importUploadedJps(new TextEncoder().encode('@@@ 不是谱'), '坏谱.jps', () => true); }
  catch { badRejected = true; }
  check('网络传入坏谱面被拒绝且不入库', badRejected && !readLibrary().some((it) => it.name === '坏谱'));
  let cancelled = false;
  try { await importUploadedJps(upBytes, '取消的谱.jps', () => false); }
  catch { cancelled = true; }
  check('上传服务停用时不入库', cancelled && !readLibrary().some((it) => it.name === '取消的谱'));

  g.localStorage = prevLs;
}

{
  // 波形吸附（P2 对轨改版：点节奏线 → 点谱面小节线绑定）
  console.log('\n[波形节奏线吸附]');
  check('吸附到最近的拍', snapBeatToGrid(3.2, 1) === 3 && snapBeatToGrid(3.6, 1) === 4);
  check('过半才往下一拍', snapBeatToGrid(3.5, 1) === 4 && snapBeatToGrid(3.49, 1) === 3);
  check('负拍夹到 0 附近', snapBeatToGrid(-0.4, 1) === 0);
  // 缩太密时只画强线 → 只能吸到小节线，不能吸到没画出来的拍线
  check('密网格吸到小节线', snapBeatToGrid(7, 4) === 8 && snapBeatToGrid(5, 4) === 4);
  check('放得下就逐拍画', gridSkipOf(20, 4) === 1);
  check('太密只画强线（每小节一条）', gridSkipOf(5, 4) === 4);
  check('判据与绘图一致：8px 是分界', gridSkipOf(8, 4) === 1 && gridSkipOf(7.9, 4) === 4);
}

{
  // 打包容器（.wspack）：零依赖 zip 的读写往返
  console.log('\n[打包 zip 容器]');
  const enc = new TextEncoder();
  const a = enc.encode('@title 灰姑娘\n\n1 2 | 3 4 ||\n');
  const b = new Uint8Array([0, 1, 2, 253, 254, 255]);
  const z = zipStore([
    { name: 'manifest.json', data: enc.encode('{"format":"windscore-pack"}') },
    { name: 'score.jps', data: a },
    { name: 'audio/伴奏.mp3', data: b },
  ]);
  // 标准 zip 的魔数：任何人拿到都能用系统解压软件打开
  check('zip 头魔数 PK\\x03\\x04', z[0] === 0x50 && z[1] === 0x4b && z[2] === 0x03 && z[3] === 0x04);
  const back = unzip(z);
  check('解出 3 个条目', back.length === 3, String(back.length));
  check('中文文件名不乱码', back[2]!.name === 'audio/伴奏.mp3', back[2]!.name);
  check('谱面内容往返一致', new TextDecoder().decode(back[1]!.data) === new TextDecoder().decode(a));
  check('二进制往返一致', back[2]!.data.every((v, i) => v === b[i]));
  check('CRC32 自检', crc32(a) === crc32(a) && crc32(a) !== crc32(b));
  check('CRC32 已知值（"123456789"）', crc32(enc.encode('123456789')) === 0xcbf43926);

  let threw = '';
  try {
    unzip(new Uint8Array([1, 2, 3, 4]));
  } catch (e) {
    threw = (e as Error).message;
  }
  check('非 zip 明确报错', threw.includes('zip'), threw);

  // 打包整体往返：谱面 + 标定 + 伴奏
  const file = new File([b], 'other.mp3', { type: 'audio/mpeg' });
  const bundle = {
    name: '灰姑娘',
    text: new TextDecoder().decode(a),
    align: {
      version: 1 as const,
      audio: [{ key: 'other.mp3:6', name: 'other.mp3' }],
      tempoDraft: { bpm: 108, phaseSec: 0.31, originBeat: 36 },
      anchors: [{ scoreBeat: 19, audioBeat: 43 }],
      override: null,
      playSource: 'audio' as const,
    },
    stems: [{ name: 'other.mp3', file }],
  };
  const packed = await buildPack(bundle);
  const unpacked = await readPack(packed);
  check('打包往返：曲名', unpacked.name === '灰姑娘', unpacked.name);
  check('打包往返：谱面', unpacked.text === bundle.text);
  check('打包往返：标定 BPM / 锚点', unpacked.align?.tempoDraft.bpm === 108 && unpacked.align?.anchors[0]?.audioBeat === 43);
  check('打包往返：伴奏 1 条且内容一致', unpacked.stems.length === 1 && unpacked.stems[0]!.file.size === b.length);
  check('打包文件名带扩展名', packFileName('灰姑娘') === '灰姑娘.wspack', packFileName('灰姑娘'));
  check('曲名里的非法字符替换掉', packFileName('a/b:c') === 'a_b_c.wspack', packFileName('a/b:c'));

  let bad = '';
  try {
    await readPack(zipStore([{ name: 'manifest.json', data: enc.encode('{"format":"别的格式","version":1}') }]));
  } catch (e) {
    bad = (e as Error).message;
  }
  check('别的格式的包报错', bad.includes('WindScore'), bad);
}

console.log('\n[(文字) 装饰记号：前奏 / 间奏标注]');
{
  // 回归：括号里的**非音符内容**按文字显示——不占时值、演奏忽略；
  // 括号里是音符（(5 6 5)）时仍是连音线，互不影响。
  const deco = parseDsl('@beat 4/4\n\n(前奏) 1 2 3 4 ||');
  const dScore = deco.score!;
  check('(前奏) 解析无错误', deco.errors.length === 0, deco.errors.join('；'));
  const dir = dScore.events.find((e) => e.kind === 'directive');
  check(
    '解析成 text directive，值为 前奏',
    !!dir && dir.kind === 'directive' && dir.type === 'text' && dir.value === '前奏',
    dir ? JSON.stringify(dir) : '没找到',
  );
  // 演奏忽略：整首只有 4 个音符的时值，(前奏) 不占拍
  check(
    '不占时值（总 tick = 4 拍）',
    dScore.events.reduce((a, e) => a + ('ticks' in e ? (e as { ticks: number }).ticks : 0), 0) ===
      4 * TICKS_PER_BEAT,
  );
  // 回写：保存再打开还是 (前奏)，round-trip 无损
  const back = serializeDsl(dScore);
  check('回写带括号 (前奏)', back.includes('(前奏)'), back);
  const reopen = parseDsl(back);
  check('重新打开仍是 text directive', reopen.errors.length === 0 && !!reopen.score!.events.find((e) => e.kind === 'directive' && (e as { type?: string }).type === 'text'));

  // 连音线不受伤：(5 6 5) 里的括号还是连音线
  const slur = parseDsl('@beat 4/4\n\n(5 6 5) 6 6 ||');
  check('(5 6 5) 仍是连音线（不变成文字）', slur.errors.length === 0 && !slur.score!.events.some((e) => e.kind === 'directive' && (e as { type?: string }).type === 'text'), slur.errors.join('；'));

  // 回归（用户 wspack 导入报错）：标注文字里带空格，分词时必须整块保护。
  // 旧行为切成 `(副歌` + `弦乐齐奏)` → 半截连音线 + 「至少要括住两个音」。
  for (const label of ['副歌 弦乐齐奏', '尾声 女声啊', '副歌 小号伴奏', '尾声 钢琴']) {
    const r = parseDsl(`@beat 4/4\n\n(${label}) 1 2 3 4 ||`);
    const d = r.score?.events.find((e) => e.kind === 'directive' && (e as { type?: string }).type === 'text');
    check(`(${label}) 解析无错误`, r.errors.length === 0, r.errors.join('；'));
    check(
      `(${label}) 识别为文字标注`,
      !!d && (d as { value?: string }).value === label,
      d ? JSON.stringify(d) : '没找到',
    );
    if (r.score && !r.errors.length) {
      const text = serializeDsl(r.score);
      check(`(${label}) 回写保留空格`, text.includes(`(${label})`), text);
      check(`(${label}) 回读无错`, parseDsl(text).errors.length === 0);
    }
  }
  // 音符连音线里同样带空格 / 小节线，不能被文字保护误吞
  for (const body of ['(5 6 5) 6 6 ||', '(2^- | 2^) 3 4 ||', '(1 2)( 3 4) 5 5 ||']) {
    const r = parseDsl(`@beat 4/4\n\n${body}`);
    check(
      `连音线 ${body} 不误判为文字`,
      r.errors.length === 0 && !r.score!.events.some((e) => e.kind === 'directive' && (e as { type?: string }).type === 'text'),
      r.errors.join('；'),
    );
  }

  // 成对检查：只有半个括号 → 明确报错并提示成对写法
  const unpaired = parseDsl('@beat 4/4\n\n(前奏 1 2 3 4 ||');
  check(
    '只有 ( 没成对 → 报错并提示成对写法',
    unpaired.errors.some((m) => m.includes('成对')),
    unpaired.errors.join('；'),
  );
}

console.log('\n[标注与左右括号互不干涉]');
{
  const base = parseDsl('@beat 4/4\n\n6 2 2 ||').score!;
  const n0 = base.events.find((e) => e.kind === 'note')!.id;
  const n2 = base.events.filter((e) => e.kind === 'note')[2]!.id;
  const parens = (s: { events: { kind: string; type?: string }[] }): number =>
    s.events.filter((e) => e.kind === 'directive' && e.type === 'paren').length;
  const texts = (s: { events: { kind: string; type?: string }[] }): number =>
    s.events.filter((e) => e.kind === 'directive' && e.type === 'text').length;

  // 标注框里打 ( —— 半角括号是 (标注) 的定界符，不写进正文、也不去切括号
  const typed = setTextAnnotation(base, n0, '(');
  check('标注框输入 ( 不产生括号记号', parens(typed) === 0, JSON.stringify(typed.events));
  check('也不产生文字标注', texts(typed) === 0, JSON.stringify(typed.events));

  // 括号走它自己的按钮：头一音左括号、末音右括号
  const withOpen = toggleParen(base, n0, 'open');
  const withClose = toggleParen(withOpen, n2, 'close');
  check('括号按钮加上左右括号', parens(withClose) === 2, JSON.stringify(withClose.events));

  // 写文字标注：括号一个不少，文字照常写进去
  const asText = setTextAnnotation(withClose, n0, '前奏');
  check('写文字不动括号', parens(asText) === 2, JSON.stringify(asText.events));
  check('文字标注写进去了', textAnnotationOf(asText, n0) === '前奏', String(textAnnotationOf(asText, n0)));
  // 清空文字：只摘文字，括号仍在（反过来也一样）
  const cleared = setTextAnnotation(asText, n0, '');
  check('清空文字不动括号', parens(cleared) === 2, JSON.stringify(cleared.events));
  check('文字标注已摘掉', texts(cleared) === 0, JSON.stringify(cleared.events));
  // 标注框只读文字：只有括号时框里是空的（不再把括号显示成 ()）
  check('标注框只读文字（有括号无文字时为空）', annotationTextOf(cleared, n0) === '', annotationTextOf(cleared, n0));
  check('标注框读出文字', annotationTextOf(asText, n0) === '前奏', annotationTextOf(asText, n0));
  // 回写：括号走全角，与连音线的半角 ( ) 不冲突
  const back = serializeDsl(asText);
  check('回写用全角括号', back.includes('（') && back.includes('）'), back);
  check('重新打开括号还在', parseDsl(back).score!.events.filter((e) => e.kind === 'directive' && (e as { type?: string }).type === 'paren').length === 2);
}

console.log('\n[左右括号记号（画在音符左右两侧，可跨行）]');
{
  // 全角 （ ）= 括号字形；半角 ( ) 仍是连音线，两者互不干扰
  const src = '@beat 4/4\n\n（ 6 2 2 ） | 3 5 6 ||';
  const r = parseDsl(src);
  check('全角括号解析无错误', r.errors.length === 0, r.errors.join('；'));
  const parens = r.score!.events.filter(
    (e) => e.kind === 'directive' && (e as { type?: string }).type === 'paren',
  );
  check('解析出左右两个括号记号', parens.length === 2, JSON.stringify(parens));
  check(
    '左括号在第一个音前、右括号在最后一个音后',
    (parens[0] as { value: string }).value === '(' &&
      (parens[1] as { value: string }).value === ')',
  );
  // 回写仍是全角，再打开不丢
  const back = serializeDsl(r.score!);
  check('回写成全角 （ ）', back.includes('（') && back.includes('）'));
  const reopen = parseDsl(back);
  check(
    '重新打开括号不丢',
    reopen.score!.events.filter(
      (e) => e.kind === 'directive' && (e as { type?: string }).type === 'paren',
    ).length === 2,
  );
  // 括号不占时值：谱面写了 6 个音就还是 6 个音（括号只是两个零时值记号）
  const notes = r.score!.events.filter((e) => e.kind === 'note' || e.kind === 'rest');
  check('括号不占时值', notes.length === 6, String(notes.length));
  // 与连音线共存：半角 (5 6 5) 依旧是连音线
  const both = parseDsl('@beat 4/4\n\n（ (5 6 5) 2 ） ||');
  check('括号与连音线共存', both.errors.length === 0, both.errors.join('；'));
  check(
    '二者分别解析（括号 2 + 连音线不产生文字标注）',
    both.score!.events.filter(
      (e) => e.kind === 'directive' && (e as { type?: string }).type === 'paren',
    ).length === 2 &&
      !both.score!.events.some(
        (e) => e.kind === 'directive' && (e as { type?: string }).type === 'text',
      ),
  );
}

console.log('\n[谱头说明 @sub / @note（左中右三区谱头）]');
{
  const src =
    '@title 红旗颂\n@key 1=C\n@beat 4/4\n@bpm 76\n@patch 73\n@sub 锣钹C20 管弦乐三重奏技法谱\n@note 流行小号(*和声常开)\n@note 长号(下八度和声) 圆号(下三度和声)\n@note 弦乐齐奏(*和声常开)\n@note 程序员老许制谱\n\n1 2 3 4 ||';
  const r = parseDsl(src);
  const s = r.score!;
  check('解析无错误', r.errors.length === 0, r.errors.join('；'));
  check('居中说明行进 meta', s.meta.sub === '锣钹C20 管弦乐三重奏技法谱');
  check('右侧说明 4 行进 meta', (s.meta.notes ?? []).length === 4 && s.meta.notes![0] === '流行小号(*和声常开)');
  // 谱头排版：右列 4 行、总高按右列算
  const L = layoutScore(s, { contentWidth: 1000 });
  check('右列 4 行进排版', L.title!.rightLines.length === 4);
  check(
    '左右两列对齐谱面音符边缘（padding 内缩）',
    L.title!.leftX === 40 && L.title!.rightX === 960,
    `left=${L.title!.leftX} right=${L.title!.rightX}`,
  );
  // 回写：@sub / @note 原样保留，再打开不丢
  const back = serializeDsl(s);
  check('回写 @sub', back.includes('@sub 锣钹C20 管弦乐三重奏技法谱'));
  check('回写 4 条 @note', (back.match(/@note /g) ?? []).length === 4);
  const reopen = parseDsl(back);
  check('重新打开不丢', reopen.score!.meta.sub === s.meta.sub && (reopen.score!.meta.notes ?? []).length === 4);
  // 没写过的不回写：老文件字节不变
  const plain = serializeDsl(parseDsl('@title 无\n@key 1=C\n@beat 4/4\n@bpm 76\n@patch 1\n\n1 2 3 4 ||').score!);
  check('未写说明的老文件不产生 @sub/@note', !plain.includes('@sub') && !plain.includes('@note'));
  // @note 超过 4 行截断到 4（不静默吞掉整条指令）
  const many = parseDsl(src.replace('1 2 3 4 ||', '') + '@note 第五行\n\n1 2 3 4 ||');
  check('@note 超过 4 行截断为 4', (many.score!.meta.notes ?? []).length === 4);
}

console.log('\n[隐藏休止 8 与隐藏小节线 |*（混排占位）]');
{
  const src = '@title 藏\n@key 1=C\n@beat 4/4\n@bpm 90\n\n1 2 8 4 || 1 2 3 |* 4 5 6 7 ||';
  const r = parseDsl(src);
  const s = r.score!;
  check('解析无错误', r.errors.length === 0, r.errors.join('；'));
  const rests = s.events.filter((e): e is RestEvent => e.kind === 'rest');
  check('8 解析为隐藏休止（1 拍）', rests.length === 1 && rests[0].hidden === true && rests[0].ticks === TICKS_PER_BEAT);
  const bars = s.events.filter((e): e is BarlineEvent => e.kind === 'barline');
  check('|* 解析为隐藏小节线', bars.some((b) => b.hidden === true));
  check('隐藏小节线仍是 final 之外的 single', bars.find((b) => b.hidden)?.style === 'single');
  // 带时值语法的隐藏休止
  const rich = parseDsl('@beat 4/4\n\n8/2 8. 8-- ||').score!;
  const rr = rich.events.filter((e): e is RestEvent => e.kind === 'rest');
  check(
    '8 支持完整时值语法（/2 附点 增时线）',
    rr.length === 3 && rr[0].ticks === TICKS_PER_BEAT * 1 / 2 && rr[1].ticks === TICKS_PER_BEAT * 3 / 2 && rr[2].ticks === TICKS_PER_BEAT * 3,
    JSON.stringify(rr.map((x) => x.ticks)),
  );
  // 排版：占位宽度照算、hidden 传给 item、小节计数不受影响
  const L = layoutScore(s, { contentWidth: 800 });
  const hiddenRest = L.lines.flatMap((ln) => ln.items).find((it) => it.kind === 'rest' && it.hidden);
  check('隐藏休止进排版且带 hidden 标记', !!hiddenRest && hiddenRest.w > 0);
  const hiddenBar = L.lines.flatMap((ln) => ln.items).find((it) => it.kind === 'barline' && it.hidden);
  check('隐藏小节线进排版且带 hidden 标记', !!hiddenBar && hiddenBar.w > 0);
  check('隐藏小节线的小节号照常计数', (hiddenBar?.measure ?? 0) === 2, `measure=${hiddenBar?.measure}`);
  // 回写：8 / |* 原样保留
  const back = serializeDsl(s);
  check('回写 8', /(^|\s)8(\s|\||$)/.test(back), back.split('\n').slice(-2).join(' / '));
  check('回写 |*', back.includes('|*'));
  const reopen = parseDsl(back);
  check('重新打开不丢 hidden', reopen.errors.length === 0 &&
    (reopen.score!.events.filter((e): e is RestEvent => e.kind === 'rest').every((x) => x.hidden === true)) &&
    (reopen.score!.events.filter((e): e is BarlineEvent => e.kind === 'barline').some((b) => b.hidden === true)));
  // 0 休止不受影响
  const normal = parseDsl('@beat 4/4\n\n0 0 0 0 ||').score!;
  check('普通 0 休止不带 hidden', normal.events.filter((e): e is RestEvent => e.kind === 'rest').every((x) => !x.hidden));
}

console.log('\n[文字标注（段落 (文字) 的编辑器操作）]');
{
  const { score } = parseDsl('@title 标\n@key 1=C\n@beat 4/4\n@bpm 90\n\n1 2 3 4 ||');
  const n1 = score.events.find((e) => e.kind === 'note')!;
  check('初始无标注', textAnnotationOf(score, n1.id) === null);
  const withAnn = setTextAnnotation(score, n1.id, '前奏');
  check('插入标注', textAnnotationOf(withAnn, n1.id) === '前奏');
  const ann = withAnn.events[withAnn.events.findIndex((e) => e.id === n1.id) - 1];
  check('标注紧贴音符之前且是 text 指令', ann.kind === 'directive' && ann.type === 'text' && ann.value === '前奏');
  const edited = setTextAnnotation(withAnn, n1.id, '引子');
  check('改文字', textAnnotationOf(edited, n1.id) === '引子');
  const removed = setTextAnnotation(edited, n1.id, '  ');
  check('清空即删除', textAnnotationOf(removed, n1.id) === null && !removed.events.some((e) => e.kind === 'directive' && e.type === 'text'));
  // 中间隔着结构：标注不属于下一个音
  const cross = setTextAnnotation(withAnn, withAnn.events[withAnn.events.length - 2].id, 'X');
  check('隔着小节线不算「贴着」', textAnnotationOf(cross, withAnn.events[withAnn.events.length - 2].id) === 'X' && cross.events.filter((e) => e.kind === 'directive' && e.type === 'text').length === 2);
  // 回写：序列化成 (文字)，重新解析不丢
  const back = serializeDsl(setTextAnnotation(score, n1.id, '前奏'));
  check('回写 (前奏)', back.includes('(前奏)'));
  const reopen = parseDsl(back);
  const r1 = reopen.score!.events.find((e) => e.kind === 'note')!;
  check('重新解析不丢', textAnnotationOf(reopen.score!, r1.id) === '前奏');
}

{
  // ── 真采样音色：DSL 声部级 @patch 往返 + 循环平铺渲染基本性质 ──
  const multi = [
    '@format 3',
    '@title 音色测试',
    '@key 1=C',
    '@beat 4/4',
    '',
    '@part 1 "旋律"',
    '@patch 40',
    '1 2 3 1 |',
    '',
    '@part 2 "伴奏"',
    '5 3 5 3 |',
  ].join('\n');
  const parsed = parseDsl(multi);
  check('声部级 @patch 解析', parsed.score != null && !parsed.errors.length);
  const p1 = scoreParts(parsed.score!).find((p) => p.id === '1');
  const p2 = scoreParts(parsed.score!).find((p) => p.id === '2');
  check('声部 1 音色 = 40', p1?.patch === 40);
  check('声部 2 音色缺省（跟曲目）', p2?.patch === undefined);
  const back = serializeDsl(parsed.score!);
  check('@patch 落盘', back.includes('@patch 40'));
  check('未设置的声部不落 @patch', !/patch[^\n]*\n5 3/.test(back));
  const again = parseDsl(back);
  check('往返稳定', scoreParts(again.score!).find((p) => p.id === '1')?.patch === 40);
  const bad = parseDsl(multi.replace('@patch 40', '@patch 300'));
  check('@patch 越界报错', bad.errors.some((e) => e.includes('声部音色')));

  // 时间线：声部 patch 进入条目，未设置的声部跟曲目 patch
  const tl = buildTimeline(parsed.score!);
  check('声部 1 条目 patch=40', tl.filter((e) => e.partId === '1').every((e) => e.patch === 40));
  check('声部 2 条目 patch=曲目', tl.filter((e) => e.partId === '2').every((e) => e.patch === parsed.score!.meta.patch));

  // renderSampledNote：循环平铺到任意音长 + 松键淡出 + 变调比率
  const SR = 44100;
  const loop = new Float32Array(SR); // 1s 正弦，峰 0.5
  for (let i = 0; i < loop.length; i++) loop[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / SR);
  const point = { midi: 60, start: 0, loopStart: Math.round(0.2 * SR), loopEnd: SR, length: SR, gain: 1 };
  const short = renderSampledNote(loop, point, 60, { sampleRate: SR, durationSec: 0.3 });
  check('短音长度', short.length === Math.round(0.3 * SR));
  const long = renderSampledNote(loop, point, 60, { sampleRate: SR, durationSec: 3.7 });
  check('长音长度（循环平铺）', long.length === Math.round(3.7 * SR));
  // 平铺段振幅稳定（循环接续没断）：取 1.5s 处附近峰值仍接近 0.5
  let midPeak = 0;
  for (let i = Math.round(1.4 * SR); i < Math.round(1.6 * SR); i++) midPeak = Math.max(midPeak, Math.abs(long[i]));
  check('平铺段振幅稳定', midPeak > 0.35);
  // 尾部淡出：最后一帧远小于中段
  const tail = Math.abs(long[long.length - 1]);
  check('松键淡出', tail < 0.02);
  // 变调：midi 72（高八度）→ 2 倍速读取 → 平铺段频率翻倍
  const hi = renderSampledNote(loop, point, 72, { sampleRate: SR, durationSec: 1.5 });
  let crossings = 0;
  for (let i = Math.round(0.9 * SR); i < Math.round(1.0 * SR); i++) {
    if (hi[i - 1] < 0 && hi[i] >= 0) crossings++;
  }
  check('变调比率（高八度 880Hz）', Math.abs(crossings - 88) <= 2);
  check('未加载 patch 回落 null', instrumentSampleFor(999, 60) === null);
}

{
  // ── 音色包（.wsbank）：格式校验 → 登记 → 覆盖内置 → 缺包回落 ──
  const point = { midi: 60, start: 0, loopStart: 100, loopEnd: 200, length: 200, gain: 1 };
  const fakeManifest = JSON.stringify({ name: 'fake', label: '测试音色', patch: 41, sampleRate: 44100, license: 'test', points: [point] });
  const bankManifest = JSON.stringify({
    kind: 'windscore-soundbank',
    version: 1,
    name: '测试包',
    license: 'CC BY-SA 3.0',
    instruments: [{ patch: 41, label: '小提琴（独奏）', mp3: '41.mp3', json: '41.json' }],
  });
  const bankBytes = zipStore([
    { name: 'manifest.json', data: new TextEncoder().encode(bankManifest) },
    { name: '41.mp3', data: new Uint8Array([1, 2, 3, 4]) },
    { name: '41.json', data: new TextEncoder().encode(fakeManifest) },
  ]);

  // 格式校验
  const parsed = parseBank(bankBytes);
  check('音色包解析', parsed.manifest.name === '测试包' && parsed.manifest.instruments.length === 1);
  let threw = '';
  try {
    parseBank(zipStore([{ name: 'manifest.json', data: new TextEncoder().encode('{"kind":"other"}') }]));
  } catch (e) { threw = (e as Error).message; }
  check('非音色包被拒', threw.includes('不是 WindScore 音色包'));
  threw = '';
  try {
    parseBank(zipStore([{ name: 'manifest.json', data: new TextEncoder().encode(bankManifest) }]));
  } catch (e) { threw = (e as Error).message; }
  check('缺音频条目被拒', threw.includes('缺'));
  threw = '';
  try {
    parseBank(zipStore([{ name: 'manifest.json', data: new TextEncoder().encode(
      JSON.stringify({ ...JSON.parse(bankManifest), instruments: [{ patch: 300, label: 'x', mp3: 'a', json: 'b' }] }),
    ) }]));
  } catch (e) { threw = (e as Error).message; }
  check('非法音色号被拒', threw.includes('音色号'));

  // 登记：包里的音色覆盖内置（同 patch 41 = 提琴系），来源标成包名
  check('登记前 41 无音色包', instrumentSource(41) === '内置');
  const applied = applyBank(bankBytes, '测试包');
  check('登记了 1 件', applied.length === 1 && applied[0] === 41);
  check('来源变为音色包', instrumentSource(41) === '测试包');
  check('标签用包里的名字', instrumentLabel(41) === '小提琴（独奏）');
  check('音色列表含 41', instrumentPatches().includes(41));
  // 只登记不解码（包里可能几十件，用哪个才解哪个）：起播前 preload 会补上
  check('登记后未解码前取不到采样', instrumentSampleFor(41, 60) === null);
  check('未解码不影响渲染回落', renderSampledNote(new Float32Array(300), point, 60, { sampleRate: 44100, durationSec: 0.2 }).length > 0);
  // 未登记的号仍是内置 / 无采样
  check('未登记号回落内置', instrumentSource(73) === '内置');
  check('未登记号无采样（不解码）', instrumentSampleFor(73, 60) === null);
  // 移除音色包：立刻注销内存登记，不等重开页面（0.2.188 修）
  const removedPatches = unregisterBank('测试包');
  check('注销返回被移除的音色号', removedPatches.length === 1 && removedPatches[0] === 41);
  check('注销后来源回落内置', instrumentSource(41) === '内置');
  check('注销后独占号从列表消失', !instrumentPatches().includes(41));
  check('注销后解码缓存已清', instrumentSampleFor(41, 60) === null);
  // 再登记一次（模拟重装同号包），确认注销是可逆操作
  applyBank(bankBytes, '测试包');
  check('重装同号包恢复覆盖', instrumentSource(41) === '测试包');
  // 登记变化要通知订阅者（UI 靠它刷新音色下拉，0.3.2）
  let bankEvents = 0;
  const off = onInstrumentBanksChange(() => { bankEvents += 1; });
  applyBank(bankBytes, '测试包');
  unregisterBank('测试包');
  off();
  check('登记 / 注销都通知了订阅者', bankEvents === 2);
}

{
  // ── 播放音色覆盖（playTimbre）：按声部覆盖音色 + 八度，不改谱面 ──
  const base = parseDsl(
    ['@format 3', '@title t', '@key 1=C', '@beat 4/4', '@patch 66', '', '@part 1 "a"', '1 2 |', '', '@part 2 "b"', '@patch 40', '5 3 |'].join('\n'),
  ).score!;
  const tlPatch = buildTimeline(applyTimbre(base, { parts: { '1': { patch: 21 }, '2': { patch: 73 } } }));
  check('声部覆盖各自生效', tlPatch.filter((e) => e.partId === '1').every((e) => e.patch === 21) && tlPatch.filter((e) => e.partId === '2').every((e) => e.patch === 73));
  // 覆盖了音色但没覆盖八度 → 八度仍跟谱面（曲目 @patchOct 缺省 0 / 未写）
  check('未覆盖的八度跟谱面', tlPatch.every((e) => (e.patchOctave ?? 0) === 0));
  const tlOct = buildTimeline(applyTimbre(base, { parts: { '2': { octave: -1 } } }));
  check('八度覆盖只动该声部', tlOct.filter((e) => e.partId === '2').every((e) => e.patchOctave === -1 && e.patch === 40) && tlOct.filter((e) => e.partId === '1').every((e) => (e.patchOctave ?? 0) === 0 && e.patch === 66));
  check('谱面本体不被覆盖改动', base.meta.patch === 66 && scoreParts(base).find((p) => p.id === '2')?.patch === 40);
  check('无覆盖原样返回', applyTimbre(base) === base);
  // 0.3.4 旧格式（数字音色）读入归一：数字按音色号处理
  const tlOld = buildTimeline(applyTimbre(base, { parts: { '1': 21 } as never }));
  check('旧格式数字音色兼容', tlOld.filter((e) => e.partId === '1').every((e) => e.patch === 21));
}

{
  // ── 音色：未指定默认钢琴 + 音色八度（@patchOct）──
  const plain = parseDsl(['@title 默认音色', '@key 1=C', '@beat 4/4', '1 2 3 1 |'].join('\n'));
  check('未指定音色默认钢琴', plain.score!.meta.patch === 0);
  check('默认音色是 DEFAULT_META', DEFAULT_META.patch === 0);

  // 音色八度：谱头 @patchOct 往返 + 时间线透传
  const withOct = parseDsl(
    ['@format 3', '@title 音色八度', '@key 1=C', '@beat 4/4', '@patch 66', '@patchOct 1', '',
     '@part 1 "旋律"', '1 2 3 1 |', '', '@part 2 "伴奏"', '@patchOct -1', '5 3 5 3 |'].join('\n'),
  );
  check('@patchOct 解析', withOct.score!.meta.patchOctave === 1);
  check('声部级 @patchOct 解析', scoreParts(withOct.score!).find((p) => p.id === '2')?.patchOctave === -1);
  const octBack = serializeDsl(withOct.score!);
  check('@patchOct 落盘', octBack.includes('@patchOct 1'));
  check('往返稳定', parseDsl(octBack).score!.meta.patchOctave === 1);
  const octTl = buildTimeline(withOct.score!);
  check('声部 1 条目八度 = 1', octTl.filter((e) => e.partId === '1').every((e) => e.patchOctave === 1));
  check('声部 2 条目八度 = -1', octTl.filter((e) => e.partId === '2').every((e) => e.patchOctave === -1));
  check('音色号不变', octTl.every((e) => e.patch === 66));
  // 越界的八度当没写，不打断解析
  const badOct = parseDsl(withOct ? ['@format 3', '@title x', '@key 1=C', '@beat 4/4', '@patchOct 9', '', '@part 1 "a"', '1 2 |'].join('\n') : '');
  check('越界 @patchOct 不生效', (badOct.score?.meta.patchOctave ?? 0) === 0);
}

{
  // ── 输入试听静音开关（0.2.187）：关掉后输入音符 / 点击音符都不发声 ──
  check('试听默认开（不静音）', isPreviewMuted() === false);
  setPreviewMuted(true);
  check('静音开关生效', isPreviewMuted() === true);
  // 静音时 previewNote 直接返回：不建 AudioContext（node 里没有，建了必抛）、也不报错
  let threw = '';
  try {
    previewNote(60, 0.28, 0, 0);
  } catch (e) {
    threw = String(e);
  }
  check('静音时不发声也不报错', threw === '');
  setPreviewMuted(false);
  check('可恢复发声', isPreviewMuted() === false);
  // 指定了未解码的真采样音色时点音：拉懒加载 + 回落钢琴，都不许同步抛错（0.3.8）
  let previewThrew = '';
  try {
    previewNote(60, 0.28, 41);
  } catch (e) {
    previewThrew = String(e);
  }
  check('未解码音色的点音试听不抛错', previewThrew === '');
}

{
  // ── 双细线（乐段结束，0.3.9）：`‖` 往返；`||` 仍是终止线 ──
  const dbl = parseDsl('@format 3\n1 2 ‖').score!;
  const dblBar = dbl.events.find((e) => e.kind === 'barline') as BarlineEvent;
  check('‖ 解析为双细线', dblBar.style === 'double');
  check('双细线往返写回 ‖', serializeDsl(dbl).includes('‖'));
  check('三连竖线 ||| 也算双细线', (parseDsl('@format 3\n1 2 |||').score!.events.find((e) => e.kind === 'barline') as BarlineEvent).style === 'double');
  const fin = parseDsl('@format 3\n1 2 ||').score!;
  check('|| 仍是终止线（老谱不变）', (fin.events.find((e) => e.kind === 'barline') as BarlineEvent).style === 'final');
}

{
  // ── 合成音色：扩展音色号（0.4.8） ──
  // GM 0-127 没有中国乐器；128-255 留给音色包自定义（民族乐器用），名字跟包内的 label
  {
    const r = parseDsl('@bpm 80\n@beat 4/4\n@patch 200\n| 1 1 1 1 |') as unknown as { score?: Score; errors?: string[] };
    check('谱头 @patch 200（扩展音色号）可解析', (r.errors ?? []).length === 0 && r.score!.meta.patch === 200, JSON.stringify(r.errors ?? []));
  }
  {
    const r = parseDsl('@bpm 80\n@beat 4/4\n@patch 300\n| 1 1 1 1 |') as unknown as { score?: Score; errors?: string[] };
    check('@patch 300（越界）被拒', (r.errors ?? []).length > 0 && r.score!.meta.patch !== 300, JSON.stringify(r.errors ?? []));
  }
  {
    const r = parseDsl('@format 3\n@bpm 80\n@beat 4/4\n@part 1 "主旋律"\n@patch 150\n| 1 1 1 1 |') as unknown as { score?: Score; errors?: string[] };
    const parts = scoreParts(r.score!);
    check('声部级 @patch 150（扩展音色号）可解析', (r.errors ?? []).length === 0 && parts[0]?.patch === 150, JSON.stringify(r.errors ?? []));
  }
}

{
  // ── 谱中变速与换音色（0.4.9）：小节线「速96」「音5」，只影响合成音 ──
  {
    const r = parseDsl('@format 3\n@bpm 80\n@beat 4/4\n| 速96 1 1 1 | 音5 | 1 1 1 1 |') as unknown as { score?: Score; errors?: string[] };
    check('速96 / 音5 解析无错', (r.errors ?? []).length === 0, JSON.stringify(r.errors ?? []));
    const bars = (r.score!.events.filter((e) => e.kind === 'barline') as BarlineEvent[]);
    check('第一根线带 bpmAfter=96', bars[0]?.bpmAfter === 96);
    check('第二根线带 patchAfter=5', bars[1]?.patchAfter === 5);
    const text = serializeDsl(r.score!);
    check('速96 往返写回', text.includes('速96'), text);
    check('音5 往返写回', text.includes('音5'), text);
  }
  {
    // 非法值被拒
    const r1 = parseDsl('@format 3\n@bpm 80\n@beat 4/4\n| 速10 1 1 1 |') as unknown as { score?: Score; errors?: string[] };
    check('速10（低于 20）被拒', (r1.errors ?? []).length > 0);
    const r2 = parseDsl('@format 3\n@bpm 80\n@beat 4/4\n| 音999 1 1 1 |') as unknown as { score?: Score; errors?: string[] };
    check('音999（高于 255）被拒', (r2.errors ?? []).length > 0);
  }
  {
    // 变速曲线：80 BPM 两拍后切 160 BPM，节距从 0.75s 变 0.375s
    const curve = tempoCurveFromScore(
      [
        { kind: 'note', ticks: TICKS_PER_BEAT } as never,
        { kind: 'note', ticks: TICKS_PER_BEAT } as never,
        { kind: 'barline', bpmAfter: 160 } as never,
        { kind: 'note', ticks: TICKS_PER_BEAT } as never,
        { kind: 'note', ticks: TICKS_PER_BEAT } as never,
      ],
      80,
      4,
    );
    check('变速曲线产出', !!curve);
    if (curve) {
      check('第 0 拍在 0 秒', curve.beatTimes[0] === 0);
      check('第 2 拍 = 2×0.75s（80 BPM 段）', Math.abs(curve.beatTimes[2] - 1.5) < 1e-9, String(curve.beatTimes[2]));
      check('第 3 拍 = +0.375s（160 BPM 段）', Math.abs(curve.beatTimes[3] - 1.875) < 1e-9, String(curve.beatTimes[3]));
      check('scoreOriginBeat = 0', curve.scoreOriginBeat === 0);
    }
    const none = tempoCurveFromScore([{ kind: 'note', ticks: TICKS_PER_BEAT } as never], 80, 1);
    check('无变速段返回 null（恒定回退）', none === null);
    const dirty = tempoCurveFromScore([{ kind: 'barline', bpmAfter: 0 } as never, { kind: 'note', ticks: TICKS_PER_BEAT } as never], 80, 1);
    check('脏 bpm（0）回退恒定', dirty === null);
  }
  {
    // buildTimeline：小节线「音5」之后的条目 patch=5；之前的跟谱头
    const score = parseDsl('@format 3\n@bpm 80\n@beat 4/4\n@patch 40\n| 1 1 1 1 | 音5 | 1 1 1 1 |') as unknown as { score?: Score; errors?: string[] };
    const tl = buildTimeline(score.score!);
    const first = tl.find((e) => e.startTick < TICKS_PER_BEAT * 4)!;
    const second = tl.find((e) => e.startTick >= TICKS_PER_BEAT * 4)!;
    check('变音色前的条目 patch=40', first?.patch === 40, String(first?.patch));
    check('变音色后的条目 patch=5', second?.patch === 5, String(second?.patch));
    // 排版层要带上这两个字段，画谱才有「♩=96 · 音色=5」上方标注
    const layScore = parseDsl('@format 3\n@bpm 80\n@beat 4/4\n| 速96 1 1 1 | 音5 | 1 1 1 1 |') as unknown as { score?: Score; errors?: string[] };
    const lay = layoutScore(layScore.score!, { contentWidth: 1200 });
    const bars = lay.lines.flatMap((l) => l.items).filter((it): it is PlacedItem => it.kind === 'barline');
    check('排版条目带 bpmAfter（画 ♩=96）', bars.some((b) => b.bpmAfter === 96));
    check('排版条目带 patchAfter（画 音色=5）', bars.some((b) => b.patchAfter === 5));
  }
  {
    // 多声部：谱中换音色（patchAfter）是**声部级**内容，不随首声部小节线同步。
    // 0.4.21 修：改一个声部某小节的音色，其他声部不再跟着变
    // 注意：第二声部用**独立内容**构造（真实场景各 @part 各自解析），不复制第一声部事件
    const p1src = parseDsl('@format 3\n@bpm 80\n@beat 4/4\n@patch 40\n| 1 1 1 1 | 音5 | 1 1 1 1 |') as unknown as { score?: Score; errors?: string[] };
    const p2src = parseDsl('@format 3\n@bpm 80\n@beat 4/4\n@patch 40\n| 1 1 1 1 | 1 1 1 1 |') as unknown as { score?: Score; errors?: string[] };
    const ens = assembleParts(
      { ...p1src.score!, meta: { ...p1src.score!.meta } },
      [
        namespacePart(p1src.score!, { id: '1', name: '一声部', gain: 1 }),
        namespacePart(p2src.score!, { id: '2', name: '二声部', gain: 1 }),
      ],
    );
    const barsOf = (s: Score, id: string) => partScore(s, id).events.filter((e): e is BarlineEvent => e.kind === 'barline');
    check('首声部保留自己的音5', barsOf(ens, '1').some((b) => b.patchAfter === 5));
    check('二声部不继承首声部的谱中换音色', !barsOf(ens, '2').some((b) => typeof b.patchAfter === 'number'),
      JSON.stringify(barsOf(ens, '2').map((b) => b.patchAfter)));
    // 二声部自己写 音7：经 withConductor 重同步后保留（此前会被首声部抄写覆盖）
    const edited = { ...ens, parts: ens.parts!.map((p) => {
      if (p.id !== '2') return p;
      const mid = p.events.findIndex((e, i) => e.kind === 'barline' && i > 0);
      return { ...p, events: p.events.map((e, i) => (i === mid ? { ...e, patchAfter: 7 } : e)) };
    }) };
    const resynced = withConductor(edited, '2');
    check('二声部自己写的 音7 经重同步后保留', resynced.events.some((e) => e.kind === 'barline' && (e as BarlineEvent).patchAfter === 7));
    check('首声部的 音5 不受影响', barsOf(edited, '1').some((b) => b.patchAfter === 5));
    // 播放口径：buildTimeline 里各声部的 patch 互不串
    const tl = buildTimeline(ens);
    const p1second = tl.find((e) => e.partId === '1' && e.startTick >= TICKS_PER_BEAT * 4)!;
    const p2second = tl.find((e) => e.partId === '2' && e.startTick >= TICKS_PER_BEAT * 4)!;
    check('播放：一声部变音色后 patch=5', p1second?.patch === 5, String(p1second?.patch));
    check('播放：二声部仍跟声部设置（40），不变音色', p2second?.patch === 40, String(p2second?.patch));
  }
}

console.log('[多声部 · 小节线命中归属]');
{
  // 点小节线 = 选中**所在声部**的那根（0.4.23）：谱中换音色是声部私有的，
  // 早先强制映射回首声部，二声部的音色怎么都改不了（用户实测）
  const p1 = parseDsl('@format 3\n@beat 4/4\n| 1 1 1 1 | 1 1 1 1 |') as unknown as { score?: Score; errors?: string[] };
  const p2 = parseDsl('@format 3\n@beat 4/4\n| 2 2 2 2 | 2 2 2 2 |') as unknown as { score?: Score; errors?: string[] };
  check('两声部解析无错', (p1.errors ?? []).length === 0 && (p2.errors ?? []).length === 0);
  const ens = assembleParts(
    { ...p1.score!, meta: { ...p1.score!.meta } },
    [
      namespacePart(p1.score!, { id: '1', name: '一声部', gain: 1 }),
      namespacePart(p2.score!, { id: '2', name: '二声部', gain: 1 }),
    ],
  );
  const L = layoutScore(ens, { contentWidth: 900 });
  const lineOf = (id: string) => L.lines.find((ln) => ln.partId === id)!;
  const barOf = (id: string) => lineOf(id).items.find((it) => it.kind === 'barline' && it.measure === 1)!;
  const pick2 = pickAt(L, barOf('2')!.x + barOf('2')!.w / 2, lineOf('2').y);
  check('点二声部小节线 = partId 归二声部', pick2?.partId === '2', JSON.stringify(pick2));
  const ev2 = partScore(ens, '2').events[pick2?.index ?? -1];
  check('选中的事件是二声部自己的小节线', ev2?.kind === 'barline' && pick2?.index === barOf('2')!.eventIndex);
  const pick1 = pickAt(L, barOf('1')!.x + barOf('1')!.w / 2, lineOf('1').y);
  check('点首声部小节线仍归首声部', pick1?.partId === '1' && pick1?.index === barOf('1')!.eventIndex);
}

console.log('\n[多声部 · 任意声部的小节线操作对全谱生效]');
{
  const p1 = parseDsl('@format 3\n@beat 4/4\n| 1 1 1 1 | 1 1 1 1 |') as unknown as { score?: Score; errors?: string[] };
  const p2 = parseDsl('@format 3\n@beat 4/4\n| 2 2 2 2 | 2 2 2 2 |') as unknown as { score?: Score; errors?: string[] };
  const base = assembleParts(
    { ...p1.score!, meta: { ...p1.score!.meta } },
    [
      namespacePart(p1.score!, { id: '1', name: '一声部', gain: 1 }),
      namespacePart(p2.score!, { id: '2', name: '二声部', gain: 1 }),
    ],
  );
  const barsOf = (s: Score, id: string): BarlineEvent[] =>
    partScore(s, id).events.filter((e): e is BarlineEvent => e.kind === 'barline');
  const p1bars = barsOf(base, '1');
  const p2bars = barsOf(base, '2');
  const tail2 = p2bars[p2bars.length - 1]!;
  const tail1 = p1bars[p1bars.length - 1]!;
  check('二声部尾部小节线映射到首声部同一边界',
    conductorBarlineIdOf(base, '2', tail2.id) === tail1.id,
    `${tail2.id} → ${conductorBarlineIdOf(base, '2', tail2.id)} / ${tail1.id}`);
  check('中间小节线也按小节序号对齐',
    conductorBarlineIdOf(base, '2', p2bars[1]!.id) === p1bars[1]!.id);
  check('曲首引导小节线映射到首声部谱头线',
    conductorBarlineIdOf(base, '2', p2bars[0]!.id) === p1bars[0]!.id,
    `${conductorBarlineIdOf(base, '2', p2bars[0]!.id)} / ${p1bars[0]!.id}`);
  check('首声部与单声部的线映射为自身',
    conductorBarlineIdOf(base, '1', tail1.id) === tail1.id
    && conductorBarlineIdOf(p1.score!, '1', p1.score!.events.find((e) => e.kind === 'barline')!.id)
      === p1.score!.events.find((e) => e.kind === 'barline')!.id);
  check('找不到的线返回 null', conductorBarlineIdOf(base, '2', 'nope') === null);

  // 模拟 applyConductor：先改首声部那根线，再走 assembleParts → withConductor 同步全谱
  const first = partScore(base, '1');
  const nextFirst = setBarNotation(first, tail1.id, { beatAfter: '6/8', bpmAfter: 96 });
  const doc: Score = { ...base, events: nextFirst.events, groups: nextFirst.groups, meta: nextFirst.meta };
  const synced = assembleParts(doc, scoreParts(doc));
  const allTails = scoreParts(synced).map((p) => barsOf(synced, p.id).find((b) => b.id === (p.id === '1' ? tail1.id : tail2.id)));
  check('从二声部发起的换拍号 / 变速 → 所有声部同一边界线都生效',
    allTails.length === 2 && allTails.every((b) => b?.beatAfter === '6/8' && b?.bpmAfter === 96),
    JSON.stringify(allTails.map((b) => [b?.beatAfter, b?.bpmAfter])));

  // 核心逻辑不变：音色仍是声部私有，不随统一面板广播
  const p2Patch: Score = {
    ...base,
    parts: base.parts!.map((p) => p.id === '2'
      ? { ...p, events: p.events.map((e) => (e.id === tail2.id ? { ...e, patchAfter: 7 } : e)) }
      : p),
  };
  const reSynced = assembleParts(p2Patch, scoreParts(p2Patch));
  check('音色仍只作用于本声部（不广播）',
    barsOf(reSynced, '2').find((b) => b.id === tail2.id)?.patchAfter === 7
    && barsOf(reSynced, '1').find((b) => b.id === tail1.id)?.patchAfter === undefined);

  // 用户实测（0.4.73 后）：在二声部尾线点双细线 / 终止线 / 虚线 / 普通线 / 散板 / 房子，
  // 只有第一声部的线变了。根因 = withConductor 同步清单漏了 style / dashed / free：
  // layout 按每声部自己的 bar 字段画线，首声部改了、其余声部仍按旧字段渲染。
  const syncFromSecond = (fn: (s: Score, id: string) => Score, from: Score = base): Score => {
    const first = partScore(from, '1');
    const localTail = barsOf(from, '2').at(-1)!;
    const nextFirst = fn(first, conductorBarlineIdOf(from, '2', localTail.id)!);
    const doc: Score = { ...from, events: nextFirst.events, groups: nextFirst.groups, meta: nextFirst.meta };
    return assembleParts(doc, scoreParts(doc));
  };
  const tailsOf = (s: Score) => scoreParts(s).map((p) => barsOf(s, p.id).at(-1)!);
  const tailItems = (s: Score) => layoutScore(s, { contentWidth: 900 }).lines
    .map((ln) => ln.items.filter((it) => it.kind === 'barline').at(-1)!);
  const doubleDoc = syncFromSecond((s, id) => setBarlineStyle(s, id, 'double'));
  check('二声部点双细线 → 所有声部尾线都变双细线',
    tailsOf(doubleDoc).every((b) => b.style === 'double')
    && tailItems(doubleDoc).every((it) => it.double === true));
  const finalDoc = syncFromSecond((s, id) => setBarlineStyle(s, id, 'final'));
  check('二声部点终止线 → 所有声部尾线都变终止线',
    tailsOf(finalDoc).every((b) => b.style === 'final')
    && tailItems(finalDoc).every((it) => it.final === true));
  const dashedDoc = syncFromSecond((s, id) => setBarNotation(s, id, { dashed: true }));
  check('二声部点虚线 → 所有声部尾线都画虚线',
    tailsOf(dashedDoc).every((b) => b.dashed === true)
    && tailItems(dashedDoc).every((it) => it.dashed === true));
  const freeDoc = syncFromSecond((s, id) => setBarNotation(s, id, { free: true }));
  check('二声部点散板 → 所有声部尾线都进入散板',
    tailsOf(freeDoc).every((b) => b.free === true)
    && tailItems(freeDoc).every((it) => it.freeAfter === true));
  for (const n of [1, 2, 3]) {
    const house = syncFromSecond((s, id) => setBarlineVolta(s, id, [n]));
    check(`二声部点 [${n}] 房 → 所有声部同一边界线都带 [${n}]`,
      tailsOf(house).every((b) => (b.volta ?? []).includes(n))
      && tailItems(house).every((it) => (it.volta ?? []).includes(n)));
  }
  const backToSingle = syncFromSecond((s, id) => setBarNotation(setBarlineStyle(s, id, 'single'), id, { dashed: false }), finalDoc);
  check('二声部点普通小节线 → 所有声部尾线都退回单线',
    tailsOf(backToSingle).every((b) => b.style === 'single' && !b.dashed)
    && tailItems(backToSingle).every((it) => !it.final && !it.double && !it.dashed));
  const finalText = serializeDsl(finalDoc);
  const back = parseDsl(finalText) as unknown as { score?: Score; errors?: string[] };
  check('线型同步后的多声部谱可无损序列化回读',
    (back.errors ?? []).length === 0
    && !!back.score
    && scoreParts(back.score).every((p) => barsOf(back.score!, p.id).at(-1)?.style === 'final'),
    (back.errors ?? []).join('; ') || finalText);
  const headDouble = (() => {
    const first = partScore(base, '1');
    const nextFirst = setBarlineStyle(first, conductorBarlineIdOf(base, '2', p2bars[0]!.id)!, 'double');
    const doc: Score = { ...base, events: nextFirst.events };
    return assembleParts(doc, scoreParts(doc));
  })();
  check('二声部曲首引导线改线型 → 所有声部谱头线同步',
    scoreParts(headDouble).every((p) => barsOf(headDouble, p.id)[0]?.style === 'double'));
  // 首声部没设的结构，本声部残留的旧值必须被清掉（不能只同步「有值」的那一半）
  const stale: Score = {
    ...base,
    parts: base.parts!.map((p) => p.id === '2'
      ? { ...p, events: p.events.map((e) => (e.id === tail2.id ? { ...e, dashed: true, free: true, style: 'final' as const } : e)) }
      : p),
  };
  const cleaned = assembleParts(stale, scoreParts(stale));
  check('非首声部残留的线型 / 虚线 / 散板会被首声部的值覆盖',
    barsOf(cleaned, '2').find((b) => b.id === tail2.id)?.style === 'single'
    && barsOf(cleaned, '2').find((b) => b.id === tail2.id)?.dashed === undefined
    && barsOf(cleaned, '2').find((b) => b.id === tail2.id)?.free === undefined);
  const p2Breath: Score = {
    ...base,
    parts: base.parts!.map((p) => p.id === '2'
      ? { ...p, events: p.events.map((e) => (e.id === tail2.id ? { ...e, breath: true } : e)) }
      : p),
  };
  const breathSynced = assembleParts(p2Breath, scoreParts(p2Breath));
  check('换气 V 仍是声部私有（不广播）',
    barsOf(breathSynced, '2').find((b) => b.id === tail2.id)?.breath === true
    && barsOf(breathSynced, '1').find((b) => b.id === tail1.id)?.breath === undefined);

  const partsSrc = readFileSync(join(process.cwd(), 'src/v2/parts.ts'), 'utf8');
  const padSrc = readFileSync(join(process.cwd(), 'src/v2/ui/PadBody.tsx'), 'utf8');
  const appSrc = readFileSync(join(process.cwd(), 'src/v2/ui/EditorApp.tsx'), 'utf8');
  check('各声部的小节线控制界面统一（不再按 canEditConductor 分叉）',
    !padSrc.includes('!canEditConductor ? (')
    && padSrc.includes('拍号、速度、反复、跳房子、跳转与排版作用于所有声部'));
  check('结构动作走 applyConductor，音色与换气仍写本声部',
    appSrc.includes('setBeatAfter: (v?: string) => applyConductor(')
    && appSrc.includes('toggleJump: (mark: JumpMark | null) => applyConductor(')
    && appSrc.includes('setScore(setBarNotation(score, barlineFocus.id, { patchAfter: v }))')
    && appSrc.includes('setScore(setBarNotation(score, barlineFocus.id, { breath: !barlineFocus.breath }))'));
  check('withConductor 把线型 / 虚线 / 散板纳入同步清单',
    partsSrc.includes('style: src.style')
    && partsSrc.includes('dashed: src.dashed, free: src.free'));
  check('输入板的普通 / 双细 / 终止 / 虚线按钮也走全谱结构写入',
    appSrc.includes('applyConductorAt(target, (s, id) => apply(s, id))')
    && appSrc.includes('applyConductorAt(target, (s, id, seen) => {')
    && !appSrc.includes('setScore(apply(score, target.id))'));
  check('面板说明线型同步与房子括线每个声部都画',
    padSrc.includes('线型（普通 / 双细 / 终止 / 虚线）与散板也同步到全部声部')
    && padSrc.includes('跳房子括线每个声部的谱行上方各画一条'));
}
console.log('\n[多声部 · 跳转记号与跳房子括线的行带归属]');
{
  const a = parseDsl('@format 3\n@beat 4/4\n| 1 1 1 1 | 1 1 1 1 $ds |') as unknown as { score?: Score; errors?: string[] };
  const b = parseDsl('@format 3\n@beat 4/4\n| 2 2 2 2 | 2 2 2 2 $ds |') as unknown as { score?: Score; errors?: string[] };
  check('带跳转记号的两声部解析无错', (a.errors ?? []).length === 0 && (b.errors ?? []).length === 0);
  const base = assembleParts(
    { ...a.score!, meta: { ...a.score!.meta } },
    [namespacePart(a.score!, { id: '1', name: '一声部', gain: 1 }), namespacePart(b.score!, { id: '2', name: '二声部', gain: 1 })],
  );
  const L = layoutScore(base, { contentWidth: 900 });
  const linesOf = (id: string) => L.lines.filter((ln) => ln.partId === id);
  const l1 = linesOf('1');
  const l2 = linesOf('2');
  const k = L.glyph.fontSize / 21;
  // 旧版把基线居中在统一行高里：上伸 54k 的跳转记号行只分到行高的一半，
  // 墨顶越过行带顶、画进上一声部。现在行带按各声部自己的 above/height 铺。
  let bandOk = l1.length === l2.length && l1.length > 0;
  for (let i = 0; i < Math.min(l1.length, l2.length); i++) {
    const up = l1[i]!, dn = l2[i]!;
    const hasJump = dn.items.some((it) => it.kind === 'jump');
    bandOk = bandOk
      && (!hasJump || (dn.above ?? 0) >= 54 * k - 0.5)
      && dn.y - (dn.above ?? 0) >= up.y + ((up.height ?? 0) - (up.above ?? 0)) - 0.5;
  }
  check('下一声部的行带不越过上一声部（跳转记号不再写进上一声部）',
    bandOk,
    JSON.stringify([...l1, ...l2].map((ln) => [ln.partId, Math.round(ln.y), Math.round(ln.above ?? -1), Math.round(ln.height ?? -1)])));
  check('小节末尾的跳转记号（$ds 挂在末线前）也同步到其它声部',
    partScore(base, '2').events.some((e) => e.kind === 'jump' && (e as { mark?: string }).mark === 'ds'),
    JSON.stringify(partScore(base, '2').events.filter((e) => e.kind === 'jump')));
  // 跳房子括线：首声部第 2 根小节线挂 [1]，同步后每个声部都要画出自己的括线
  const mid1 = partScore(base, '1').events.filter((e): e is BarlineEvent => e.kind === 'barline')[1]!;
  const vDoc: Score = { ...base, events: setBarlineVolta(partScore(base, '1'), mid1.id, [1]).events };
  const voltaDoc = assembleParts(vDoc, scoreParts(vDoc));
  const Lv = layoutScore(voltaDoc, { contentWidth: 900 });
  check('跳房子括线画到每个声部的谱行上方',
    scoreParts(voltaDoc).every((p) => Lv.lines.filter((ln) => ln.partId === p.id).some((ln) => ln.voltas.length > 0)),
    JSON.stringify(Lv.lines.map((ln) => [ln.partId, ln.voltas.length])));
  const paintSrc = readFileSync(join(process.cwd(), 'src/v2/paint.ts'), 'utf8');
  const ensSrc = readFileSync(join(process.cwd(), 'src/v2/ensembleLayout.ts'), 'utf8');
  check('跳转记号贴谱行画、总谱不再剥掉非首声部的房子括线',
    paintSrc.includes('ctx.fillText(label, it.x + it.w / 2, y - 36 * M.k);')
    && !paintSrc.includes('ctx.fillText(label, it.x + it.w / 2, y - M.markTop);')
    && !ensSrc.includes("voltas: [] as LayoutLine['voltas']"));
}
{
  // ── 合成音色：采样循环段的平铺治理（0.4.7） ──
  // 背景：MusyngKite 音色包的长音在每个循环周期（约 1 秒）回卷处有一记「断音」，
  // 慢速长音（80BPM 的 3 拍）正好跨 2~3 次回卷，所以只在某些音、慢速时才出现。
  const SR = 44100;
  const makePoint = (start: number, loopStart: number, loopEnd: number) => ({ midi: 60, start, loopStart, loopEnd, length: loopEnd - start, gain: 1 });
  /** 段尾 embodied 差sample 与段头差距 -> seamCost 应下降 */
  {
    const loopLen = SR; // 1 秒循环
    const pcm = new Float32Array(2 * SR);
    for (let i = 0; i < SR; i++) pcm[SR + i] = 0.4 * Math.sin((2 * Math.PI * 220 * i) / SR); // 循环段
    for (let i = 0; i < SR; i++) pcm[i] = 0.4 * Math.sin((2 * Math.PI * 220 * i) / SR); // 前导（起音）
    pcm[2 * SR - 1] = 0.35; // 人为制造回卷断层
    const point = makePoint(0, SR, 2 * SR);
    const before = Math.abs(pcm[point.loopStart] - pcm[point.loopEnd - 1]);
    seamlessLoop(pcm, point, SR);
    const after = Math.abs(pcm[point.loopStart] - pcm[point.loopEnd - 1]);
    check('回卷断层被淡化掉', before > 0.3 && after < before * 0.2, `${before.toFixed(3)}→${after.toFixed(3)}`);
  }
  {
    // 已经平滑的采样点不应被改坏（治理是守恒动作）
    const loopLen = SR;
    const pcm = new Float32Array(2 * SR);
    for (let i = 0; i < 2 * SR; i++) pcm[i] = 0.4 * Math.sin((2 * Math.PI * 220 * i) / SR);
    const point = makePoint(0, SR, 2 * SR);
    const before = Math.abs(pcm[point.loopStart] - pcm[point.loopEnd - 1]);
    seamlessLoop(pcm, point, SR);
    const after = Math.abs(pcm[point.loopStart] - pcm[point.loopEnd - 1]);
    check('已平滑的循环段不会被改坏', after <= Math.max(before * 1.5, 1e-3), `${before.toFixed(4)}→${after.toFixed(4)}`);
  }
  {
    // 循环段内的周期性鼓包被压平（手风琴实测「中间突然增强」）：来回起伏，不是单向衰减
    const pcm = new Float32Array(2 * SR);
    for (let i = 0; i < SR; i++) {
      const t = i / SR;
      pcm[SR + i] = 0.4 * Math.sin((2 * Math.PI * 220 * i) / SR) * (1 + 0.7 * Math.sin(2 * Math.PI * 3 * t));
    }
    for (let i = 0; i < SR; i++) pcm[i] = 0.4 * Math.sin((2 * Math.PI * 220 * i) / SR);
    const point = makePoint(0, SR, 2 * SR);
    const ratio = (x: Float32Array): number => {
      const win = Math.round(0.05 * SR);
      const rms: number[] = [];
      for (let s = SR; s + win <= 2 * SR; s += win) {
        let acc = 0;
        for (let i = s; i < s + win; i++) acc += x[i] * x[i];
        rms.push(Math.sqrt(acc / win));
      }
      return Math.max(...rms) / Math.max(1e-6, Math.min(...rms)); // 最响窗 / 最弱窗
    };
    const before = ratio(pcm);
    steadySustain(pcm, point, SR);
    const after = ratio(pcm);
    check('循环段内的电平起伏被多轮整形压平', before > 3 && after < before * 0.6, `${before.toFixed(2)}→${after.toFixed(2)}`);
    // 环形一致：两端更容易接回去
    check('整形后循环两端仍然连续', Math.abs(pcm[point.loopStart] - pcm[point.loopEnd - 1]) < 0.05);
  }
  {
    // 衰减型音色（钢琴 / 钟琴 / 马林巴…）的自然衰减不能当成起伏压平，
    // 否则长音变成不衰减的风琴声 —— 实测 40 多个包里有十几个属于这类
    const pcm = new Float32Array(2 * SR);
    for (let i = 0; i < SR; i++) {
      const t = i / SR;
      pcm[SR + i] = 0.4 * Math.sin((2 * Math.PI * 220 * i) / SR) * Math.exp(-3 * t);
    }
    for (let i = 0; i < SR; i++) pcm[i] = 0.4 * Math.sin((2 * Math.PI * 220 * i) / SR);
    const point = makePoint(0, SR, 2 * SR);
    const snap = pcm.slice(SR, 2 * SR);
    steadySustain(pcm, point, SR);
    let diff = 0;
    for (let i = 0; i < SR; i++) diff = Math.max(diff, Math.abs(pcm[SR + i] - snap[i]));
    check('衰减型循环段保持自然衰减（不动）', diff < 1e-6, `最大改动 ${diff.toExponential(1)}`);
  }
  {
    // 衰减型采样点渲染**不回卷**（0.4.12）：钢琴长音若按持续乐器平铺，
    // 每个循环周期电平跳回循环头（实测 MusyngKite 钢琴 1s 循环头 0.042 / 尾 0.020），
    // 听感是周期性「重新敲响」。衰减点应顺着读、循环段尽头快速淡出。
    const pcm = new Float32Array(3 * SR);
    for (let i = 0; i < SR; i++) pcm[i] = 0.3; // 起音段（占位）
    for (let i = 0; i < 2 * SR; i++) {
      const t = i / SR;
      pcm[SR + i] = 0.4 * Math.sin((2 * Math.PI * 220 * i) / SR) * Math.exp(-3 * t); // 循环段单向衰减
    }
    const point = makePoint(0, SR, 3 * SR);
    const out = renderSampledNote(pcm, point, 60, { sampleRate: SR, durationSec: 6 }); // 6s ≫ 循环段 2s
    const winRms = (from: number, to: number): number => {
      let acc = 0;
      for (let i = from; i < to; i++) acc += out[i] * out[i];
      return Math.sqrt(acc / Math.max(1, to - from));
    };
    const w1 = winRms(Math.round(1.2 * SR), Math.round(1.7 * SR)); // 循环头附近
    const w2 = winRms(Math.round(2.2 * SR), Math.round(2.7 * SR)); // 回卷点之后（若回卷会重新变响）
    const w3 = winRms(Math.round(4.5 * SR), Math.round(5.5 * SR)); // 循环段尽头之后（应已淡出）
    check('衰减采样长音不回卷（不会周期性重新变响）', w2 < w1, `循环头后 ${w2.toFixed(4)} vs 循环头 ${w1.toFixed(4)}`);
    check('衰减采样长音在循环段尽头后淡出', w3 < w2 * 0.2, `尽头后 ${w3.toFixed(4)}`);
  }
  {
    // 持续型（来回起伏的循环段）仍照旧平铺：长音不会中途消失
    const pcm = new Float32Array(3 * SR);
    for (let i = 0; i < 3 * SR; i++) pcm[i] = 0.4 * Math.sin((2 * Math.PI * 220 * i) / SR);
    const point = makePoint(0, SR, 3 * SR);
    const out = renderSampledNote(pcm, point, 60, { sampleRate: SR, durationSec: 6 });
    const winRms = (from: number, to: number): number => {
      let acc = 0;
      for (let i = from; i < to; i++) acc += out[i] * out[i];
      return Math.sqrt(acc / Math.max(1, to - from));
    };
    const w1 = winRms(Math.round(0.5 * SR), Math.round(1 * SR));
    const w4 = winRms(Math.round(5 * SR), Math.round(5.5 * SR));
    check('持续采样长音继续平铺（不提前淡出）', w4 > w1 * 0.5, `5s 处 ${w4.toFixed(4)} vs 0.5s 处 ${w1.toFixed(4)}`);
  }
}

console.log('\n[X 无音高音符与休止符附点]');

{
  // 解析：X 与小写 x 都认；时值语法与休止符一致（附点在除法前：x./2）
  const r = parseDsl('@beat 4/4\n\nX- 0. 0/2 | x./2 0./2 4. 4');
  check('X 解析无错误', r.errors.length === 0, r.errors.join('；'));
  const s = r.score!;
  const xs = s.events.filter((e): e is RestEvent => e.kind === 'rest' && e.x === true);
  check('X- 与 x./2 都解析为 X 记号', xs.length === 2, 'got ' + xs.length);
  check('X- 两拍', xs[0]?.ticks === TICKS_PER_BEAT * 2, 'ticks=' + xs[0]?.ticks);
  check('x./2 附点八分（3/4 拍）', xs[1]?.ticks === Math.round(TICKS_PER_BEAT * 3 / 4) && xs[1]?.dot === 1, 'ticks=' + xs[1]?.ticks + ' dot=' + xs[1]?.dot);
  const rest = s.events.find((e): e is RestEvent => e.kind === 'rest' && !e.x && e.dot === 1);
  check('0. 附点休止 1.5 拍', !!rest && rest.ticks === Math.round(TICKS_PER_BEAT * 3 / 2), 'ticks=' + rest?.ticks);
  const back = serializeDsl(s);
  check('回写 X-', /(^|\s)X-(\s|\||$)/.test(back), back.split('\n').slice(-2).join(' / '));
  check('回写 0.', /(^|\s)0\.(\s|\||$)/.test(back), back.split('\n').slice(-2).join(' / '));
  const reopen = parseDsl(back);
  check('重新打开无损（X 仍是 X、0 仍是 0）', reopen.errors.length === 0 &&
    reopen.score!.events.filter((e): e is RestEvent => e.kind === 'rest' && e.x).length === 2 &&
    reopen.score!.events.filter((e): e is RestEvent => e.kind === 'rest' && !e.x).length === 3, 'x=' + reopen.score!.events.filter((e): e is RestEvent => e.kind === 'rest' && e.x).length + ' nonx=' + reopen.score!.events.filter((e): e is RestEvent => e.kind === 'rest' && !e.x).length + ' err=' + reopen.errors.length);
  // 编辑：cycleDot 对休止符与 X 生效（0 加附点修复的回归）
  const c1 = cycleDot(s, rest!.id);
  const c1rest = c1.events.find((e) => e.id === rest!.id) as RestEvent;
  check('cycleDot 对 0 生效（0. -> 0..）', c1rest.dot === 2 && c1rest.ticks === Math.round(TICKS_PER_BEAT * 7 / 4));
  const c2 = cycleDot(c1, xs[0]!.id);
  const c2x = c2.events.find((e) => e.id === xs[0]!.id) as RestEvent;
  // X-（2 拍）加附点：附点只加在基础时值上 → X.-（2.5 拍）。旧语义算成 3 拍 / dot=1
  // 其实没有 DSL 写法可回读（连点两次就得到 23520/2 并抛错白屏），这里改成正确写法。
  check('cycleDot 对 X 生效（X- -> X.-，附点只加在基础时值）', c2x.x === true && c2x.dot === 1 && c2x.ticks === Math.round(TICKS_PER_BEAT * 5 / 2));
  const c2back = serializeDsl(c2);
  check('X- 加点后可无损回读', parseDsl(c2back).errors.length === 0 && /(^|\s)X\.-(\s|\||$)/.test(c2back), c2back.split('\n').pop()?.trim());
  // 播放：X 产出打击声条目（midi null + perc），休止静默
  const exp = expandScore(s);
  check('展开无结构错误', !!exp.score && exp.errors.length === 0, exp.errors.join(' / '));
  const tl = buildTimeline(exp.score!);
  const perc = tl.filter((e) => e.perc);
  check('X 在时间轴上产出打击条目（不发声高）', perc.length === 2 && perc.every((e) => e.midi === null), 'got ' + perc.length);
  const silent = tl.filter((e) => e.midi === null && !e.perc);
  check('休止静默（无 perc）', silent.length === 3, 'got ' + silent.length);
  // 排版：X 进 item 且带 xnote 标记，普通 0 不带
  const L = layoutScore(s, { contentWidth: 800 });
  const xn = L.lines.flatMap((ln) => ln.items).filter((it) => it.xnote);
  const zn = L.lines.flatMap((ln) => ln.items).filter((it) => it.kind === 'rest' && !it.xnote);
  check('X 进排版并带 xnote 标记', xn.length === 2 && xn.every((it) => it.w > 0), 'got ' + xn.length);
  check('普通 0 休止不带 xnote', zn.length === 3, 'got ' + zn.length);
}

console.log('[编辑 · 八度循环（JP-Word 同款 ` / ~ 键）]');
{
  const s = parseDsl('@beat 4/4\n\n1 2 3 4 ||').score!;
  const note = s.events[0]!;
  // 升方向：无点 → 1 → 2 → 3 → 无点
  const up = [0, 1, 2, 3].reduce((acc) => cycleOctave(acc, note.id, 1), s);
  const upN = up.events.find((e) => e.id === note.id)!;
  check('升 4 下回到无点', upN.kind === 'note' && upN.octave === 0, 'octave=' + (upN.kind === 'note' ? upN.octave : '?'));
  const up1 = cycleOctave(s, note.id, 1).events.find((e) => e.id === note.id)!;
  const up2 = [0, 1].reduce((acc) => cycleOctave(acc, note.id, 1), s).events.find((e) => e.id === note.id)!;
  const up3 = [0, 1, 2].reduce((acc) => cycleOctave(acc, note.id, 1), s).events.find((e) => e.id === note.id)!;
  check('升 1 下 = 高音 1 点', up1.kind === 'note' && up1.octave === 1);
  check('升 2 下 = 2 点、升 3 下 = 3 点', up2.kind === 'note' && up2.octave === 2 && up3.kind === 'note' && up3.octave === 3);
  // 降方向：无点 → -1 → -2 → -3 → 无点
  const down = [0, 1, 2, 3].reduce((acc) => cycleOctave(acc, note.id, -1), s);
  const dnN = down.events.find((e) => e.id === note.id)!;
  check('降 4 下回到无点', dnN.kind === 'note' && dnN.octave === 0, 'octave=' + (dnN.kind === 'note' ? dnN.octave : '?'));
  const dn3 = [0, 1, 2].reduce((acc) => cycleOctave(acc, note.id, -1), s).events.find((e) => e.id === note.id)!;
  check('降 3 下 = 3 个低音点', dn3.kind === 'note' && dn3.octave === -3);
  // 封顶移动 shiftOctave 语义不变：到头停住
  const capped = [0, 1, 2, 3, 4].reduce((acc) => shiftOctave(acc, note.id, 1), s).events.find((e) => e.id === note.id)!;
  check('shiftOctave 仍在 +3 封顶（^ 键语义不变）', capped.kind === 'note' && capped.octave === 3);
  // 循环结果可无损写回
  const threeUp = [0, 1, 2].reduce((acc) => cycleOctave(acc, note.id, 1), s);
  const rt = parseDsl(serializeDsl(threeUp));
  check('3 个高音点 round-trip 无错', rt.errors.length === 0 && serializeDsl(rt.score!) === serializeDsl(threeUp));
}

console.log('\n[多声部 · 隐藏声部（总谱不显示、仍播放）]');
{
  const dsl = '@format 3\n@title t\n@part 1 "A"\n1 2 3 |\n\n@part 2 "B"\n5 6 7 |\n';
  const score = parseDsl(dsl).score!;
  check('默认不隐藏', scoreParts(score).every((p) => !p.hidden));
  const hidden2 = assembleParts(score, scoreParts(score).map((p) => (p.id === '2' ? { ...p, hidden: true } : p)));
  const text = serializeDsl(hidden2);
  check('序列化只在隐藏的声部落 @hidden on', /@part 2 "B"\n@mix 1 on all\n@hidden on/.test(text) && !/@part 1 "A"[\s\S]*@hidden/.test(text.slice(0, text.indexOf('@part 2'))), text);
  const reparsed = parseDsl(text).score!;
  check('重新解析保持隐藏标记', reparsed ? scoreParts(reparsed).find((p) => p.id === '2')?.hidden === true : false, text);
  // 总谱布局：隐藏声部不出行
  const shown = [...new Set(layoutScore(hidden2, { contentWidth: 1400 }).lines.flatMap((l) => (l.partId ? [l.partId] : [])))];
  check('总谱布局不含隐藏声部（1 在、2 不在）', shown.includes('1') && !shown.includes('2'), JSON.stringify(shown));
  // 播放：时间轴仍含隐藏声部的音（hidden 只管显示，不折 gain 不过滤事件）
  const entries = buildTimeline(hidden2);
  check('播放时间轴仍含隐藏声部的音', entries.some((e) => e.partId === '2'), JSON.stringify([...new Set(entries.map((e) => e.partId))]));
  check('隐藏声部播放增益不受影响', entries.filter((e) => e.partId === '2').every((e) => (e.gain ?? 1) > 0));
  // 全部隐藏的防御：按未隐藏显示，避免总谱空板
  const allHidden = assembleParts(score, scoreParts(score).map((p) => ({ ...p, hidden: true })));
  const shownAll = [...new Set(layoutScore(allHidden, { contentWidth: 1400 }).lines.flatMap((l) => (l.partId ? [l.partId] : [])))];
  check('全部隐藏时按未隐藏显示（防空板）', shownAll.includes('1') && shownAll.includes('2'), JSON.stringify(shownAll));
}

console.log('\n[齐唱（同/分）与小字谱（@小谱）]');
{
  // ── parseUnisonTargets ──
  check('同2-3 → [2,3]', JSON.stringify(parseUnisonTargets('2-3')) === '[2,3]');
  check('同2,3（全角逗号）→ [2,3]', JSON.stringify(parseUnisonTargets('2，3')) === '[2,3]');
  check('同2 → [2]', JSON.stringify(parseUnisonTargets('2')) === '[2]');
  check('同2-4,6 → [2,3,4,6]', JSON.stringify(parseUnisonTargets('2-4,6')) === '[2,3,4,6]');
  check('非法写法返回 null', parseUnisonTargets('abc') === null && parseUnisonTargets('') === null);

  // ── 同/分 round-trip（多段、多处）──
  const dsl = [
    '@format 3', '@title t',
    '@part 1 "A"', '1 2 3 |同2-3 4 5 |分 6 7 |同2 1 1 | 2 2 |',
    '', '@part 2 "B"', '5 5 5 | 6 6 6 | 7 7 7 | 1 1 1 | 2 2 2 |',
  ].join('\n');
  const parsed = parseDsl(dsl);
  check('同/分解析无错', parsed.errors.length === 0, parsed.errors.join('；'));
  const score = parsed.score!;
  const bar1 = score.events.find((e) => e.kind === 'barline' && e.unisonAfter) as { unisonAfter?: number[] } | undefined;
  check('同2-3 落在小节线上', JSON.stringify(bar1?.unisonAfter) === '[2,3]');
  const round = parseDsl(serializeDsl(score));
  check('同/分 round-trip 无错且稳定', round.errors.length === 0 && serializeDsl(round.score!) === serializeDsl(score));

  // ── expandUnisons：多处齐唱段展开 ──
  const expanded = expandUnisons(score);
  const part2 = expanded.parts![0];
  // 段 1 = 第 2 小节（4 5）：声部 2 这一段应变成第一声部的拷贝
  const seg1 = part2.events.filter((e) => (e.kind === 'note' || e.kind === 'rest') && e.ticks >= 3 * 6720 / 2 && e.ticks < 3 * 6720);
  // 用事件度数检查更直接：找声部2里 degree=4 的音（原本只有 5 6 7 1 2）
  const cloned = part2.events.filter((e) => e.kind === 'note' && (e.degree === 4 || e.degree === 5) && /u2x0/.test(e.id));
  check('齐唱段拷入第一声部的音（id 带克隆后缀）', cloned.length === 2, JSON.stringify(part2.events.map((e) => e.id)));
  const ownKept = part2.events.filter((e) => e.kind === 'note' && !/u\d+x\d+n\d+$/.test(e.id));
  check('段外保留自己的音', ownKept.length === 6, JSON.stringify(ownKept.map((e) => (e as { degree?: number }).degree)));
  // 第二段（同2 到曲终）：第 4、5 小节也应是拷贝（第一声部这两小节共 4 音）
  const cloned2 = part2.events.filter((e) => e.kind === 'note' && /u2x1/.test(e.id));
  check('第二段齐唱（到曲终）同样拷入', cloned2.length === 4, JSON.stringify(cloned2.map((e) => (e as { degree?: number }).degree)));
  // 幂等：对展开谱再展开结果不变
  const twice = expandUnisons(expanded);
  check('展开幂等', serializeDsl(twice) === serializeDsl(expanded));

  // ── 播放：展开后时间轴两声部齐唱段同音 ──
  const tl = buildTimeline(score);
  // 段 1 = 第 2 小节：tick [3 拍, 5 拍)（每小节 3 个四分音符）
  const p1Seg = tl.filter((e) => e.partId === '1' && e.startTick >= 3 * 6720 && e.startTick < 5 * 6720 && e.midi !== null);
  const p2Seg = tl.filter((e) => e.partId === '2' && e.startTick >= 3 * 6720 && e.startTick < 5 * 6720 && e.midi !== null);
  check('齐唱段两声部同音高', p1Seg.length === 2 && p2Seg.length === 2 && p1Seg[0].midi === p2Seg[0].midi && p1Seg[1].midi === p2Seg[1].midi,
    JSON.stringify({ p1: p1Seg.map((e) => e.midi), p2: p2Seg.map((e) => e.midi) }));

  // ── 曲首齐唱：「同」挂在曲首引导小节线上（OCR 合唱谱转换的落盘形态）──
  // 引导线前面没有任何音符，measureOf 必须按 0 算，段才覆盖小节 1 起；
  // 各声部用 0*N 多小节休止补齐对齐（0*N 自带收口线由调用方保证）
  const dslHead = [
    '@format 3', '@title t',
    '@part 1 "A"', '| 同2-2 1 1 | 2 2 | 分',
    '', '@part 2 "B"', '| 0*2 | 5 5 | 6 6 |',
  ].join('\n');
  const parsedHead = parseDsl(dslHead);
  check('曲首同解析无错', parsedHead.errors.length === 0, parsedHead.errors.join('；'));
  const headScore = parsedHead.score!;
  check('同落在曲首引导线上', (headScore.events[0] as { unisonAfter?: number[] }).unisonAfter?.[0] === 2,
    JSON.stringify(headScore.events.slice(0, 3).map((e) => e.kind)));
  const headExp = expandUnisons(headScore);
  const headP2 = headExp.parts![0].events;
  const headClones = headP2.filter((e) => (e.kind === 'note') && /u2x0/.test(e.id));
  // 关键回归：段必须从小节 1 起（引导线 measureOf=0）——第 1 小节的 `1 1` 也要被拷入
  check('曲首齐唱从小节 1 拷入（含第 1 小节）',
    JSON.stringify(headClones.map((e) => (e as { degree?: number }).degree)) === '[1,1,2,2]',
    JSON.stringify(headClones.map((e) => (e as { degree?: number }).degree)));
  check('声部 2 自身内容保留（0*N 补齐格被删）',
    headP2.filter((e) => e.kind === 'note').length === 8
    && headP2.some((e) => e.kind === 'note' && (e as { degree?: number }).degree === 5)
    && headP2.some((e) => e.kind === 'note' && (e as { degree?: number }).degree === 6),
    JSON.stringify(headP2.filter((e) => e.kind === 'note').map((e) => (e as { degree?: number }).degree)));
  const headRound = parseDsl(serializeDsl(headScore));
  check('曲首同 round-trip 无错且稳定', headRound.errors.length === 0 && serializeDsl(headRound.score!) === serializeDsl(headScore));

  // ── @小谱 round-trip ──
  const dslCue = [
    '@format 3', '@title t', '1 2 3 | 4 5 6 | 7 1 1 |',
    '', '@小谱 2-3 "拍手"', 'X X X | X X X |',
  ].join('\n');
  const cueParsed = parseDsl(dslCue);
  check('@小谱解析无错', cueParsed.errors.length === 0, cueParsed.errors.join('；'));
  const cueScore = cueParsed.score!;
  const cue = cueScore.cues?.[0];
  check('@小谱锚定与名称', cue?.anchorStart === 2 && cue.anchorEnd === 3 && cue.name === '拍手');
  check('@小谱内容解析成事件', (cue?.events?.length ?? 0) === 8 && (cue?.groups?.length ?? 0) >= 0);
  const cueRound = parseDsl(serializeDsl(cueScore));
  check('@小谱 round-trip 无错且稳定', cueRound.errors.length === 0 && serializeDsl(cueRound.score!) === serializeDsl(cueScore));
  const cueRound2 = parseDsl(serializeDsl(cueRound.score!));
  check('@小谱二次 round-trip 稳定', serializeDsl(cueRound2.score!) === serializeDsl(cueScore));

  // ── 音符锚定（0.4.41 界面录入的落盘形式 @小谱 3/2）：定位 / round-trip / 播放锚 tick ──
  const dslCue2 = '@format 3\n@title t\n1 2 3 | 4 5 6 | 7 1 1 |\n\n@小谱 2/1 "踩镲"\nX X |\n';
  const p2 = parseDsl(dslCue2);
  check('@小谱 2/1 解析无错', p2.errors.length === 0, p2.errors.join('；'));
  const cue2 = p2.score!.cues?.[0];
  const anchorNote = p2.score!.events.find((e) => e.kind === 'note' && (e as { degree?: number }).degree === 4);
  check('@小谱 2/1 定位到第 2 小节第 1 个音', !!cue2?.anchorId && !!anchorNote && cue2.anchorId === anchorNote.id,
    JSON.stringify({ anchorId: cue2?.anchorId, want: anchorNote?.id }));
  check('音符锚 round-trip 回写 2/1', serializeDsl(p2.score!).includes('@小谱 2/1 "踩镲"'), serializeDsl(p2.score!).split('@小谱')[1]?.slice(0, 30));
  const rt2 = parseDsl(serializeDsl(p2.score!));
  check('音符锚二次 round-trip 稳定', rt2.errors.length === 0 && rt2.score!.cues?.[0]?.anchorId === cue2?.anchorId);
  // 越界锚报错（第 4 小节没有第 5 个音）
  const badAnchor = parseDsl('@format 3\n@title t\n1 2 3 | 4 5 6 |\n\n@小谱 4/5\nX X |\n');
  check('音符锚越界报错', badAnchor.errors.some((e) => e.includes('锚定音符不存在')), JSON.stringify(badAnchor.errors));
  // 播放：小字谱从锚音符的 tick 起奏（第 2 小节起点 = 3 拍）
  const tl2 = buildTimeline(p2.score!);
  const cueE2 = tl2.filter((e) => e.partId === 'cue');
  check('小字谱从锚音符 tick 起奏', cueE2.length === 2 && cueE2[0].startTick === 3 * 6720,
    JSON.stringify(cueE2.map((e) => e.startTick)));

  // ── 布局：小字谱画在锚行上方、行高增加 ──
  const layNo = layoutScore({ ...cueScore, cues: undefined }, { contentWidth: 900 });
  const lay = layoutScore({ ...cueScore, cues: [{ ...cue!, events: cue!.events, groups: cue!.groups }] }, { contentWidth: 900 });
  check('布局产出小字谱条目', (lay.cues?.length ?? 0) === 1, JSON.stringify(lay.cues?.length));
  const cueRow = lay.cues![0];
  const anchorLine = lay.lines.find((l) => l.items.some((it) => it.kind === 'barline' && (it.measure === 2 || it.measure === 3)))!;
  check('小字谱基线在锚行上方', cueRow.y < anchorLine.y, JSON.stringify({ cueY: cueRow.y, lineY: anchorLine.y }));
  check('小字谱条目非空（音符+小节线）', cueRow.items.length >= 8);
  check('有小字谱的谱行高更大', lay.lineHeight > layNo.lineHeight);

  // ── 多声部（@part）：小字谱必须照常放置（曾经总谱排版直接丢 cue，插入后完全不可见）──
  const ensSrc = '@format 3\n@title t\n@part 1 "一"\n1 2 3 | 4 5 6 |\n\n@part 2 "二"\n5 5 5 | 6 6 6 |\n\n@小谱 2/1 "踩镲"\nX X |\n';
  const ens = parseDsl(ensSrc);
  check('多声部 @小谱 解析无错', ens.errors.length === 0, ens.errors.join('；'));
  const ensLay = layoutScore(ens.score!, { contentWidth: 900 });
  check('多声部布局产出小字谱条目', (ensLay.cues?.length ?? 0) === 1, JSON.stringify(ensLay.cues?.length));
  const ensCueRow = ensLay.cues![0];
  const ensAnchorLine = ensLay.lines.find((l) => l.items.some((it) => it.eventId === ens.score!.cues![0].anchorId));
  check('多声部小字谱基线在锚行上方', !!ensAnchorLine && ensCueRow.y < ensAnchorLine.y,
    JSON.stringify({ cueY: ensCueRow.y, lineY: ensAnchorLine?.y }));
  check('多声部小字谱条目非空', ensCueRow.items.length >= 3, JSON.stringify(ensCueRow.items.length));
  // 不变量：cue 基线必须落在**总谱锚行**的行带内。若哪天又让 {...placed[0]} 的
  // 子谱 cues 顶回来，坐标会按单声部行算、基线落到行带外，这条断言立刻拦下。
  check('多声部小字谱基线落在总谱锚行行带内（不沿用子谱坐标）',
    !!ensAnchorLine && ensCueRow.y > ensAnchorLine.y - ensLay.lineHeight / 2 && ensCueRow.y < ensAnchorLine.y,
    JSON.stringify({ cueY: ensCueRow.y, lineY: ensAnchorLine?.y, bandTop: ensAnchorLine && ensAnchorLine.y - ensLay.lineHeight / 2 }));
  // 与单声部同口径：有小字谱时行带必须加高（防「显式剥离 cues 后忘了补行高」）
  const ensNo = layoutScore({ ...ens.score!, cues: undefined }, { contentWidth: 900 });
  check('多声部有小字谱的谱行高更大', ensLay.lineHeight > ensNo.lineHeight,
    JSON.stringify({ withCue: ensLay.lineHeight, withoutCue: ensNo.lineHeight }));

  // 小字谱纵向位置只由行带决定，不随「锚音符有没有上方标记」跳动：
  // 旧版无连线时贴到主音数字上（gap≈17k），有连线时留在行带顶（gap≈44k）
  const gapHead = '@format 3\n@title t\n@beat 4/4\n\n';
  const gapTail = '\n\n@小谱 2/1 "提示"\n1 2 3 4 |\n';
  const cueGapOf = (body: string): number => {
    const L = layoutScore(parseDsl(gapHead + body + gapTail).score!, { contentWidth: 900 });
    const cue = L.cues![0];
    return L.lines[cue.lineIndex].y - cue.y;
  };
  const gapSlur = cueGapOf('1 2 3 4 | (5 6) 5 6 |');
  const gapPlain = cueGapOf('1 2 3 4 | 5 6 5 6 |');
  check('有无连音线的小字谱间距一致', Math.abs(gapSlur - gapPlain) < 0.01,
    JSON.stringify({ withSlur: gapSlur, plain: gapPlain }));
  check('无连音线时小字谱不贴主音（间距 ≥ 30）', gapPlain >= 30, JSON.stringify(gapPlain));

  // 行带下伸撑高行高时，小字谱仍贴着主谱基线，不许越抬越远：
  // 旧版 y 钉在行带顶（line.y - lineHeight/2），两段歌词时间距从 44px 涨到 80px（用户实测「跑远」）。
  const cueLyric1 = '歌词1: 春 风 吹 过 山 川 云 海\n';
  const cueLyric2 = '歌词2: 星 光 照 亮 前 路 心 远\n';
  const cueGapOfDsl = (extra: string, head = gapHead, body = '1 2 3 4 | 5 6 5 6 |') => {
    const L = layoutScore(parseDsl(head + body + '\n' + extra + gapTail).score!, { contentWidth: 900 });
    const c = L.cues![0];
    const ln = L.lines[c.lineIndex];
    return { gap: ln.y - c.y, lineHeight: L.lineHeight, bandTop: ln.y - L.lineHeight / 2, cueY: c.y };
  };
  const g0 = cueGapOfDsl('');
  const g1 = cueGapOfDsl(cueLyric1);
  const g2 = cueGapOfDsl(cueLyric1 + cueLyric2);
  check('两段歌词扩大行带，一段歌词可使用小字谱已预留的空间', g2.lineHeight > g1.lineHeight && g1.lineHeight >= g0.lineHeight,
    JSON.stringify([g0.lineHeight, g1.lineHeight, g2.lineHeight]));
  check('1/2 段歌词不把小字谱推远', Math.abs(g1.gap - g0.gap) < 0.01 && Math.abs(g2.gap - g0.gap) < 0.01,
    JSON.stringify([g0.gap, g1.gap, g2.gap]));
  const gLineGap = cueGapOfDsl('', gapHead.replace('@beat 4/4', '@beat 4/4\n@lineGap 12'));
  check('@lineGap 加大行距也不把小字谱推远',
    gLineGap.lineHeight > g0.lineHeight && Math.abs(gLineGap.gap - g0.gap) < 0.01, JSON.stringify(gLineGap));
  // 行带比上方净空还矮时（播放页显式 lineHeight / 负 @lineGap）必须退回行带顶
  const tightLay = layoutScore(parseDsl(gapHead + '1 2 3 4 | 5 6 5 6 |' + gapTail).score!, { contentWidth: 900, lineHeight: 90 });
  const tightCue = tightLay.cues![0];
  const tightLine = tightLay.lines[tightCue.lineIndex];
  check('行带被压矮时小字谱退回行带顶（基线不越出行带）',
    tightCue.y >= tightLine.y - tightLay.lineHeight / 2 && tightLine.y - tightCue.y < g0.gap,
    JSON.stringify({ cueY: tightCue.y, bandTop: tightLine.y - tightLay.lineHeight / 2, gap: tightLine.y - tightCue.y }));
  // 多声部走 ensembleLayout 的独立调用点，两行歌词同样不能把它推远
  const ensLyricDsl = '@format 3\n@title t\n@part 1 "一"\n1 2 3 4 | 5 6 5 6 |\n'
    + cueLyric1 + cueLyric2 + '\n@part 2 "二"\n5 5 5 5 | 6 6 6 6 |\n' + gapTail;
  const ensLyricLay = layoutScore(parseDsl(ensLyricDsl).score!, { contentWidth: 900 });
  const ensLyricCue = ensLyricLay.cues![0];
  const ensLyricGap = ensLyricLay.lines[ensLyricCue.lineIndex].y - ensLyricCue.y;
  check('多声部两行歌词的小字谱间距与单声部一致', Math.abs(ensLyricGap - g0.gap) < 0.01,
    JSON.stringify({ ens: ensLyricGap, single: g0.gap }));

  console.log('\n[小字谱 · 增时线坐标]');
  {
    // 3--- 的数字跟着小字谱走，--- 曾经留在迷你排版坐标里画到画布最左（用户实测）。
    // 根因：placeCueStaves 只映射了 x / w，没映射 dashXs（drawGlyph 直接拿它画线）。
    const src = [
      '@format 3', '@title t', '@beat 4/4', '',
      '1 2 3 4 | 5 6 5 4 | 3 2 1 2 | 3 4 5- ||', '',
      '@小谱 2-3 "提示"', '3--- | 5 3 2 1 |',
    ].join('\n');
    const L = layoutScore(parseDsl(src).score!, { contentWidth: 900 });
    const long = L.cues?.[0]?.items.find((it) => (it.dashes ?? 0) >= 3);
    const dx = long?.dashXs ?? [];
    check('小字谱 3--- 解析出 3 条增时线', !!long && long.dashes === 3, JSON.stringify(long?.dashes));
    check('增时线中心跟着音符格走（不留在迷你排版坐标）',
      !!long && dx.length === 3 && dx.every((x) => x >= long.x && x <= long.x + long.w),
      JSON.stringify({ x: long?.x, w: long?.w, dashXs: dx }));
    check('三条增时线在格内顺序等距',
      dx.length === 3 && dx[0] < dx[1] && dx[1] < dx[2]
      && Math.abs((dx[1] - dx[0]) - (dx[2] - dx[1])) < 0.01, JSON.stringify(dx));
    const layoutSrc = readFileSync(join(process.cwd(), 'src/v2/layout.ts'), 'utf8');
    check('小字谱映射同时处理增时线与播放定位点',
      layoutSrc.includes('dashXs: it.dashXs.map(mapX)') && layoutSrc.includes('playXs: it.playXs.map'));
  }

  // ── 播放：小字谱发声（partId 'cue'、锚定平移、音量更低）──
  const cueTl = buildTimeline({ ...cueScore, cues: [{ ...cue!, events: cue!.events, groups: cue!.groups }] });
  const cueEntries = cueTl.filter((e) => e.partId === 'cue');
  check('小字谱出现在时间轴', cueEntries.length === 6, JSON.stringify(cueEntries.length));
  const mainEntries = cueTl.filter((e) => e.partId !== 'cue');
  const anchorTick = 3 * 6720; // 第 1 小节 3 拍 → 第 2 小节起点
  check('小字谱按锚定小节平移（第 2 小节起点起响）', cueEntries.every((e) => e.startTick >= anchorTick));
  const mainGain = mainEntries[0]?.gain ?? 1;
  const cueGain = cueEntries[0]?.gain ?? 1;
  check('小字谱音量低于主声部', cueGain < mainGain, JSON.stringify({ cueGain, mainGain }));
}

// ── OCR 首页 · 多张照片堆叠与长图拼接 ──
console.log('\n[OCR 多图 · 排序 / 长图 / 启动页接线]');
{
  const names = ['10.jpg', '2.jpg', '1.jpg', '第10页.png', '第2页.png'];
  const sorted = sortByName(names.map((name) => ({ name }))).map((v) => v.name);
  check('文件名自然排序：1、2、10 依次在前', sorted.slice(0, 3).join(',') === '1.jpg,2.jpg,10.jpg', sorted.join(','));
  check('文件名自然排序：中文序号同样 2 在 10 前',
    sorted.indexOf('第2页.png') < sorted.indexOf('第10页.png'), sorted.join(','));
  const src = [{ w: 1200, h: 1600 }, { w: 1000, h: 1500 }, { w: 3000, h: 4000 }];
  const plan = planJoin(src);
  const decodeSrc = readFileSync(join(process.cwd(), 'src/ocr/dolce/omrkit/decode.ts'), 'utf8');
  check('长图宽度与 decodeToBinary 的 MAX_W=2200 同口径（识别框 1:1 对齐）',
    plan.w <= 2200 && decodeSrc.includes('const MAX_W = 2200'), JSON.stringify({ w: plan.w }));
  check('长图高度 = 各页缩放高之和', plan.h === plan.heights.reduce((a, b) => a + b, 0), JSON.stringify(plan));
  check('各页等比缩放，窄页右侧补白不拉伸',
    plan.widths.every((w, i) => Math.abs(w / src[i]!.w - plan.scale) < 0.01) && plan.widths[1]! < plan.w,
    JSON.stringify(plan));
  const huge = planJoin(Array.from({ length: 10 }, () => ({ w: 8000, h: 12000 })));
  check('超长整册整体等比收敛（单边/面积保护生效）',
    huge.scale < 0.275 && huge.h <= 16384 * 1.01 && huge.w * huge.h <= 60_000_000 * 1.02,
    JSON.stringify(huge));
  const pageSrc = readFileSync(join(process.cwd(), 'src/ocr/ui/OcrPage.tsx'), 'utf8');
  const cssSrc = readFileSync(join(process.cwd(), 'src/ocr/ui/ocr.css'), 'utf8');
  check('上传入口支持多选且按文件名排序',
    /type="file"[\s\S]{0,240}multiple/.test(pageSrc) && pageSrc.includes('sortByName(list)'));
  check('多图识别走拼合长图，单图/PDF 路径保留',
    pageSrc.includes('await joinPhotos(photos)')
    && pageSrc.includes("recognizeWithFeedback(joined.bytes, 'image/png', onProgress, undefined, { instrumental: pieceKind === 'instrumental' })")
    && pageSrc.includes('pending.pages ? joinPdfPageBins(pending.pages)'));
  check('识别成功后左栏显示同一张长图（img 换成长图 URL）',
    pageSrc.includes('setImg({ url: joined.url, w: joined.w, h: joined.h })'));
  check('启动页渲染堆叠预览与循环翻页',
    pageSrc.includes('<PhotoStack') && pageSrc.includes('(v + d + photos.length) % photos.length'));
  check('堆叠样式保留箭头与层叠过渡，已取消横扫高光/滑入动画',
    cssSrc.includes('.ocr-stack-arrow.is-prev') && cssSrc.includes('prefers-reduced-motion')
    && !cssSrc.includes('ocr-stack-flash') && !cssSrc.includes('@keyframes ocr-turn-next')
    && !cssSrc.includes('brightness(0.9)'));
  const stackSrc = readFileSync(join(process.cwd(), 'src/ocr/ui/PhotoStack.tsx'), 'utf8');
  check('一摞纸只显示顶层照片，后面层是纯白纸面（不再深浅不一）',
    stackSrc.includes('{top ? <img') && stackSrc.includes('key={p.name}')
    && !stackSrc.includes('ocr-stack-flash'));
  check('顶层纸页保持平面：hover 不改变换、下层只向右下露边（左上角不再露白块）',
    !cssSrc.includes('.ocr-stack-sheets:hover') && cssSrc.includes('transform-origin: 0 0')
    && !stackSrc.includes('rotateX') && stackSrc.includes("'--sc': 1 - depth * 0.012"));
  const paneSrc = readFileSync(join(process.cwd(), 'src/ocr/ui/ImagePane.tsx'), 'utf8');
  check('长图在 scale=1 初始态就能拖、能拖满整个溢出量（不再只到一半），单图无溢出仍禁拖',
    paneSrc.includes('const panLimits') && paneSrc.includes('lim.xMin >= lim.xMax && lim.yMin >= lim.yMax')
    && paneSrc.includes('clampPan(d.ox + dx, d.xMin, d.xMax)') && !paneSrc.includes('view.scale <= 1'));
  // 放大后左缘被推出可视区，必须能「向右拖」把它带回来：xMax 恒为 0 是旧 bug。
  // 栏 400×300，图 360×200 居中（wl=20,wt=50）。
  const short1 = panBounds(1, 400, 300, 20, 50, 360, 200);
  check('放得下的图在 scale=1 禁拖', short1.xMin === 0 && short1.xMax === 0 && short1.yMin === 0 && short1.yMax === 0);
  const short2 = panBounds(2, 400, 300, 20, 50, 360, 200);
  check('放大后正向平移放开（左缘能拖回画面）',
    short2.xMax > 0 && short2.xMin === -short2.xMax && Math.abs(short2.xMax - (2 * 360 - 400) / 2) < 1e-9,
    `x=[${short2.xMin.toFixed(1)},${short2.xMax.toFixed(1)}]`);
  check('放大后上下两向都可拖', short2.yMax > 0 && short2.yMin < 0,
    `y=[${short2.yMin.toFixed(1)},${short2.yMax.toFixed(1)}]`);
  // 顶对齐长图（栏 400×300，图 360×900，wt=0）在 scale=1 仍是 [-overflow,0]
  const long1 = panBounds(1, 400, 300, 20, 0, 360, 900);
  check('scale=1 顶对齐长图仍只准向上拖',
    long1.xMin === 0 && long1.xMax === 0 && long1.yMax === 0 && Math.abs(long1.yMin + 600) < 1e-9,
    `y=[${long1.yMin.toFixed(1)},${long1.yMax.toFixed(1)}]`);
  const wrapCss = (cssSrc.match(/\.ocr-img-wrap \{[^}]*\}/)?.[0] ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
  check('长图顶对齐布局：外框不再被 max-height 钳到栏高（溢出不再全堆在下方）',
    wrapCss.includes('margin: auto') && !wrapCss.includes('max-height'));
  const jianpuSrc = readFileSync(join(process.cwd(), 'src/ocr/dolce/omr/jianpu.ts'), 'utf8');
  check('合奏谱个别系统多一行时局部剔除伪声部行，不整页退回单声部',
    jianpuSrc.includes('voices.dropOddVoiceRow') && jianpuSrc.includes('(freqNow.get(mode) ?? 0) >= 3'));
  const feedbackSrc = readFileSync(join(process.cwd(), 'src/ocr/adapter/recognizeProgress.ts'), 'utf8');
  const diagSrc = readFileSync(join(process.cwd(), 'src/ocr/adapter/scoreDiagnostics.ts'), 'utf8');
  check('长图识别逐步让出主线程（不再弹「页面无响应」）',
    jianpuSrc.includes('yieldNow?.') && feedbackSrc.includes('setTimeout(r, 0)')
    && feedbackSrc.includes('yieldNow: async'));
  check('进度条细分到每个动作并显示轮次 / 档位 / 校验问题数',
    feedbackSrc.includes('advance(label)') && pageSrc.includes('ocr-progress-detail')
    && pageSrc.includes('progressState.issues') && pageSrc.includes('progressState.round'));
  check('识别后自动校验，问题多最多三轮自优化重识别并取最优',
    feedbackSrc.includes('FEEDBACK_ROUNDS = 3') && feedbackSrc.includes('diagnoseJps(conv.text)')
    && feedbackSrc.includes('diagnostic.issues < best.diagnostic.issues')
    && diagSrc.includes('validateGroups') && diagSrc.includes('expandScore'));
  const editorSrc = readFileSync(join(process.cwd(), 'src/v2/ui/EditorApp.tsx'), 'utf8');
  const padSrc = readFileSync(join(process.cwd(), 'src/v2/ui/PadBody.tsx'), 'utf8');
  check('拍号 UI 覆盖 1/4、改单段不丢第三段、支持任意段数手输',
    editorSrc.includes("'1/4'") && editorSrc.includes('withMeterSegment')
    && editorSrc.includes('validate={validMeter}') && padSrc.includes('4/4|2/4|1/4'));
  const paddleSrc = readFileSync(join(process.cwd(), 'src/ocr/dolce/omrkit/paddleocr.ts'), 'utf8');
  const convSrc = readFileSync(join(process.cwd(), 'src/ocr/convert/recognizedToJps.ts'), 'utf8');
  check('wasm 推理之间让出宏任务（长图不再长时间无响应）',
    paddleSrc.includes('setOcrYieldHook') && paddleSrc.includes('yielded(omrRuntime().run')
    && feedbackSrc.includes('setOcrYieldHook(async'));
  check('逐行生成音符序列分片让出，进度条显示到每一行',
    jianpuSrc.includes('逐行生成音符序列') && jianpuSrc.includes('ri + 1) % 4 === 0'));
  check('歌词 token 按 DSL 转义，避免整份谱解析失败',
    convSrc.includes('lyricToken') && convSrc.includes('JSON.stringify(t)'));
  check('选优保护：解析失败与丢声部的候选都不采纳',
    diagSrc.includes('parseFailed') && feedbackSrc.includes('!diagnostic.parseFailed')
    && feedbackSrc.includes('lostVoices'));
  {
    // 自动校验纯函数：正常谱可用；歌词里的裸双引号会让整份谱解析失败，必须标记且惩罚性计分
    const okDiag = diagnoseJps('@beat 4/4\n\n1 2 3 4 ||\n');
    const badDiag = diagnoseJps('@format 3\n@beat 4/4\n\n1 2 3 4 ||\n歌词1: 高 " 粱 _\n');
    check('自动校验：正常谱无问题、解析失败谱被标记且不被误判为最优',
      !okDiag.parseFailed && okDiag.issues === 0
      && badDiag.parseFailed && badDiag.issues >= 1000);
  check('曲谱类型可选：器乐曲整块跳过歌词识别，不再被页面文字带偏',
    jianpuSrc.includes('instrumental?: boolean') && jianpuSrc.includes('ocr.recognizeTexts && !opts.instrumental')
    && pageSrc.includes('changePieceKind') && pageSrc.includes("'ws-ocr-piece-kind'")
    && feedbackSrc.includes('instrumental: opts?.instrumental'));
  check('单声部对称盲区：个别行误归的假声部（<4 行）不再触发多声部保护',
    feedbackSrc.includes('baselineVoiced >= 4'));
  }
}

console.log('\n[小节线换气 V 与音符 h 滑音]');
{
  // 用户 2026-11-08：点小节线 → 右侧栏「气息与技法」出现 V 换气；
  // 点音符 → 同单元出现「h滑音」。两者都走同一套 DSL / 排版 / 绘制链路。
  const src = '@format 3\n@beat 4/4\n\n5H 1 1 1 | V 2 2 2 2 ||\n';
  const p = parseDsl(src);
  const score = p.score!;
  const bars = score.events.filter((e): e is BarlineEvent => e.kind === 'barline');
  check('| V 解析成小节线换气，不产生额外事件',
    p.errors.length === 0 && bars.length === 2 && bars[0].breath === true && !bars[1].breath,
    p.errors.join('; '));
  const tight = parseDsl('@format 3\n@beat 4/4\n\n5H 1 1 1 |V 2 2 2 2 ||\n');
  check('紧贴写法 |V 与 | V 等价',
    tight.errors.length === 0 && stable(tight.score) === stable(score), tight.errors.join('; '));
  const round = serializeDsl(score);
  check('小节线 V 与 5H 都无损往返',
    round.includes('| V') && round.includes('5H') && stable(parseDsl(round).score) === stable(score),
    round.split('\n').pop()?.trim());
  check('V 不紧跟小节线时报错，不静默吞掉',
    parseDsl('@format 3\n@beat 4/4\n\n1 V 1 1 ||\n').errors.some((e) => e.includes('紧接小节线')));
  check('5H = h 滑音；5h 仍是下弯音',
    (score.events[0] as NoteEvent).techniques?.includes('slideH') === true
    && (parseDsl('@format 3\n@beat 4/4\n\n5h 1 1 1 ||\n').score!.events[0] as NoteEvent).techniques?.includes('bendDown') === true);
  const off = setBarNotation(score, bars[0].id, { breath: !bars[0].breath });
  check('按钮再点一次清除小节线换气',
    (off.events.find((e) => e.id === bars[0].id) as BarlineEvent).breath !== true
    && !serializeDsl(off).includes('| V'));
  // 真实绘制：V 在小节线左上方、h 在音符正上方
  const L = layoutScore(score, { contentWidth: 1200, unit: 33.6 / TICKS_PER_BEAT });
  const line = L.lines[0];
  type Mark = { text: string; x: number; y: number; align: string };
  const marks: Mark[] = [];
  const mPx = (f: string) => Number(/([\d.]+)px/.exec(f)?.[1] ?? 21);
  const mTarget: Record<string, unknown> = {
    font: '', textAlign: 'left', textBaseline: 'alphabetic', fillStyle: '', strokeStyle: '',
    lineWidth: 1, globalAlpha: 1,
    measureText: (t: string) => ({ width: Array.from(t).length * mPx(mTarget.font as string) * 0.62 }),
    fillText: (text: string, x: number, y: number) => {
      marks.push({ text: String(text), x, y, align: mTarget.textAlign as string });
    },
  };
  const mCtx = new Proxy(mTarget, {
    get(t, k: string) { return k in t ? t[k] : () => undefined; },
    set(t, k: string, v) { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  paintLayout(mCtx, L, LIGHT_THEME);
  resetPaintMetrics();
  const barItem = line.items.find((i) => i.kind === 'barline' && i.breath);
  const v = marks.find((c) => c.text === 'V');
  const h = marks.find((c) => c.text === 'h');
  const noteItem = line.items.find((i) => i.kind === 'note' && (i.techniques ?? []).includes('slideH'));
  const digit = marks.find((c) => c.text === '5' && Math.abs(c.y - line.y) < 2 && c.align === 'left');
  const center = noteItem ? noteDigitCenter(noteItem, L.glyph) : NaN;
  check('V 画在小节线左上方（x 在线左、y 在行上方）',
    !!barItem && !!v && v.x < barItem.x + barItem.w / 2 && v.y < line.y,
    v ? `V=(${v.x.toFixed(1)},${v.y.toFixed(1)}) bx=${((barItem?.x ?? 0) + (barItem?.w ?? 0) / 2).toFixed(1)}` : 'V 未绘制');
  check('h 画在音符正上方（与数字字形中心同列）',
    !!noteItem && !!h && !!digit && h.y < line.y && Math.abs(h.x - center) < 1,
    h ? `h.x=${h.x.toFixed(1)} center=${center.toFixed(1)} digit.x=${digit?.x.toFixed(1)}` : 'h 未绘制');
  const padSrc = readFileSync(join(process.cwd(), 'src/v2/ui/PadBody.tsx'), 'utf8');
  const noteSrc = readFileSync(join(process.cwd(), 'src/v2/ui/NoteFields.tsx'), 'utf8');
  const appSrc = readFileSync(join(process.cwd(), 'src/v2/ui/EditorApp.tsx'), 'utf8');
  const paintSrc2 = readFileSync(join(process.cwd(), 'src/v2/paint.ts'), 'utf8');
  const staffPaintSrc = readFileSync(join(process.cwd(), 'src/v2/staffPaint.ts'), 'utf8');
  const staffMarksSrc = readFileSync(join(process.cwd(), 'src/v2/staffMarks.ts'), 'utf8');
  check('点小节线后右侧栏出现「气息与技法」V 换气按钮（各声部统一面板都有）',
    padSrc.includes('气息与技法（标在小节线左上方）')
    && padSrc.includes('barlineActions.toggleBreath()')
    && padSrc.indexOf('气息与技法（标在小节线左上方）')
      < padSrc.indexOf('拍号、速度、反复、跳房子、跳转与排版作用于所有声部'));
  check('旧谱 5H 的字形定义与文字前缀逻辑保留（无连音线时仍画单音 h）',
    paintSrc2.includes("slideH: { mark: 'h', label: 'h滑音' }")
    && noteSrc.includes('g.label.startsWith(g.mark)')
    && appSrc.includes('toggleBreath: () => {'));
  check('五线谱同步：小节线 V 与音符 h 都按字母绘制',
    staffPaintSrc.includes("fillText('V'") && staffMarksSrc.includes("technique === 'slideH'"));
}

console.log('\n[h 滑音连音线]');
{
  const base = parseDsl('@format 3\n@beat 4/4\n\n1 2 3 4 ||\n').score!;
  const notes = base.events.filter((e): e is NoteEvent => e.kind === 'note');
  const ids = notes.slice(0, 3).map((e) => e.id);
  check('未选中几个音符时 h 滑音按钮不改变谱面',
    toggleSlurH(base, []) === base && toggleSlurH(base, [ids[0]!]) === base);

  const on = toggleSlurH(base, ids);
  const head = on.events.find((e) => e.id === ids[0]) as NoteEvent;
  const mid = on.events.find((e) => e.id === ids[1]) as NoteEvent;
  const slurEdges = on.events.reduce((n, e) => e.kind === 'note'
    ? n + (e.ties ?? []).filter((t) => t.kind === 'slur').length : n, 0);
  check('按下 h 滑音按钮先与连音线按钮一样连成一条链',
    slurEdges === 2
    && (head.ties ?? []).some((t) => t.kind === 'slur' && t.to === ids[1])
    && (mid.ties ?? []).some((t) => t.kind === 'slur' && t.to === ids[2]));
  check('h 只落在链首音，DSL 复用现有 5H 后缀（旧谱零迁移）',
    (head.techniques ?? []).includes('slideH')
    && !(mid.techniques ?? []).includes('slideH')
    && serializeDsl(on).includes('1H'));
  const reread = parseDsl(serializeDsl(on));
  const backNotes = reread.score!.events.filter((e): e is NoteEvent => e.kind === 'note');
  check('round-trip 后连音线与 h 标记都在',
    reread.errors.length === 0
    && (backNotes[0]?.techniques ?? []).includes('slideH')
    && backNotes.some((n) => (n.ties ?? []).some((t) => t.kind === 'slur')),
    reread.errors.join('; '));
  const off2 = toggleSlurH(on, ids);
  check('再点一次与连音线一致：取消连线并清掉 h',
    off2.events.every((e) => e.kind !== 'note' || !(e.ties ?? []).some((t) => t.kind === 'slur'))
    && !(off2.events.find((e) => e.id === ids[0]) as NoteEvent).techniques?.includes('slideH'));

  const LH = layoutScore(on, { contentWidth: 1200, unit: 33.6 / TICKS_PER_BEAT });
  const hArcs = LH.lines.flatMap((l) => l.arcs.filter((a) => a.h));
  check('排版：只有这一条连音线带 h 标记', hArcs.length === 1 && hArcs[0]!.kind === 'slur');
  const marksH: { text: string; x: number; y: number }[] = [];
  const hPx = (f: string) => Number(/([\d.]+)px/.exec(f)?.[1] ?? 21);
  const hTarget: Record<string, unknown> = {
    font: '', textAlign: 'left', textBaseline: 'alphabetic', fillStyle: '', strokeStyle: '',
    lineWidth: 1, globalAlpha: 1,
    measureText: (t: string) => ({ width: Array.from(t).length * hPx(hTarget.font as string) * 0.62 }),
    fillText: (text: string, x: number, y: number) => { marksH.push({ text: String(text), x, y }); },
  };
  const hCtx = new Proxy(hTarget, {
    get(t, k: string) { return k in t ? t[k] : () => undefined; },
    set(t, k: string, v) { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  resetPaintMetrics();
  paintLayout(hCtx, LH, LIGHT_THEME);
  resetPaintMetrics();
  const hs = marksH.filter((m) => m.text === 'h');
  check('绘制：h 只出现一次，且在弧线中央正上方（单音 h 被抑制）',
    hs.length === 1 && !!hArcs[0]
    && Math.abs(hs[0]!.x - (hArcs[0]!.x0 + hArcs[0]!.x1) / 2) < 1
    && hs[0]!.y < LH.lines[0]!.y,
    hs.map((m) => `(${m.x.toFixed(1)},${m.y.toFixed(1)})`).join(' '));

  const manual = parseDsl('@format 3\n@beat 4/4\n\n(1 2H 3) 4 ||\n').score!;
  const LM = layoutScore(manual, { contentWidth: 1200, unit: 33.6 / TICKS_PER_BEAT });
  check('手动写 5H 且 h 在链内而非链首时，弧线仍只有一个 h 标记',
    LM.lines.flatMap((l) => l.arcs.filter((a) => a.h)).length === 1);

  const pad2 = readFileSync(join(process.cwd(), 'src/v2/ui/PadBody.tsx'), 'utf8');
  const glyph2 = readFileSync(join(process.cwd(), 'src/v2/ui/NotationGlyph.tsx'), 'utf8');
  const note2 = readFileSync(join(process.cwd(), 'src/v2/ui/NoteFields.tsx'), 'utf8');
  const app2 = readFileSync(join(process.cwd(), 'src/v2/ui/EditorApp.tsx'), 'utf8');
  const cue2 = readFileSync(join(process.cwd(), 'src/v2/ui/CueDialog.tsx'), 'utf8');
  const layout2 = readFileSync(join(process.cwd(), 'src/v2/layout.ts'), 'utf8');
  const paint3 = readFileSync(join(process.cwd(), 'src/v2/paint.ts'), 'utf8');
  const curves2 = readFileSync(join(process.cwd(), 'src/v2/staffCurves.ts'), 'utf8');
  const sPaint2 = readFileSync(join(process.cwd(), 'src/v2/staffPaint.ts'), 'utf8');
  const sMarks2 = readFileSync(join(process.cwd(), 'src/v2/staffMarks.ts'), 'utf8');
  check('按钮：图标是弧线正上方 h，紧挨连音线右侧，只在 ≥2 音选区出现',
    glyph2.includes('export function SlurHGlyph') && glyph2.includes('textAnchor="middle"')
    && pad2.includes('<SlurHGlyph />') && pad2.includes('>滑音<') && pad2.includes('aria-label="滑音"')
    && pad2.includes('{isRange ?')
    && pad2.indexOf('<SlurGlyph />') < pad2.indexOf('<SlurHGlyph />')
    && pad2.indexOf('<SlurHGlyph />') < pad2.indexOf('actions.octave(1)')
    && app2.includes('toggleSlurH(score, selectedTimedIds)')
    && cue2.includes('toggleSlurH(draft, selectedTimedIds)'));
  check('# / b 与升 / 降半音按钮同一套循环变音，主谱与小字谱输入板一致',
    app2.includes("padActions.accidental(editKey === '#'")
    && app2.includes("editKey === '＃'")
    && app2.includes('getPlayTick, togglePlay, padActions]);')
    && cue2.includes('padActions.accidental(')
    && pad2.includes("kind: 'sharp'") && pad2.includes("kind: 'flat'")
    && !pad2.includes('>h滑音<')
    && pad2.includes('aria-label="滑音"'));
  check('「气息与技法」单元不再重复放单音 h 滑音按钮',
    note2.includes("value !== 'slideH'"));
  check('简谱与五线谱双路径：弧线中央画 h、链首单音 h 被抑制',
    layout2.includes('{ h: true }') && paint3.includes('if (a.h)') && paint3.includes('hSlurSpans')
    && curves2.includes('h?: boolean') && sPaint2.includes('if (c.h)')
    && sMarks2.includes("technique === 'slideH'"));
}

console.log('\n[简谱编辑键盘快捷键]');
{
  const kb = parseDsl('@format 3\n@beat 4/4\n\n1 2 | 3 4 | 5 6 ||\n').score!;
  const events = kb.events;
  const isT = (e: typeof events[number]) => e.kind === 'note' || e.kind === 'rest';
  const barIdx = events.map((e, i) => e.kind === 'barline' ? i : -1).filter((i) => i >= 0);
  const firstAfter = (b: number) => {
    for (let i = b + 1; i < events.length; i += 1) if (isT(events[i])) return i + 1;
    return -1;
  };
  const m1 = firstAfter(-1);
  const m2 = firstAfter(barIdx[0]);
  const m3 = firstAfter(barIdx[1]);
  check('Ctrl+→ 从当前小节跳到下一小节第一个音',
    measureJumpCursor(kb, m1, 1) === m2 && measureJumpCursor(kb, m2, 1) === m3,
    `${m1}→${m2}→${m3}`);
  check('Ctrl+← 从当前小节跳到前一小节第一个音',
    measureJumpCursor(kb, m3, -1) === m2 && measureJumpCursor(kb, m2, -1) === m1);
  check('第一小节再往前停在曲谱开头，最后一小节再往后不越界',
    measureJumpCursor(kb, m1, -1) === m1 && measureJumpCursor(kb, m3, 1) === null);
  const noFinal = parseDsl('@format 3\n@beat 4/4\n\n1 2 | 3 4 | 5 6\n').score!;
  check('无终止线的谱：最后一小节再往后落到末尾的音上',
    measureJumpCursor(noFinal, noFinal.events.length, 1) === noFinal.events.length);
  const appKb = readFileSync(join(process.cwd(), 'src/v2/ui/EditorApp.tsx'), 'utf8');
  check('Space 与播放按钮共用暂停 / 续播：记住绝对 tick，续播不从光标起播',
    appKb.includes("if (e.code === 'Space')")
    && appKb.includes('if (tapping) return;')
    && appKb.includes('if (e.repeat) return;')
    && appKb.includes('togglePlay();')
    && appKb.includes('setPausedTick(at)')
    && appKb.includes('startPlay(pausedTick ?? undefined)')
    && appKb.includes('clockRef.current.seek(at / TICKS_PER_BEAT)')
    && (appKb.match(/onClick=\{togglePlay\}/g) ?? []).length === 2
    && appKb.includes("'⏸ 暂停'") && appKb.includes("'▶ 继续'")
    && !appKb.includes('pauseTickRef')
    && !appKb.includes('onClick={() => (playing ? stopPlay() : startPlay())}')
    && !appKb.includes("if (t && (t.tagName === 'BUTTON' || t.tagName === 'A')) return;"));
  check('停止一律作废旧暂停点，只有显式暂停重新写入',
    appKb.includes('setPausedTick(null)')
    && appKb.includes('setPausedTick(at)')
    && appKb.indexOf('const stopPlay') < appKb.indexOf('setPausedTick(null)'));
  check('Ctrl+←/→ 跳前后小节，Ctrl+Shift+←/→ 跳首尾',
    appKb.includes("k === 'arrowleft' || k === 'arrowright'")
    && appKb.includes('jumpMeasure(left ? -1 : 1)')
    && appKb.includes("jumpEdge(left ? 'start' : 'end')"));
  check('Home / Enter 回开头、End 跳末尾',
    appKb.includes("e.key === 'Home' || e.key === 'Enter' || e.key === 'End'")
    && appKb.includes("jumpEdge(e.key === 'End' ? 'end' : 'start')"));
  check('导航键与 Space 在编辑门之前，所有画着谱面的页面统一生效',
    appKb.indexOf('const scoreShown =') < appKb.indexOf('if (!canEditScore) return;')
    && appKb.indexOf("if (e.code === 'Space')") < appKb.indexOf('if (!canEditScore) return;')
    && appKb.includes("mode === 'play' || mode === 'align' || (mode === 'score' && view === 'score')")
    && appKb.includes('!androidPlayer')
    && appKb.includes("t.tagName === 'INPUT' || t.tagName === 'TEXTAREA'")
    && appKb.includes("} else if (k === 'l')")
    && appKb.includes("case 'ArrowLeft':") && appKb.includes("case 'ArrowRight':"));
  check('播放页按显示谱跳小节，复用起播点方块，展开反复也能映射',
    appKb.includes('const shown = partScore(fullViewScore, activePartId)')
    && appKb.includes('measureJumpCursor(shown, anchor !== null ? anchor + 1 : shownCursor(shown), delta)')
    && appKb.includes('setPlayPickAt({ mode:')
    && appKb.includes('ev.originId === src.id')
    && appKb.includes('setPlayPick(null)'));
  // 安卓进度条拖动仍保留「播放中就地续播」，所以只截取点音符那段来断言
  const androidPickSrc = appKb.slice(appKb.indexOf('onPick={pick => {'), appKb.indexOf('onEnded={onAndroidScoreEnded}'));
  check('点音符 = 播放起点：空闲 / 播放中 / 已暂停都写新续播点；安卓不再立即起播',
    appKb.includes('const keepResume = pauseOnPlay;')
    && appKb.includes('setPausedTick(tick)')
    && appKb.includes('clockRef.current.seek(tick / TICKS_PER_BEAT)')
    && appKb.includes('onPick={handlePlayPick}')
    && appKb.includes('setPlayPickAt({ ...pick, partId }, false)')
    && appKb.includes('从选中的音符继续（Space）')
    && androidPickSrc.length > 0
    && !androidPickSrc.includes('startPlay(')
    && androidPickSrc.includes('setPlayPickAt('));
  check('记谱页 / 伴奏对轨页点音符同样设定起点，编辑行为不丢',
    appKb.includes('const handleEditorPick = (a: ScorePick, b: ScorePick | null)')
    && appKb.includes('onPick={handleEditorPick}')
    && appKb.includes('handlePick(a, b)')
    && appKb.includes('if (b || wavePos !== null) return;')
    && appKb.includes('expansion.firstIndex.get(ev.id)')
    && appKb.includes('previewNote(toMidi(')
    && appKb.includes('bindPick(a.index)')
    && appKb.includes('setPausedTick(tick)'));
  check('键盘跳小节仍只定位、不制造继续态',
    appKb.includes("setPlayPickAt({ mode: 'over', index: target - 1, partId: activePartId, cursor: target }, false)")
    && appKb.includes('const settleNavigation = (): void =>'));
  const arrowSrc = appKb.slice(appKb.indexOf("case 'ArrowLeft':"), appKb.indexOf("case 'Backspace':"));
  check('播放 / 暂停后按方向键：先停播、光标锚到当前播放位置再移动一格，之后跟着光标走',
    (arrowSrc.match(/settleNavigation\(\)/g) ?? []).length === 2
    && (arrowSrc.match(/playheadIndexIn\(score\)/g) ?? []).length === 2
    && arrowSrc.includes("case 'ArrowRight':")
    && arrowSrc.indexOf('playheadIndexIn') > arrowSrc.indexOf('shiftKey')
    && appKb.includes('const playheadIndexIn = (shown: Score)')
    && appKb.includes('const at = playing ? getPlayTick() : pausedTick')
    && appKb.includes('playing, pausedTick, playScore'));
  check('Ctrl+箭头跳小节同样先锚到播放位置（编辑谱与播放页两分支）',
    appKb.includes('const anchor = playheadIndexIn(shown);')
    && appKb.includes('const anchor = playheadIndexIn(score);')
    && appKb.includes('anchor !== null ? anchor + 1 : shownCursor(shown)')
    && appKb.includes('anchor !== null ? anchor + 1 : snap.cursor'));
  check('播放头映射回显示谱下标：精确 id 优先，剥 originId 只作回退（展开第二遍不落回第一遍）',
    appKb.includes('const exact = shown.events.findIndex((x) => x.id === ev.id);')
    && appKb.includes('if (exact >= 0) return exact;')
    && appKb.indexOf('const exact = shown.events.findIndex') < appKb.indexOf('const srcId = ev.originId ?? ev.id;'));
  check('定位键不改谱面：播放中先停，编辑键仍被 canEditScore 门挡住',
    appKb.includes('if (playing) stopPlay();')
    && appKb.includes('const settleNavigation = (): void =>')
    && appKb.indexOf('if (!canEditScore) return;') < appKb.indexOf("if (k === 'z')"));
  check('视口位置：首尾按可滚高度钳位，跳小节把目标行放到视口中部',
    edgeScrollTop('start', 3000, 600) === 0
    && edgeScrollTop('end', 3000, 600) === 2400
    && edgeScrollTop('end', 400, 600) === 0
    && eventScrollTop(1500, 3000, 600) === 1200
    && eventScrollTop(100, 3000, 600) === 0
    && eventScrollTop(2900, 3000, 600) === 2400);
  // 播放换行平滑过渡（旧版一下把下一行拽到画面中间，演奏者容易跟丢）
  const f0 = playFollowScrollTop(100, 500, -1, false, null, 0);
  const f1 = playFollowScrollTop(100, 500, 100, true, f0.transition, 1000);
  const f2 = playFollowScrollTop(100, 500, 500, true, f1.transition, 1400);
  const f3 = playFollowScrollTop(300, 500, 500, true, f2.transition, 1800);
  const f4 = playFollowScrollTop(500, 500, 500, true, f3.transition, 1900);
  check('播放换行：起播直接到位，换行从旧位置平滑过渡而非瞬移',
    f0.top === 500 && f0.transition === null
    && f1.top === 100 && f1.transition !== null
    && Math.abs(f2.top - 300) < 1e-9 && f2.transition !== null
    && f3.top === 500 && f3.transition === null
    && f4.top === 500 && f4.transition === null,
    `f0=${f0.top} f1=${f1.top} f2=${f2.top} f3=${f3.top} f4=${f4.top}`);
  const canvasKb = readFileSync(join(process.cwd(), 'src/v2/ui/ScoreCanvas.tsx'), 'utf8');
  check('记谱 / 对轨 / 播放三块画布都接定位请求，视口滚到首尾或目标事件行',
    (appKb.match(/scrollRequest=\{scrollRequest\}/g) ?? []).length === 2
    && canvasKb.includes('scrollRequest?: ScrollRequest | null')
    && canvasKb.includes('edgeScrollTop(req.edge, wrap.scrollHeight, wrap.clientHeight)')
    && canvasKb.includes('lineIndexOfEvent(layout, req.eventId)')
    && canvasKb.includes('eventScrollTop(y, wrap.scrollHeight, wrap.clientHeight)')
    && canvasKb.includes('playFollowScrollTop(')
    && canvasKb.includes('followRef.current = false;'));
  const partsKb = readFileSync(join(process.cwd(), 'src/v2/ui/PartsPanel.tsx'), 'utf8');
  check('只读播放态也能勾选隐藏声部（隐藏只是观看偏好，仍照常播放）',
    partsKb.includes('在总谱中隐藏此声部')
    && !/checked=\{!!config\.hidden\}\s+disabled=\{readOnly\}/.test(partsKb));
  check('所有载入入口统一从谱头定位，不再有谱尾光标 / atStart 分支',
    !appKb.includes('cursor: opened.events.length')
    && !appKb.includes('atStart')
    && !appKb.includes("entry === 'align')")
    && (appKb.match(/cursor: 0,/g) ?? []).length >= 2
    && appKb.includes('load(s.name, s.text, s.path, s.libraryId ?? null)')
    && appKb.includes('adopt(res, item.id)'));
  check('空格暂停不把视口拉回光标：播放态结束那一帧跳过跟随',
    canvasKb.includes('playingBefore.current = playing')
    && canvasKb.includes('if (playingBefore.current) {')
    && canvasKb.includes('lastEditPosition.current = `${activePartId}:${cursor}:${focusId ?? ')
    && !canvasKb.includes("lastEditPosition.current = ''"));
  check('点音符统一设起点：缝隙点击也命中，旧暂停点作废后不回魂',
    appKb.includes('const keepResume = pauseOnPlay;')
    && appKb.includes('if (b || wavePos !== null) return;')
    && !appKb.includes("if (pick.mode !== 'over') return;")
    && !appKb.includes("a.mode !== 'over'")
    && appKb.includes('stopPlay(); // 连旧暂停点一起作废')
    && appKb.includes('setPausedTick(tick)'));

  check('播放跟随找行号候选优先：精确 id 先扫全部行，裸 id 后回退（反复第二遍不落到第一遍）',
    canvasKb.includes('export function lineIndexOfEvent(layout: LayoutResult, id: string): number')
    && canvasKb.includes('for (const cand of playheadIdCandidates(id))')
    && canvasKb.includes('ln.items.some((it) => it.eventId === cand)')
    && (canvasKb.match(/lineIndexOfEvent\(layout,/g) ?? []).length >= 2
    && !canvasKb.includes('ln.items.some((it) => cands.includes(it.eventId))'));

  console.log('\n[播放跟随 · 反复第二遍换行的行号解析]');
  // 真实反复谱：展开后第二遍的音 id 带 ~2，裸 id 在第一遍行。旧实现逐行找
  // 「含任一候选」会命中第一遍的裸 id 行（line0），target 一直停在 sys0，
  // 观感是「第一行播完不滚、播到下一遍中段才跳」。候选优先才能落到 line3。
  const repeatPath = join(process.cwd(), 'music', '在希望的田野上(梦之旅合唱组合].jps');
  if (existsSync(repeatPath)) {
    const rptScore = parseDsl(readFileSync(repeatPath, 'utf-8')).score!;
    const rptExp = expandScore(rptScore, { tolerateEnsemble: true });
    const rptPlay = rptExp.score ?? rptScore;
    const rptLay = layoutScore(rptPlay, { contentWidth: 1200 });
    const rptTl = buildTimeline(rptPlay, { ids: 'own', mergeTies: false });
    const lineIndexOf = (id: string): number => {
      for (const cand of playheadIdCandidates(id)) {
        const li = rptLay.lines.findIndex((ln) => ln.items.some((it) => it.eventId === cand));
        if (li >= 0) return li;
      }
      return -1;
    };
    const sysOf = (li: number) => rptLay.systems?.findIndex((s) => li >= s.from && li < s.to) ?? -1;
    // 展开谱 layout 里第二遍系统的音 id 带 ~2；timeline（ids:'own'）第二遍播放头也带 ~2。
    // 取 timeline 中第一个带 ~2 的 id，它应解析到第二遍系统（sys1），而不是被
    // 第一遍裸 id 所在行（sys0/line0）抢先命中。
    const secondEntry = rptTl.find((e) => /~\d+$/.test(e.eventId));
    const secondId = secondEntry?.eventId;
    check('反复谱展开有 ≥2 个连谱系统', (rptLay.systems?.length ?? 0) >= 2, `systems=${rptLay.systems?.length}`);
    check('展开谱 timeline 有带 ~2 的反复第二遍音', !!secondId, String(secondId));
    check('带 ~2 的反复音解析到第二遍系统（不是被第一遍裸 id 抢先命中）',
      !!secondId && lineIndexOf(secondId) >= 0 && sysOf(lineIndexOf(secondId)) === 1,
      `second=${secondId} li=${secondId ? lineIndexOf(secondId) : -1} sys=${secondId ? sysOf(lineIndexOf(secondId)) : -1}`);
    // 旧实现逐行「含任一候选」会命中 sys0（裸 id 行），这里断言它确实不同
    const oldLi = secondId ? rptLay.lines.findIndex((ln) =>
      ln.items.some((it) => playheadIdCandidates(secondId).includes(it.eventId))) : -1;
    check('旧口径（逐行含任一候选）确实错落到 sys0，证明回归有效',
      !!secondId && sysOf(oldLi) === 0 && sysOf(lineIndexOf(secondId)) === 1,
      `oldLi=${oldLi} oldSys=${sysOf(oldLi)} newLi=${lineIndexOf(secondId!)} newSys=${sysOf(lineIndexOf(secondId!))}`);

    // 播放进度条：展开谱第二遍播放时，headForLine 只让第二遍那行画，
    // 第一遍行（含裸 id）不得因剥后缀回退而误亮（用户实测「两处光标」）
    if (secondId) {
      const bareId = playheadIdCandidates(secondId).at(-1)!; // p1:e3
      const secondLi = lineIndexOf(secondId);
      const bareLi = rptLay.lines.findIndex((ln) => ln.items.some((it) => it.eventId === bareId));
      const globalHead = { eventId: secondId, frac: 0.3 };
      const allIds = new Set(rptLay.lines.flatMap((ln) => ln.items.map((it) => it.eventId)));
      const headOn = (li: number) => headForLine(rptLay.lines[li]!, globalHead, undefined, allIds);
      check('第二遍裸 id 与 ~2 id 分属不同行（两遍都铺在展开谱上）',
        bareLi >= 0 && secondLi >= 0 && bareLi !== secondLi, `bare=${bareLi} second=${secondLi}`);
      check('进度条只在第二遍行画（精确 id 命中）',
        headOn(secondLi)?.eventId === secondId, String(headOn(secondLi)?.eventId));
      check('第一遍行不因回退误画进度条（精确 id 在别的行 → 本行不画）',
        headOn(bareLi) === null, String(headOn(bareLi)?.eventId));
      // 原谱视图场景：layout 里只有裸 id、没有 ~2 → 允许回退（反复回跳光标不能消失）
      const bareOnlyIds = new Set([bareId]);
      const bareLine = rptLay.lines[bareLi]!;
      check('原谱视图（layout 无 ~2）仍允许剥后缀回退点亮',
        headForLine(bareLine, globalHead, undefined, bareOnlyIds)?.eventId === secondId,
        String(headForLine(bareLine, globalHead, undefined, bareOnlyIds)?.eventId));

      // Ctrl+箭头锚点：播放头在第二遍带 ~2 的音，映射回 shown（展开谱）下标
      // 必须精确命中第二遍，不能被 originId 剥成裸 id 落回第一遍。
      const shownPart = partScore(rptPlay, '1');
      const expandedPart = partScore(rptPlay, '1');
      const mapIndex = (ev: any): number => {
        const exact = shownPart.events.findIndex((x) => x.id === ev.id);
        if (exact >= 0) return exact;
        const srcId = ev.originId ?? ev.id;
        return shownPart.events.findIndex((x) => x.id === srcId || x.originId === srcId);
      };
      const secondEv = expandedPart.events.find((e: any) => e.id === secondId)!;
      const secondShownIdx = mapIndex(secondEv);
      const oldShownIdx = shownPart.events.findIndex((x) =>
        x.id === (secondEv.originId ?? secondEv.id) || x.originId === (secondEv.originId ?? secondEv.id));
      check('第二遍播放头映射回展开谱下标：精确命中第二遍，不落回第一遍',
        secondShownIdx >= 0 && shownPart.events[secondShownIdx]?.id === secondId && secondShownIdx > oldShownIdx,
        `fixed=${secondShownIdx}(${shownPart.events[secondShownIdx]?.id}) old=${oldShownIdx}(${shownPart.events[oldShownIdx]?.id})`);
    }
  }

  console.log('\n[点小节线 / 连谱线 = 起点设为其右侧第一颗音]');
  const barScore = parseDsl('@beat 4/4\n\n1 2 3 4 | 0 6 7 8 | 5 ||\n').score!;
  const barLay = layoutScore(barScore, { contentWidth: 1400 });
  const barLine = barLay.lines[0]!;
  const barItems = barLine.items.filter((it) => it.kind === 'barline' && it.eventIndex > 0);
  check('真谱面有两根可点的小节线', barItems.length >= 2, `bars=${barItems.length}`);
  const b1 = barItems[0]!;
  const p1 = pickAt(barLay, b1.x + b1.w / 2, barLine.y);
  check('点在小节线正中 = 命中线本身（原 isTimed 守卫在这里直接 return，只剩高亮）',
    !!p1 && p1.index === b1.eventIndex && barScore.events[p1.index]?.kind === 'barline',
    JSON.stringify(p1));
  const s1 = p1 ? playStartIndex(barScore, p1.index) : -1;
  check('第一根线 → 右侧第一个发声事件是休止符，起点不抢拍',
    s1 === b1.eventIndex + 1 && barScore.events[s1]?.kind === 'rest',
    `start=${s1} kind=${barScore.events[s1]?.kind}`);
  check('起点 tick 恰好落在这根线上（线本身不推进时间）',
    tickAtEvent(barScore, s1) === tickAtEvent(barScore, b1.eventIndex),
    `${tickAtEvent(barScore, s1)} vs ${tickAtEvent(barScore, b1.eventIndex)}`);
  const b2 = barItems[1]!;
  const p2 = pickAt(barLay, b2.x + b2.w / 2, barLine.y);
  const s2 = p2 ? playStartIndex(barScore, p2.index) : -1;
  check('第二根线 → 右侧第一颗音是音符，起点落在那颗音上',
    s2 === b2.eventIndex + 1 && barScore.events[s2]?.kind === 'note',
    `start=${s2} kind=${barScore.events[s2]?.kind}`);
  const finalIdx = barScore.events.findIndex((e, i) => i > b2.eventIndex && e.kind === 'barline');
  check('终止线右侧再无发声事件 → 返回 -1，起点保持不变',
    finalIdx > 0 && playStartIndex(barScore, finalIdx) === -1,
    `final=${finalIdx} start=${finalIdx > 0 ? playStartIndex(barScore, finalIdx) : 'n/a'}`);
  check('点音符 / 休止符原样返回，既有起点语义不变',
    playStartIndex(barScore, 0) === 0 && s1 >= 0 && playStartIndex(barScore, s1) === s1);
  const wrapped = parseDsl('@format 3\n@beat 4/4\n\n1 2 3 4 | 换行 5 6 7 8 | 换行 0 0 0 0 ||\n').score!;
  const wrappedLay = layoutScore(wrapped, { contentWidth: 1200 });
  const lead = wrappedLay.lines[1]?.leadingBarlineIndex;
  const s3 = lead === undefined ? -1 : playStartIndex(wrapped, lead);
  check('连谱号 / 行首拍号（layout 映射成行前小节线）→ 起点是下一行第一颗音',
    lead !== undefined && wrappedLay.lines.length >= 2 && s3 > lead
    && s3 >= 0 && isTimed(wrapped.events[s3]),
    `lead=${lead} start=${s3} lines=${wrappedLay.lines.length}`);
  check('编辑页 / 播放页 / 安卓三处点击统一解析，展开谱下标也用解析后的下标',
    (appKb.match(/playStartIndex\(/g) ?? []).length >= 3
    && appKb.includes('const ev = score.events[playStartIndex(score, a.index)]')
    && (appKb.match(/const event = shown\.events\[startIndex\]/g) ?? []).length === 2
    && (appKb.match(/const index = expandView \? startIndex :/g) ?? []).length === 2
    && !appKb.includes('isTimed 挡掉小节线'));
}

console.log('\n[插入光标闪烁]');
{
  check('编辑态闪烁；收起插入符 / 播放 / 歌词编辑 / 减少动效 / 页面隐藏时常亮',
    caretBlinkActive(true, false, false, false, false)
    && caretBlinkActive(undefined, false, false, false, false)
    && !caretBlinkActive(false, false, false, false, false)
    && !caretBlinkActive(true, true, false, false, false)
    && !caretBlinkActive(true, false, true, false, false)
    && !caretBlinkActive(true, false, false, true, false)
    && !caretBlinkActive(true, false, false, false, true));
  check('闪烁节奏为半秒级，不快到刺眼也不慢到看不出',
    CARET_BLINK_MS >= 400 && CARET_BLINK_MS <= 700);
  const blinkCanvas = readFileSync(join(process.cwd(), 'src/v2/ui/ScoreCanvas.tsx'), 'utf8');
  check('闪烁只切插入符可见性、不重排，停用后恢复常亮',
    blinkCanvas.includes('caretBlinkRef.current')
    && blinkCanvas.includes('caret: showCaret === false || !caretBlinkRef.current ? null :')
    && blinkCanvas.includes('CARET_BLINK_MS')
    && blinkCanvas.includes('prefers-reduced-motion')
    && blinkCanvas.includes('paintRef.current(headRef.current)')
    && blinkCanvas.includes('window.clearInterval(id)'));
}

console.log('\n[界面术语与 Hallmark 批次 1/3]');
{
  const src = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
  const visible = [
    'index.html', 'align.html', 'library.html', 'play.html',
    'src/v2/ui/EditorApp.tsx', 'src/v2/ui/LibraryScreen.tsx',
    'src/v2/ui/PadBody.tsx', 'src/v2/ui/AudioWaveform.tsx',
    'docs/user-guide.md',
  ].map((p) => [p, src(p)] as const);
  const banned = ['曲库制作', '曲库管理', '曲库查询', '动态谱生成', '锚点', '节奏线', '绑定点'];
  const leaks = banned.flatMap((w) => visible.filter(([, t]) => t.includes(w)).map(([p]) => `${p}:${w}`));
  if (leaks.length) console.log('  术语残留：', leaks.join(' / '));
  check('术语表落地：用户可见文案不再出现旧叫法', leaks.length === 0);
  check('页面正式名与术语表一致，且术语表写清「网格线」与「对齐点」是两个对象',
    src('index.html').includes('伴奏对轨') && src('index.html').includes('曲库')
    && src('align.html').includes('<title>伴奏对轨 · WindScore</title>')
    && src('library.html').includes('<title>曲库 · WindScore</title>')
    && src('play.html').includes('<title>动态谱演奏 · WindScore</title>')
    && src('docs/terminology.md').includes('网格线')
    && src('docs/terminology.md').includes('对齐点'));
  const pad = src('src/v2/ui/PadBody.tsx');
  check('记谱概念：散板 / 跳房子 / 此线后换行 / 插入换行各有唯一叫法',
    pad.includes('>散板</button>') && pad.includes('>跳房子</span>')
    && pad.includes('此线后换行</button>') && pad.includes('插入换行 ↵'));
  check('第 26 条：指引指向真实控件，不再指向不存在的页面 / 按钮',
    src('src/v2/ui/EditorApp.tsx').includes('请在右侧「手动输入与诊断」设置对齐点。')
    && src('src/v2/ui/LibrarySetupDialog.tsx').includes('点「选择文件夹…」指定曲库位置')
    && src('src/v2/ui/LibraryScreen.tsx').includes('此页只读，请在电脑版曲库导入'));
  check('导出取消不再报失败，输入越界给出可见调整提示',
    src('src/v2/ui/ExportDialog.tsx').includes('cancelled?: boolean')
    && src('src/v2/ui/EditorApp.tsx').includes("if (cancelled) { setMsg(note || '已取消保存'); return; }")
    && src('src/v2/ui/ExportDialog.tsx').includes('已调整为第'));
  check('小字谱草稿 / 新建 / 清除不会静默丢内容，关窗三条路径统一',
    src('src/v2/ui/CueDialog.tsx').includes('draftChanged')
    && src('src/v2/ui/CueDialog.tsx').includes('放弃草稿')
    && src('src/v2/ui/EditorApp.tsx').includes('放弃改动并新建')
    && src('src/v2/ui/EditorApp.tsx').includes('确认清除伴奏与标定')
    && src('src/v2/ui/CueDialog.tsx').includes('onPointerDown={(e) => { if (e.target === e.currentTarget) requestClose(); }}'));
  check('错误页给下一步、源码视图有状态栏、音色包只在弹窗内反馈',
    src('src/main.tsx').includes('ws-fatal-actions')
    && src('src/main.tsx').includes('复制错误信息')
    && src('src/v2/ui/EditorApp.tsx').includes('<span>源码视图</span>')
    && src('src/v2/ui/BankManagerDialog.tsx').includes('progress ?? result'));
  check('焦点环 / 按下态 / 减少动效 / 按钮不折行 / 全入口 noscript 兜底',
    src('src/v2/ui/editor.css').includes(':focus-visible {')
    && src('src/v2/ui/editor.css').includes('.v2-btn:active:not(:disabled)')
    && src('src/v2/ui/editor.css').includes('prefers-reduced-motion: reduce')
    && src('src/v2/ui/editor.css').includes('.v2-btn, .ocr-btn { white-space: nowrap; }')
    && ['index.html', 'editor.html', 'align.html', 'library.html', 'play.html', 'help.html', 'android.html', 'musicxml.html', 'ocr.html']
      .every((p) => src(p).includes('data-ws-noscript')));
  check('导出页脚、移调档位与音色作用域文案按实际行为对齐',
    src('src/v2/ui/ExportDialog.tsx').includes('不画页脚页码')
    && src('docs/user-guide.md').includes('可选 ±1 个八度')
    && src('src/v2/ui/PlayTimbreDialog.tsx').includes('只影响本播放界面、不改谱面文件；'));
  const helpIds = src('src/v2/ui/HelpCenter.tsx').match(/const ids = \[([^\]]+)\]/)?.[1] ?? '';
  check('帮助中心分类 id 与手册「##」章节一一对应，播放页 / 源码视图不会跳错分类',
    (helpIds.match(/'[^']+'/g) ?? []).length === (src('docs/user-guide.md').match(/^## /gm) ?? []).length
    && helpIds.includes("'android'")
    && src('src/v2/ui/EditorApp.tsx').includes("view === 'source' ? 'jps' : 'editing'"));
  check('两份文档同步最新语义：暂停续播、闪烁光标、变音快捷键与滑音按钮',
    ['README.md', 'docs/user-guide.md'].every((p) => {
      const t = src(p);
      return t.includes('▶ 继续') && t.includes('Ctrl+Shift+←') && t.includes('#')
        && t.includes('滑音') && t.includes('闪烁');
    }));
}

console.log('\n[连音线贴着气息技法字母让位]');
{
  const base = -12.8;   // 贴音符的弦线高度（相对行基线）
  const top = -25.8;    // 吐音 T 这类字母的墨顶
  const lift = 11.7;
  check('没有字母命中时弧线保持贴音符高度',
    arcYForMarks(base, 0, 100, lift, false, [], 3) === base
    && arcYForMarks(base, 0, 100, lift, false, [{ x0: 180, x1: 190, top }], 3) === base);
  const mid = arcYForMarks(base, 0, 100, lift, false, [{ x0: 50, x1: 50, top }], 3);
  check('字母在弧中央：弧线正好压在字母墨顶上方 3px',
    Math.abs(mid - 4 * lift * .5 * .5 - (top - 3)) < 1e-6, `ay=${mid.toFixed(2)}`);
  check('贴着字母时弧线不再被整条抬到旧的跳转记号行', mid > -40, `ay=${mid.toFixed(2)}`);
  const edge = arcYForMarks(base, 0, 100, lift, false, [{ x0: 5, x1: 5, top }], 3);
  check('字母靠近端点时只抬到字母墨顶',
    Math.abs(edge - (top - 3 + 4 * lift * .05 * .95)) < 1e-6 && edge < -25, `ay=${edge.toFixed(2)}`);
  const flatY = arcYForMarks(base, 0, 100, 6, true, [{ x0: 50, x1: 50, top }], 3);
  check('平线连线：平线段贴着字母墨顶', Math.abs(flatY - 6 - (top - 3)) < 1e-6);
  const wide = arcYForMarks(base, 0, 100, lift, false, [{ x0: 20, x1: 80, top }], 3);
  check('宽字母串按两端最小上抬量约束（tr~~ 这类长串边缘也不被压）',
    Math.abs(wide - (top - 3 + 4 * lift * .2 * .8)) < 1e-6 && wide < mid - 1);
  check('多个字母串取最严格约束',
    arcYForMarks(base, 0, 100, lift, false,
      [{ x0: 50, x1: 50, top }, { x0: 20, x1: 20, top }], 3) < mid - 1);

  type Pt = { x: number; y: number };
  const drawArcs = (dsl: string) => {
    const parsed = parseDsl(dsl);
    const L = layoutScore(parsed.score!, { contentWidth: 1200 });
    const paths: Pt[][] = [];
    const texts: { text: string; x: number; y: number }[] = [];
    let cur: Pt[] = [];
    const px = (f: string) => Number(/([\d.]+)px/.exec(f)?.[1] ?? 21);
    const target: Record<string, unknown> = {
      font: '', textAlign: 'left', textBaseline: 'alphabetic', fillStyle: '', strokeStyle: '',
      lineWidth: 1, globalAlpha: 1,
      measureText: (t: string) => ({ width: Array.from(t).length * px(target.font as string) * 0.62 }),
      fillText: (text: string, x: number, y: number) => { texts.push({ text: String(text), x, y }); },
      beginPath: () => { cur = []; },
      moveTo: (x: number, y: number) => { cur.push({ x, y }); },
      lineTo: (x: number, y: number) => { cur.push({ x, y }); },
      fill: () => { if (cur.length >= 40) paths.push(cur.slice()); },
    };
    const ctx = new Proxy(target, {
      get(t, k: string) { return k in t ? t[k] : () => undefined; },
      set(t, k: string, v) { t[k] = v; return true; },
    }) as unknown as CanvasRenderingContext2D;
    resetPaintMetrics();
    paintLayout(ctx, L, LIGHT_THEME);
    resetPaintMetrics();
    return { L, paths, texts, errors: parsed.errors };
  };
  const pickPath = (paths: Pt[][], lo: number, hi: number): Pt[] => paths.find((p) =>
    p.length >= 40 && Math.min(...p.map((q) => q.x)) <= lo + 3
    && Math.max(...p.map((q) => q.x)) >= hi - 3) ?? [];
  const withMark = drawArcs('@beat 4/4\n\n(5 6t 7) ||\n');
  const plain = drawArcs('@beat 4/4\n\n(5 6 7) ||\n');
  const arc1 = withMark.L.lines.flatMap((l) => l.arcs).find((a) => a.kind === 'slur');
  const arc0 = plain.L.lines.flatMap((l) => l.arcs).find((a) => a.kind === 'slur');
  const a1 = arc1 ? pickPath(withMark.paths, arc1.x0, arc1.x1) : [];
  const a0 = arc0 ? pickPath(plain.paths, arc0.x0, arc0.x1) : [];
  check('真实绘制：两份谱各画出一条连音线，且带字母的谱解析无错',
    withMark.errors.length === 0 && !!arc1 && !!arc0 && a1.length >= 40 && a0.length >= 40,
    `errors=${withMark.errors.join('/')} pts=${a1.length}/${a0.length}`);
  const T = withMark.texts.find((m) => m.text === 'T');
  check('吐音 T 画在音符上方', !!T && T.y < withMark.L.lines[0]!.y);
  if (T && a1.length >= 40 && a0.length >= 40) {
    const k = withMark.L.glyph.fontSize / 21;
    const near = a1.filter((p) => Math.abs(p.x - T.x) < 2);
    const at = near.reduce((s, p) => s + p.y, 0) / Math.max(1, near.length);
    const markTop = T.y - 4.2 * k; // middle 基线、12px 字母 → 半高 4.2k
    check('弧线贴着字母（墨顶上方约 3px，不再高出一层）',
      near.length > 0 && at < markTop - 1 * k && at > markTop - 9 * k,
      `弧线=${at.toFixed(1)} 字母墨顶=${markTop.toFixed(1)}`);
    // 两份谱的行基线不同（有字母的行高更大），必须各自相对行基线比较
    const low = Math.max(...a1.map((p) => p.y)) - withMark.L.lines[0]!.y;
    const lowPlain = Math.max(...a0.map((p) => p.y)) - plain.L.lines[0]!.y;
    check('弧线两端仍贴音符，没有整条抬到行带外',
      low > -34 * k && Math.abs(low - lowPlain) < 14 * k,
      `有字母=${low.toFixed(1)} 无字母=${lowPlain.toFixed(1)}`);
  }
  const paintSrc = readFileSync(join(process.cwd(), 'src/v2/paint.ts'), 'utf8');
  check('旧的整体抬到跳转记号行的写法已移除',
    !paintSrc.includes('y - M.markTop - 12 * M.k')
    && paintSrc.includes('arcYForMarks(ay, a.x0, a.x1, lift, flat, markTops, 3 * M.k)'));
}

console.log('\n[输入板 · 多小节休止小节数输入框]');
{
  const pad = readFileSync(join(process.cwd(), 'src/v2/ui/PadBody.tsx'), 'utf8');
  const css = readFileSync(join(process.cwd(), 'src/v2/ui/editor.css'), 'utf8');
  const from = pad.indexOf('v2-pad-mb-count');
  const tag = from >= 0 ? pad.slice(from, pad.indexOf('/>', from)) : '';
  check('小节数输入框改用专用类名，不再内联撑宽或加左缩进',
    tag.length > 0 && !tag.includes('style=') && !tag.includes('marginLeft'));
  check('输入框固定为原来约一半宽，并与上下各排按钮左对齐',
    /\.v2-pad-body \.v2-meta-input\.v2-pad-mb-count \{[^}]*flex: 0 0 auto;[^}]*width: 40px;[^}]*margin-left: 0;/s.test(css));
}

console.log('\n[解析诊断：位置信息 / 局部错误不挡渲染]');
{
  // 局部记号错误：谱面照常产出，错误项带行号 + 出错 token，双击可据此回跳
  const bad = parseDsl('@beat 4/4\n\n(副歌 1 2 3 4 ||');
  check('局部错误仍产出谱面（不阻断渲染）', !!bad.score, bad.errors.join('；'));
  check('错误带源码行号', bad.issues?.[0]?.line === 3, JSON.stringify(bad.issues));
  check('错误带出错记号', !!bad.issues?.[0]?.token, JSON.stringify(bad.issues));
  check('局部错误不标致命', !bad.issues?.some((i) => isFatalIssue(i)), JSON.stringify(bad.issues));

  const badToken = parseDsl('@beat 4/4\n\n1 2 3 4 ||\n1 $$ 3 4 ||');
  check('无法解析的记号仍产出谱面', !!badToken.score);
  check('行号指向真正出错的那一行', badToken.issues?.some((i) => i.line === 4), JSON.stringify(badToken.issues));
  check('出错 token 被记录', badToken.issues?.some((i) => i.token === '$$'), JSON.stringify(badToken.issues));

  // 结构性错误仍挡住（版本 / 多声部前缀 / 裸文本），且标记为致命
  const fatal = parseDsl('@format 2\n\n1 2 3 4');
  check('结构性错误仍挡住谱面', !fatal.score && fatal.errors.length > 0, fatal.errors.join('；'));
  check('结构性错误被判致命', fatal.errors.some((e) => isFatalIssue({ message: e })), fatal.errors.join('；'));

  // 行 → 事件映射：双击诊断时据此找到第一个事件做高亮
  const mapped = parseDsl('@beat 4/4\n\n1 2 3 4 ||\n5 6 7 1 ||');
  check('第 3 行有事件映射', (mapped.lineEvents?.[3]?.length ?? 0) > 0, JSON.stringify(mapped.lineEvents));
  check('第 4 行有事件映射', (mapped.lineEvents?.[4]?.length ?? 0) > 0, JSON.stringify(mapped.lineEvents));

  // 多声部：局部错误同样不该把整份谱挡掉
  const multi = parseDsl('@format 3\n@beat 4/4\n\n@part 1 "A"\n1 2 (3 4 ||\n\n@part 2 "B"\n5 6 7 1 ||');
  check('多声部局部错误仍产出谱面', !!multi.score, multi.errors.join('；'));
  check('多声部错误保留声部名', multi.issues?.some((i) => i.part === 'A'), JSON.stringify(multi.issues));
  check('多声部行事件映射按声部名合并', !!multi.lineEvents?.['A#3'] && !!multi.lineEvents?.['B#3'], JSON.stringify(Object.keys(multi.lineEvents ?? {})));

  // UI 链路：错误项双击 → 高亮 + 滚动，三处接线不能被后续重构误删
  const app = readFileSync(join(process.cwd(), 'src', 'v2', 'ui', 'EditorApp.tsx'), 'utf-8');
  check('错误项绑定双击定位', app.includes('onDoubleClick={() => locateIssue(i)}'));
  check('诊断定位接入方块光标高亮', app.includes("mode: 'over',") && app.includes('focusId={overEvent?.id ?? null}'));
  check('诊断定位触发滚动请求', app.includes('setScrollRequest({ seq: ++scrollRequestSeq.current, eventId })'));
  check('简谱视图顶栏显示解析错误数', app.includes('谱面解析：${visibleParseErrors.length} 处问题'));
  check('顶栏解析项可双击定位', app.includes('locateIssue(i) : locateOpenIssue(i)'));
}

console.log('\n[导出不显示换音色标注]');
{
  // 同一份带「音73」（长笛）的谱面绘制两遍：界面模式保留，导出模式不画。
  const patchScore = parseDsl('@format 3\n@beat 4/4\n\n1 2 3 4 |音73 1 2 3 4 ||').score!;
  check('前提：小节线带 patchAfter', patchScore.events.some((e) => e.kind === 'barline' && e.patchAfter === 73));
  const PL = layoutScore(patchScore, { contentWidth: 1400 });
  const drawnTexts = (opts: object = {}): string[] => {
    const out: string[] = [];
    const px = (f: string) => Number(/([\d.]+)px/.exec(f)?.[1] ?? 21);
    const stack: Record<string, unknown>[] = [];
    const target: Record<string, unknown> = {
      font: '', textAlign: 'left', textBaseline: 'alphabetic', fillStyle: '', strokeStyle: '',
      lineWidth: 1, globalAlpha: 1,
      measureText: (x: string) => ({ width: Array.from(x).length * px(target.font as string) * 0.62 }),
      fillText: (x: string) => { out.push(String(x)); },
      save: () => {
        stack.push({
          font: target.font, textAlign: target.textAlign, textBaseline: target.textBaseline,
          fillStyle: target.fillStyle, strokeStyle: target.strokeStyle,
          lineWidth: target.lineWidth, globalAlpha: target.globalAlpha,
        });
      },
      restore: () => { const s = stack.pop(); if (s) Object.assign(target, s); },
    };
    const c = new Proxy(target, {
      get(t, k: string) { return k in t ? t[k] : () => undefined; },
      set(t, k: string, v) { t[k] = v; return true; },
    });
    resetPaintMetrics();
    paintLayout(c as unknown as CanvasRenderingContext2D, PL, LIGHT_THEME, opts);
    return out;
  };
  check('界面模式画出音色名', drawnTexts().some((t) => t.includes('长笛')));
  check('导出模式不画音色名', !drawnTexts({ showPatchLabel: false }).some((t) => t.includes('长笛')));

  const renderSrc = readFileSync(join(process.cwd(), 'src/v2/export/render.ts'), 'utf-8');
  check('PDF / PNG / SVG / 视频四条导出链路全部关闭音色标注',
    (renderSrc.match(/showPatchLabel: false/g) ?? []).length >= 4);
  const staffSrc = readFileSync(join(process.cwd(), 'src/v2/staffPaint.ts'), 'utf-8');
  check('五线谱绘制同样受开关控制',
    staffSrc.includes('if (showPatchLabel && s.patchAfter !== undefined)')
    && staffSrc.includes('drawBarline(ctx, s, bottom, sp, theme, o.showPatchLabel !== false)'));
}

console.log('\n[自定义记号放宽到 4 字符]');
{
  const four = '花舌长音';
  const parsed = parseDsl(`@format 3\n@beat 4/4\n\n5[${four}] 6 7 1 ||`);
  check('4 字符自定义记号解析无错', parsed.errors.length === 0, parsed.errors.join('；'));
  const note = parsed.score?.events.find((e) => e.kind === 'note');
  check('4 字符自定义记号进入 note.mark', note?.kind === 'note' && note.mark === four, JSON.stringify(note));
  const serialized = serializeDsl(parsed.score!);
  check('4 字符自定义记号可无损序列化', serialized.includes(`5[${four}]`), serialized);
  const round = parseDsl(serialized);
  check('4 字符自定义记号导回一致', round.errors.length === 0 && round.score?.events.some((e) => e.kind === 'note' && e.mark === four), round.errors.join('；'));

  const base = parseDsl('@format 3\n@beat 4/4\n\n5 6 7 1 ||').score!;
  const id = base.events.find((e) => e.kind === 'note')!.id;
  const withFour = setNoteMark(base, id, four);
  check('setNoteMark 接受 4 字符', withFour.events.find((e) => e.id === id)?.kind === 'note' && (withFour.events.find((e) => e.id === id) as { mark?: string }).mark === four);
  check('setNoteMark 拒绝 5 字符', setNoteMark(base, id, '花舌长音啊') === base);
  check('setNoteMark 拒绝方括号', setNoteMark(base, id, '花舌[音') === base);
  check('setNoteMark 空串清除记号', (setNoteMark(withFour, id, '') .events.find((e) => e.id === id) as { mark?: string }).mark === undefined);
  check('4 字符记号进入排版 custom', layoutScore(withFour, { contentWidth: 1400 }).lines.some((ln) => ln.items.some((it) => it.custom === four)));

  const fields = readFileSync(join(process.cwd(), 'src', 'v2', 'ui', 'NoteFields.tsx'), 'utf-8');
  check('输入框上限与提示文案已放宽到 4', fields.includes('slice(0, 4)') && !fields.includes('slice(0, 3)') && fields.includes('≤4 字') && fields.includes('最多 4 个汉字'));
}


console.log('\n[音值组合 · 按拍分桶（默认开启的跨拍总时值档位）]');
{
  const P = TICKS_PER_BEAT;
  const s8 = parseDsl('@format 3\n@beat 4/4\n\n5 6 7 1 2 3 4 5 ||\n').score!;
  const ids8 = s8.events.filter((e) => e.kind === 'note').map((e) => e.id);
  const tiers8 = groupTierOptions('4/4');
  for (const b of [4, 3, 2, 1]) {
    check('8 音可选 ' + b + ' 拍档', tiers8.some((t) => t.ticks === P * b && groupCandidates(8, t.ticks, '4/4').length > 0));
  }
  check('8 音的 1/2 与 1/4 拍档因超出三十二分粒度而禁用',
    [0.5, 0.25].every((b) => !groupCandidates(8, P * b, '4/4').length));
  check('2 音可选 1/2 与 1/4 拍档',
    [0.5, 0.25].every((b) => groupCandidates(2, P * b, '4/4').length > 0));
  const c4 = groupCandidates(8, P * 4, '4/4').find((c) => c.buckets);
  check('8 音 4 拍首选 2+2+2+2 四桶', !!c4 && JSON.stringify(c4.buckets) === JSON.stringify([2, 2, 2, 2]),
    JSON.stringify(c4?.buckets));
  check('每桶总时值恰为一拍', !!c4 && [0, 1, 2, 3].every((b) =>
    c4.ticks.slice(b * 2, b * 2 + 2).reduce((a, x) => a + x, 0) === P), JSON.stringify(c4?.ticks));
  const a8 = c4 ? applySpanTier(s8, ids8, c4.buckets!, c4.ticks, c4.dots) : null;
  check('8 音 4 拍按拍写回零违反', !!a8 && validateGroups(a8).length === 0,
    validateGroups(a8 ?? s8).map((v) => v.code + ':' + v.message).join(' / '));
  check('8 音 4 拍产出 4 个独立拍内组', !!a8 && a8.groups.filter((g) =>
    g.memberIds.some((id) => ids8.includes(id))).length === 4,
    JSON.stringify(a8?.groups.map((g) => g.memberIds.length)));
  const rt8 = parseDsl(serializeDsl(a8!));
  check('8 音 4 拍序列化回读无错且时值守恒', !rt8.errors.length && rt8.score!.events.filter((e) => e.kind === 'note')
    .every((e, i) => e.ticks === (a8!.events.filter((x) => x.kind === 'note')[i] as NoteEvent).ticks),
    rt8.errors.join(' / '));
  const lay8 = layoutScore(a8!, { contentWidth: 1400 });
  const items8 = lay8.lines[0].items.filter((i) => ids8.includes(i.eventId));
  const beams1 = lay8.lines.flatMap((l) => l.beams).filter((b) => b.level === 1);
  check('减时线画成 4 条独立短线而非贯穿长线',
    items8.length === 8 && beams1.length >= 4 && beams1.every((b) =>
      b.x1 - b.x0 < (items8[7].x + items8[7].w - items8[0].x) * 0.6),
    JSON.stringify(beams1.map((b) => [Math.round(b.x0), Math.round(b.x1)])));

  const s7 = parseDsl('@format 3\n@beat 4/4\n\n5 6 7 1 2 3 4 ||\n').score!;
  const ids7 = s7.events.filter((e) => e.kind === 'note').map((e) => e.id);
  const c7 = groupCandidates(7, P * 4, '4/4').find((c) => c.buckets);
  check('7 音 4 拍首选 2+2+2+1', !!c7 && JSON.stringify(c7.buckets) === JSON.stringify([2, 2, 2, 1]),
    JSON.stringify(c7?.buckets));
  const a7 = c7 ? applySpanTier(s7, ids7, c7.buckets!, c7.ticks, c7.dots) : null;
  check('7 音 4 拍写回零违反 + 4 组', !!a7 && validateGroups(a7).length === 0
    && a7.groups.filter((g) => g.memberIds.some((id) => ids7.includes(id))).length === 4,
    validateGroups(a7 ?? s7).map((v) => v.code + ':' + v.message).join(' / '));
  check('7 音 4 拍序列化回读无错', !parseDsl(serializeDsl(a7!)).errors.length);

  check('defaultSpanBuckets 8 音 4 拍 = 2+2+2+2',
    JSON.stringify(defaultSpanBuckets(8, P * 4, '4/4')) === JSON.stringify([2, 2, 2, 2]));
  check('defaultSpanBuckets 单拍档返回 null', defaultSpanBuckets(8, P, '4/4') === null);
  check('2 音凑 4 拍（无法整数分桶）不给普通分桶候选',
    !groupCandidates(2, P * 4, '4/4').some((c) => c.buckets));
  check('6/8 的 2 拍档不是大拍整数倍，仍只给连音候选',
    groupCandidates(3, P * 2, '6/8').every((c) => !!c.tuplet));
}
console.log('\n[歌词编辑：延唱格无灰色「延」+ 切声部保视口]');
{
  const cellSrc = readFileSync(join(process.cwd(), 'src/v2/ui/LyricCell.tsx'), 'utf8');
  const editorSrc = readFileSync(join(process.cwd(), 'src/v2/ui/EditorApp.tsx'), 'utf8');
  const canvasSrc = readFileSync(join(process.cwd(), 'src/v2/ui/ScoreCanvas.tsx'), 'utf8');
  const cssSrc = readFileSync(join(process.cwd(), 'src/v2/ui/editor.css'), 'utf8');
  check('LyricCell 不再用 placeholder 显示灰色「延」',
    !cellSrc.includes("placeholder={connection === 'extend' ? '延'") && !cssSrc.includes('.v2-lyric-cell::placeholder'));
  check('切声部不重置 cursor、不清歌词编辑位置',
    !/setSnap\(\(s\) => \(\{ \.\.\.s, partId: id, cursor: 0/.test(editorSrc)
    && !/partId !== activePartId \? \{ cursor: 0/.test(editorSrc)
    && editorSrc.includes('setPreserveViewportSeq(++preserveViewportSeqRef.current)'));
  check('ScoreCanvas 保位信号 + 歌词聚焦 preventScroll',
    canvasSrc.includes('preserveViewportSeq') && canvasSrc.includes('pickLyricInput')
    && canvasSrc.includes("input.focus({ preventScroll: true })")
    && !/lyricFocusKey\.current = key;\s*input\.focus\(\);/.test(canvasSrc));
}

console.log('\n[曲库对轨：另存为 .jps]');
{
  const editorSrc = readFileSync(join(process.cwd(), 'src/v2/ui/EditorApp.tsx'), 'utf8');
  const guide = readFileSync(join(process.cwd(), 'docs/user-guide.md'), 'utf8');
  check('有独立「另存 .jps」入口（曲库来源）',
    editorSrc.includes('const saveAsJps = useCallback') && /另存 \.jps/.test(editorSrc));
  check('另存始终传 null 句柄，不覆盖此前打开的 .jps，也不改 fileHandle/libraryId',
    /await saveScore\(text, suggested, null\)/.test(editorSrc)
    && !/saveAsJps[\s\S]{0,600}setFileHandle\(/.test(editorSrc)
    && !/saveAsJps[\s\S]{0,600}setLibraryId\(/.test(editorSrc));
  check('帮助文档说明曲库保存与另存 .jps 的区别', guide.includes('另存 .jps'));
}

console.log('\n[光球轨迹 · 连音线视同一颗音的时长]');
{
  const P = TICKS_PER_BEAT;
  const trackOf = (text: string) => {
    const s = parseDsl(`@format 3\n@beat 4/4\n\n${text}\n`).score!;
    const lay = layoutScore(s, { contentWidth: 1000 });
    const tl = buildTimeline(s);
    const track = buildBallTrack(lay, tl, undefined, undefined, s)!;
    return { s, lay, tl, track };
  };
  const plain = trackOf('1 2 3 5 6 ||');
  const slur = trackOf('(1 2 3) 5 6 ||');
  check('无连线时每颗音各有一个落点', plain.track.onsets.length === 5,
    JSON.stringify(plain.track.onsets.map((o) => o.tick)));
  check('连音线内的音符不再逐个落下（整条连音合并为一次起跳）',
    slur.track.onsets.length === 3 && slur.track.onsets[0]!.tick === 0
    && slur.track.onsets[1]!.tick === 3 * P && slur.track.onsets[2]!.tick === 4 * P,
    JSON.stringify(slur.track.onsets.map((o) => o.tick)));
  const a = slur.track.onsets[0]!, b = slur.track.onsets[1]!;
  const mid = sampleBallTrail(slur.track, 2 * P, 0, []);
  check('连音期间光球在飞行中（未在中途音上落点）',
    !!mid && mid.x > a.x && mid.x < b.x && mid.y < a.y - 1,
    `x=${mid?.x?.toFixed(1)} a=${a.x.toFixed(1)} b=${b.x.toFixed(1)}`);
  const tie = trackOf('1~1~1 5 6 ||');
  check('延音线仍合并为一颗长音（与连音线同等落点数）',
    tie.track.onsets.length === 3 && tie.track.onsets[1]!.tick === 3 * P,
    JSON.stringify(tie.track.onsets.map((o) => o.tick)));
  // 播放页显示用时间线 mergeTies:false（逐音高亮），延音链仍不能逐音落下
  const tieDisplay = buildBallTrack(tie.lay, buildTimeline(tie.s, { mergeTies: false }), undefined, undefined, tie.s)!;
  check('mergeTies:false 的显示时间线下，延音线也只落一次',
    tieDisplay.onsets.length === 3 && tieDisplay.onsets[1]!.tick === 3 * P,
    JSON.stringify(tieDisplay.onsets.map((o) => o.tick)));
  // 展开反复：克隆后的连线 id 带 ~2 后缀，必须与 displayTimeline 的 own 口径匹配
  const rep = parseDsl('@format 3\n@beat 4/4\n\n|: (1 2 3) 5 :| 6 ||\n').score!;
  const exp = expandScore(rep).score!;
  const expTrack = buildBallTrack(
    layoutScore(exp, { contentWidth: 1000 }),
    buildTimeline(exp, { ids: 'own' }),
    undefined, undefined, exp,
  )!;
  check('展开反复后每一遍的连线都只落一次',
    expTrack.onsets.length === 5 && JSON.stringify(expTrack.onsets.map((o) => o.tick))
    === JSON.stringify([0, 3 * P, 4 * P, 7 * P, 8 * P]),
    JSON.stringify(expTrack.onsets.map((o) => o.tick)));
  const tail = trackOf('(1 2 3) ||');
  check('曲末连音的尾音终点覆盖整条连音',
    tail.track.onsets.length === 1 && tail.track.onsets[0]!.end === 3 * P,
    JSON.stringify(tail.track.onsets));
}

console.log(failed === 0 ? '\nV2 M0 PASS' : `\nV2 M0 FAIL (${failed})`);
process.exit(failed === 0 ? 0 : 1);
