/**
 * 横向长条（绿幕视频用）：把整份排版拉平成一条横带。
 *
 * - 系统（重奏 = 上下多行组成的一组）逐个**横向拼接**，系统间只留固定间隙；
 *   简谱里设定的换行 / 分页在这里全部忽略——「把简谱拉成一个长条」。
 * - **按每个系统的实际墨迹拼接**，不用页面版心的行宽：页面排版会把每行两端
 *   对齐到同一右锚线，并为声部名留出左栏；照版心宽度拼接，原谱每个换行处都
 *   会带着一截行尾空白 + 声部名左栏，成片在换行位置快速滑过一大片空白
 *   （用户实测：横向空间白浪费、滚动到换行处猛跳）。这里换算成墨迹起点/终点，
 *   系统之间只剩 SYSTEM_GAP，滚动速度在换行处不再突变。
 * - 声部标记（简谱的声部名、五线谱的「钢琴 · 实音谱」）在长条里不画：每行都
 *   重复一遍，既占横向空间又和上一系统的行尾叠在一起。partId / system 保留，
 *   播放头、光球跟随声部、按系统裁帧仍按原结构走。
 * - 多声部系统保留组内上下相对位置：声部行在长条里仍然是上下叠放。
 * - 所有 x 类坐标（item / 减时线 / 弧线 / 房子 / 力度楔形）整体平移。
 *
 * 纯函数，Node 里可直接测（scripts/export-test.ts）。
 */

import type { LayoutLine } from '../layout';
import { playheadIdCandidates, type TimelineEntry } from '../timeline';
import type { ExportLayoutResult } from './render';
import { HEAD_RX, type StaffLayout } from '../staff';
import { staffCurveYBounds } from '../staffBounds';
import { staffSystemStarts } from '../staffSystems';

export interface Strip {
  /** 拉平后的排版：lines 保留（多声部上下叠放），x 已平移，title 清空 */
  layout: ExportLayoutResult;
  /** 长条总宽（像素） */
  width: number;
  /** 长条高（一个系统的高；多声部 = 该组所有行） */
  height: number;
}

/**
 * 系统之间的固定间隙（排版坐标；成品里按 scale 放大）。
 *
 * 原谱换行处只保留这一段：跨行处仍有「这里断过行」的视觉线索（行中断行的
 * 两半分得开），又不再带着版心行尾空白与声部名左栏的长度。取值偏小是因为
 * 换行两侧的墨迹本身已经由 systemInkSpan 收紧到真正画出来的地方。
 */
export const SYSTEM_GAP = 10;
/** 条首留白：第一颗音不贴着画面左缘（滚动量在起点被钳到 0） */
const START_PAD = SYSTEM_GAP;

export function buildStrip(layout: ExportLayoutResult): Strip {
  // 分系统：ensemble 填了 systems（行下标区间），直接用；
  // 单声部没有 systems → 每行自成一组
  const groups: LayoutLine[][] = layout.systems
    ? layout.systems.map((sys) => layout.lines.slice(sys.from, sys.to))
    : layout.lines.map((line) => [line]);

  const lineHeight = layout.lineHeight;
  const k = layout.glyph.fontSize / 21;
  const lines: LayoutLine[] = [];
  let dx = START_PAD;
  let maxBottom = 0;
  let index = 0;
  const staffOffsets = new Map<number, { x: number; y: number; row: number; system: number }>();
  const staffStarts = layout.staff ? staffSystemStarts(layout.staff) : null;

  for (const [system, group] of groups.entries()) {
    const groupLines = layout.staff ? group : group.filter((l) => l.items.length > 0);
    if (groupLines.length === 0) continue;
    const staff = layout.staff;
    const top = staff
      ? (layout.systems?.[system]?.top ?? Math.min(...groupLines.map(l => {
        const staffLine = layout.staff!.lines[layout.lines.indexOf(l)];
        return (staffLine.labelY ?? staffLine.y - 4 * layout.staff!.sp) - layout.staff!.sp;
      }))) - 100 * staff.glyph.fontSize / 21
      : Math.min(...groupLines.map((l) => l.y)) - lineHeight / 2;
    // 本系统真正有墨迹的横向范围：用它拼接，页面版心的行宽（含行尾对齐空白
    // 与声部名左栏）不参与
    const span = systemInkSpan(layout, groupLines, staffStarts, k);
    const shift = dx - span.left;
    for (const line of groupLines) {
      const out: LayoutLine = {
        ...line,
        index,
        // 声部名在长条里不画（每行重复一遍，还压在上一系统行尾上）
        partName: undefined,
        y: line.y - top + (staff ? 0 : lineHeight / 2),
        height: undefined,
        above: undefined,
        items: line.items.map((it) => ({ ...it, x: it.x + shift,
          ...(it.dashXs ? { dashXs: it.dashXs.map(x => x + shift) } : {}),
          ...(it.playXs ? { playXs: it.playXs.map(p => ({ ...p, x: p.x + shift })) } : {}),
        })),
        beams: line.beams.map((b) => ({ ...b, x0: b.x0 + shift, x1: b.x1 + shift })),
        arcs: line.arcs.map((a) => ({ ...a, x0: a.x0 + shift, x1: a.x1 + shift })),
        badges: line.badges.map((b) => ({ ...b, x: b.x + shift })),
        tuplets: line.tuplets.map((t) => ({ ...t, x0: t.x0 + shift, x1: t.x1 + shift })),
        lyricLines: line.lyricLines?.map(l => ({ ...l, x0: l.x0 + shift, x1: l.x1 + shift })),
        voltas: line.voltas.map((v) => ({ ...v, x0: v.x0 + shift, x1: v.x1 + shift })),
        ...(line.hairpins
          ? { hairpins: line.hairpins.map((h) => ({ ...h, x0: h.x0 + shift, x1: h.x1 + shift })) }
          : {}),
      };
      staffOffsets.set(layout.lines.indexOf(line), { x: shift, y: out.y - line.y, row: index, system });
      lines.push(out);
      index += 1;
    }
    maxBottom = Math.max(
      maxBottom,
      ...lines.slice(lines.length - groupLines.length).map((l) => l.y + lineHeight / 2),
    );
    // 系统之间只留固定间隙：上一系统的行尾墨迹到下一系统的行首墨迹
    dx += Math.ceil(span.right - span.left) + SYSTEM_GAP;
  }

  const width = Math.max(1, dx - SYSTEM_GAP);
  let height = Math.ceil(maxBottom + lineHeight * 0.9);
  if (layout.staff) {
    const s = layout.staff;
    for (const [row, d] of staffOffsets) {
      const line = s.lines[row];
      const bottoms = [line.y + 3 * s.sp];
      for (const g of line.symbols) if (g.kind === 'note' || g.kind === 'rest') {
        bottoms.push(g.y + s.sp, (g.beamEnd ?? g.y + (g.up ? -3.5 : 3.5) * s.sp) + s.sp);
      }
      for (const g of line.graces) bottoms.push(g.arcY, ...g.notes.map(n => n.y + s.sp));
      for (const m of s.marks) if (m.line === row) bottoms.push(m.y + m.height);
      for (const c of s.curves) if (c.line === row) bottoms.push(staffCurveYBounds(c).bottom + s.sp);
      const lyricVerses = [...line.lyrics.map(l => l.verse), ...(line.lyricLines ?? []).map(l => l.verse)];
      if (lyricVerses.length) bottoms.push((line.lyricY ?? line.y + 5.4 * s.sp) + Math.max(...lyricVerses) * 3 * s.sp + s.sp);
      height = Math.max(height, Math.ceil(Math.max(...bottoms) + d.y + 3 * s.sp));
    }
  }
  const staff = layout.staff ? stripStaff(layout.staff, staffOffsets, width, height) : undefined;
  return {
    layout: { ...layout, lines, width, height, title: null, systems: undefined, ...(staff ? { staff } : {}) },
    width,
    height,
  };
}

/**
 * 一个系统真正有墨迹的横向范围（排版坐标）。
 *
 * 取 item / 减时线 / 弧线 / 房子 / 力度 / 歌词 / 行首拍号以及五线谱各记号的外沿，
 * **不取**页面版心的行宽：行尾两端对齐剩下的空白、声部名左栏都在这里被剔掉。
 */
function systemInkSpan(
  layout: ExportLayoutResult,
  groupLines: readonly LayoutLine[],
  staffStarts: ReturnType<typeof staffSystemStarts> | null,
  k: number,
): { left: number; right: number } {
  let left = Infinity;
  let right = -Infinity;
  const add = (l: number, r: number): void => {
    if (Number.isFinite(l)) left = Math.min(left, l);
    if (Number.isFinite(r)) right = Math.max(right, r);
  };
  for (const line of groupLines) {
    for (const it of line.items) {
      // 音符格左缘到数字墨迹之间还有 pad + 变音位：行首用墨迹起点，换行处才紧
      const inkLeft = it.kind === 'note' || it.kind === 'rest'
        ? it.x + layout.glyph.pad + (it.accW ?? 0)
        : it.x;
      add(inkLeft, it.x + it.w);
      for (const x of it.dashXs ?? []) add(x, x + 12 * k);
      for (const p of it.playXs ?? []) add(p.x, p.x);
    }
    for (const b of line.beams) add(b.x0, b.x1);
    for (const a of line.arcs) add(a.x0, a.x1);
    for (const b of line.badges) add(b.x, b.x + [...b.text].length * 9 * k);
    for (const t of line.tuplets) add(t.x0, t.x1);
    for (const v of line.voltas) add(v.x0, v.x1);
    for (const h of line.hairpins ?? []) add(h.x0, h.x1);
    for (const l of line.lyricLines ?? []) add(l.x0, l.x1);
    // 行首拍号画成居中叠写，左右各占约一个字
    if (line.leadingMeter) add(line.leadingMeter.x - 18 * k, line.leadingMeter.x + 18 * k);
  }
  const staff = layout.staff;
  if (staff && staffStarts) {
    for (const line of groupLines) {
      const staffLine = staff.lines[layout.lines.indexOf(line)];
      if (!staffLine) continue;
      const start = staffStarts.get(staffLine);
      // 谱号 / 调号 / 拍号列在本行墨迹左侧；重奏还要再让出左侧弯钩
      if (start) add(start.staffLeft - (groupLines.length > 1 ? 14 : 0) * k, start.staffRight);
      for (const s of staffLine.symbols) {
        const pad = s.kind === 'note' || s.kind === 'rest' ? 2 * staff.sp : staff.sp;
        add(s.x - pad, s.x + pad);
      }
      for (const g of staffLine.graces) for (const n of g.notes) add(n.x - staff.sp, n.x + staff.sp);
      for (const c of staff.curves) if (c.line === layout.lines.indexOf(line)) add(c.x0, c.x1);
      for (const m of staff.marks) if (m.line === layout.lines.indexOf(line)) add(m.x, m.x + m.width);
      for (const l of staffLine.lyricLines ?? []) add(l.x0, l.x1);
      for (const v of staffLine.voltas ?? []) add(v.x0, v.x1);
      for (const j of staffLine.jumps ?? []) add(j.x - 6 * staff.sp, j.x + 6 * staff.sp);
    }
  }
  if (!Number.isFinite(left) || !Number.isFinite(right)) {
    return { left: 0, right: Math.max(1, layout.width) };
  }
  // 两侧只留 2k 的安全边（防抗锯齿与笔画外沿），不再额外加宽
  return { left: left - 2 * k, right: right + 2 * k };
}

/** Translate the completed staff geometry with the same offsets as its source rows. */
function stripStaff(staff: StaffLayout,  offsets: ReadonlyMap<number, { x: number; y: number; row: number; system: number }>,
  width: number, height: number): StaffLayout {
  return { ...staff, width, height, title: null,
    lines: staff.lines.flatMap((line, i) => {
      const d = offsets.get(i);
      if (!d) return [];
      return [{ ...line, y: line.y + d.y, system: d.system,
        // 声部标记（「主旋律 · 实音谱」）在长条里不画：每个换行处重复一遍只是噪声
        label: '',
        ...(line.contentX !== undefined ? { contentX: line.contentX + d.x } : {}),
        ...(line.lyricY !== undefined ? { lyricY: line.lyricY + d.y } : {}),
        ...(line.labelY !== undefined ? { labelY: line.labelY + d.y } : {}),
        symbols: line.symbols.map(s => ({ ...s, x: s.x + d.x,
          ...((s.kind === 'note' || s.kind === 'rest') ? { y: s.y + d.y,
            ...(s.beamEnd !== undefined ? { beamEnd: s.beamEnd + d.y } : {}),
            ...(s.playXs ? { playXs: s.playXs.map(p => ({ ...p, x: p.x + d.x })) } : {}),
          } : {}),
        })),
        jumps: line.jumps?.map(j => ({ ...j, x: j.x + d.x, y: j.y + d.y })),
        voltas: line.voltas?.map(v => ({ ...v, x0: v.x0 + d.x, x1: v.x1 + d.x, y: v.y + d.y })),
        beams: line.beams.map(b => ({ ...b, x0: b.x0 + d.x, x1: b.x1 + d.x, y0: b.y0 + d.y, y1: b.y1 + d.y })),
        tuplets: line.tuplets?.map(t => ({ ...t, x0: t.x0 + d.x, x1: t.x1 + d.x, y: t.y + d.y })),
        lyrics: line.lyrics.map(l => ({ ...l, x: l.x + d.x })),
        lyricLines: line.lyricLines?.map(l => ({ ...l, x0: l.x0 + d.x, x1: l.x1 + d.x })),
        graces: line.graces.map(g => ({ ...g,
          hostX: g.hostX + d.x, hostY: g.hostY + d.y,
          beamY: g.beamY + d.y, arcY: g.arcY + d.y,
          notes: g.notes.map(n => ({ ...n, x: n.x + d.x, y: n.y + d.y })),
          arc: { ...g.arc, x0: g.arc.x0 + d.x, x1: g.arc.x1 + d.x,
            y0: g.arc.y0 + d.y, y1: g.arc.y1 + d.y,
            controlY0: g.arc.controlY0 + d.y, controlY1: g.arc.controlY1 + d.y },
        })),
      }];
    }),
    curves: staff.curves.flatMap(c => {
      const d = offsets.get(c.line);
      return d ? [{ ...c, line: d.row, x0: c.x0 + d.x, x1: c.x1 + d.x,
        y0: c.y0 + d.y, y1: c.y1 + d.y,
        controlY0: c.controlY0 + d.y, controlY1: c.controlY1 + d.y }] : [];
    }),
    marks: staff.marks.flatMap(m => {
      const d = offsets.get(m.line);
      return d ? [{ ...m, line: d.row, x: m.x + d.x, y: m.y + d.y }] : [];
    }),
  };
}

/** 长条上的一段（tick 区间 + 该区间在长条上的 x 起点与墨迹宽） */
export interface StripXRange {
  from: number;
  to: number;
  x: number;
}

/**
 * 每个音在长条上的**左边界**（排版坐标）：倚音 + 本音算一个音簇。
 *
 * 带前倚音的音格里倚音画在数字前面（左边界取倚音墨迹起点）；带后倚音的音格里
 * 倚音接在数字后面、本音照常从数字左缘起——两种都按整簇左缘作锚点。滚动跟随
 * 据此在本音（含倚音）的整个时值内从本簇左边界连续推进到下一音左边界（覆盖整簇
 * 的左右墨迹），不会像给倚音单独设锚点那样几帧内扫过倚音再跳到本音。
 */
function eventLefts(layout: ExportLayoutResult): Map<string, number> {
  const g = layout.glyph;
  const out = new Map<string, number>();
  const put = (eventId: string, left: number): void => {
    const prev = out.get(eventId);
    out.set(eventId, prev === undefined ? left : Math.min(prev, left));
  };
  const staff = layout.staff;
  if (staff) {
    for (const line of staff.lines) {
      for (const s of line.symbols) {
        if ((s.kind !== 'note' && s.kind !== 'rest') || s.hidden) continue;
        put(s.eventId, s.x - HEAD_RX * staff.sp);
      }
      for (const gr of line.graces) {
        if (gr.side !== 'before' || gr.notes.length === 0 || !out.has(gr.hostId)) continue;
        put(gr.hostId, Math.min(...gr.notes.map((n) => n.x)) - 0.5 * staff.sp);
      }
    }
    return out;
  }
  for (const line of layout.lines) {
    for (const it of line.items) {
      if (it.kind !== 'note' && it.kind !== 'rest') continue;
      // 有前倚音时取倚音墨迹起点（paint 从 it.x + 5 起画）；否则是数字 / 变音记号左缘
      put(it.eventId, it.graceBefore?.length ? it.x + 5 : it.x + g.pad);
    }
  }
  return out;
}

/** 时间线里一次「演奏」的音簇：主音 + 同一次的前/后倚音 + 震音细分 + 八度副本 */
interface NoteCluster {
  /** 音簇起声（前倚音存在时就是倚音起声） */
  start: number;
  /** 音簇收声（后倚音存在时含后倚音） */
  end: number;
  /** 整簇的左边界（前倚音存在时含倚音墨迹） */
  left: number;
}

/** 按 id 候选链找布局锚点（反复克隆带 ~n / #n / +rb 后缀，布局条目只有原 id） */
function resolveLeft(lefts: ReadonlyMap<string, number>, eventId: string): number | undefined {
  for (const id of playheadIdCandidates(eventId)) {
    const x = lefts.get(id);
    if (x !== undefined) return x;
  }
  return undefined;
}

/**
 * 时间线条目 → 长条上的滚动锚点。
 *
 * 与 video.ts 的 lineTickRanges 同口径（每遍单独算，反复跳回也保留），
 * 只是把「行基线 y」换成「条带 x」。规则：
 *
 * 1. **倚音和本音算一个音符**：同一次演奏（`ownId` 相同）的主音、前倚音、后倚音、
 *    震音细分合成一个音簇，锚点取**整簇的左边界**（有前倚音 = 倚音墨迹起点，否则
 *    = 主音字形 / 变音记号左缘）。在本音（含倚音）的整个时值内，滚动从本簇左边界
 *    连续推进到下一个音的左边界——把倚音+本音一起扫过去。此前给前/后倚音单独
 *    设一个锚点，倚音只占 1/4 拍、几帧内就扫完再跳到本音，看着一顿一顿（用户实测）。
 * 2. **反复 / 跳转不钳制 x**：反复回到前面小节时锚点 x 会变小（同一个原谱音在
 *    前面的位置），滚动目标随后直接跳回那一小节（`scrollTargetX` 对向后的目标
 *    不插值、到点切换），光标始终可见。此前做单调钳制，导致反复段画面停在末尾、
 *    光标跑到屏幕外（用户实测致命问题）。克隆条目 id 带 `~n` / `#n` / `+rb` 后缀，
 *    经 `playheadIdCandidates` 找回原谱锚点——不认后缀的话反复克隆会被整段丢掉。
 * 3. 同一时刻多个音（和弦 / 多声部）取最左目标，避免同一时刻在几个声部间横跳。
 */
export function stripTickRanges(layout: ExportLayoutResult, timeline: TimelineEntry[]): StripXRange[] {
  const lefts = eventLefts(layout);
  const clusters = new Map<string, NoteCluster>();
  // 没有 ownId 的时间线（外部手工构造）退回：主音各成一组，倚音就近挂到主音上
  const fallbackMain = new Map<string, { start: number; end: number; key: string }[]>();
  // 主音排在倚音前面处理：没有 ownId 的兜底路径要靠主音先登记才能把倚音挂上去
  for (const e of [...timeline].sort((a, b) => Number(a.grace ?? false) - Number(b.grace ?? false))) {
    const left = resolveLeft(lefts, e.eventId);
    if (left === undefined) continue;
    let key: string;
    if (e.ownId !== undefined) {
      key = `${e.partId ?? ''}\u0000${e.ownId}`;
    } else if (!e.grace) {
      key = `${e.partId ?? ''}\u0000m:${e.eventId}:${e.startTick}`;
      const arr = fallbackMain.get(e.eventId) ?? [];
      arr.push({ start: e.startTick, end: e.endTick, key });
      fallbackMain.set(e.eventId, arr);
    } else {
      const arr = fallbackMain.get(e.eventId) ?? [];
      const host = arr.find((m) => e.startTick === m.end || e.endTick === m.start
        || (e.startTick >= m.start && e.endTick <= m.end));
      key = host ? host.key : `${e.partId ?? ''}\u0000g:${e.eventId}:${e.startTick}`;
    }
    const cur = clusters.get(key);
    if (cur) {
      cur.start = Math.min(cur.start, e.startTick);
      cur.end = Math.max(cur.end, e.endTick);
      cur.left = Math.min(cur.left, left);
    } else {
      clusters.set(key, { start: e.startTick, end: e.endTick, left });
    }
  }
  const rows: StripXRange[] = [];
  for (const c of clusters.values()) {
    rows.push({ from: c.start, to: Math.max(c.end, c.start + 1), x: c.left });
  }
  // 同一时刻多个音取最左；不做区间合并：相邻音首尾相接是常态，合并后整条谱只剩
  // 一段，插值滚动就没法逐音推进了
  rows.sort((a, b) => a.from - b.from || a.x - b.x);
  const out: StripXRange[] = [];
  for (const row of rows) {
    const prev = out[out.length - 1];
    if (prev && prev.from === row.from) {
      // 同一时刻：保留最左锚点（已按 x 升序排，第一条即最左）；区间终点取更晚的收声
      if (row.to > prev.to) prev.to = row.to;
      continue;
    }
    out.push(row);
  }
  return out;
}

/**
 * 横向滚动目标（像素）：当前音簇停在画面左侧 30% 处，音与音之间按进度插值，
 * 滚动连续不跳格。超出长条两端时钳住。
 *
 * 下一锚点 x 比当前小（反复 / 跳转回到前面小节）时不往回插值，保持在原处、
 * 到下一锚点时刻直接跳回——与音乐实际跳回的时刻一致。
 */
export function scrollTargetX(
  ranges: readonly StripXRange[],
  tick: number,
  scale: number,
  viewportW: number,
  stripW: number,
): number {
  if (ranges.length === 0) return 0;
  let x = ranges[0]!.x;
  for (let i = 0; i < ranges.length; i += 1) {
    const r = ranges[i]!;
    if (tick < r.from) break;
    const next = ranges[i + 1];
    if (!next || tick < next.from) {
      const p = next
        ? Math.max(0, Math.min(1, (tick - r.from) / Math.max(1, next.from - r.from)))
        : 0;
      x = r.x + p * (next ? Math.max(0, next.x - r.x) : 0);
      break;
    }
    x = r.x;
  }
  const max = Math.max(0, stripW * scale - viewportW);
  return Math.max(0, Math.min(max, x * scale - viewportW * 0.3));
}
