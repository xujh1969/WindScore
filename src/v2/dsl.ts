/**
 * DSL 文本语法（M0-4 / spec §10）：无损 round-trip 的主界面。
 *
 *   parse(serialize(score)) 必须与 score 深度相等。
 *
 * 本文件实现 M0 需要的子集，结构与 §10.2 完全对齐，
 * 反复 / 跳房子 / 跳转 / 装饰音留到 M3-M4 按同样方式追加：
 *
 *   元信息   @title @key @beat @bpm @patch @patchName
 *   音符     5 | 5/2 5/4 5/8 | 5. 5.. | 5- 5-- | 5^ 5^^ | 5v 5vv | 0（休止）
 *   拍内组   <5/2 3/4 2/4>      一拍组
 *            <3: 5/3 3/3 2/3>   三连音组（显式标号）
 *   连线     5~5（tie，同音高）   (5 6 5)（slur，区间 → 链式 ties）
 *   记号     5! 跳音  5= 保持音  5> 重音  5@ 延长号  5V 换气（音符技法，非独立事件）
 *   小节     |   ||   |{partial}
 *
 * ( ) 与 < > 是两条互不相关的记号，各自独立开闭，**允许交叉**：
 *   - ( ) 画上方弧线，跨度随意，可跨小节线
 *   - < > 画下方减时线，限定 1 拍内、不能跨小节线
 *   例：5 4 (3 <4/2) 2/2> —— 连线覆盖 3、4/2，减时线覆盖 4/2、2/2
 */

import {
  decodeDslDuration,
  DIVISION_TICKS,
  isUniformTupletTicks,
  MAX_DIVISION,
  MAX_TUPLET_NOTES,
  MAX_TUPLET_SPAN_BEATS,
  normalizeDslDuration,
  TICK_DIVISIONS,
  TICKS_PER_BEAT,
  tupletTickAt,
  withDots,
} from './ticks';
import { normalizeKey } from './timeline';
import { isStaffInstrument, type StaffInstrument, type StaffClefSetting } from './pitch';
import { autoGroupBeats, healDurations } from './edit';
import { beatsPerMeasure, groupTicks, validMeter } from './meter';
import { applyLyrics, lyricRows, applyLyricLinks, lyricLinkRows } from './lyrics';
import { assembleParts, namespacePart, partScore, scoreParts } from './parts';
import type {
  Accidental,
  Articulation,
  BarlineEvent,
  BeatGroup,
  CueStaff,
  Degree,
  GraceNote,
  Event,
  NoteEvent,
  RestEvent,
  Score,
  ScoreMeta,
  Tie,
  TimedEvent,
} from './types';
import { measureNumberMode, parseMeasureNumberMode } from './types';

/**
 * 记号式：变音/八度 音级 八度 附点 /除法 增时线 ~延音线 演奏法（! = > @ t）
 *
 * 变音记号与八度点共用前导位，所以 `#5`、`^5`、`#^5` 都合法——
 * 简谱里升降号写在音级左边（`#5` `b3`），和八度点谁先谁后没有硬规矩。
 * ♯ ♭ ♮ 字形与 # b 等同。
 */
// 音级位支持 X/x：无音高音符（打击 / 拍手），小写 x 只在独立记号位生效，
// 跟在音符后的 x 仍是下滑音后缀（5x）——正则的音级位在前，无歧义。
const NOTE_RE = /^([v^#b♯♭♮]*)([0-7Xx])([v^]*)(\.{0,2})(?:\/([1-8]))?(-*)(~?)([!=>@HtkVfdmwsxqhrguazR]*)('([0-5]))?(\[[^[\]]{1,4}\])?$/;

/**
 * 技法记号的后缀字母 → 数据值。
 * k 是双吐的 K，归 tongue；其余进 technique，字形见 paint.ts 的 TECHNIQUE_GLYPH。
 */
const TECHNIQUE_LETTER: Record<string, string> = {
  V: 'breath', // 换气 V（大写，避开低八度点 v）
  r: 'trill', // 颤音 tr（画 tr + 波浪延展线，GB/T 46845—2025 §7.5.3 形态）
  f: 'flutter', // 花舌 *
  d: 'da', // 打音 扌
  m: 'mordentUp', // 上波音 ≈
  w: 'mordentDown', // 下波音 ≈（上下翻转）
  s: 'slideUp', // 上滑音 ↑
  x: 'slideDown', // 下滑音 ↓
  q: 'bendUp', // 上弯音（向上折线箭头）
  h: 'bendDown', // 下弯音（向下折线箭头）
  H: 'slideH', // h 滑音（谱面画小写字母 h；小写 h 已被下弯音占用）
  u: 'turn', // 回音（横置 ∞ 形，GB/T 46845—2025 §7.5.5）
};

/** 技法数据值 → 后缀字母（序列化用） */
const TECHNIQUE_OF: Record<string, string> = Object.fromEntries(
  Object.entries(TECHNIQUE_LETTER).map(([letter, value]) => [value, letter]),
);

/**
 * 前导串 → 变音记号（GB/T 46845—2025 §6.2.5.1 五种）。
 * 连写两个 = 重升 / 重降（`##4` → x、`bb3` → bb）；混写（如 `#b`）不合法，
 * 沿用旧行为取第一个字符，不在这里抛错——语法层尽量宽容，语义交给校验。
 */
function accidentalOf(pre: string): Accidental | undefined {
  const hashes = (pre.match(/[#♯]/g) ?? []).length;
  const flats = (pre.match(/[b♭]/g) ?? []).length;
  if (hashes >= 2) return 'x';
  if (flats >= 2) return 'bb';
  if (hashes) return '#';
  if (flats) return 'b';
  if (pre.includes('♮')) return '♮';
  return undefined;
}

/** 数据值 → DSL 写法：重升 `##`、重降 `bb`，其余原样 */
function accidentalDsl(acc: Accidental): string {
  return acc === 'x' ? '##' : acc === 'bb' ? 'bb' : acc;
}

/** 力度记号：独立 token，渲染在谱行下方 */
/** 力度 token：常规档位 + 渐强渐弱（写在音符前面，绑到那个音上） */
const DYNAMIC_RE = /^(pp|mp|mf|ff|p|f|cresc|dim)$/;

export const DEFAULT_META: ScoreMeta = {
  title: '未命名曲谱',
  key: '1=C',
  beat: '4/4',
  bpm: 90,
  // 没指定音色时一律**钢琴**（用户 0.2.186 定）：装上真采样音色后，
  // 默认值要是某件乐器的话，老谱一播就变成那件乐器，不可预期
  patch: 0,
};

/** 一条解析诊断：message 与 errors[i] 逐项对应，附带可定位的源码/事件上下文 */
export interface ParseIssue {
  message: string;
  /** 原始文本里的行号（1-based）；谱头/歌词行也算 */
  line?: number;
  /** 出错的那个记号（token） */
  token?: string;
  /** 出错时已经解析出的最后一个事件，供 UI 双击高亮 */
  eventId?: string;
  /** 多声部谱里的声部名 */
  part?: string;
  /** 结构性错误：谱面无法安全构建；其余是局部问题，谱面照常显示 */
  fatal?: boolean;
}

export interface ParseResult {
  score: Score | null;
  errors: string[];
  /** 与 errors 一一对应的结构化诊断（老调用方继续读 errors 即可） */
  issues?: ParseIssue[];
  /** 行号（1-based）→ 该行解析出的事件 id；多声部用 `声部名#行号` 作 key */
  lineEvents?: Record<string, string[]>;
}

/** 只有结构性损坏才挡住渲染；token 级问题只提示，不阻止出谱 */
const FATAL_ERROR_RE = /不支持的 JPS 语法版本|多声部文件需要在谱头写|多声部文件的音符必须写在|谱面为空|声明应为|编号 \d+ 重复|锚定范围不合法|锚定音符不存在|歌词/;

/** 收集错误文本的同时自动记下当前源码位置，避免逐个 errors.push 手工带位置 */
class DiagCollector extends Array<string> {
  readonly issues: ParseIssue[] = [];
  ctx: Omit<ParseIssue, 'message'> = {};
  push(...items: string[]): number {
    for (const item of items) {
      this.issues.push({
        ...this.ctx,
        message: item,
        ...(FATAL_ERROR_RE.test(item) ? { fatal: true } : {}),
      });
    }
    return super.push(...items);
  }
}

export function isFatalIssue(issue: ParseIssue): boolean {
  return issue.fatal === true || FATAL_ERROR_RE.test(issue.message);
}

export function fatalErrors(result: ParseResult): boolean {
  return (result.issues ?? result.errors.map((message) => ({ message }))).some(isFatalIssue);
}

/**
 * 解析倚音串：`5`、`65`、`#6`、`6^`、`#6v5` —— 每个倚音 = [变音]音级[八度点]。
 * 返回 null 表示写法不合法（空串、休止符 0、夹着别的字符都会落到这里）。
 */
export function parseGraceNotes(text: string): GraceNote[] | null {
  if (!text) return null;
  const parts = text.match(/[#b♯♭♮]*[1-7][v^]*/g);
  if (!parts || parts.join('') !== text) return null;
  return parts.map((p) => {
    const m = /^([#b♯♭♮]*)([1-7])([v^]*)$/.exec(p)!;
    let octave = 0;
    for (const c of m[3]) octave += c === '^' ? 1 : -1;
    const g: GraceNote = { degree: Number(m[2]) as Degree, octave };
    const acc = accidentalOf(m[1]);
    if (acc) g.accidental = acc;
    return g;
  });
}

/** 倚音的书写形式：`#6`、`6^`；序列化与面板显示共用 */
export function renderGraceNote(g: GraceNote): string {
  const oct = g.octave > 0 ? '^'.repeat(g.octave) : 'v'.repeat(-g.octave);
  return `${g.accidental ? accidentalDsl(g.accidental) : ''}${g.degree}${oct}`;
}

/**
 * 齐唱目标声部解析（DSL 写在小节线后，如 `同2-3`）：
 * `2-3` = 声部 2 到 3、`2,3`（全角逗号亦可）= 逐个列举、`2` = 单声部；
 * 支持混写 `2-4,6`。返回升序去重的声部号；写法不合法返回 null。
 */
export function parseUnisonTargets(text: string): number[] | null {
  const t = text.trim();
  if (!t) return null;
  const out: number[] = [];
  for (const seg of t.split(/[,，]/)) {
    const m = /^(\d+)(?:\s*[-—~至]\s*(\d+))?$/.exec(seg.trim());
    if (!m) return null;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    if (a < 1 || b < 1 || a > 32 || b > 32) return null;
    for (let n = Math.min(a, b); n <= Math.max(a, b); n += 1) out.push(n);
  }
  return [...new Set(out)].sort((x, y) => x - y);
}

export function parseDsl(text: string): ParseResult {
  // 先摘 @小谱 块（锚定小字谱）：块体是独立小谱的 jps 文本，
  // 不能混进主谱 / 声部的行流——摘出来，主谱解析完后再挂 score.cues
  const cueBlocks: { name?: string; anchorStart: number; anchorEnd: number; nth?: number; lines: string[] }[] = [];
  const cueErrors: string[] = [];
  let curCue: (typeof cueBlocks)[number] | null = null;
  const kept: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    // 注意不能用 \b：小谱/cue 都是非 ASCII / 前后皆非词字符，\b 永远不成立
    if (/^@(?:小谱|cue)(?=\s|$)/i.test(line)) {
      // 两种锚定写法：
      //   @小谱 2-3 "名"   锚定小节起－止（文本锚定，手写方便）
      //   @小谱 3/2 "名"   锚定第 3 小节的第 2 个音符（界面录入的落盘形式，
      //                     解析时定位回音符 id——从这颗音起同时奏响小字谱）
      const m = /^@(?:小谱|cue)\s+(\d+)(?:\s*[-—~至]\s*(\d+))?(?:\s*\/\s*(\d+))?(?:\s+("(?:[^"\\]|\\.)*"))?\s*$/i.exec(line);
      if (!m) {
        cueErrors.push('小字谱声明应为 @小谱 2-3 "名称"（锚小节起止）或 @小谱 3/2 "名称"（锚第 3 小节第 2 个音符）');
        curCue = null;
        continue;
      }
      const anchor = m[3] !== undefined
        ? { start: Number(m[1]), end: Number(m[1]), nth: Number(m[3]) } // 音符锚：3/2（小节起止若同写则忽略）
        : { start: Number(m[1]), end: m[2] ? Number(m[2]) : Number(m[1]), nth: undefined };
      curCue = {
        ...(anchor.nth !== undefined ? { nth: anchor.nth } : {}),
        anchorStart: anchor.start,
        anchorEnd: anchor.end,
        name: m[4] ? (JSON.parse(m[4]) as string) : undefined,
        lines: [],
      };
      if (curCue.anchorEnd < curCue.anchorStart) cueErrors.push(`小字谱锚定范围不合法（止小节不能小于起小节）：${line}`);
      cueBlocks.push(curCue);
      continue;
    }
    if (curCue) {
      // 块体到下一个 @ 指令 / 分隔线为止；这行还给主文继续处理
      if (line.startsWith('@') || line === '---') curCue = null;
      else { curCue.lines.push(raw); continue; }
    }
    kept.push(raw);
  }
  text = kept.join('\n');
  const version = /^@format\s+(\S+)\s*$/mi.exec(text)?.[1];
  if (version && version !== '3') return { score: null, errors: [`不支持的 JPS 语法版本：${version}`] };
  const modern = version === '3';
  if (!modern && /^@part\b/mi.test(text)) return { score: null, errors: ['多声部文件需要在谱头写 @format 3'] };
  if (!modern) return parseSingle(text);
  const header: string[] = [];
  const blocks: { id: string; name: string; gain: number; muted?: boolean; solo?: boolean; hidden?: boolean; patch?: number; patchOctave?: number; lyricNames?: string[]; lyricColors?: (string | null)[]; staffInstrument?: StaffInstrument; staffClef?: StaffClefSetting; lines: string[] }[] = [];
  const errors = new DiagCollector();
  const headerLines = text.split(/\r?\n/);
  for (let srcIdx = 0; srcIdx < headerLines.length; srcIdx++) {
    const raw = headerLines[srcIdx];
    errors.ctx = { line: srcIdx + 1 };
    const line = raw.trim();
    if (/^@part\b/i.test(line)) {
      const match = /^@part\s+([1-9]\d*)\s+("(?:[^"\\]|\\.)*")\s*$/i.exec(line);
      if (!match) { errors.push('声部声明应为 @part 1 "主旋律"'); continue; }
      if (blocks.some((b) => b.id === match[1])) { errors.push(`声部编号 ${match[1]} 重复`); continue; }
      try { blocks.push({ id: match[1], name: JSON.parse(match[2]) as string, gain: 1, lines: [] }); }
      catch { errors.push(`声部 ${match[1]} 的名称引号或转义不正确`); }
    } else if (/^@mix\b/i.test(line)) {
      const m = /^@mix\s+(0(?:\.\d+)?|1(?:\.0+)?)\s+(on|off)\s+(solo|all)\s*$/i.exec(line);
      const block = blocks[blocks.length - 1];
      if (!block || !m) errors.push('声部试听设置应为 @mix 0.8 on all，并放在声部声明之后');
      else { block.gain = Number(m[1]); block.muted = m[2].toLowerCase() === 'off'; block.solo = m[3].toLowerCase() === 'solo'; }
    } else if (/^@staff\b/i.test(line)) {
      const block = blocks[blocks.length - 1];
      const m = /^@staff\s+(\S+)\s+(auto|treble|bass)\s*$/i.exec(line);
      if (!block || !m || !isStaffInstrument(m[1])) errors.push('五线谱设置应为 @staff concert auto（或 treble／bass），放在声部声明之后');
      else { block.staffInstrument = m[1]; block.staffClef = m[2].toLowerCase() as StaffClefSetting; }
    } else if (/^@lyricnames\b/i.test(line)) {
      const block = blocks[blocks.length - 1];
      try {
        const names: unknown = JSON.parse(line.replace(/^@lyricnames\s*/i, ''));
        if (!block || !Array.isArray(names) || names.length > 6 || names.some((n) => typeof n !== 'string' || !n.trim())) throw new Error();
        block.lyricNames = names;
      } catch { errors.push('歌词行名称应为 @lyricNames ["第一段", "第二段"]，放在关联声部声明之后，最多六条'); }
    } else if (/^@lyriccolors\b/i.test(line)) {
      const block = blocks[blocks.length - 1];
      const isColor = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(c);
      try {
        const colors: unknown = JSON.parse(line.replace(/^@lyriccolors\s*/i, ''));
        if (!block || !Array.isArray(colors) || colors.length > 6 || colors.some((c) => c !== null && !isColor(c))) throw new Error();
        block.lyricColors = colors as (string | null)[];
      } catch { errors.push('歌词行颜色应为 @lyricColors ["#e6194b", null]，放在关联声部声明之后，最多六条'); }
    } else if (/^@patch\b/i.test(line) && blocks.length) {
      // 声部级音色：必须写在 @part 声明之后（谱头里的全局 @patch blocks 为空，走 header 分支）
      const m = /^@patch\s+(\d+)\s*$/i.exec(line);
      const block = blocks[blocks.length - 1];
      if (!m || Number(m[1]) > 255) errors.push('声部音色应为 @patch 66（0-255 的整数），放在声部声明之后');
      else block.patch = Number(m[1]);
    } else if (/^@patchoct\b/i.test(line) && blocks.length) {
      // 声部级音色八度：同样必须写在 @part 声明之后
      const m = /^@patchoct\s+(-?\d+)\s*$/i.exec(line);
      const block = blocks[blocks.length - 1];
      if (!m || Number(m[1]) < -2 || Number(m[1]) > 2) errors.push('声部音色八度应为 @patchOct 1（-2 到 2 的整数），放在声部声明之后');
      else block.patchOctave = Number(m[1]);
    } else if (/^@hidden\b/i.test(line) && blocks.length) {
      // 声部级隐藏（2026-11-01）：总谱不显示该声部行，播放 / 展开照常发声；
      // 只是显示层开关，写在 @part 声明之后
      const m = /^@hidden\s+(on|off)\s*$/i.exec(line);
      const block = blocks[blocks.length - 1];
      if (!m) errors.push('声部隐藏应为 @hidden on（或 off），放在声部声明之后');
      else block.hidden = m[1].toLowerCase() === 'on';
    } else if (line.startsWith('@')) header.push(raw);
    else if (blocks.length) blocks[blocks.length - 1].lines.push(raw);
    else if (line && !line.startsWith('//') && line !== '---') header.push(raw);
  }
  // @小谱 块统一收口：声明/锚定错误随解析错误一起阻断；
  // 块体文本顺带解析成事件挂 cues（布局 / 播放直接用，text 留作回写真源）
  const withCues = (r: ParseResult): ParseResult => {
    const preIssues: ParseIssue[] = r.issues ?? r.errors.map((message) => ({ message }));
    // 汇总必须放在 cueBlocks.map **之后**：锚定错误正是在 map 里产生，提前汇总会漏掉。
    const finish = (cues?: CueStaff[]): ParseResult => {
      const allErrors = [...r.errors, ...cueErrors];
      const allIssues: ParseIssue[] = [
        ...preIssues,
        ...cueErrors.map((message) => ({ message })),
      ];
      const blocked = allIssues.some(isFatalIssue);
      return {
        ...r,
        errors: allErrors,
        issues: allIssues,
        score: blocked || !r.score ? null : cues ? { ...r.score, cues } : r.score,
      };
    };
    if (preIssues.some(isFatalIssue) || !cueBlocks.length || !r.score) return finish();
    const cues: CueStaff[] = cueBlocks.map((cb, i) => {
      const anchor = cb.nth !== undefined ? `${cb.anchorStart}/${cb.nth}`
        : cb.anchorStart === cb.anchorEnd ? `${cb.anchorStart}` : `${cb.anchorStart}-${cb.anchorEnd}`;
      // 块体是独立小谱的 jps 文本：与主谱同一条解析路径（normalizeModern + 宽松 parseSingle）。
      // 此前直接递归 parseDsl，块体没有 @format 头就落进非 modern 分支——modern 记号
      // （// 减时线、v^ 八度点、技法字母、谱中「拍2/4」）全部报「无法解析的记号」。
      // OCR 产物的小字谱块体与 UI 生成的小字谱文本都是 modern 记号，round-trip 必须走 modern。
      const body = cb.lines.join('\n');
      const parsed = modern
        ? (() => {
            const pr = parseSingle(normalizeModern(body), true);
            return pr.score ? { ...pr, score: autoGroupBeats(pr.score) } : pr;
          })()
        : parseDsl(body);
      const base: CueStaff = {
        id: `cue${i + 1}`,
        ...(cb.name ? { name: cb.name } : {}),
        ...(cb.nth !== undefined
          ? (() => {
              const anchorId = locateAnchorId(r.score!.events, cb.anchorStart, cb.nth);
              if (!anchorId) cueErrors.push(`小字谱（锚${anchor}）：锚定音符不存在（第 ${cb.anchorStart} 小节没有第 ${cb.nth} 个音）`);
              return { anchorId: anchorId ?? '' };
            })()
          : { anchorStart: cb.anchorStart, anchorEnd: cb.anchorEnd }),
        text: cb.lines.join('\n'),
      };
      if (parsed.errors.length) cueErrors.push(...parsed.errors.map((e) => `小字谱（锚${anchor}）：${e}`));
      if (!parsed.score) return base;
      return { ...base, events: parsed.score.events, groups: parsed.score.groups };
    });
    return finish(cues);
  };
  if (fatalErrors({ score: null, errors })) return withCues({ score: null, errors, issues: errors.issues, lineEvents: {} });
  if (!blocks.length) {
    const result = parseSingle(normalizeModern(text), true);
    return withCues({ ...result, score: result.score ? autoGroupBeats(result.score) : null });
  }
  if (header.some((l) => l.trim() && !l.trim().startsWith('@') && !l.trim().startsWith('//'))) {
    errors.push('多声部文件的音符必须写在 @part 声部声明之后');
    return withCues({ score: null, errors, issues: errors.issues, lineEvents: {} });
  }
  const parsed = blocks.map((b) => ({ block: b, result: parseSingle(normalizeModern([...header, ...b.lines].join('\n')), true) }));
  // 各声部的行号是相对各自文本的，合并时加声部名前缀，双击诊断才能按「声部 + 行」回跳
  const mergedLineEvents: Record<string, string[]> = {};
  for (const { block, result } of parsed) {
    for (const [ln, ids] of Object.entries(result.lineEvents ?? {})) mergedLineEvents[`${block.name}#${ln}`] = ids;
    for (const issue of result.issues ?? result.errors.map((message) => ({ message }))) {
      errors.push(`${block.name}：${issue.message}`);
      const added = errors.issues[errors.issues.length - 1];
      // 声部错误保留子解析里的行号/记号/事件，只补上声部名（行号相对该声部文本）
      if (added) Object.assign(added, { ...issue, part: block.name, message: added.message });
    }
  }
  if (fatalErrors({ score: null, errors }) || parsed.some((p) => !p.result.score)) return withCues({ score: null, errors, issues: errors.issues, lineEvents: mergedLineEvents });
  return withCues({ score: assembleParts(parsed[0].result.score!, parsed.map(({ block, result }) => {
    const { lines: _lines, ...info } = block;
    // 序列化器对每个声部都写 @mix（on/solo 等），手写文件却常省略这一行——
    // 在解析端补齐默认值，保证「解析产物结构完整」，round-trip 才能稳定
    return namespacePart(autoGroupBeats(result.score!), {
      ...info,
      muted: info.muted ?? false,
      solo: info.solo ?? false,
      hidden: info.hidden ?? false,
    });
  })), errors, issues: errors.issues, lineEvents: mergedLineEvents });
}

function normalizeModern(text: string): string {
  return text.split(/(^\s*@[^\n]*$|^\s*\/\/[^\n]*$|^\s*歌词(?:线)?[1-6]:[^\n]*$)/m).map((segment) => {
    if (segment.trim().startsWith('@') || segment.trim().startsWith('//') || /^歌词(?:线)?[1-6]:/.test(segment.trim())) return segment;
    return segment.replace(/(^|\s|[<(}])([#b♯♭♮]?[v^]*[0-7Xx][v^]*\.{0,2})(\/{1,3})(?![\d/])/g, (_, before: string, note: string, slashes: string) => `${before}${note}/${2 ** slashes.length}`)
      .replace(/<(\d+):\s*([^<>]+)>/g, (full, numStr: string, body: string) => {
        const n = Number(numStr);
        const tokens = body.trim().split(/\s+/);
        // 连音省写 <n: 1 2 3> 展开成每音 /n（3/5/6/7 连音通用）
        if (n < 2 || tokens.length !== n || !tokens.every((t) => /^[#b♯♭♮]?[0-7][v^]*[!=>@tkVrfdmwsxqh]*$/.test(t))) return full;
        return `<${n}: ${tokens.map((t) => t.replace(/^([#b♯♭♮]?[0-7][v^]*)/, `$1/${n}`)).join(' ')}>`;
      });
  }).join('');
}

function parseSingle(text: string, modern = false): ParseResult {
  const errors = new DiagCollector();
  const meta: ScoreMeta = { ...DEFAULT_META };
  const body: string[] = [];
  const bodyLineNo: number[] = [];
  const lineEvents: Record<string, string[]> = {};
  // 谱面里到底写没写东西（扣除空行、分隔线、注释、谱头与歌词行）。
  // 新建的空谱子是合法初始状态，不该报「谱面为空」——只有真写了内容
  // 却一个事件都没解析出来才算错（用户实测：新建谱子就报红）
  const hasBody = text.split(/\r?\n/).some((raw) => {
    const line = raw.trim();
    return !!line && line !== '---' && !line.startsWith('//') && !line.startsWith('@') && !/^歌词(线)?[1-6]:/.test(line);
  });
  const lyrics: string[] = [];
  const lyricNumbers = new Set<number>();
  const lyricLinks: string[] = [];
  const linkNumbers = new Set<number>();

  const srcLines = text.split(/\r?\n/);
  for (let srcIdx = 0; srcIdx < srcLines.length; srcIdx++) {
    const raw = srcLines[srcIdx];
    errors.ctx = { line: srcIdx + 1 };
    const line = raw.trim();
    if (!line || line === '---') continue;
    if (line.startsWith('//')) continue;
    const link = /^歌词线([1-6]):\s*(.*)$/.exec(line);
    if (link) {
      if (!modern) errors.push('歌词线需要 @format 3');
      const verse = Number(link[1]) - 1;
      if (linkNumbers.has(verse)) errors.push(`歌词线 ${verse + 1} 重复`);
      linkNumbers.add(verse);
      lyricLinks[verse] = link[2];
      continue;
    }
    const lyric = /^歌词([1-6]):\s*(.*)$/.exec(line);
    if (lyric) {
      if (!modern) errors.push('歌词需要 @format 3');
      const verse = Number(lyric[1]) - 1;
      if (lyricNumbers.has(verse)) errors.push(`歌词 ${verse + 1} 重复`);
      lyricNumbers.add(verse);
      lyrics[verse] = lyric[2];
      continue;
    }

    if (line.startsWith('@')) {
      const sp = line.indexOf(' ');
      const k = (sp > 0 ? line.slice(1, sp) : line.slice(1)).toLowerCase();
      const v = sp > 0 ? line.slice(sp + 1).trim() : '';
      switch (k) {
        case 'title':
          meta.title = v;
          break;
        case 'key':
          meta.key = v;
          break;
        case 'beat':
          meta.beat = v;
          break;
        case 'bpm': {
          const n = Number(v);
          if (Number.isFinite(n) && n > 0) meta.bpm = n;
          else errors.push(`BPM 解析失败：${v}`);
          break;
        }
        case 'patch': {
          const n = Number(v);
          if (Number.isInteger(n) && n >= 0 && n <= 255) meta.patch = n;
          else errors.push(`patch 解析失败：${v}`);
          break;
        }
        case 'patchoct': {
          // 音色八度偏移：只允许 -2..2，超范围当没写（不打断解析）
          const n = Number(v);
          if (Number.isInteger(n) && n >= -2 && n <= 2) meta.patchOctave = n;
          break;
        }
        case 'patchname':
          meta.patchName = v;
          break;
        case 'sub':
          // 标题下的居中说明行
          meta.sub = v;
          break;
        case 'note':
          // 谱头右侧说明行，最多 4 行（写多了截断，不静默吞掉整条指令）
          meta.notes = [...(meta.notes ?? []), v].slice(0, 4);
          break;
        case 'size': {
          // 谱面字号（px）。合法范围 12–56，越界报错而不是吞掉
          const n = Number(v);
          if (Number.isFinite(n) && n >= 12 && n <= 56) meta.fontSize = n;
          else errors.push(`字号解析失败（应为 12–56 的数字）：${v}`);
          break;
        }
        case 'space': {
          // 字间距档位（-20–20）：映射成音符数字间的目标净空隙，
          // 0→10px、-20→3px、20→20px；绘制仍保留字形安全占位。
          const n = Number(v);
          if (Number.isFinite(n) && n >= -20 && n <= 20) meta.letterSpacing = n;
          else errors.push(`字间距解析失败（应为 -20–20 的数字）：${v}`);
          break;
        }
        case 'linegap': {
          // 行间距增量（px，按字号比例缩放）。-200–48：负数收紧行距，一路收到
          // 行带最小高（带歌词的行有歌词层保底，不会被压爆）
          const n = Number(v);
          if (Number.isFinite(n) && n >= -200 && n <= 48) meta.lineGap = n;
          else errors.push(`行间距解析失败（应为 -200–48 的数字）：${v}`);
          break;
        }
        case 'measureno': {
          // 三态：all / line-ends / none，旧 on/off/1/0/true/false/yes/no 继续认
          const mode = parseMeasureNumberMode(v);
          if (!mode) {
            errors.push(`小节号模式解析失败（应为 all / line-ends / off）：${v}`);
            break;
          }
          meta.measureNumbers = mode;
          // 旧布尔字段同步写一份：老调用方仍按「开 / 关」读到正确语义
          meta.showMeasureNumbers = mode !== 'none';
          break;
        }
        default:
          break;
      }
      continue;
    }
    body.push(line);
    bodyLineNo.push(srcIdx + 1);
  }

  const events: Event[] = [];
  const groups: BeatGroup[] = [];
  const byId = new Map<string, Event>();
  let seq = 0;
  let groupSeq = 0;
  const nextId = () => `e${++seq}`;

  let lastNoteId: string | null = null;
  let pendingTie = false;
  /** 待生效的转调记号（`转1=G`）：绑到它后面的第一个音符上 */
  let pendingKey: string | undefined;
  let currentBeat = meta.beat;
  let hairpinStart: { kind: 'cresc' | 'dim'; from: number } | null = null;
  /** 高/低八度演奏段的起点（`8va[` / `8vb[` / `con8[` / `con8b[`），结构与 hairpinStart 相同 */
  let octavaStart: { kind: 'va' | 'vb' | 'con-va' | 'con-vb'; from: number } | null = null;

  /**
   * ( ) 连音线与 < > 拍内组是**两条互不相关的记号**：
   *   - ( ) 画上方的弧线，跨度随意，可跨小节线
   *   - < > 画下方的减时线，限定在 1 拍内
   *
   * 因此它们各自独立开闭，**允许交叉**。真实谱面里连线止于组内某个音是常态：
   *   5 4 (3 <4/2) 2/2>      连线覆盖 3 和 4/2，减时线覆盖 4/2 和 2/2
   * 强行要求两层括号互相嵌套会把这种合法谱面判成错误。
   *
   * 各自内部的限制仍然保留：
   *   - 拍内组：不能嵌套、不能跨小节线、不能为空
   *   - 连音线：不能漏闭合 / 多余闭合，至少要括住两个音
   *
   * 已知歧义：> 既是组闭合也是重音记号。约定「有未闭合的组、或整个 token 就是一个 >」
   * 时才算组闭合，否则按重音处理（重音总是贴着音符写，如 5>）。
   */
  interface SlurScope {
    last: string | null;
    notes: number;
    /** 连线组 id：一对括号 = 一条连线 = 一个组（Tie.g） */
    id: string;
    /** 本层喂到的边（from,to）：嵌套闭合时镜像给空的外层（双重弧线） */
    chain: Array<[string, string]>;
  }
  const slurStack: SlurScope[] = [];
  let slurSeq = 0;
  let currentGroup: BeatGroup | null = null;
  /**
   * 跨拍 / 大连音（<3:2 5 6 7>、<17:1 …>）：冒号后写占几拍，组内省写成员
   * 按 totalTicks / n 均分（除不尽时按整数余数分配，如 17 连音分 1 拍）；
   * 带 /n、附点或增时线的成员按显式时值处理，组收尾时报错
   * （GB/T 46845—2025 §6.3.12 连音均分原时值）。
   */
  let spanTuplet: { n: number; spanTicks: number; spanBeats: number; used: number; explicit: boolean } | null = null;
  /** 经函数取值，避免 TS 把 currentGroup 收窄成 null（赋值发生在闭包里） */
  const topGroup = (): BeatGroup | null => currentGroup;

  const addTie = (fromId: string, toId: string, kind: 'tie' | 'slur', g?: string) => {
    const from = byId.get(fromId);
    if (!from || from.kind !== 'note') return;
    from.ties = [...(from.ties ?? []), { to: toId, kind, ...(g ? { g } : {}) }];
  };

  const pushTimed = (core: string, gBefore?: GraceNote[], gAfter?: GraceNote[], hiddenRest = false) => {
    const m = NOTE_RE.exec(core);
    if (!m) {
      errors.push(`无法解析的记号：${core}`);
      return;
    }
    const [, pre, digit, post, dots, div, dashes, tieMark, artic, , fngDigit, custom] = m;

    let octave = 0;
    for (const c of pre + post) {
      if (c === '^') octave += 1;
      else if (c === 'v') octave -= 1; // 变音字形不参与八度计数
    }
    const accidental = accidentalOf(pre);

    const divN = div ? Number(div) : 1;
    const base = DIVISION_TICKS[divN];
    if (base === undefined) {
      errors.push(`不支持的除法记号 /${divN}`);
      return;
    }
    const dotCount = dots.length as 0 | 1 | 2;
    let ticks = withDots(base, dotCount) + dashes.length * TICKS_PER_BEAT;
    // 跨拍 / 大连音的省写成员：时值由组标号统一给出（如 <3:2 …> 成员各 2/3 拍）
    const span = spanTuplet;
    if (span) {
      if (dots === '' && !div && dashes === '') ticks = tupletTickAt(span.spanTicks, span.n, span.used);
      else span.explicit = true;
      span.used += 1;
    }
    // X/x = 无音高音符：没有音级数值，走休止符的时值语法
    const isX = digit === 'X' || digit === 'x';
    const degree = isX ? 0 : Number(digit);
    const id = nextId();

    let ev: TimedEvent;
    if (isX) {
      if (gBefore || gAfter) errors.push('倚音只能加在音符上，不能加在 X 符号上');
      const xe: RestEvent = { id, kind: 'rest', ticks, x: true };
      if (dotCount) xe.dot = dotCount;
      // 灰显（g 后缀）：X 同样可以灰（前奏 / 间奏提示）
      if (artic.includes('g')) xe.gray = true;
      ev = xe;
    } else if (degree === 0) {
      if (gBefore || gAfter) errors.push('倚音只能加在音符上，不能加在休止符上');
      const rest: RestEvent = { id, kind: 'rest', ticks };
      // 休止符与音符一样可带附点（0. = 1.5 拍）
      if (dotCount) rest.dot = dotCount;
      // 灰显（g 后缀）：前奏 / 间奏里的休止同样可以灰
      if (artic.includes('g')) rest.gray = true;
      ev = rest;
      // 隐藏休止（番茄写法 8）：走 0 的完整时值语法，只是不画字形
      if (hiddenRest) rest.hidden = true;
    } else {
      const note: NoteEvent = {
        id,
        kind: 'note',
        degree: degree as Degree,
        octave,
        ticks,
        dot: dotCount,
      };
      if (accidental) note.accidental = accidental;
      // 转调记号（转1=G）绑到它后面的第一个音符上：演奏到此音起改用新调
      if (pendingKey) {
        note.keyChange = pendingKey;
        pendingKey = undefined;
      }
      const arts: Articulation[] = [];
      let fermata = false;
      let tongue: 'T' | 'K' | undefined;
      let gray = false;
      let tremolo = 0;
      let trillEnd = false;
      const techniques: string[] = [];
      for (const c of artic) {
        if (c === '!') arts.push('staccato');
        else if (c === '=') arts.push('tenuto');
        else if (c === '>') arts.push('accent');
        else if (c === '@') fermata = true;
        else if (c === 't') tongue = 'T';
        else if (c === 'k') tongue = 'K';
        else if (c === 'g') gray = true;
        else if (c === 'a') note.arpeggio = true; // 琶音（GB/T 46845—2025 §7.7）
        else if (c === 'z') tremolo += 1; // 震音斜线数（GB/T 46845—2025 §7.8，最多 3）
        else if (c === 'R') trillEnd = true; // 颤音波线的终点音（选区 tr 的末音）
        else if (c in TECHNIQUE_LETTER) techniques.push(TECHNIQUE_LETTER[c]);
      }
      if (arts.length) note.articulations = arts;
      if (fermata) note.fermata = true;
      if (tongue) note.tongue = tongue;
      if (gray) note.gray = true;
      if (techniques.length) note.techniques = techniques;
      if (tremolo > 0) note.tremolo = Math.min(3, tremolo) as 1 | 2 | 3;
      if (trillEnd) note.trillEnd = true;
      // 指法（GB/T 46845—2025 §7.11.5）：`5'3` = 音 5 用指法 3，画在音符下方小字
      if (fngDigit) note.fingering = fngDigit;
      // 自定义记号 `5[花舌]`：最多 4 个字符，原样画在音符上方
      if (custom) note.mark = custom.slice(1, -1);
      // 倚音（不占时值）：挂在这个主音上
      if (gBefore?.length) note.graceBefore = gBefore;
      if (gAfter?.length) note.graceAfter = gAfter;
      ev = note;
    }

    if (currentGroup) {
      ev.groupId = currentGroup.id;
      currentGroup.memberIds.push(id);
    }

    if (pendingTie) {
      if (lastNoteId && ev.kind === 'note') addTie(lastNoteId, id, 'tie');
      else errors.push(`延音线必须连接两个音符：${core}`);
    }
    pendingTie = tieMark === '~';

    events.push(ev);
    byId.set(id, ev);
    if (ev.kind === 'note') {
      lastNoteId = id;
      // 只喂给最内层未闭合的连线：嵌套时内层的音不该串到外层链上
      const s = slurStack[slurStack.length - 1];
      if (s) {
        if (s.last && s.last !== id) {
          addTie(s.last, id, 'slur', s.id);
          s.chain.push([s.last, id]);
        }
        s.last = id;
        s.notes += 1;
      }
    } else {
      // 休止符不接延音线，但仍落在连线的跨度里
      lastNoteId = null;
    }
  };

  const openSlur = (): void => {
    slurStack.push({ last: null, notes: 0, id: `s${++slurSeq}`, chain: [] });
  };

  const closeSlur = (): void => {
    const s = slurStack.pop();
    if (!s) {
      errors.push('多余的 )，没有对应的 (');
      return;
    }
    if (s.notes < 2) errors.push('连音线至少要括住两个音');
    // 嵌套连线（如 `((3 4 5))` 双重弧线）：音只喂最内层，直接包住它的外层一条音都没
    // 吃到——把内层的边链镜像成外层自己的第二条弧（新组，渲染端外层弧包住内层）。
    // 部分重叠的嵌套（外层有自己的音）不算这种情形，仍按各自成员数校验。
    const outer = slurStack[slurStack.length - 1];
    if (outer && outer.notes === 0 && !outer.last && s.chain.length) {
      outer.id = `s${++slurSeq}`;
      outer.notes = s.notes; // 镜像后成员数与内层一致，闭合校验不再误报
      for (const [a, b] of s.chain) {
        addTie(a, b, 'slur', outer.id);
        outer.chain.push([a, b]);
      }
    }
  };

  const openGroup = (): void => {
    if (currentGroup) errors.push('拍内组不能嵌套');
    spanTuplet = null;
    const id = `g${++groupSeq}`;
    const g: BeatGroup = { id, totalTicks: 0, memberIds: [] };
    groups.push(g);
    currentGroup = g;
  };

  const closeGroup = (): void => {
    if (!currentGroup) {
      errors.push('多余的 >，没有对应的 <');
      return;
    }
    if (currentGroup.memberIds.length === 0) {
      errors.push('拍内组为空，< > 之间至少要有一个音');
    }
    let sum = 0;
    for (const id of currentGroup.memberIds) {
      const m = byId.get(id);
      if (m && (m.kind === 'note' || m.kind === 'rest')) sum += m.ticks;
    }
    currentGroup.totalTicks = sum;
    if (modern) {
      const tupletN = currentGroup.tuplet;
      const span = spanTuplet && tupletN ? spanTuplet : null;
      if (span && span.explicit && tupletN) {
        errors.push(`跨拍连音 <${tupletN}:${span.spanBeats}> 的成员要省写时值，不能带除法/附点/增时线`);
      }
      const maxTicks = span && tupletN
        ? span.spanTicks
        : !tupletN ? groupTicks(currentBeat) : TICKS_PER_BEAT;
      if (sum > maxTicks) errors.push(`拍组时值超过 ${maxTicks / TICKS_PER_BEAT} 拍；${currentGroup.tuplet ?? ''} 连音省写必须是 <${currentGroup.tuplet ?? 3}: 1 2 3>，其他情况请明确每音时值`);
      if (currentGroup.tuplet && currentGroup.memberIds.length !== currentGroup.tuplet) errors.push(`${currentGroup.tuplet} 连音需要 ${currentGroup.tuplet} 个成员`);
    }
    currentGroup = null;
    spanTuplet = null;
  };

  const pushBarline = (style: 'single' | 'double' | 'final', partial = false, hidden = false, dashed = false) => {
    if (currentGroup) {
      errors.push('拍内组不得跨小节，请先用 > 收尾');
      currentGroup = null;
      spanTuplet = null;
    }
    const id = nextId();
    const ev: Event = partial
      ? { id, kind: 'barline', style, partial: true }
      : { id, kind: 'barline', style };
    if (hidden) (ev as BarlineEvent).hidden = true;
    if (dashed) (ev as BarlineEvent).dashed = true;
    events.push(ev);
    byId.set(id, ev);
    if (!pendingTie || style === 'final') lastNoteId = null;
  };

  /** 反复记号也是小节线：拍内组不得跨过它，延音线也不接续 */
  const barrier = () => {
    if (currentGroup) {
      errors.push('拍内组不得跨反复记号，请先用 > 收尾');
      currentGroup = null;
      spanTuplet = null;
    }
    // 与 pushBarline 同口径：延音线挂起时保留连接（延音线可以跨反复线），
    // 否则反复段首音的 addTie 会报「延音线必须连接两个音符」
    if (!pendingTie) lastNoteId = null;
  };

  const pushSimple = (ev: Event): void => {
    events.push(ev);
    byId.set(ev.id, ev);
  };

  /**
   * 反复记号本身就是一根小节线，只是多了属性：
   * `|:` = 这条线开始反复，`:|` = 这条线结束反复。
   * 所以这里**建的是小节线事件**，不会在谱面上多出一条线。
   */
  const pushRepeatBarline = (repeat: 'start' | 'end' | 'both', times?: number, style: 'single' | 'double' | 'final' = 'single') => {
    barrier();
    const ev: BarlineEvent = { id: nextId(), kind: 'barline', style, repeat };
    if (repeat === 'end') ev.times = times ?? 2;
    pushSimple(ev);
  };

  /** 最近一条小节线（房子 `[n]` 要挂在它身上） */
  const lastBarline = (): BarlineEvent | undefined => {
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const e = events[i];
      if (e.kind === 'barline') return e;
    }
    return undefined;
  };

  /**
   * 跳房子 `[n]`：写在小节线**后面**，表示从这条线起进入第 n 遍的结尾。
   * 房的范围到「下一条带房子的线」或「所在反复段的那根 `:|`」为止，
   * 因此不需要收尾记号——用户只写开头。
   * `[n`（不闭合右括号）= **右端开放**：括线只画左钩，演奏一直延续到 :|。
   */
  const markVolta = (numbers: number[], open: boolean) => {
    const bar = lastBarline();
    if (!bar) {
      errors.push(`房子 [${numbers.join(',')}] 前面没有小节线（房子要写在小节线后面，如 | [1] …）`);
      return;
    }
    if (bar.volta) {
      errors.push(
        `第 ${bar.volta.join(',')} 房与 [${numbers.join(',')}] 房之间缺少小节线（两个房子必须各自起在一根小节线上）`,
      );
      return;
    }
    bar.volta = numbers;
    if (open) bar.voltaOpen = true;
  };


  // (文字标注) 里允许带空格（如 (副歌 弦乐齐奏)）：分词前先把整块保护成一个
  // token，否则会被 split(/\s+/) 切成 `(副歌` + `弦乐齐奏)`——前者误开一条半截
  // 连音线，后者报「连音线至少要括住两个音」。判据保守：括号内必须含文字且
  // 不含任何音符/DSL 记号字符（数字、八度点、附点、时值线、连线/组、小节线等），
  // 混了记号的一律交回原解析路径，连音线 (5 6 5) 等写法完全不受影响。
  const protectTextParen = (s: string): string =>
    s.replace(/\(([^()]*)\)/g, (whole, inner: string) =>
      /\s/.test(inner) && /[\u4e00-\u9fffA-Za-z]/.test(inner)
        && !/[\d/^~.<>|#{}[\]$:@]/.test(inner)
        ? whole.replace(/\s+/g, '\u0000')
        : whole);

  for (let bodyIdx = 0; bodyIdx < body.length; bodyIdx++) {
    const line = body[bodyIdx];
    const lineNo = bodyLineNo[bodyIdx] ?? bodyIdx + 1;
    const eventStart = events.length;
    errors.ctx = { line: lineNo };
    // 延音线写作连写的 5~5（§10.2），这里把 ~ 变成左附着的分词边界：5~ 5
    // 只在 ~ 后面（可隔空白）跟着音符时才切分：5~@（延音+延长号）这类「~ 后带技法
    // 后缀」的合法写法（NOTE_RE 允许）必须保持整 token，否则 @ 会被孤成独立记号报错。
    const tokens = protectTextParen(line.replace(/~(?=\s*[0-7Xx])/g, '~ '))
      .split(/\s+/).filter(Boolean)
      // 小节线后缀记号允许紧贴书写（|速96 / |同2-3 / |分 / |V）：
      // 序列化产物是分开的 token（`| 速96`），但用户手写紧贴很自然——拆开再走各自的分支
      .flatMap((t) => (/^\|(?:散|拍|速\d|音\d|同[\d,，\-—~至]|分|换行|分页|V)/.test(t) ? ['|', t.slice(1)] : [t]))
      // 哨兵还原：空格放回文字标注里，交给下面的 deco 分支识别
      .map((t) => t.replace(/\u0000/g, ' '));
    for (let raw of tokens) {
      // 每条错误都记下出错的记号与最近的一个音符/休止符（UI 双击据此回跳并高亮；
      // directive 不会被 paint 画高亮，所以不能拿它当定位目标）
      let lastTimedId: string | undefined;
      for (let k = events.length - 1; k >= 0 && k >= events.length - 12; k -= 1) {
        if (events[k].kind === 'note' || events[k].kind === 'rest') { lastTimedId = events[k].id; break; }
      }
      errors.ctx = { line: lineNo, token: raw, eventId: lastTimedId };
      /*
       * 左右括号记号：**全角** （ ）
       * 半角 ( ) 已经被连音线占了（(5 6 5)），所以括号字形用全角——中文输入法
       * 下就是普通括号，写法也直观：一段的头一个音前放 （ ，末一个音后放 ）。
       * 两个记号各自独立（不需要成对、不占时值），所以能跨小节 / 跨行。
       */
      if (raw === '（' || raw === '）') {
        const id = nextId();
        const ev: Event = {
          id,
          kind: 'directive',
          type: 'paren',
          value: raw === '（' ? '(' : ')',
        };
        events.push(ev);
        byId.set(id, ev);
        continue;
      }
      /*
       * (文字) 装饰记号：括号里是**非音符内容**（中文 / 字母，如 (前奏)）时，
       * 整块按文字显示——不占时值、演奏忽略，只用来标注段落（前奏 / 间奏 / 尾奏）。
       * 括号必须成对写在同一个记号里；括号里是音符语法（数字开头，如 (5 6 5)）
       * 时仍走连音线解析，两者互不影响。
       */
      const deco = /^\(([^()]+)\)$/.exec(raw);
      if (deco && /[^\d\s/^~.vVtT<>|#\-]/.test(deco[1])) {
        const id = nextId();
        const ev: Event = { id, kind: 'directive', type: 'text', value: deco[1] };
        events.push(ev);
        byId.set(id, ev);
        continue;
      }
      // 前缀只可能是 ( 或 <，按文本顺序入栈（外层在前）
      const opens: ('slur' | 'group')[] = [];
      while (raw.startsWith('(') || raw.startsWith('<')) {
        opens.push(raw[0] === '(' ? 'slur' : 'group');
        raw = raw.slice(1);
      }
      // 先开括号：后缀判断依赖「当前有没有未闭合的组」
      for (const t of opens) {
        if (t === 'slur') openSlur();
        else openGroup();
      }

      // 后缀只可能是 ) 或 >，从右往左读再反转成文本顺序。
      // > 歧义消解：有未闭合的组、或整个 token 就是一个 > 时算组闭合，
      // 否则它是重音记号（重音总是贴着音符写，如 5>）。
      const closes: ('slur' | 'group')[] = [];
      while (
        raw.endsWith(')') ||
        (raw.endsWith('>') && (topGroup() !== null || raw.length === 1))
      ) {
        closes.push(raw[raw.length - 1] === ')' ? 'slur' : 'group');
        raw = raw.slice(0, -1);
      }
      closes.reverse();

      // 记号**中段**的括号（如 `4)(`：这个音既结束上一条连线又开始下一条——
      // 相邻两条连线共享边界音）。先摘下来，等音符喂完再按文本顺序处理：
      // ) 收上一条；( 开下一条，并以上面这个音作链首（边界音同属两条连线）。
      // 旧写法里 token 中段出现括号只会掉进「无法识别」报错，这里顺带收编。
      const mids: ('(' | ')')[] = [];
      {
        let rest = '';
        for (const ch of raw) {
          if (ch === '(' || ch === ')') mids.push(ch);
          else rest += ch;
        }
        raw = rest;
      }

      // 连音标号紧跟在 < 之后：<3: 5/3 3/3 2/3>（1 拍内，成员各 1/n 拍），
      // 或跨拍 / 附点分拍连音 <3:2 5 6 7>（冒号后写占几拍，成员省写时值）。
      // GB/T 46845—2025 §6.3.12 不限连音数与拍号，拍数允许半拍网格上的小数
      // （<2:1.5 …> = 二连音均分附点分拍）；跨度只受运行时上界与整除性约束。
      const tupletTok = /^(\d+):(\d+(?:\.\d+)?)?$/.exec(raw);
      if (raw !== '' && tupletTok) {
        const g = topGroup();
        if (g && g.memberIds.length === 0) {
          const n = Number(tupletTok[1]);
          if (!Number.isInteger(n) || n < 2 || n > MAX_TUPLET_NOTES) {
            errors.push(`连音标号无效：<${raw}>（连音数须为 2–${MAX_TUPLET_NOTES} 的整数）`);
          } else {
            g.tuplet = n;
            if (tupletTok[2] !== undefined) {
              const spanBeats = Number(tupletTok[2]);
              const spanTicks = spanBeats * TICKS_PER_BEAT;
              // 损坏谱面里的极端拍数 / 不能构成整 tick 的跨度一律报错；
              // 总时值不能整除 n（如 17 连音分 1 拍）合法，按整数余数分配成员 tick。
              if (!Number.isFinite(spanBeats) || spanBeats < 1
                || spanBeats > MAX_TUPLET_SPAN_BEATS
                || !Number.isInteger(spanTicks) || spanTicks < n) {
                errors.push(`连音标号无效：<${raw}>`);
              } else {
                spanTuplet = { n, spanTicks, spanBeats, used: 0, explicit: false };
              }
            }
          }
          raw = '';
        }
      }

      // 倚音：`{5}3`（前倚音）/ `3{65}`（后倚音）。`|{partial}` 是弱起小节线，
      // 名字里也带花括号，必须先排除掉。
      let graceBefore: GraceNote[] | undefined;
      let graceAfter: GraceNote[] | undefined;
      if (raw !== '|{partial}' && raw !== '') {
        if (raw.startsWith('{')) {
          const end = raw.indexOf('}');
          if (end < 0) {
            errors.push(`倚音缺少右花括号：${raw}`);
          } else {
            graceBefore = parseGraceNotes(raw.slice(1, end)) ?? undefined;
            if (!graceBefore) errors.push(`倚音写法无法识别（应为 {5} 或 {65}）：${raw}`);
            raw = raw.slice(end + 1);
          }
        }
        if (raw.endsWith('}') && !raw.startsWith('|')) {
          const start = raw.lastIndexOf('{');
          if (start < 0) {
            errors.push(`倚音缺少左花括号：${raw}`);
          } else {
            graceAfter = parseGraceNotes(raw.slice(start + 1, -1)) ?? undefined;
            if (!graceAfter) errors.push(`倚音写法无法识别（应为 {5} 或 {65}）：${raw}`);
            raw = raw.slice(0, start);
          }
        }
      }

      if (raw !== '') {
        if (raw === 'V') {
          // 小节线换气：独立 token 的 V 属于**上一根小节线**；音符技法的 V 是
          // 5V 的后缀，不会被切成独立 token。V 画在这根线左上方，与 5V 的音左上分开。
          const bar = events[events.length - 1];
          if (bar?.kind !== 'barline') errors.push('「V」换气需要紧接小节线书写');
          else bar.breath = true;
        } else if (raw === '散') {
          // 散板 / 自由拍子（GB/T 46845—2025 §6.3.11.7）：拍号位置记「散」，
          // 从这根线之后不做小节拍数校验，直到某根线写「拍N/M」声明新拍号
          const bar = events[events.length - 1];
          if (bar?.kind !== 'barline') errors.push('「散」需要紧接小节线书写');
          else bar.free = true;
        } else if (/^同/.test(raw)) {
          // 齐唱段起点：从这根线之后起，目标声部改唱第一声部（展开在 unison.ts）
          const bar = events[events.length - 1];
          if (bar?.kind !== 'barline') errors.push('「同」需要紧接小节线书写');
          else {
            const targets = parseUnisonTargets(raw.slice(1));
            if (!targets) errors.push(`齐唱声部写法不合法（应为 同2-3 / 同2,3 / 同2）：${raw}`);
            else bar.unisonAfter = targets;
          }
        } else if (raw === '分') {
          // 齐唱段终点：目标声部恢复唱自己的内容
          const bar = events[events.length - 1];
          if (bar?.kind !== 'barline') errors.push('「分」需要紧接小节线书写');
          else bar.splitAfter = true;
        } else if (/^拍/.test(raw) || /^速\d/.test(raw) || /^音\d/.test(raw) || raw === '换行' || raw === '分页') {
          const bar = events[events.length - 1];
          if (!modern || bar?.kind !== 'barline') errors.push(`${raw} 需要 @format 3，并紧接小节线书写`);
          else if (raw.startsWith('拍')) {
            const beat = raw.slice(1);
            if (!validMeter(beat)) errors.push(`拍号不合法：${beat}`);
            else { bar.beatAfter = beat; currentBeat = beat; }
          } else if (raw.startsWith('速')) {
            // 谱中变速：这根小节线之后合成音按新 BPM 走（伴奏不受影响）
            const bpm = Number(raw.slice(1));
            if (!Number.isFinite(bpm) || bpm < 20 || bpm > 300) errors.push(`速度不合法（应为 20-300）：${raw}`);
            else bar.bpmAfter = bpm;
          } else if (raw.startsWith('音')) {
            // 谱中换音色：这根小节线之后本声部用新音色（0-255，扩展号给音色包）
            const patch = Number(raw.slice(1));
            if (!Number.isInteger(patch) || patch < 0 || patch > 255) errors.push(`音色号不合法（应为 0-255 的整数）：${raw}`);
            else bar.patchAfter = patch;
          } else bar.breakAfter = raw === '分页' ? 'page' : 'line';
        } else if (raw === 'cresc[' || raw === 'dim[') {
          if (!modern) errors.push('跨音力度范围需要 @format 3');
          else if (hairpinStart) errors.push('渐强/渐弱范围不能嵌套');
          else hairpinStart = { kind: raw === 'cresc[' ? 'cresc' : 'dim', from: events.length };
        } else if (raw === ']hairpin') {
          if (!hairpinStart) errors.push('力度范围缺少 cresc[ 或 dim[');
          else {
            const notes = events.slice(hairpinStart.from).filter((e): e is NoteEvent => e.kind === 'note');
            if (notes.length < 2) errors.push('跨音力度范围至少需要两个音符');
            else { notes[0].hairpin = hairpinStart.kind; notes[0].hairpinTo = notes[notes.length - 1].id; }
            hairpinStart = null;
          }
        } else if (raw === '8va[' || raw === '8vb[' || raw === 'con8[' || raw === 'con8b[') {
          // 高/低八度演奏段（GB/T 46845—2025 §6.2.6）：起点标记，与渐强范围同构。
          // con8[ / con8b[ = 八度重复（con 8）：段内除原声外再叠一份高/低八度同响
          if (!modern) errors.push('高低八度演奏段需要 @format 3');
          else if (octavaStart) errors.push('高低八度演奏段不能嵌套');
          else
            octavaStart = {
              kind: raw === '8va[' ? 'va' : raw === '8vb[' ? 'vb' : raw === 'con8[' ? 'con-va' : 'con-vb',
              from: events.length,
            };
        } else if (raw === ']8') {
          if (!octavaStart) errors.push('高低八度演奏段缺少 8va[ / 8vb[ / con8[');
          else {
            const notes = events.slice(octavaStart.from).filter((e): e is NoteEvent => e.kind === 'note');
            if (notes.length < 1) errors.push('高低八度演奏段至少需要一个音符');
            else { notes[0].octava = octavaStart.kind; notes[0].octavaTo = notes[notes.length - 1].id; }
            octavaStart = null;
          }
        } else if (/^0\*([1-9]\d{0,2})$/.test(raw)) {
          // 多小节休止（GB/T 46845—2025 §6.3.7.3）：`0*8` = 休止 8 小节。
          // 展开成 N 个逐小节休止 + N−1 根隐藏小节线：拍数校验、小节号、断行
          // 全部走既有机制；序列化时合并回 0*N，谱面画一条粗横线加数字。
          const n = Number(/^0\*(\d+)$/.exec(raw)![1]);
          const mt = Math.round(beatsPerMeasure(currentBeat) * TICKS_PER_BEAT);
          for (let i = 0; i < n; i += 1) {
            if (i > 0) {
              pushBarline('single', false, true);
              // 结构化分隔线：编辑后剩余格数重算时，没有左右格的会被安全清掉
              (events[events.length - 1] as BarlineEvent).multibarDiv = true;
            }
            const rest: RestEvent = {
              id: nextId(),
              kind: 'rest',
              ticks: mt,
              ...(i === 0 ? { multibar: n } : { multibarCont: true }),
            };
            events.push(rest);
            byId.set(rest.id, rest);
          }
        } else if (raw === '%') {
          // 小节反复号（GB/T 46845—2025 §5.8.4）：本小节重复上一小节。
          // 时值恒为一整个小节，谱面画 𝄍；播放展开为上一小节的拷贝。
          if (currentGroup) errors.push('小节反复号不能写在拍内组 < > 里');
          else {
            const rest: RestEvent = {
              id: nextId(),
              kind: 'rest',
              ticks: Math.round(beatsPerMeasure(currentBeat) * TICKS_PER_BEAT),
              repeatBar: true,
            };
            events.push(rest);
            byId.set(rest.id, rest);
          }
        }         else if (raw === '|*') pushBarline('single', false, true);
        // 虚小节线（GB/T 46845—2025 §5.2.2）：混合拍子里按节拍分组、不拦拍感的细分线
        else if (raw === '|~' || raw === '¦') pushBarline('single', false, false, true);
        else if (raw === '|') pushBarline('single');
        else if (raw === '||') pushBarline('final');
        // 双细线（乐段结束）：『双竖线』字符；也接受三连竖线做键盘别名
        else if (raw === '‖' || raw === '|||') pushBarline('double');
        else if (raw === '|{partial}') pushBarline('single', true);
        else if (raw === "'") {
          // 换气记号（早期设计）已从规范中取消：换气是音符技法，写作后缀 V（如 5V）。
          // 这里明确报错而不是悄悄丢掉，老谱面才不会无声变形。
          errors.push("不再支持换气记号 '（请改用音符后缀 V，如 5V）");
        } else if (/^转\s*(\S+)$/.test(raw)) {
          const mKey = /^转\s*(\S+)$/.exec(raw)!;
          const norm = normalizeKey(mKey[1]);
          if (norm) pendingKey = norm;
          else errors.push(`转调记号无法识别（应为 1=C 形式）：${raw}`);
        } else if (DYNAMIC_RE.test(raw)) {
          const id = nextId();
          const ev: Event = { id, kind: 'directive', type: 'dynamic', value: raw };
          events.push(ev);
          byId.set(id, ev);
        } else if (raw === '|:') {
          pushRepeatBarline('start');
        }
        // 双向反复 `:||:`：既是上一段的结束又是下一段的开始
        else if (raw === ':||:') {
          pushRepeatBarline('both');
        } else if (/^:\|\|?(\d*)$/.test(raw)) {
          // `:|` 两遍、`:|3` 三遍；`:||` = 反复结束 + 终止线（GB 允许的规范写法——
          // 单独 :|| 没写 ||: 时默认**从头反复**，由 expand.ts 兜底配对，不算记号错误）
          const final = raw.includes('||');
          const times = raw.match(/\d+$/)?.[0];
          pushRepeatBarline('end', times ? Number(times) : 2, final ? 'final' : 'single');
        } else if (/^\[\d+(,\d+)*\]$/.test(raw)) {
          // 跳房子 `[1]` `[2]` `[1,2]`：挂在前面的那根小节线上
          markVolta(raw.slice(1, -1).split(',').map(Number), false);
        } else if (/^\[\d+(,\d+)*$/.test(raw)) {
          // `[1` 不闭合 = 右端开放的房子（长房 / 跨行房的简谱惯例）
          markVolta(raw.slice(1).split(',').map(Number), true);
        } else if (/^\$(s|x|t|f|ds|dc)$/i.test(raw)) {
          // 跳转记号（L2）：$s=𝄋 segno · $x=⊕ coda · $t=To ⊕ · $f=Fine · $ds=D.S. · $dc=D.C.
          const mark = ({ s: 'segno', x: 'coda', t: 'tocoda', f: 'fine', ds: 'ds', dc: 'dc' } as const)[
            raw.slice(1).toLowerCase()
          ]!;
          const id = nextId();
          const ev: Event = { id, kind: 'jump', mark };
          events.push(ev);
          byId.set(id, ev);
        } else if (raw.startsWith('$')) {
          errors.push(
            `跳转记号无法识别：${raw}（可用 $s=𝄋 · $x=⊕ · $t=To⊕ · $f=Fine · $ds=D.S. · $dc=D.C.）`,
          );
        } else if (/^\[[^[\]]*\]?$/.test(raw)) {
          // 房子 / 渐强范围在上面已各自处理；走到这里说明是**单独成记号**的方括号
          errors.push(`自定义记号要写在音符后面（如 5[滑]），不能单独成记号：${raw}`);
        } else if (raw.endsWith(']') && NOTE_RE.test(raw)) {
          // 自定义记号贴在音符后：5[滑] / 5[花舌]（NOTE_RE 的末组吃掉 [..]）
          pushTimed(raw, graceBefore, graceAfter);
        } else if (/[()\u4e00-\u9fff]/.test(raw)) {
          // token 里有括号或中文但没走任何已知分支：多半是装饰文字没写成对，
          // 或括号里混了音符和文字。给出「成对」指引，别只丢一句无法识别。
          errors.push(
            `( ) 需要成对写在同一个记号里：标注段落用 (前奏) 这种纯文字；` +
              `连音线要包住音符，如 (5 6 5)。收到的是：${raw}`,
          );
        } else if (/^8(?:[.\-/]|$)/.test(raw)) {
          // 隐藏休止（番茄写法 8）：时值 / 附点 / 增时线语法与 0 完全一致，
          // 只是占位不画字形——行中混排时给还没进来的声部留空拍
          const at = events.length;
          pushTimed(`0${raw.slice(1)}`, graceBefore, graceAfter, true);
          const last = events[at];
          if (last?.kind !== 'rest') errors.push(`隐藏休止写法无法识别：${raw}`);
        } else {
          pushTimed(raw, graceBefore, graceAfter);
        }
      }

      // 中段括号（在音符喂完之后处理）：) 收上一条连线；( 开下一条，
      // 以上面刚喂的这个音作链首——边界音同时属于两条连线
      for (const m of mids) {
        if (m === ')') {
          closeSlur();
        } else {
          openSlur();
          const s = slurStack[slurStack.length - 1];
          if (s && lastNoteId) {
            s.last = lastNoteId;
            s.notes = 1;
          }
        }
      }

      for (const t of closes) {
        if (t === 'slur') closeSlur();
        else closeGroup();
      }
    }
    const ids = events.slice(eventStart).map((e) => e.id);
    if (ids.length) lineEvents[lineNo] = ids;
  }

  // 未闭合的记号：从内到外逐个报错
  for (let i = slurStack.length - 1; i >= 0; i -= 1) {
    errors.push('谱面结束时 ( 未闭合');
    slurStack.pop();
  }
  if (currentGroup) {
    errors.push('谱面结束时 < 未闭合');
    closeGroup();
  }
  if (hairpinStart) errors.push('渐强/渐弱范围缺少 ]hairpin 收尾');
  if (octavaStart) errors.push('高低八度演奏段缺少 ]8 收尾');
  // 房子没有收尾记号：范围由「下一条带房子的线 / 所在反复段的 :|」决定，
  // 展开器会据此判断它是否在反复段内、属于第几遍。
  if (events.length === 0 && hasBody) errors.push('谱面为空');

  // 转调记号没有落到任何音符上（写在行尾 / 终止线前 / 全曲最后一个记号）：
  // 原来这种写法是**静默丢弃**的，谱面上什么都没变、也不报错，
  // 看起来就像「转调有时有效有时无效」。现在明确报错。
  if (pendingKey) {
    errors.push(`转调记号 转${pendingKey} 后面没有音符，无法生效（转调必须写在它生效的第一个音前面）`);
    pendingKey = undefined;
  }

  // 力度 token 紧跟音符 → 绑到那个音上（画在音符下方），不再是独立事件。
  // 站在别处的力度（休止符前、乐句间）仍是独立事件。
  {
    const kept: Event[] = [];
    for (let i = 0; i < events.length; i += 1) {
      const e = events[i];
      const next = events[i + 1];
      if (
        e.kind === 'directive' &&
        e.type === 'dynamic' &&
        next &&
        next.kind === 'note'
      ) {
        if (e.value === 'cresc' || e.value === 'dim') {
          next.hairpin = e.value;
          continue;
        }
        if (!next.dynamic) {
          next.dynamic = e.value;
          continue;
        }
      }
      kept.push(e);
    }
    events.length = 0;
    events.push(...kept);
  }

  let score: Score | null = events.length || modern ? { version: 2, meta, events, groups, ...(modern ? { format: 3 as const } : {}) } : null;
  if (score && lyricNumbers.size) {
    const applied = applyLyrics(score, Array.from({ length: lyrics.length }, (_, i) => lyrics[i] ?? ''));
    score = applied.score;
    errors.push(...applied.errors);
  }
  if (score && linkNumbers.size) {
    const applied = applyLyricLinks(score, Array.from({ length: lyricLinks.length }, (_, i) => lyricLinks[i] ?? ''));
    score = applied.score;
    errors.push(...applied.errors);
  }
  return {
    // 解析出口兜底：旧版本残留 / 外部工具带入的 tick+附点矛盾状态就地修复，
    // 后续序列化 / 校验 / 播放看到的都是可写回的干净数据
    score: score ? healDurations(score) : score,
    errors,
    issues: errors.issues,
    lineEvents,
  };
}

/** 时长还原：tick + 附点数 → 附点/除法/增时线写法 */
function renderDuration(ticks: number, dot: 0 | 1 | 2): string {
  const dots = dot ?? 0;
  // 反解统一走 ticks.ts 的 decodeDslDuration（与 parse 侧的 withDots 口径同构）：
  // 先剥整拍增时线、再套附点系数，增时线数从少到多试保证还原出最短写法。
  // 编辑入口（cycleDot / setDot / setTicks）也用同一个反解，不能各写一套。
  // 最后一道防线：tick 与附点矛盾时（旧版本残留 / 外部谱面）按能写回的附点数
  // 重新解释同一段时值——序列化是打开谱面的必经之路，宁可少写一个附点，
  // 也绝不能在这里抛错把整页编辑界面炸掉（用户实测 tick 40320+dot1 白屏）。
  const shape = decodeDslDuration(ticks, dots) ?? normalizeDslDuration(ticks, dots);
  if (!shape) return '';
  const div = TICK_DIVISIONS[shape.base];
  let s = dots === 1 ? '.' : dots === 2 ? '..' : '';
  if (div !== 1) s += `/${div}`;
  return s + '-'.repeat(shape.dashes);
}

/**
 * 给定音级与目标时值，渲染出谱面上的实际写法：3---、3-、3/2…
 * 属性面板的时值按钮直接拿它当文字——按钮长什么样，
 * 写进源码就是什么样，用户不必在脑内把「3 拍」换算成「3--」。
 * 八度按钮传 octave 即得 3^ / 3vv 这类实际写法。
 */
export function renderNoteToken(
  degree: number,
  ticks: number,
  dot: 0 | 1 | 2 = 0,
  octave = 0,
): string {
  const marks = octave > 0 ? '^'.repeat(octave) : 'v'.repeat(-octave);
  try {
    return `${degree}${marks}${renderDuration(ticks, dot)}`;
  } catch {
    // 时值不在合法粒度上时退回音级本身：按钮总得有字，不能抛错炸掉面板
    return `${degree}${marks}`;
  }
}

function renderTimed(ev: TimedEvent, tieOut: boolean, modern = false, explicitDuration = false, omitDuration = false): string {
  // 升级旧谱时避免三个整拍音被新版 <3: 1 2 3> 短写重新解释成一拍。
  let duration = '';
  if (!omitDuration) {
    try {
      // ticks 与 dot 矛盾时（旧文件 / 早期编辑入口留下的坏状态），按能写回的附点数
      // 重新解释同一段时值；绝不让一次序列化抛错把整页编辑界面炸掉。
      const writableDot = normalizeDslDuration(ev.ticks, ev.dot ?? 0)?.dot ?? (ev.dot ?? 0);
      duration = renderDuration(ev.ticks, writableDot);
    } catch (err) {
      // 连 tick 本身都不在合法粒度上：退回裸记号，至少让谱面能打开、能继续编辑
      console.warn('[serializeDsl] 时值无对应写法，退回无时值记号', ev.ticks, ev.dot, err);
    }
    duration = duration || (explicitDuration ? '/1' : '');
  }
  const short = modern ? duration.replace(/\/(2|4|8)(?!\d)/g, (_, n: string) => '/'.repeat(Math.log2(Number(n)))) : duration;
  if (ev.kind === 'rest') {
    if (ev.repeatBar) return '%';
    // 多小节休止首格（GB/T 46845—2025 §6.3.7.3）：写 0*N，后续格与隐藏线由序列化主循环跳过
    if (ev.multibar) return `0*${ev.multibar}`;
    return `${ev.x ? 'X' : ev.hidden ? '8' : '0'}${short}${ev.gray ? 'g' : ''}`;
  }
  const n = ev;
  const marks = n.octave > 0 ? '^'.repeat(n.octave) : 'v'.repeat(-n.octave);
  // 变音记号写在音级左边，与简谱的 `#5` / `b3` 一致；重升 `##4`、重降 `bb3`
  const acc = n.accidental ? accidentalDsl(n.accidental) : '';
  const body = `${acc}${n.degree}${marks}${short}`;
  const arts = (n.articulations ?? [])
    .map((a) =>
      a === 'staccato' ? '!' : a === 'tenuto' ? '=' : a === 'accent' ? '>' : '',
    )
    .join('');
  const ferm = n.fermata ? '@' : '';
  const tong = n.tongue === 'K' ? 'k' : n.tongue === 'T' ? 't' : '';
  const gray = n.gray ? 'g' : '';
  const tech = (n.techniques ?? []).map((v) => TECHNIQUE_OF[v] ?? '').join('');
  // 琶音 a / 震音 zz（斜线数）/ 颤音波线终点 R：与技法同一段记号后缀（NOTE_RE 的字母类）
  const arp = n.arpeggio ? 'a' : '';
  const trem = n.tremolo ? 'z'.repeat(n.tremolo) : '';
  const trEnd = n.trillEnd ? 'R' : '';
  // 指法：撇号 + 数字（5'3），写在技法后、自定义记号前（与 NOTE_RE 顺序一致）
  const fng = n.fingering ? `'${n.fingering}` : '';
  // 自定义记号：方括号包住，最多 4 字符（括号本身不进记号，否则无法 round-trip）
  const cust = n.mark && /^[^[\]]{1,4}$/.test(n.mark) ? `[${n.mark}]` : '';
  // 倚音：前倚音写主音前、后倚音写主音后；复倚音连写 {65}
  const gb = n.graceBefore?.length ? `{${n.graceBefore.map(renderGraceNote).join('')}}` : '';
  const ga = n.graceAfter?.length ? `{${n.graceAfter.map(renderGraceNote).join('')}}` : '';
  return `${gb}${body}${tieOut ? '~' : ''}${arts}${ferm}${tong}${tech}${arp}${trem}${trEnd}${fng}${cust}${gray}${ga}`;
}

export function serializeDsl(score: Score): string {
  // cue 锚定反查用第一声部的事件（score.events 本来就是第一声部内容）
  const cues = serializeCues(score.cues, score.events);
  if (score.part || score.parts?.length) {
    const parts = scoreParts(score);
    const header = serializeSingle(partScore(score, parts[0].id)).split('\n\n')[0];
    return `${header}\n\n${parts.map((part) => {
      const body = serializeSingle(partScore(score, part.id)).split('\n\n').slice(1).join('\n\n');
      const names = part.lyricNames?.length ? `\n@lyricNames ${JSON.stringify(part.lyricNames)}` : '';
      // 歌词行颜色：只在真的设置了非默认颜色时落盘（null = 跟随主题墨色，不写）
      const colors = part.lyricColors?.some((c) => c) ? `\n@lyricColors ${JSON.stringify(part.lyricColors)}` : '';
      const staff = part.staffInstrument || part.staffClef ? `\n@staff ${part.staffInstrument ?? 'concert'} ${part.staffClef ?? 'auto'}` : '';
      // 声部音色只在和曲目音色不同时落盘——省一个字符是一点，老文件也不会平白多出行
      const patchLine = part.patch !== undefined && part.patch !== score.meta.patch ? `\n@patch ${part.patch}` : '';
      // 音色八度同理：只在和曲目不同时落盘
      const octLine = part.patchOctave !== undefined && part.patchOctave !== score.meta.patchOctave ? `\n@patchOct ${part.patchOctave}` : '';
      // 隐藏声部：只在真的隐藏时落盘（显示层开关，播放不受影响）
      const hideLine = part.hidden ? '\n@hidden on' : '';
      return `@part ${part.id} ${JSON.stringify(part.name)}\n@mix ${part.gain} ${part.muted ? 'off' : 'on'} ${part.solo ? 'solo' : 'all'}${patchLine}${octLine}${hideLine}${staff}${names}${colors}\n${body}`;
    }).join('\n\n')}${cues}`;
  }
  return serializeSingle(score) + cues;
}

/** @小谱 块回写：锚定小节号 + 可选名称 + 内容原文；无 cues 不产生任何输出 */
/** 第一声部第 measure 小节内第 nth（1-based）个音符 / 休止的 id；找不到返回 null */
export function locateAnchorId(events: Event[], measure: number, nth: number): string | null {
  let measureNo = 1;
  let seenTimed = false;
  let count = 0;
  for (const e of events) {
    if (e.kind === 'note' || e.kind === 'rest') {
      seenTimed = true;
      if (measureNo === measure) {
        count += 1;
        if (count === nth) return e.id;
      }
      continue;
    }
    if (e.kind === 'barline' && seenTimed) measureNo += 1;
  }
  return null;
}

/**
 * 锚定音符 id → 落盘形式「小节/序号」（@小谱 3/2）。
 * 每次保存时都从当前谱面重算，用户插音 / 删音后锚自动跟着内容走，不漂移。
 */
export function anchorIdToText(events: Event[], anchorId: string): string | null {
  let measureNo = 1;
  let seenTimed = false;
  let count = 0;
  for (const e of events) {
    if (e.kind === 'note' || e.kind === 'rest') {
      seenTimed = true;
      count += 1;
      if (e.id === anchorId) return `${measureNo}/${count}`;
      continue;
    }
    if (e.kind === 'barline' && seenTimed) { measureNo += 1; count = 0; }
  }
  return null;
}

function serializeCues(cues: CueStaff[] | undefined, events: Event[]): string {
  if (!cues?.length) return '';
  const anchor = (c: CueStaff): string | null => {
    if (c.anchorId) return anchorIdToText(events, c.anchorId);
    if (c.anchorStart !== undefined) return c.anchorStart === (c.anchorEnd ?? c.anchorStart) ? `${c.anchorStart}` : `${c.anchorStart}-${c.anchorEnd ?? c.anchorStart}`;
    return null;
  };
  const parts: string[] = [];
  for (const c of cues) {
    const a = anchor(c);
    if (!a) continue; // 锚音符已被删除的小字谱：连同块一起静默丢弃
    parts.push(`@小谱 ${a}${c.name ? ` ${JSON.stringify(c.name)}` : ''}\n${c.text}`);
  }
  return parts.length ? `\n\n${parts.join('\n\n')}` : '';
}

function serializeSingle(score: Score): string {
  const head = [
    `@title ${score.meta.title}`,
    `@key ${score.meta.key}`,
    `@beat ${score.meta.beat}`,
    `@bpm ${score.meta.bpm}`,
    `@patch ${score.meta.patch}`,
  ];
  if (score.format === 3) head.unshift('@format 3');
  if (score.meta.patchOctave) head.push(`@patchOct ${score.meta.patchOctave}`);
  if (score.meta.patchName) head.push(`@patchName ${score.meta.patchName}`);
  // 谱头说明：居中说明行 + 右侧说明（最多 4 行）。没写过的不写，老文件字节不变
  if (score.meta.sub) head.push(`@sub ${score.meta.sub}`);
  for (const line of score.meta.notes ?? []) {
    if (line) head.push(`@note ${line}`);
  }
  // 版式参数只在用户改过时写出（缺省值不写，老文件保持原样）
  if (score.meta.fontSize !== undefined) head.push(`@size ${score.meta.fontSize}`);
  if (score.meta.letterSpacing !== undefined) head.push(`@space ${score.meta.letterSpacing}`);
  if (score.meta.lineGap !== undefined) head.push(`@lineGap ${score.meta.lineGap}`);
  // 小节号：缺省 all 不写（老文件字节不变）；全隐藏沿用旧写法 off 以兼容旧版本
  const mn = measureNumberMode(score.meta);
  if (mn === 'none') head.push('@measureNo off');
  else if (mn === 'line-ends') head.push('@measureNo line-ends');

  const byId = new Map<string, Event>(score.events.map((e) => [e.id, e]));
  const nextOf = new Map<string, Event>();
  score.events.forEach((e, i) => {
    let j = i + 1;
    while (score.events[j]?.kind === 'barline') {
      const bar = score.events[j] as BarlineEvent;
      if (bar.style === 'final' || bar.repeat || bar.volta) break;
      j += 1;
    }
    if (j < score.events.length) nextOf.set(e.id, score.events[j]);
  });

  /**
   * 延音线连接相邻音符，允许中间有小节线（跨小节长音）。
   * 圆滑线可以跨小节线、跨换气记号，因此只看连线本身是否存在，不看是否紧邻。
   */
  const tieOut = (from: Event): boolean => {
    if (from.kind !== 'note') return false;
    const next = nextOf.get(from.id);
    if (!next) return false;
    return (from.ties ?? []).some((t) => t.to === next.id && t.kind === 'tie');
  };

  // 连音线按组（Tie.g）切弧：同一次建立的一串边同组，组内链式相连。
  // 一个音至多一条出边 + 一条入边：两不同组的边相接（先连 3-4 再连 4-5）=
  // 共享边界音，写成 `4)(`——读完这个音先收上一条，再开下一条并以它为链首。
  // 旧数据没有 g，全部落进同一个隐式组（''），行为与旧版一致。
  const outSlurOf = new Map<string, Tie>();
  const inSlurOf = new Map<string, Tie>();
  for (const e of score.events) {
    if (e.kind !== 'note') continue;
    for (const t of e.ties ?? []) {
      if (t.kind !== 'slur') continue;
      outSlurOf.set(e.id, t);
      inSlurOf.set(t.to, t);
    }
  }
  const gOf = (t: Tie): string => t.g ?? '';
  /** 链首 / 链尾（首尾同组 = 链中间，两不挂括号；首尾异组 = 共享边界音，写 `)(`） */
  const slurHeads = new Set<string>();
  const slurTails = new Set<string>();
  for (const e of score.events) {
    if (e.kind !== 'note') continue;
    const out = outSlurOf.get(e.id);
    const inn = inSlurOf.get(e.id);
    if (out && (!inn || gOf(out) !== gOf(inn))) slurHeads.add(e.id);
    if (inn && (!out || gOf(out) !== gOf(inn))) slurTails.add(e.id);
  }
  const slurPreOf = (e: Event): string => (e.kind === 'note' && slurHeads.has(e.id) && !slurTails.has(e.id) ? '(' : '');
  const slurMidOf = (e: Event): string => (e.kind === 'note' && slurHeads.has(e.id) && slurTails.has(e.id) ? ')(' : '');
  const slurPostOf = (e: Event): string => (e.kind === 'note' && slurTails.has(e.id) && !slurHeads.has(e.id) ? ')' : '');

  const out: string[] = [];
  const emitted = new Set<string>();
  const hairpinEnds = new Map<string, number>();
  for (const e of score.events) if (e.kind === 'note' && e.hairpinTo) hairpinEnds.set(e.hairpinTo, (hairpinEnds.get(e.hairpinTo) ?? 0) + 1);
  const rangeStart = (e: TimedEvent) => e.kind === 'note' && e.hairpin && e.hairpinTo ? `${e.hairpin}[ ` : '';
  const rangeEnd = (e: TimedEvent) => ' ]hairpin'.repeat(hairpinEnds.get(e.id) ?? 0);
  // 高/低八度演奏段：与渐强范围同一套区间记号（8va[ … ]8 / 8vb[ … ]8 / con8[ / con8b[）
  const octavaEnds = new Map<string, number>();
  for (const e of score.events) if (e.kind === 'note' && e.octavaTo) octavaEnds.set(e.octavaTo, (octavaEnds.get(e.octavaTo) ?? 0) + 1);
  const octavaStartOf = (e: TimedEvent) => {
    if (!(e.kind === 'note' && e.octava && e.octavaTo)) return '';
    return e.octava === 'va' ? '8va[ ' : e.octava === 'vb' ? '8vb[ ' : e.octava === 'con-va' ? 'con8[ ' : 'con8b[ ';
  };
  const octavaEndOf = (e: TimedEvent) => ' ]8'.repeat(octavaEnds.get(e.id) ?? 0);
  // 多小节休止（0*N）：中间的隐藏小节线与后续格不写回，由首格的 0*N 一次带出
  const mbSkip = new Set<string>();
  {
    const evs = score.events;
    for (let i = 0; i < evs.length; i += 1) {
      const e = evs[i];
      if (e.kind !== 'rest' || !e.multibar) continue;
      let consumed = 0;
      let j = i + 1;
      while (consumed < e.multibar - 1 && j + 1 < evs.length) {
        const bar = evs[j];
        const cont = evs[j + 1];
        if (bar.kind === 'barline' && bar.hidden && cont.kind === 'rest' && cont.multibarCont) {
          mbSkip.add(bar.id);
          mbSkip.add(cont.id);
          consumed += 1;
          j += 2;
        } else break;
      }
    }
  }

  for (const ev of score.events) {
    if (emitted.has(ev.id) || mbSkip.has(ev.id)) continue;

    if ((ev.kind === 'note' || ev.kind === 'rest') && ev.groupId) {
      const g = score.groups.find((x) => x.id === ev.groupId && !x.auto);
      if (g && g.memberIds[0] === ev.id) {
        const members = g.memberIds
          .map((id) => byId.get(id))
          .filter((m): m is TimedEvent => !!m && (m.kind === 'note' || m.kind === 'rest'));
        // 两层记号互不相关，括号直接按事件位置排即可：
        // 连线在组内起止就写进 < > 里面，如 (3 <4/2) 2/2>
        // 跨拍连音（<3:2 5 6 7>）：成员时值均匀、总时值恰为 拍数×连音数×每拍时，
        // 按省写形式序列化，成员不带各自时值——4480（2/3 拍）这类时值没有
        // 独立写法，只能靠组标号给出。
        let spanBeats = 0;
        const tupletN = g.tuplet;
        const total = g.totalTicks;
        const uniform = !!tupletN && tupletN >= 2 && Number.isFinite(total) && total > 0
          && isUniformTupletTicks(total, tupletN, members.map((m) => m.ticks));
        // 跨拍 / 附点分拍连音统一写成 <n:拍数 …>（成员省写，时值由组标号给出）。
        // 只有「1 拍跨度且 n 在 /n 记号上限内」才保留传统 <n: …> 形式，旧谱输出不变；
        // n > /8 的 1 拍连音、1.5 拍的二连音等没有独立 /n 写法，必须走省写形式。
        if (score.format === 3 && tupletN && tupletN >= 2 && tupletN <= MAX_TUPLET_NOTES
          && members.length === tupletN && uniform
          && total <= MAX_TUPLET_SPAN_BEATS * TICKS_PER_BEAT) {
          const s = total / TICKS_PER_BEAT;
          const spanText = Number(s.toFixed(6));
          if (Number.isFinite(spanText) && spanText >= 1 && spanText <= MAX_TUPLET_SPAN_BEATS
            && Number.isInteger(spanText * TICKS_PER_BEAT)
            && (s !== 1 || tupletN > MAX_DIVISION)) spanBeats = spanText;
        }
        const inner = members
          .map((m) => {
            const pre = slurPreOf(m);
            const midSlur = slurMidOf(m);
            const post = slurPostOf(m);
            // 组内成员的力度 / 渐变 / 转调写在成员前面，解析时会绑回那个音
            const dyn =
              m.kind === 'note'
                ? [m.dynamic, m.hairpinTo ? undefined : m.hairpin].filter(Boolean).join(' ')
                : '';
            const kc = m.kind === 'note' && m.keyChange ? `转${m.keyChange} ` : '';
            return `${octavaStartOf(m)}${rangeStart(m)}${kc}${dyn ? `${dyn} ` : ''}${pre}${renderTimed(m, tieOut(m), score.format === 3, score.format === 3 && g.tuplet != null, spanBeats > 0)}${midSlur}${post}${rangeEnd(m)}${octavaEndOf(m)}`;
          })
          .join(' ');

        out.push(spanBeats > 0
          ? `<${g.tuplet}:${spanBeats} ${inner}>`
          : `<${g.tuplet ? `${g.tuplet}: ` : ''}${inner}>`);
        members.forEach((m) => emitted.add(m.id));
        continue;
      }
      if (g) continue; // 显式组的非首成员已随组输出；自动组仍逐音回写。
    }

    switch (ev.kind) {
      case 'note':
      case 'rest': {
        const pre = slurPreOf(ev);
        const midSlur = slurMidOf(ev);
        const post = slurPostOf(ev);
        // 跟音符绑定的力度 / 渐变 / 转调写在音符前面，解析时绑回那个音
        const dyn =
          ev.kind === 'note'
            ? [ev.dynamic, ev.hairpinTo ? undefined : ev.hairpin].filter(Boolean).join(' ')
            : '';
        const kc = ev.kind === 'note' && ev.keyChange ? `转${ev.keyChange} ` : '';
        out.push(`${octavaStartOf(ev)}${rangeStart(ev)}${kc}${dyn ? `${dyn} ` : ''}${pre}${renderTimed(ev, tieOut(ev), score.format === 3)}${midSlur}${post}${rangeEnd(ev)}${octavaEndOf(ev)}`);
        emitted.add(ev.id);
        break;
      }
      case 'barline': {
        // 反复记号是这条线的属性，不是另一个记号——所以只有**一个** token
        let tok: string;
        if (ev.hidden && ev.style === 'single' && !ev.repeat) tok = '|*';
        else if (ev.dashed && ev.style === 'single' && !ev.repeat && !ev.partial) tok = '|~';
        else if (ev.repeat === 'start') tok = '|:';
        else if (ev.repeat === 'both') tok = ':||:';
        else if (ev.repeat === 'end') tok = `${ev.style === 'final' ? ':||' : ':|'}${ev.times && ev.times > 2 ? ev.times : ''}`;
        else if (ev.style === 'double') tok = '‖';
        else if (ev.style === 'final') tok = '||';
        else if (ev.partial) tok = '|{partial}';
        else tok = '|';
        out.push(tok);
        // 换气 V 写在这根线的 token 之后：与「速96」等属性一样不新增事件
        if (ev.breath) out.push('V');
        if (ev.beatAfter) out.push(`拍${ev.beatAfter}`);
        if (ev.bpmAfter) out.push(`速${ev.bpmAfter}`);
        if (ev.patchAfter !== undefined) out.push(`音${ev.patchAfter}`);
        // 散板：写在拍号之后（同线两者并存时「拍N/M」是最新声明，散只在其前）
        if (ev.free) out.push('散');
        // 齐唱段标记：同N-M 开段、分 收段（多处可交替出现）
        if (ev.unisonAfter?.length) out.push(`同${ev.unisonAfter.join('-')}`);
        if (ev.splitAfter) out.push('分');
        if (ev.breakAfter) out.push(ev.breakAfter === 'page' ? '分页' : '换行');
        // 房子写在这条线后面：`| [1] 3 3 | [2] 4 4 :|`；开放右端写不闭合的 `[1`
        if (ev.volta) out.push(ev.voltaOpen ? `[${ev.volta.join(',')}` : `[${ev.volta.join(',')}]`);
        emitted.add(ev.id);
        break;
      }
      case 'jump': {
        const tok = { segno: '$s', coda: '$x', tocoda: '$t', fine: '$f', ds: '$ds', dc: '$dc' }[
          ev.mark
        ];
        out.push(tok);
        emitted.add(ev.id);
        break;
      }
      case 'directive':
        // 文字装饰记号（(前奏) 之类）回写时把括号带上，round-trip 无损；
        // 左右括号记号回写成全角 （ ）——半角 ( ) 是连音线，不能混
        out.push(
          ev.type === 'text'
            ? `(${ev.value})`
            : ev.type === 'paren'
              ? ev.value === '('
                ? '（'
                : '）'
              : ev.value,
        );
        emitted.add(ev.id);
        break;
      default:
        break;
    }
  }

  const rows = lyricRows(score).map((row, i) => `歌词${i + 1}: ${row}`);
  rows.push(...lyricLinkRows(score).flatMap((row, i) => row ? [`歌词线${i + 1}: ${row}`] : []));
  return `${head.join('\n')}\n\n${out.join(' ')}\n${rows.length ? `${rows.join('\n')}\n` : ''}`;
}
