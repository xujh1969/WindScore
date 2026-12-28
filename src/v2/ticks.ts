/**
 * 时间单位（M0-2）：一律用整数 tick，杜绝浮点累积误差。
 *
 * 6720 = 2^6 × 3 × 5 × 7，能被 1/2/3/4/5/6/7/8 整除：
 *   - 覆盖简谱全部常见时值（整拍、附点、增时线）
 *   - 关键：能精确表示 3/5/6/7 连音成员（1/3 = 2240、1/5 = 1344、1/6 = 1120、1/7 = 960）
 *   - 三十二分音符（840）的附点/复附点仍是整数（1260 / 1470），序列化可无损还原
 *
 * 早先这里用 48（= 16×3），只能精确表示 3/6 连音；五连音需要 1/5 拍 = 9.6 tick，
 * 数学上无整数解，所以把精度提到 6720。落盘格式是 DSL 文本（/n 记号不变），
 * 老谱零迁移：同样的 /3 文本，解析出的 tick 变大但相对关系不变。
 */

/** 一拍 = 6720 tick */
export const TICKS_PER_BEAT = 6720;

/** 一拍的默认像素宽度（px）：旧 48 tick × 1.3 px/tick = 62.4，改精度后视觉完全一致 */
export const PX_PER_BEAT_DEFAULT = 62.4;

/** 常用时值（spec §4 表） */
export const DURATION_TICKS = {
  whole: 26880,
  half: 13440,
  quarter: 6720,
  eighth: 3360,
  sixteenth: 1680,
  thirtySecond: 840,
  /** 1/3 拍，三连音成员 */
  tripletThird: 2240,
  /** 1/5 拍，五连音成员 */
  quintupletFifth: 1344,
  /** 1/6 拍，六连音成员 */
  sextupletSixth: 1120,
  /** 1/7 拍，七连音成员 */
  septupletSeventh: 960,
} as const;

/**
 * DSL 除法记号 /n → tick，一律 TICKS_PER_BEAT/n。
 * /3 = 2240 是三连音成员，/5 = 1344 五连音，/6 = 1120 六连音，/7 = 960 七连音。
 */
export const DIVISION_TICKS: Record<number, number> = {
  1: 6720,
  2: 3360,
  3: 2240,
  4: 1680,
  5: 1344,
  6: 1120,
  7: 960,
  8: 840,
};

/** tick → DSL 除法记号 */
export const TICK_DIVISIONS: Record<number, number> = {
  6720: 1,
  3360: 2,
  2240: 3,
  1680: 4,
  1344: 5,
  1120: 6,
  960: 7,
  840: 8,
};

/**
 * 连音符的运行时上界（**不是记谱限制**）。
 *
 * GB/T 46845—2025 §6.3.12 的连音符从二连音到几十连音都有，既不限制连音数，
 * 也不按拍号限制连音跨度；软件不该用「只支持 3/5/6/7」「只支持复拍子」把
 * 国标允许的组合挡掉。这里的数字只用于挡住手工 DSL / 损坏谱面里的极端数值
 * （1e9 连音会把 Array(n).fill、渲染循环、档位按钮撑爆）：
 *   - MAX_TUPLET_NOTES：一次连音组最多 32 个成员
 *   - MAX_TUPLET_SPAN_BEATS：连音组最多跨 8 拍
 *   - MAX_DIVISION：传统 /n 除法记号只到 /8，更大的连音走 <n:拍数 …> 省写形式
 */
export const MAX_TUPLET_NOTES = 32;
export const MAX_TUPLET_SPAN_BEATS = 8;
export const MAX_DIVISION = Math.max(...Object.values(TICK_DIVISIONS));

const BASE_DURATIONS = [26880, 13440, 6720, 3360, 1680, 840];

/**
 * 连音均分：总时值不能整除 n（如 17 连音分 1 拍 = 6720 / 17）时，
 * 6720 tick 的精度装不下 1/17 拍。数据里仍存整数 tick，按「前 rem 个多 1 tick」
 * 尽量均分（Σ 严格等于 totalTicks）；播放 / 排版按组标号视为等分，
 * 序列化与回读使用同一分配，保证无损往返。
 */
export function distributeTupletTicks(totalTicks: number, n: number): number[] {
  if (!Number.isInteger(totalTicks) || totalTicks <= 0 || !Number.isInteger(n) || n < 1) return [];
  const base = Math.floor(totalTicks / n);
  const rem = totalTicks - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rem ? 1 : 0));
}

/** 均分后第 index 个成员的 tick（与 distributeTupletTicks 同序） */
export function tupletTickAt(totalTicks: number, n: number, index: number): number {
  if (!Number.isInteger(totalTicks) || totalTicks <= 0 || !Number.isInteger(n) || n < 1) return 0;
  const base = Math.floor(totalTicks / n);
  const rem = totalTicks - base * n;
  return base + (index < rem ? 1 : 0);
}

/** 成员 tick 是否构成 totalTicks 的 n 等分（可整除时全等，不可整除时等于 distributeTupletTicks） */
export function isUniformTupletTicks(totalTicks: number, n: number, ticks: number[]): boolean {
  if (!Number.isInteger(totalTicks) || totalTicks <= 0 || !Number.isInteger(n) || n < 2 || ticks.length !== n) return false;
  for (let i = 0; i < n; i += 1) {
    if (ticks[i] !== tupletTickAt(totalTicks, n, i)) return false;
  }
  return true;
}

/** 最近的合法 tick：解散非同余连音组时兜底，避免留下没有记谱写法的成员 tick */
export function nearestLegalTick(t: number): number {
  if (!Number.isFinite(t)) return TICKS_PER_BEAT;
  let best = LEGAL_TICKS[0]!;
  let diff = Math.abs(best - t);
  for (const x of LEGAL_TICKS) {
    const d = Math.abs(x - t);
    if (d < diff) { best = x; diff = d; }
  }
  return best;
}

/** 附点时值：dot=1 → ×1.5，dot=2 → ×1.75（6720 精度下全是整数，无取整误差） */
export function withDots(base: number, dots: 0 | 1 | 2): number {
  if (dots === 0) return base;
  return Math.round(base * (dots === 1 ? 1.5 : 1.75));
}

/**
 * DSL 时值形状：ticks = withDots(base, dot) + dashes × 一拍。
 * base 必须落在 TICK_DIVISIONS 里（≤ 一拍），否则没有除法记号可写。
 */
export interface DslDurationShape {
  /** 能把这段 tick 写回 DSL 的附点数 */
  dot: 0 | 1 | 2;
  /** 整拍增时线条数 */
  dashes: number;
  /** 剥掉增时线、去掉附点系数后的基础时值 */
  base: number;
}

/**
 * 与 serializeDsl 的 renderDuration 完全同构地反解时值。
 *
 * 关键口径：**附点系数只作用于「剥掉增时线后的基础时值」**。早先 cycleDot /
 * setDot 把整段 ticks（含增时线）乘 1.5/1.75，长音 `5-` 连点两次附点就造出
 * tick 23520 + dot 2 这种没有写法的状态，序列化直接抛错白屏（OCR 谱实测）。
 * 序列化与编辑入口必须共用这一个反解，不能再各写一套。
 */
export function decodeDslDuration(ticks: number, dot: 0 | 1 | 2): DslDurationShape | null {
  if (!(ticks > 0)) return null;
  const factor = dot === 0 ? 1 : dot === 1 ? 1.5 : 1.75;
  const maxDashes = Math.floor(ticks / TICKS_PER_BEAT);
  for (let d = 0; d <= maxDashes; d += 1) {
    const base = (ticks - d * TICKS_PER_BEAT) / factor;
    if (base <= 0 || base > TICKS_PER_BEAT || !Number.isInteger(base)) continue;
    if (TICK_DIVISIONS[base] === undefined) continue;
    return { dot, dashes: d, base };
  }
  return null;
}

/**
 * 坏状态自愈：ticks 与 dot 矛盾时（旧文件 / 早期编辑入口留下的），换一个能写回的
 * 附点数重新解释同一段时值。总时值不变，只是附点数被纠正；仍无解返回 null。
 */
export function normalizeDslDuration(ticks: number, dot: 0 | 1 | 2): DslDurationShape | null {
  const exact = decodeDslDuration(ticks, dot);
  if (exact) return exact;
  for (const d of [0, 1, 2] as const) {
    const shape = decodeDslDuration(ticks, d);
    if (shape) return shape;
  }
  return null;
}

/** 按 DSL 语义切换附点：增时线与基础时值不动，只换附点系数；坏状态先自愈。 */
export function retickDots(
  ticks: number,
  fromDot: 0 | 1 | 2,
  toDot: 0 | 1 | 2,
): { ticks: number; dot: 0 | 1 | 2 } | null {
  const shape = normalizeDslDuration(ticks, fromDot);
  if (!shape) return null;
  return { ticks: withDots(shape.base, toDot) + shape.dashes * TICKS_PER_BEAT, dot: toDot };
}

/**
 * 合法 tick 集合（不变量 I4 的判据）：
 * 各基础时值（含复附点）+ 连音成员（3/5/6/7 连音）。
 */
export const LEGAL_TICKS: number[] = (() => {
  const set = new Set<number>();
  for (const b of BASE_DURATIONS) {
    for (const d of [0, 1, 2] as const) set.add(withDots(b, d));
  }
  set.add(DURATION_TICKS.tripletThird);
  set.add(DURATION_TICKS.quintupletFifth);
  set.add(DURATION_TICKS.sextupletSixth);
  set.add(DURATION_TICKS.septupletSeventh);
  return [...set].sort((a, b) => a - b);
})();

const LEGAL_SET = new Set(LEGAL_TICKS);

export function isLegalTick(t: number): boolean {
  return LEGAL_SET.has(t);
}

export interface DurationTier {
  label: string;
  ticks: number;
}

/**
 * 时值档位：选区总时值的候选。
 *
 * 必须包含 3 拍——它靠增时线写出来（`1--`），如果档位表里没有，
 * 这种长音一旦选中就再也改不回去了。但上限是小节本身：
 * 2/4 里不该出现「3 拍」「4 拍」的按钮，一个小节装不下它。
 * 「1 小节」只在它不等于任何整拍档时才单独补一档（如 3/4 的 3/4 拍）。
 */
export function durationTiers(measureTicks: number): DurationTier[] {
  const list: DurationTier[] = [4, 3, 2, 1, 0.5, 0.25, 0.125]
    .map((b) => ({
      label: Number.isInteger(b) ? `${b} 拍` : `1/${Math.round(1 / b)} 拍`,
      ticks: Math.round(b * TICKS_PER_BEAT),
    }))
    .filter((t) => t.ticks <= measureTicks);
  if (measureTicks > 0 && !list.some((t) => t.ticks === measureTicks)) {
    list.unshift({ label: '1 小节', ticks: measureTicks });
  }
  return list;
}

/**
 * 减时线条数。
 * 非 2 的幂（如三连音 2240 tick）返回 0，由 BeatGroup.tuplet 决定「组内画线 + 标号 n」。
 */
/**
 * 去掉附点后的时值：`2..`（2940 tick）→ 1680（十六分）。
 * 档位按钮的点亮判断用它——「2..」的档位是十六分那颗，附点由附点行单独表达。
 */
export function undotTicks(ticks: number, dot: 0 | 1 | 2): number {
  const factor = dot === 1 ? 1.5 : dot === 2 ? 1.75 : 1;
  return Math.round(ticks / factor);
}

export function beamCount(ticks: number): number {  if (ticks <= 0 || ticks >= TICKS_PER_BEAT) return 0;
  const ratio = TICKS_PER_BEAT / ticks;
  if (!Number.isInteger(ratio)) return 0;
  const n = Math.log2(ratio);
  return Number.isInteger(n) ? n : 0;
}

/**
 * 连音组的减时线条数。
 *
 * 连音的每个音自己不是 2 的幂（3 连音占 1 拍时每音 2240 tick），
 * 直接拿它算 beamCount 会得 0——但谱面上连音明明带着减时线和标号 n。
 *
 * 级别按「这组连音顶替的常规音符」定：n 连音顶替 2^⌊log₂n⌋ 个常规音，
 *   3 连音占 1 拍   → 顶替 2 个八分   → 1 条线
 *   3 连音占半拍   → 顶替 2 个十六分 → 2 条线
 *   6 连音占 1 拍   → 顶替 4 个十六分 → 2 条线
 *   5 / 7 连音占 1 拍 → 顶替 4 个十六分 → 2 条线
 *   3 连音占 2 拍   → 顶替 2 个四分   → 0 条线（只有标号）
 */
export function tupletBeamCount(totalTicks: number, n: number): number {
  if (!Number.isFinite(totalTicks) || !Number.isFinite(n) || n <= 1 || totalTicks <= 0) return 0;
  const replaced = 2 ** Math.floor(Math.log2(Math.min(n, MAX_TUPLET_NOTES)));
  if (!Number.isFinite(replaced) || replaced < 1) return 0;
  const nominal = totalTicks / replaced;
  // 跨度不是整拍（如 3 拍 17 连音：3 拍替 16 个音 = 每音 3/16 拍 = 附点三十二分）
  // 时，名义时值带附点；按「基准 ÷ 2^线 × 附点系数」反推线数，不能直接 floor。
  for (let beams = 0; beams <= 6; beams += 1) {
    const unit = TICKS_PER_BEAT / 2 ** beams;
    for (const factor of [1, 1.5, 1.75]) {
      if (Math.abs(unit * factor - nominal) < 0.5) {
        // 常规时值超过一拍（如跨 3/4 拍）没有减时线
        return unit * factor >= TICKS_PER_BEAT ? 0 : beams;
      }
    }
  }
  return beamCount(Math.floor(nominal));
}
