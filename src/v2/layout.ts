/**
 * 排版（§7.1）：纯坐标数据，不碰 Canvas / DOM，可单测、可命令行跑。
 *
 * 流水线（§7.3 三层，此处集中在同一文件，M7 加分页时原样拆开）：
 *   measure  →  breakFlow  →  place  →  paint
 *
 * 断行约束（§7.3）：
 *   1. 优先在小节线之后断行
 *   2. 不在 BeatGroup 中间断行（共用减时线的一组必须同行）
 */

import { measureStaffInk } from './staffInk';
import type { StaffPitchMode } from './pitch';
import { beamCount, PX_PER_BEAT_DEFAULT, TICKS_PER_BEAT, tupletBeamCount, undotTicks } from './ticks';
import { layoutEnsemble } from './ensembleLayout';
import { meterBeatOptions, meterAt } from './meter';
import { projectLyricLines, lyricTextWidth, lyricTextOffset, type LyricLine } from './lyricLines';
import { notationDigitWidth, notationDigitInkHeight, notationHeaderInfoSize, notationHeaderRowHeight, notationLyricFontSize, NOTATION_TITLE_FONT_SIZE } from './notationFont';
import { addPlaybackAnchors, balancedBreaks, fitSpacing, gapScaleOf, letterGapOf, positionDashes, type SpacingUnit } from './spacing';
import type {
  Accidental,
  BarlineEvent,
  Event,
  GraceNote,
  JumpMark,
  NoteEvent,
  RestEvent,
  Score,
} from './types';
import { DEFAULT_FONT_SIZE, DEFAULT_LETTER_SPACING } from './types';

export interface HitBox {
  eventId: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlacedItem {
  eventId: string;
  kind: 'note' | 'rest' | 'barline' | 'directive' | 'jump';
  /** directive 的文本，如力度 mf */
  value?: string;
  /** jump 的记号类型（𝄋 / ⊕ / To ⊕ / D.S. / D.C. / Fine） */
  mark?: JumpMark;
  /** 在 score.events 中的下标，供光标定位 */
  eventIndex: number;
  x: number;
  w: number;
  ticks?: number;
  degree?: number;
  octave?: number;
  /** 变音记号，画在数字左边 */
  accidental?: Accidental;
  /** 变音记号占掉的额外宽度：数字要右移这么多才不会压住它 */
  accW?: number;
  beams?: number;
  dot?: 0 | 1 | 2;
  dashes?: number;
  /** 重奏增时线中心的绝对横坐标，由共享拍位网格提供。 */
  dashXs?: number[];
  /** 播放进度对应的节奏横坐标，含长音内部及其他声部的拍位。 */
  playXs?: { fraction: number; x: number }[];
  /** 吐音标记，在音符上方画 T / K */
  tongue?: 'T' | 'K';
  /** 电吹管技法记号，可多选，在音符上方横向排列 */
  techniques?: string[];
  /** 自定义记号（用户在面板里打的 ≤4 字符），原样画在音符上方。
   *  不叫 mark——那个名字被 jump 的记号类型占了 */
  custom?: string;
  /** 延长音（弧线加点的 ⌒），画在音符上方 */
  fermata?: boolean;
  /** 转调记号（如 "1=G"），画在音符上方更高一行 */
  keyChange?: string;
  /** 指法（GB/T 46845—2025 §7.11.5）：画在音符下方的小字数字 */
  fingering?: string;
  /** 琶音（GB/T 46845—2025 §7.7）：音符左侧的波状竖线 */
  arpeggio?: boolean;
  /** 琶音竖线占掉的左侧宽度：数字与变音记号都要右移 */
  arpW?: number;
  /** 震音（GB/T 46845—2025 §7.8）：音符右上的斜线数 1–3 */
  tremolo?: number;
  /** 颤音波线的终点音（选区 tr 的末音，GB/T 46845—2025 §7.5.3） */
  trillEnd?: boolean;
  /** 高 / 低八度演奏段起点（GB/T 46845—2025 §6.2.6）：paint 画斜体 8（con 段标 con 8）+ 虚线到 octavaTo */
  octava?: 'va' | 'vb' | 'con-va' | 'con-vb';
  octavaTo?: string;
  /**
   * 八度段**跨行续行**标记：段起点在前面行、结束音在后面行时，
   * 中间每行第一个段内音带此标记——paint 在这里画「(8)」/「(con 8)」续标记，
   * 虚线从续标记重新起步（GB/T 46845—2025 §6.2.6）。
   */
  octavaCont?: 'va' | 'vb' | 'con-va' | 'con-vb';
  /** 续行所在段的终音 id（paint 用来判断段在本行结束还是继续往后行） */
  octavaContTo?: string;
  /** 多小节休止（GB/T 46845—2025 §6.3.7.3）：首格带格数，后续格 multibarCont */
  multibar?: number;
  multibarCont?: boolean;
  /** 小节反复号（GB/T 46845—2025 §5.8.4）：本格画 𝄍，不画休止符字形 */
  repeatBar?: boolean;
  /** 前倚音 / 后倚音（小音符，不占时值），绘制层按它画 */
  graceBefore?: GraceNote[];
  graceAfter?: GraceNote[];
  /** 前倚音占掉的横向墨迹宽度：主音字形整体右移这么多，不被倚音压住 */
  graceInk?: number;
  /** Staff-only trailing grace ink reservation. */
  staffAfterInk?: number;
  /** 断音 / 顿音（小圆点），画在音符上方 */
  staccato?: boolean;
  /** 反复记号：这一格是小节线 + 反复点（start = 右侧两点，end = 左侧两点，both = 两侧都有） */
  repeat?: 'start' | 'end' | 'both';
  /** `:|3` 的遍数，画在反复点上方 */
  repeatTimes?: number;
  /** 房子号（`[1]` → [1]），画在括线里 */
  volta?: number[];
  /** 房子右端开放（不画右钩） */
  voltaOpen?: boolean;
  /** 小节号（画在小节线下方的小字，便于定位）：这条线结束的是第几小节 */
  measure?: number;
  /** 力度，画在音符下方 */
  dynamic?: string;
  /** 渐强 / 渐弱，画在音符下方力度记号旁边 */
  hairpin?: 'cresc' | 'dim';
  lyrics?: string[];
  final?: boolean;
  /** 双细线（乐段结束）：画两根细线 */
  double?: boolean;
  partial?: boolean;
  beatAfter?: string;
  /** 谱中变速（小节线「速96」）：画在小节线上方的 ♩=96 标注 */
  bpmAfter?: number;
  /** 谱中换音色（小节线「音5」）：画在小节线上方的 音色=5 标注 */
  patchAfter?: number;
  /** 齐唱段起点（小节线「同2-3」）：画在线上方的目标声部标注 */
  unisonAfter?: number[];
  /** 齐唱段终点（小节线「分」）：画在线上方的「分」标注 */
  splitAfter?: boolean;
  breakAfter?: 'line' | 'page';
  /** 隐藏：保留占位宽度但不画字形（隐藏休止 8 / 隐藏小节线 |*） */
  hidden?: boolean;
  /** 虚小节线（GB/T 46845—2025 §5.2.2）：竖线画成虚线 */
  dashed?: boolean;
  /** 小节线换气：V 画在这根线的左上方 */
  breath?: boolean;
  /** 散板 / 自由拍子（GB/T 46845—2025 §6.3.11.7）：线后拍号位置记「散」 */
  freeAfter?: boolean;
  /** X 符号（无音高音符）：画 X 不画 0，发声为打击声 */
  xnote?: boolean;
  /** 灰显（前奏 / 间奏提示）：数字与随附记号画成灰色 */
  gray?: boolean;
}

export interface PlacedBeam {
  x0: number;
  x1: number;
  level: number;
  /** 减时线连接的成员全是灰显音时，线也跟着灰 */
  gray?: boolean;
}

export interface PlacedArc {
  x0: number;
  x1: number;
  lift: number;
  kind: 'slur' | 'tie';
  /** 弧线要让开的高八度点数（取两端最大值） */
  octaveUp: number;
  /**
   * 长连线（跨超过 3 个音符 / 小节线）：两端小弧 + 中间平线，
   * 不用一整条大弧——长跨度上大弧会拱得很高，压到上方的换气 / 吐音标记，
   * 也不好看（用户实测要求）
   */
  flat?: boolean;
  /**
   * 断行短弧的**断口端**：该端不画端弧，平线直接画到弧顶高度为止——
   * 读作「连线从这里延续到下一行 / 上一行」（用户实测要求）。
   * 另一端照常保留端弧：前一段留左端弧、后一段留右端弧。
   */
  openStart?: boolean;
  openEnd?: boolean;
  /**
   * 贴近模式：弧线覆盖的音符**都没有**气息技法符号（吐音 / 技法 / 断音 /
   * 延长音 / 自定义记号）时为 true——绘制层据此让弧线贴着音符画；
   * false 时绘制层按本行实际画出的字母墨顶贴着让位（弧线只在经过字母处
   * 抬到字母上方，两端仍贴音符），不再按旧的记号行整体抬升。
   */
  tight?: boolean;
  /** h 滑音连音线：弧线中央正上方标一个小写 h（链首音带 slideH 技法） */
  h?: boolean;
}

export interface PlacedBadge {
  x: number;
  text: string;
  level: 'error' | 'warn';
}

/** 连音标号：组上方向下弯的弧线 + 弧线中间的数字 */
export interface PlacedTuplet {
  /** 弧线的横向范围（组首到组尾） */
  x0: number;
  x1: number;
  text: string;
  /**
   * 贴近模式：组内没有气息 / 技法记号、也没有连线经过时，
   * 弧线降到与连线同高（紧挨音符），不必停在标记行（用户实测要求）。
   */
  low?: boolean;
}

/** 跳房子的括线：从 `[1]` 那根小节线拉到房子的收尾处，里面写遍数 */
export interface PlacedVolta {
  x0: number;
  x1: number;
  numbers: number[];
  /** 右端开放（不画右钩）：长房 / 跨行房的简谱惯例 */
  open?: boolean;
  /** 跨行延续段（不画左钩，从行首画起） */
  cont?: boolean;
  /** 这一遍唱完要跳回反复起点（非末遍的房子）。
   *  只作结构化语义标记：谱面不再在段尾画「↩跳回」文字（用户 2026-11-07 定），
   *  遍次由房号 + 括线表达，跳回由 :| 与展开器表达。 */
  jump?: boolean;
}

export interface LayoutLine {
  lyricLines?: LyricLine[];
  /** 各歌词行文字颜色（hex）；null / 缺省 = 主题墨色。来自 score.part.lyricColors，随总谱行 spread 透传。 */
  lyricColors?: (string | null)[];
  index: number;
  y: number;
  /** 本行行带高度；未提供时使用 LayoutResult.lineHeight（总谱/五线谱）。 */
  height?: number;
  /** 音符中心到行带上沿的距离；歌词通常只增加下方空间。 */
  above?: number;
  /** 第一段歌词中心相对音符的偏移，已按字号缩放。段距另计。 */
  lyricYOff?: number;
  items: PlacedItem[];
  /**
   * 挪到**本行行首**的拍号：上一行以「带拍号的小节线」结尾时，
   * 那个拍号画在本行第一颗音的左侧（行末右侧已经没有谱面，画不下）。
   * x 是绘制中心，行内内容已为它让出位置。
   */
  leadingMeter?: { meter: string; x: number };
  /**
   * 本行开头紧前面那根小节线（上一行行末的那根）：事件 id 与事件下标。
   * 点多声部连谱号 / 行首拍号 = 选中它（它们本来就是同一个编辑对象）；
   * 连谱号高亮也用它判定（焦点小节线 = 本行行前那根线时点亮）。
   */
  leadingBarlineId?: string;
  leadingBarlineIndex?: number;
  /**
   * 本行**行末**小节线改的拍号已挪到下一行行首：绘制层据此跳过行末右侧那份，
   * 否则同一个拍号会出现两份（一份挂在行末、一份在下一行行首）。
   */
  meterMoved?: boolean;
  beams: PlacedBeam[];
  arcs: PlacedArc[];
  badges: PlacedBadge[];
  tuplets: PlacedTuplet[];
  voltas: PlacedVolta[];
  partId?: string;
  partName?: string;
  system?: number;
  pageBreakBefore?: boolean;
  hairpins?: { x0: number; x1: number; kind: 'cresc' | 'dim'; startOpen: number; endOpen: number }[];
}

/**
 * 谱面开头的谱头块（简谱惯例的「左中右」三区）：
 *   中 = 标题（大字）+ 说明行；左 = 调号、拍号（叠写）、速度；右 = 说明行（最多 4 行，右对齐）
 */
export interface LayoutTitle {
  title: string;
  /** 标题下的居中说明行（meta.sub），空串则不画 */
  sub: string;
  /** 左列：调号（1=G）、拍号（4/4，绘制时叠成分数）、速度（♩=76） */
  key: string;
  beat: string;
  tempo: string;
  /** 右列说明行（meta.notes，最多 4 行，右对齐） */
  rightLines: string[];
  /** 标题基线 / 说明行基线 */
  y: number;
  subY: number;
  /** 左右两列第一行的基线与行距（右列各行 = colY + 4 + i * rowH） */
  colY: number;
  rowH: number;
  /**
   * 左列第二行（速度）的基线。与右列行距解耦：拍号叠写占高比一行字高，
   * 速度行要额外让开，否则紧贴分母
   */
  tempoY: number;
  /** 左列左缘 / 右列右缘（右对齐） */
  leftX: number;
  rightX: number;
  centerX: number;
  /**
   * 标题右侧的小铅笔按钮（打开曲目信息编辑）。
   * 尺寸与位置都在 layout 里定，paint 只照着画、命中测试只照着比。
   */
  edit: { cx: number; cy: number; size: number };
  /** 谱头块总高（排版用它把第一行谱行往下推） */
  height: number;
}

/** 铅笔按钮的边长 */
const PENCIL_SIZE = 18;

/**
 * 粗估一行文本的像素宽，只用来给标题旁边的小按钮定位。
 * CJK / 全角按整字号算，其余按 0.55 字号——不追求精确，
 * 排版层不该为了一个按钮去量字（那需要 Canvas）。
 */
function estimateWidth(text: string, fontPx: number): number {
  let w = 0;
  for (const ch of text) w += (ch.codePointAt(0) ?? 0) > 0x2e80 ? fontPx : fontPx * 0.55;
  return w;
}

/** 点击是否落在标题旁的铅笔按钮上 */
export function hitTitleEdit(layout: LayoutResult, x: number, y: number): boolean {
  const e = layout.title?.edit;
  if (!e) return false;
  const pad = 4; // 目标比图形略大一点，18px 的图标才点得准
  return (
    Math.abs(x - e.cx) <= e.size / 2 + pad && Math.abs(y - e.cy) <= e.size / 2 + pad
  );
}

export interface LayoutResult {
  lines: LayoutLine[];
  /** 每 tick 的像素宽度 */
  unit: number;
  lineHeight: number;
  /** 本次排版用的字形度量（随谱面字号缩放）；绘制与命中测试必须用它 */
  glyph: GlyphMetrics;
  hitIndex: HitBox[];
  title: LayoutTitle | null;
  width: number;
  height: number;
  /**
   * 全部源码行按「自然宽度」（不拉伸对齐）排时的最大行宽（含行首让位与行边距）。
   * 调用方拿它做贴紧内容的二次排版（如 OCR 预览：估宽 → 探测 → 按自然宽重排），
   * 让版面宽逼近最宽一行的真实占位，显示缩放后字号最大。
   */
  naturalWidth: number;
  systems?: { from: number; to: number; top: number; bottom: number; bracketX: number }[];
  /**
   * 小字谱（ossia）：锚定在第一声部某些小节上方的小行谱。
   * items 的 x 已线性映射到锚定小节的水平范围，glyph 是小字号度量
   * （paint 绘制 cue 时切换字形度量，画完切回主谱的）。
   */
  cues?: PlacedCue[];
}

/** 一条排好的小字谱行 */
export interface PlacedCue {
  /** 画在第几行上方（对应 lines[index]） */
  lineIndex: number;
  /** 小字标注名（画在小行谱左端） */
  name?: string;
  /** 小行谱基线 y */
  y: number;
  /** 名称起始 x */
  nameX: number;
  /** 小行谱条目（x/w 已按锚定范围缩放平移） */
  items: PlacedItem[];
  /** 减时线段（x 已随 items 同步缩放平移；paintCueRow 照主谱减时线画法绘制） */
  beams: { x0: number; x1: number; level: number; gray?: boolean }[];
  /** 小行谱自己的字形度量（字号约为主谱 0.62 倍） */
  glyph: GlyphMetrics;
  /** 对应 score.cues 里的 id（画布双击定位到原数据用） */
  cueId?: string;
  /** 音符锚：锚定音符的 id；文本锚（@小谱 2-3）为空 */
  anchorId?: string;
  /**
   * 锚点指示三角的位置：主谱锚音符**数字中心** x、所在行带中心 y。
   * anchorX 是排版层的名义值；带 anchorItem 时 paint 会按实测字形宽重算，做到严格同心。
   */
  anchorX?: number;
  anchorY?: number;
  /** 三角所指的主谱音符（绘制层用它量真实数字字形宽度） */
  anchorItem?: PlacedItem;
  /** 双击命中盒（小行谱墨迹范围，含名称与减时线） */
  hit?: { x0: number; y0: number; x1: number; y1: number };
}

export interface LayoutOptions {
  /** 可用内容宽度（容器宽 - 左右内边距） */
  contentWidth: number;
  /** 每 tick 像素宽，默认 1.3 → 1 拍约 62px（简谱惯用紧凑比例）。调大即放宽字间距 */
  unit?: number;
  /** 字号覆盖（px）：播放页的观看偏好用，不给 = 跟随谱面 meta.fontSize */
  fontSize?: number;
  /** 字间距覆盖（px）：同上，不给 = 跟随谱面 meta.letterSpacing */
  letterSpacing?: number;
  /** 行间距覆盖（px，在默认行高上加的量）：不给 = 跟随谱面 meta.lineGap */
  lineGap?: number;
  lineHeight?: number;
  padding?: number;
  /** 自适应阅读可单独缩小右边距，保留五线谱左侧谱号空间。 */
  rightPadding?: number;
  /** 严格按容器宽度断行；普通编辑器保留原来的最小宽度。 */
  fitWidth?: boolean;
  /** 行宽撑满（justify）：配合 fitWidth:false 使用——按「换行」标记分行，
   *  但**每行一律两端对齐拉伸到满宽**，跳过「短行免拉伸」豁免（OCR 对照页用）。 */
  justify?: boolean;
  /** justify 拉伸的平衡上限（行宽 / 自然宽的最大比值，默认 1.3）：
   *  短行也尽量拉对齐，但间距超过上限就不再撑满（避免单小节行被拉得过散）。 */
  justifyMax?: number;
  /** 五线谱预览为行内转调调号预留的宽度；简谱不设置。 */
  staffKeySpace?: number;
  /** Enable actual written staff accidental and grace ink spacing. */
  staffPitchMode?: StaffPitchMode;
  /** 是否在谱面开头画标题块，默认 true */
  showTitle?: boolean;
  /** 总谱预先计算的共同横向坐标，不改变单声部排版规则。 */
  positions?: ReadonlyMap<string, { x: number; w: number; line: number; dashXs?: number[] }>;
}

/**
 * 字形度量。**绘制（paint）与命中测试（pickAt）必须共用同一套**：
 * 两边各写一份的话，会出现「看着点在空隙里、实际被判成点在音上」这类问题。
 */
/**
 * 版式度量（随谱面字号整体缩放）。**排版 / 绘制 / 命中测试三处共用同一套**：
 * 各写一份的话，会出现「看着点在空隙里、实际被判成点在音上」这类问题。
 * 基准值对应 21px 字号；`deriveGlyph` 按实际字号等比派生。
 */
export interface GlyphMetrics {
  /** 数字距格子左边界 */
  pad: number;
  /** 数字右侧再接这么多才开始画附点 / 增时线 */
  after: number;
  /** 标称数字宽度：21px 字号的 0-7 约 13px，命中测试用 */
  nominalWidth: number;
  dotR: number;
  dotGap: number;
  dashW: number;
  dashLine: number;
  dashGap: number;
  /** 每颗倚音占的横向宽度（小音符窄一些） */
  graceW: number;
  /** 倚音与主音之间的净空：那条 1/4 弧线要画在这里（越小弧的半径越小） */
  graceGap: number;
  /** 数字字形右侧预留宽度，减时线 / 弧线按它收口 */
  glyphRight: number;
  /** 变音记号的额外宽度：数字要给它让位 */
  accW: number;
  octaveStep: number;
  octaveBase: number;
  octaveClear: number;
  beamLine: number;
  beamTop: number;
  beamStep: number;
  barHalf: number;
  barLine: number;
  arcBase: number;
  arcTieBase: number;
  selHalfH: number;
  caretHalf: number;
  /** 换气 / 吐音标记行的位置（字号变大后标记行也要跟着上移） */
  markTop: number;
  tupletDrop: number;
  markBottom: number;
  /** 谱行行高 */
  lineHeight: number;
  /** 插入符尾部与最后一个记号的净空 */
  caretTail: number;
  /** 派生自的谱面字号（px） */
  fontSize: number;
}

/**
 * 行带 / 行高的最小高度（px，基准 21px 字号，排版时按字号缩放）。
 * `@lineGap` 可以一路收紧行距（-200…48），但压到这里就算到底：再小行带会变成
 * 0 或负数——行序会倒，命中框、导出分页、播放滚动拿到非正尺寸。
 */
const MIN_ROW_BAND = 8;

/** 基准度量：21px 字号下的全部尺寸 */
const BASE_INK_HEIGHT = notationDigitInkHeight(21);
export const GLYPH: GlyphMetrics = {
  pad: 5,
  after: 5,
  nominalWidth: notationDigitWidth(21),
  dotR: BASE_INK_HEIGHT * .115,
  dotGap: 7,
  dashW: BASE_INK_HEIGHT * .667,
  dashLine: BASE_INK_HEIGHT * .142,
  dashGap: 15,
  graceW: 13,
  graceGap: 3,
  glyphRight: 22,
  accW: 9,
  octaveStep: BASE_INK_HEIGHT * .35,
  octaveBase: BASE_INK_HEIGHT * .813,
  octaveClear: 5,
  beamLine: BASE_INK_HEIGHT * .07,
  beamTop: BASE_INK_HEIGHT * .74,
  beamStep: BASE_INK_HEIGHT * .20,
  barHalf: BASE_INK_HEIGHT * 1.05,
  barLine: BASE_INK_HEIGHT * .081,
  arcBase: 24,
  arcTieBase: 19,
  selHalfH: 12,
  caretHalf: 16,
  markTop: 44,
  tupletDrop: 27,
  markBottom: 34,
  lineHeight: 86,
  caretTail: 14,
  fontSize: 21,
};

/**
 * 有小字谱时行带上方要预留的净空（21px 基准）：小字谱行自身 + 主谱上方标记。
 * 行高公式与 placeCueStaves 共用它——歌词/力度把下伸撑大时，行带半高会跟着变大，
 * 但小字谱是贴着主谱行的标注，不能按整个行带半高往上挪（用户实测两行歌词时跑远）。
 */
const CUE_UP_NEED = 52;

/**
 * 按谱面字号派生一套度量：全部尺寸按 21px 基准等比缩放。
 * 缩放范围钳在 0.5–2.7 倍（12–56px），极端值下排版也不会崩。
 */
export function deriveGlyph(fontSize: number): GlyphMetrics {
  const k = Math.min(56, Math.max(12, fontSize)) / 21;
  const s = (v: number) => v * k;
  return {
    pad: s(GLYPH.pad),
    after: s(GLYPH.after),
    nominalWidth: s(GLYPH.nominalWidth),
    dotR: s(GLYPH.dotR),
    dotGap: s(GLYPH.dotGap),
    dashW: s(GLYPH.dashW),
    dashLine: s(GLYPH.dashLine),
    dashGap: s(GLYPH.dashGap),
    graceW: s(GLYPH.graceW),
    graceGap: s(GLYPH.graceGap),
    glyphRight: s(GLYPH.glyphRight),
    accW: s(GLYPH.accW),
    octaveStep: s(GLYPH.octaveStep),
    octaveBase: s(GLYPH.octaveBase),
    octaveClear: s(GLYPH.octaveClear),
    beamLine: s(GLYPH.beamLine),
    beamTop: s(GLYPH.beamTop),
    beamStep: s(GLYPH.beamStep),
    barHalf: s(GLYPH.barHalf),
    barLine: s(GLYPH.barLine),
    arcBase: s(GLYPH.arcBase),
    arcTieBase: s(GLYPH.arcTieBase),
    selHalfH: s(GLYPH.selHalfH),
    caretHalf: s(GLYPH.caretHalf),
    markTop: s(GLYPH.markTop),
    tupletDrop: s(GLYPH.tupletDrop),
    markBottom: s(GLYPH.markBottom),
    lineHeight: s(GLYPH.lineHeight),
    caretTail: s(GLYPH.caretTail),
    fontSize,
  };
}

/**
 * 字形墨迹的横向范围（相对 it.x）：数字 + 附点 + 增时线真正画到的地方。
 *
 * 命中测试必须用它，不能按时值格宽：十六分音符的格宽只有 26px，
 * 按格宽算出来的感知区会盖到下一个音的字形上，音符之间的缝就被吃光了。
 */
export function inkExtent(
  glyphWidth: number,
  dot: number,
  dashes: number,
  g: GlyphMetrics = GLYPH,
): { from: number; to: number } {
  const dots = dot > 0 ? (dot - 1) * g.dotGap + g.dotR : 0;
  const dash = dashes > 0 ? (dashes - 1) * g.dashGap + g.dashW : 0;
  return {
    from: g.pad,
    to: g.pad + glyphWidth + g.after + Math.max(dots, dash),
  };
}

/** 命中测试用：数字宽度按标称值估，其余与绘制一致 */
export function nominalInk(
  dot: number,
  dashes: number,
  g: GlyphMetrics = GLYPH,
): { from: number; to: number } {
  return inkExtent(g.nominalWidth, dot, dashes, g);
}

/**
 * 「字形簇」的横向宽度：数字 + 附点 + 增时线，左右各留 3px 净空。
 * 点亮当前音符时必须整块覆盖——只盖数字的话，附点会被切在框外，
 * 看不出这个附点属不属于当前音。
 */
export function clusterWidth(
  glyphWidth: number,
  dot: number,
  dashes: number,
  g: GlyphMetrics = GLYPH,
): number {
  const ink = inkExtent(glyphWidth, dot, dashes, g);
  return ink.to - ink.from + 6;
}

/**
 * 一个音符**整个字形簇**在画布上的墨迹范围：变音记号 + 前倚音 + 数字 +
 * 附点 / 增时线。
 *
 * 选中框、焦点方块、播放头都按它画，命中测试也按它判——三处必须同口径，
 * 否则会出现「框画在倚音上、点数字却选中别的」这类对不上的感觉。
 */
export function clusterSpan(
  it: PlacedItem,
  glyphWidth: number = GLYPH.nominalWidth,
  g: GlyphMetrics = GLYPH,
): { x: number; w: number } {
  const ink = inkExtent(glyphWidth, it.dot ?? 0, it.dashes ?? 0, g);
  const shift = (it.accW ?? 0) + (it.graceInk ?? 0);
  const x = it.x + ink.from + shift;
  const right = it.dashXs?.length ? it.dashXs[it.dashXs.length - 1] + g.dashW / 2 : it.x + ink.to + shift;
  return { x, w: Math.max(it.x + ink.to + shift, right) - x };
}

/**
 * 「小节线类」记号：都画在格子线上，都要断小节（拍数校验）、都当断行锚点、
 * 两端对齐时都不参与拉伸。反复记号与房子是小节线的**属性**，
 * 所以这里只有小节线一种——谱面上不会因此多出一条线。
 */
export function isBarrier(ev: Event): boolean {
  return ev.kind === 'barline';
}

/** 各备选拍号的一小节 tick 数（交替拍子：小节拍数满足任一即正确） */
function beatOptionsOf(beat: string): number[] {
  return meterBeatOptions(beat).map((b) => Math.round(b * TICKS_PER_BEAT));
}

/**
 * 小节线的占位宽：竖线画在格子正中，两侧自然形成空隙给插入点站。
 * 负字间距只收紧音符格、不跟进这里——占位被压到 8k 以下时插入点就没了
 * 可站的空间（实测 @space -10 时两侧只剩 ~6px）。带反复记号的多留一点：
 * 两点画在竖线旁边，不然会压到相邻的音。
 */
function barlineWidthOf(bar: BarlineEvent, k: number, gapDelta: number): number {
  const base = bar.style === 'final' ? 26 : bar.repeat === 'both' ? 32 : bar.style === 'double' || bar.repeat ? 24 : 20;
  const extra = bar.beatAfter ? 30 : 0;
  return Math.max((base * .4 + extra) * k, (base + extra) * k + Math.max(0, gapDelta));
}

/** 还原写法中的增时线条数：ticks 去掉附点后按整拍切分 */
function dashCountOf(ticks: number, dot: 0 | 1 | 2): number {
  const factor = dot === 0 ? 1 : dot === 1 ? 1.5 : 1.75;
  let base = ticks / factor;
  if (!Number.isInteger(base)) return 0;
  let dashes = 0;
  while (base > TICKS_PER_BEAT) {
    base -= TICKS_PER_BEAT;
    dashes += 1;
  }
  return dashes;
}

/**
 * 行首拍号让位宽度（px，随字号缩放）：上一行行末小节线改的拍号挪到本行时，
 * 本行内容整体右移这么多，拍号画在让出来的空隙里。
 */
export const METER_LEAD = 30;

export function layoutScore(score: Score, opts: LayoutOptions): LayoutResult {
  if (score.parts?.length) return layoutEnsemble(score, opts, layoutScore);
  // unit 是 px/tick；用「每拍多少像素」表达，改 tick 精度时谱面视觉不变
  const unit = opts.unit ?? PX_PER_BEAT_DEFAULT / TICKS_PER_BEAT;
  // 版式度量随谱面字号派生（缺省 21px = 基准值，尺寸与老文件完全一致）；
  // opts.fontSize / opts.letterSpacing 是播放页的观看偏好覆盖，谱面本身不变
  const fontSize = opts.fontSize ?? score.meta.fontSize ?? DEFAULT_FONT_SIZE;
  const glyph = deriveGlyph(fontSize);
  const k = glyph.fontSize / 21;
  const lyricFont = notationLyricFontSize(fontSize);
  const lyricStep = notationDigitInkHeight(fontSize) * 1.68;
  /** 字间距档位（@space -20…20）：不是 px 增量，而是「目标净空隙」的档位 */
  const spacing = opts.letterSpacing ?? score.meta.letterSpacing ?? DEFAULT_LETTER_SPACING;
  /** 目标净空隙（px）：0→10、-20→3、20→20；绝对 px，不随字号缩放 */
  const gap = letterGapOf(spacing);
  /** 相对 0 档的空隙增量：小节线 / 括号 / 跳转等占位格跟着一起收放 */
  const gapDelta = gap - letterGapOf(0);
  /** 一拍的基准格宽 = 数字宽 + 缩放后的目标净空隙；长音按 √时值 外扩。
   *  编辑页拍宽正好等于标定基准，所以 @space 0 → 净空隙严格 10px */
  const cell = glyph.nominalWidth + gap * gapScaleOf(TICKS_PER_BEAT * unit);
  // ── 内容感知行高：不再一律给 86k，按谱面实际要画的元素算上下伸 ──
  // 基线相对的墨迹范围（基准字号 px，×k 缩放）：
  //   上：小节线 ±21、高八度点到 24、连线弧 24、连音括线 27、房号数字 ~37、
  //      吐音/换气/自定义记号行锚在 44（墨迹上探到 ~54，允许伸进行间隙）、8va 标记 ~50
  //   下：小节线 ±21、低八度点 26、减时线 18、力度文字 34（下伸到 ~38）、渐变楔形到 ~54、
  //      歌词锚在 lyricBase（基线与歌词之间没有力度/渐变层时贴紧到 30）+ 每段 24
  // 行距 = 2×max(上伸, 下伸) + 行间隙。基线保持在行带正中——导出分页 / 播放滚动按
  // ±lineHeight/2 切行的老口径完全不动，只是这个「一半」现在是按内容算出来的。
  const verses = Math.max(score.part?.lyricNames?.length ?? 0, 0, ...score.events.map((e) => e.kind === 'note' ? Math.max(e.lyrics?.length ?? 0, e.lyricLinks?.length ?? 0) : 0));
  const notes = score.events.filter((e): e is NoteEvent => e.kind === 'note');
  const hasMarkAbove = notes.some(
    (e) => (e.ties?.length ?? 0) > 0 || e.fermata || e.tongue || (e.techniques?.length ?? 0) > 0 ||
      (e.mark?.length ?? 0) > 0 || (e.ornaments?.length ?? 0) > 0 || (e.articulations?.length ?? 0) > 0 ||
      (e.graceBefore?.length ?? 0) > 0 || (e.graceAfter?.length ?? 0) > 0,
  );
  const hasVolta = score.events.some((e) => e.kind === 'barline' && (e.volta?.length ?? 0) > 0);
  const hasTuplet = score.groups.some((g) => g.tuplet);
  const hasOctava = notes.some((e) => e.octava);
  const hasDynamic = notes.some((e) => e.dynamic);
  const hasHairpin = notes.some((e) => e.hairpin || e.hairpinTo);
  const hasHighDots = notes.some((e) => e.octave > 0);
  const hasLowDots = notes.some((e) => e.octave < 0);
  // 小字谱画在行带顶部：给所有行统一加高度（行带均匀是导出分页 / 播放切行的前提）
  const hasCue = (score.cues ?? []).some((c) => c.events?.length);
  // 歌词锚：基线→歌词之间有力度/渐变层时退到它们下面（42），没有就贴紧（30）
  const plainLyricOffset = notationDigitInkHeight(fontSize) * 2.343;
  const lyricAnchor = hasHairpin ? 74 : hasDynamic ? 54 : plainLyricOffset / k;
  const upNeed = Math.max(24, hasHighDots ? 24 : 21, hasMarkAbove ? 38 : 0, hasTuplet ? 30 : 0, hasVolta ? 37 : 0, hasOctava ? 50 : 0, hasCue ? CUE_UP_NEED : 0);
  const downNeed = Math.max(
    hasLowDots ? 26 : 21,
    hasDynamic ? 40 : 0,
    hasHairpin ? 56 : 0,
    verses > 0 ? lyricAnchor + ((verses - 1) * lyricStep + lyricFont * .6) / k : 0,
  );
  // 行间距增量（@lineGap，-200…48）：在默认行高上等比增加，0 = 内容感知的紧凑行距。
  // 负值一路收紧，压到 MIN_ROW_BAND 为止（见常量注释），不能让它把行高变成 0 / 负数。
  const lineGap = opts.lineGap ?? score.meta.lineGap ?? 0;
  // 五线谱模式有自己的谱表高度体系，保持旧行高避免谱表相撞
  const lineHeight = opts.lineHeight ?? Math.max(MIN_ROW_BAND * k, opts.staffPitchMode
    ? glyph.lineHeight + (hasHairpin ? 24 * k : 0) + (hasOctava ? 16 * k : 0) + lineGap * k
    : (2 * Math.max(upNeed, downNeed) + 8 + lineGap) * k);
  // 上下留白：标记层向上到 44px、力度层向下到 34px，
  // 不留白的话第一行的弧线会被画布顶边裁掉
  const padTop = 20;
  const padBottom = 24;
  const padding = opts.padding ?? 40;
  const maxX = Math.max(opts.fitWidth ? 1 : 240, opts.contentWidth - padding - (opts.rightPadding ?? padding));

  const meta = score.meta;
  const title: LayoutTitle | null =
    opts.showTitle === false
      ? null
      : (() => {
          // 谱头三区各自独立定位：中间 = 大标题 + @sub，左右 = 调号 / 拍号 / 速度 / 说明。
          // 大标题与 @sub 一起下移整整一个标题字高（28px），左右两列保持原位不动 ——
          // 早先把三区一起下移，相对位置没变，看起来就等于没挪过。
          const colBaseY = padTop + 16;
          const y = colBaseY + NOTATION_TITLE_FONT_SIZE;
          const subY = y + notationDigitInkHeight(fontSize) * 3.714;
          // 左右列仍按原来的印位算，不从下移后的 y / subY 派生
          const colSubY = colBaseY + notationDigitInkHeight(fontSize) * 3.714;
          const colY = colSubY - 6;
          const rowH = notationHeaderRowHeight(fontSize);
          // 速度行基线保守地按「谱面字号 - 右列小字」多让一点，让 ♩=96 的上沿
          // 不压住拍号分母。刻意不跟左列实际字号联动：左列字号缩小后净空只会更宽松；
          // 若按左列字号收紧，titleBottom 会把首行谱行拉上来贴住小标题。
          const tempoY = colSubY + notationDigitInkHeight(fontSize) * 1.9
            + (fontSize - notationHeaderInfoSize(fontSize));
          const rightLines = (meta.notes ?? []).slice(0, 4);
          return {
            title: meta.title,
            sub: meta.sub ?? '',
            key: meta.key,
            beat: meta.beat,
            tempo: `♩=${meta.bpm}`,
            rightLines,
            y,
            subY,
            colY,
            rowH,
            tempoY,
            // 左右两列对齐谱面音符的实际边缘：谱行从 padding 起画、
            // 行尾锚点在 contentWidth - padding（见下方 maxX / barX 的算法），
            // 谱头贴 0 / contentWidth 就会悬在音符外面
            leftX: padding,
            rightX: opts.contentWidth - (opts.rightPadding ?? padding),
            centerX: opts.contentWidth / 2,
            edit: {
              // NOTATION_TITLE_FONT_SIZE = 标题字号；+20 给图标留出与歌名的间距，别贴着字
              cx: opts.contentWidth / 2 + estimateWidth(meta.title, NOTATION_TITLE_FONT_SIZE) / 2 + 20,
              cy: y,
              size: PENCIL_SIZE,
            },
            // 谱头总高：三区谁伸得更低取谁（标题区已单独下移，必须算进来），
            // 底边留净空——首行有标记/8va 时留 20（墨迹上探到中线上方 ~54px，别压住），
            // 干净的首行只留 8px 贴紧
            height:
              Math.max(
                subY + 6,
                tempoY + 6,
                rightLines.length > 0 ? colY + 4 + (rightLines.length - 1) * rowH + 6 : 0,
              ) + (upNeed > 30 ? 20 : 8),
          };
        })();
  const titleHeight = title ? title.height : 0;

  const byId = new Map<string, Event>(score.events.map((e) => [e.id, e]));
  const groupById = new Map(score.groups.map((g) => [g.id, g]));
  const groupOfEvent = new Map<string, string>();
  for (const g of score.groups) {
    for (const id of g.memberIds) groupOfEvent.set(id, g.id);
  }

  // ── 连线的全局视图：与断行无关，断行之后才能知道每段落在哪一行 ──
  // slur 在数据里是链式存储（A→B→C），必须先按组（Tie.g）合成整条链，
  // 否则 3 个音的连音会画出 2 条互相重叠的弧。
  // 组 = 一次建立的一串边：相邻两条连线共享边界音（先连 3-4 再连 4-5）时
  // 组不同，各画各的弧——旧数据没有 g，全部归入同一个隐式组（行为不变）。
  const slurNextByG = new Map<string, Map<string, string>>();
  /** 被连线跨越的小节线：断在这些位置会把连线切断 */
  const slurCrossedBars = new Set<number>();
  {
    const idxOf = new Map(score.events.map((e, i) => [e.id, i]));
    for (const ev of score.events) {
      if (ev.kind !== 'note') continue;
      for (const t of ev.ties ?? []) {
        if (t.kind !== 'slur') continue;
        const g = t.g ?? '';
        let next = slurNextByG.get(g);
        if (!next) {
          next = new Map();
          slurNextByG.set(g, next);
        }
        next.set(ev.id, t.to);
        const a = idxOf.get(ev.id);
        const b = idxOf.get(t.to);
        if (a === undefined || b === undefined) continue;
        for (let i = a + 1; i < b; i += 1) {
          if (score.events[i].kind === 'barline') slurCrossedBars.add(i);
        }
      }
    }
  }

  const slurChains: string[][] = [];
  for (const next of slurNextByG.values()) {
    const isTarget = new Set(next.values());
    for (const head of next.keys()) {
      if (isTarget.has(head)) continue; // 只从链首开始
      const chain: string[] = [];
      const seen = new Set<string>();
      let cur: string | undefined = head;
      while (cur !== undefined && !seen.has(cur)) {
        chain.push(cur);
        seen.add(cur);
        cur = next.get(cur);
      }
      if (chain.length >= 2) slurChains.push(chain);
    }
  }

  // ── measure：逐个事件算固有宽度 ──
  /** 变音记号占的额外宽度，命中和插入点都要算进去 */
  const staffInk = opts.staffPitchMode ? measureStaffInk(score, glyph, opts.staffPitchMode) : undefined;
  const graceWidthOf = (ev: Event): number => {
    if (ev.kind !== 'note') return 0;
    const ink = staffInk?.get(ev.id);
    return ink ? ink.before + ink.after : ((ev.graceBefore?.length ?? 0) + (ev.graceAfter?.length ?? 0)) * glyph.graceW;
  };
  const accWidthOf = (ev: Event): number => ev.kind === 'note'
    ? (staffInk?.get(ev.id)?.accW ?? (ev.accidental ? glyph.accW * (ev.accidental === 'x' || ev.accidental === 'bb' ? 1.7 : 1) : 0)) + (ev.keyChange ? (opts.fitWidth ? Math.min(opts.staffKeySpace ?? 0, maxX * .35) : opts.staffKeySpace ?? 0) : 0) : 0;

  /** 琶音波状竖线占的左侧宽度（GB/T 46845—2025 §7.7），画在变音记号更左边 */
  const arpWidthOf = (ev: Event): number => (ev.kind === 'note' && ev.arpeggio ? 9 * k : 0);

  // 组内空隙保持紧凑，组尾的空隙优先吸收两端对齐余量。
  const nextEvent = new Map(score.events.map((ev, i) => [ev.id, score.events[i + 1]]));
  const groupContinues = (ev: Event, next?: Event): boolean => {
    const gid = groupOfEvent.get(ev.id);
    return !!gid && !!next && groupOfEvent.get(next.id) === gid;
  };
  const widths: { ev: Event; w: number; min: number }[] = score.events.map((ev, index) => {
    let w = 0;
    let min = 0;
    if (ev.kind === 'note' || ev.kind === 'rest') {
      // 倚音不占时值，但要占横向空间（小音符画在主音左右）
      const note = ev.kind === 'note' ? ev : undefined;
      const dashes = dashCountOf(ev.ticks, ev.dot ?? 0);
      const dots = ev.dot ? 5 * k + (ev.dot - 1) * glyph.dotGap + glyph.dotR : 0;
      const extension = dashes ? 5 * k + dashes * (glyph.dashW + 3 * k) : 0;
      const next = score.events[index + 1];
      const lyric = Math.max(0, ...(note?.lyrics ?? []).map((word, verse) => {
        const right = lyricTextWidth(word, lyricFont) / 2 + lyricTextOffset(word, lyricFont);
        const following = next?.kind === 'note' ? next.lyrics?.[verse] ?? '' : '';
        const left = following ? lyricTextWidth(following, lyricFont) / 2 - lyricTextOffset(following, lyricFont) : lyricFont / 2;
        return Math.max(lyricTextWidth(word, lyricFont), right + left);
      }));
      const mark = note?.mark ? Array.from(note.mark).length * 11 * k : 0;
      // 字形安全留白不能大于用户设定的目标净空隙，否则最紧档会被固定的 3*k 撑回 3.14px
      const pad = Math.min(3 * k, cell - glyph.nominalWidth);
      min = Math.max(glyph.nominalWidth + Math.max(dots, extension) + pad, lyric + .35 * k, mark + 3 * k)
        + accWidthOf(ev) + arpWidthOf(ev) + graceWidthOf(ev) + (!staffInk && note?.graceBefore?.length ? glyph.graceGap : 0);
      // 格宽 = 数字宽度 + 用户要的净空隙 + 长音按 √时值 额外让出的增时线空间。
      // 基准不再是「一拍 33.6px 的记谱网格」（那样 @space 0 会留下 30px 空隙）；
      // min 仍兜住字形 / 增时线 / 歌词，保证收紧也不重叠。
      w = Math.max(min,
        (ev.ticks < TICKS_PER_BEAT && !opts.staffPitchMode
          ? glyph.nominalWidth + (cell - glyph.nominalWidth) * (groupContinues(ev, next) ? .8 : 1.2)
          : cell * Math.max(1, Math.sqrt(ev.ticks / TICKS_PER_BEAT)) + (!opts.staffPitchMode && dashes ? 15 * k : 0)) +
        accWidthOf(ev) +
        arpWidthOf(ev) +
        graceWidthOf(ev));
    }
    // 小节线留出较宽的占位：竖线画在格子正中，两侧自然形成空隙，
    // 插入点才有地方可站，不会和竖线糊在一起。
    // 带反复记号的那根线还要多留一点：两点画在竖线旁边，不然会压到相邻的音。
    else if (isBarrier(ev)) w = barlineWidthOf(ev as BarlineEvent, k, gapDelta); else if (ev.kind === 'directive') {
      // 括号记号画在音符旁边，比力度 / 标注文字窄（那两个画在谱行下方、独占一格）
      w = Math.max(8 * k, (ev.type === 'paren' ? 15 : 26) * k + gapDelta);
    } else if (ev.kind === 'jump') w = Math.max(16 * k, 26 * k + gapDelta);
    return { ev, w: opts.positions?.get(ev.id)?.w ?? w, min: min || w };
  });

  const denseEndings = new Set<number>();
  const paperCanTighten = score.events.some(e => e.kind === 'barline' && !!e.breakAfter);
  const measureUnit = (from: number, to: number): SpacingUnit => {
    const slice = widths.slice(from, to);
    const ideal = slice.reduce((sum, it) => sum + it.w, 0);
    const notes = slice.filter(it => it.ev.kind === 'note' || it.ev.kind === 'rest').length;
    const previous = score.events[from - 1];
    const tail = score.events[to - 1];
    return {
      // 显式纸面换行可在字形安全宽度内温和收紧（最多6%），避免略超宽就拆开整句。
      // 窄屏阅读沿用完整安全范围；字形自身与歌词标点不缩放。
      ideal, min: opts.fitWidth || paperCanTighten
        ? Math.max(slice.reduce((sum, it) => sum + it.min, 0), opts.fitWidth ? 0 : ideal * .94) : ideal,
      weight: Math.sqrt(Math.max(1, notes)),
      lead: previous?.kind === 'barline' && previous.beatAfter ? METER_LEAD * k : 0,
      forced: !opts.fitWidth && tail?.kind === 'barline' && !!tail.breakAfter,
      penalty: tail?.kind === 'barline' ? (slurCrossedBars.has(to - 1) ? 2 : 0) + (denseEndings.has(to) ? 1.5 : 0) : opts.fitWidth ? .1 : 0,
    };
  };
  const measureCuts = [0];
  for (let i = 0; i < widths.length; i++) {
    const ev = widths[i].ev;
    if (ev.kind !== 'barline') continue;
    const cut = ev.breakAfter && !opts.fitWidth ? i + 1 : ev.repeat === 'start' || ev.repeat === 'both' || ev.volta ? i : i + 1;
    if (cut > measureCuts[measureCuts.length - 1]) measureCuts.push(cut);
  }
  if (measureCuts[measureCuts.length - 1] !== widths.length) measureCuts.push(widths.length);
  if (opts.fitWidth && !opts.positions) {
    const barCuts = [...measureCuts];
    for (let m = 0; m + 1 < barCuts.length; m++) {
      const from = barCuts[m], to = barCuts[m + 1];
      if (measureUnit(from, to).ideal <= maxX * .65) continue;
      denseEndings.add(to);
      // 密集小节按完整拍组参与全局断行，避免每行固定孤立一个小节。
      for (let i = from; i + 1 < to; i++) {
        const ev = widths[i].ev, next = widths[i + 1].ev;
        if ((ev.kind !== 'note' && ev.kind !== 'rest') || (next.kind !== 'note' && next.kind !== 'rest')) continue;
        const group = groupById.get(groupOfEvent.get(ev.id) ?? '');
        if (!group || group.memberIds[group.memberIds.length - 1] === ev.id) measureCuts.push(i + 1);
      }
    }
    measureCuts.sort((a, b) => a - b);
  }
  const flowUnits = measureCuts.slice(0, -1).map((from, i) => measureUnit(from, measureCuts[i + 1]));

  // ── breakFlow：只在安全点断行（§7.3）──
  // 主断点 = 小节线之后；次断点 = 拍内组结束。
  // 两者必须分开记：若让组结束点覆盖小节线断点，断行会落到小节中间，
  // 把小节劈成两半，小节拍数校验还会误报。
  let starts: number[] = [0];
  let x = 0;
  let lastBar = -1;
  let lastBarAny = -1;
  let lastGroupEnd = -1;
  let start = 0;
  for (let i = 0; i < widths.length; i += 1) {
    x += widths[i].w;
    if (x > maxX) {
      // 依次退让：不切断连线的小节线 → 任意小节线 → 拍内组边界 → 硬断
      const cut = [lastBar, lastBarAny, lastGroupEnd].find((c) => c > start) ?? (opts.fitWidth ? Math.max(start + 1, i) : i + 1);
      starts.push(cut);
      start = cut;
      x = 0;
      for (let j = start; j <= i; j += 1) x += widths[j].w;
      lastBar = -1;
      lastBarAny = -1;
      lastGroupEnd = -1;
    }
    const ev = widths[i].ev;
    if (ev.kind === 'barline' && ev.breakAfter && !opts.fitWidth && i + 1 < widths.length) {
      if (starts[starts.length - 1] !== i + 1) starts.push(i + 1);
      start = i + 1;
      x = 0;
      lastBar = lastBarAny = lastGroupEnd = -1;
      continue;
    }
    if (isBarrier(ev)) {
      const bar = ev as BarlineEvent;
      // 房子开头那条线**不把断点留在它后面**：房子必须和它的内容在同一行，
      // 否则括线只剩行尾一小截（甚至画不出来），看着像这个房没标上
      if (!bar.volta) {
        // 反复起点把断行留在它**前面**：`|:` 该领着自己那段一起起行，
        // 孤零零挂在行尾不好看，也容易让人以为反复从下一行开始时才算
        const isRepeatStart = bar.repeat === 'start';
        lastBarAny = isRepeatStart ? i : i + 1;
        if (!slurCrossedBars.has(i)) lastBar = isRepeatStart ? i : i + 1;
      }
    }
    if (ev.kind === 'note' || ev.kind === 'rest') {
      const gid = groupOfEvent.get(ev.id);
      const g = gid ? groupById.get(gid) : undefined;
      if (g && g.memberIds[g.memberIds.length - 1] === ev.id) lastGroupEnd = i + 1;
    }
  }

  if (!opts.positions && flowUnits.length && flowUnits.every(u => u.min <= maxX - (u.lead ?? 0))) {
    starts = balancedBreaks(flowUnits, maxX, opts.fitWidth ? 8 : 45).map(i => measureCuts[i]);
  }
  if (opts.positions) {
    starts = [0];
    for (let i = 1; i < widths.length; i++) {
      if (opts.positions.get(widths[i].ev.id)?.line !== opts.positions.get(widths[i - 1].ev.id)?.line) starts.push(i);
    }
  }

  // ── place：落位 ──
  const lines: LayoutLine[] = [];
  const hitIndex: HitBox[] = [];

  // 房子的横线延伸：沿小节线找「连着标了同号」的连续段（选旁边的线再点一次
  // [n] 就是在延长横线；第一个不带同号标记的线 = 画到这里为止）。
  // voltaRunLast: 房起点（连续段的墙）→ 段尾那根标记线的下标
  const voltaRunLast = new Map<number, number>();
  {
    let wall = -1;
    let nums = '';
    let last = -1;
    for (let i = 0; i < score.events.length; i += 1) {
      const ev = score.events[i];
      if (ev.kind !== 'barline') continue;
      const n = (ev as BarlineEvent).volta?.join(',') ?? '';
      if (n && n === nums) {
        last = i;
      } else {
        if (wall >= 0) voltaRunLast.set(wall, last);
        wall = n ? i : -1;
        nums = n;
        last = n ? i : -1;
      }
    }
    if (wall >= 0) voltaRunLast.set(wall, last);
  }
  /** 某根小节线之后的下一根小节线（事件下标），没有则 -1 */
  const nextBarIdxOf = (i: number): number => {
    for (let j = i + 1; j < score.events.length; j += 1) {
      if (score.events[j].kind === 'barline') return j;
    }
    return -1;
  };

  // 反复配对（与 expand 同口径）：给房子算「唱完这一遍要不要跳回」。
  // 规则：房子遍数 < 所在段的总遍数 → 非末遍，唱完必跳回；
  // 末遍房子不标（它自己有真正的 :|，或直接走出段外）
  const repeatPair = new Map<number, number>();
  {
    const stack: number[] = [];
    for (let i = 0; i < score.events.length; i += 1) {
      const ev = score.events[i];
      if (ev.kind !== 'barline') continue;
      const r = (ev as BarlineEvent).repeat;
      if (r === 'start') stack.push(i);
      else if (r === 'end') {
        const s = stack.pop();
        if (s !== undefined) repeatPair.set(s, i);
      }
    }
  }
  const houseJumps = (wallIdx: number, numbers: number[]): boolean => {
    let seg: [number, number] | undefined;
    for (const [s, e] of repeatPair) {
      if (s <= wallIdx && wallIdx < e && (!seg || s > seg[0])) seg = [s, e];
    }
    if (!seg) return false;
    const times = (score.events[seg[1]] as BarlineEvent).times ?? 2;
    return Math.min(...numbers) < times;
  };

  /** 已经放过音符 / 休止符了吗——谱面开头的小节线不编号（与 measureAt 同口径） */
  let anyTimed = false;
  // 各行自然宽度的最大值（含行首让位、左右内边距与行末小节线外扩），见 LayoutResult.naturalWidth
  let naturalMax = 0;
  const firstTimedIndex = score.events.findIndex(e => e.kind === 'note' || e.kind === 'rest');
  let lastTimedIndex = score.events.length - 1;
  while (lastTimedIndex >= 0 && score.events[lastTimedIndex].kind !== 'note' && score.events[lastTimedIndex].kind !== 'rest') lastTimedIndex--;

  for (let li = 0; li < starts.length; li += 1) {
    const from = starts[li];
    const to = li + 1 < starts.length ? starts[li + 1] : widths.length;
    const y = padTop + titleHeight + li * lineHeight + lineHeight / 2;

    /*
      行首拍号：上一行以「带拍号的小节线」结尾时，那个拍号挪到本行——
      画在第一颗音的左侧（行末右侧已经没有谱面，画上去就是挂在行外）。
      本行内容整体右移 METER_LEAD 给它让位，绘制层按 leadingMeter 画。
    */
    const prevLineEnd = from > 0 ? score.events[from - 1] : undefined;
    const leadMeter =
      prevLineEnd && prevLineEnd.kind === 'barline'
        ? (prevLineEnd as BarlineEvent).beatAfter
        : undefined;
    const lead = leadMeter ? METER_LEAD * k : 0;
    // 本行行末若是「带拍号的小节线」且还有下一行：拍号挪给下一行，
    // 本行行末右侧就不再画（下一行行首会画）
    const tailEv = to > 0 ? score.events[to - 1] : undefined;
    const tailMeter =
      tailEv && tailEv.kind === 'barline' ? (tailEv as BarlineEvent).beatAfter : undefined;
    const meterMoved = !!tailMeter && li + 1 < starts.length;

    const items: PlacedItem[] = [];
    let cx = padding + lead;
    /** 本行起始的小节号：跨行连续，不从 1 重来。口径与 measureAt 完全一致
     *  （前面还没有音符的小节线是开头边界，不计入） */
    let measureNo = 1;
    let seenTimed = false;
    for (let k = 0; k < from; k += 1) {
      const e = score.events[k];
      if (e.kind === 'note' || e.kind === 'rest') {
        seenTimed = true;
        continue;
      }
      if (e.kind === 'barline' && seenTimed) measureNo += 1;
    }

    // 小节按内容密度分配伸展，记号占位固定；音符格宽与实际步进一致。
    const cuts = [from, ...measureCuts.filter(c => c > from && c < to), to];
    const units = cuts.slice(0, -1).map((a, i) => measureUnit(a, cuts[i + 1]));
    const natural = units.reduce((sum, u) => sum + u.ideal, 0);
    // 自动换行的非末行一律左右对齐到同一右锚线（用户 2026-11-06 定）：
    // 字距收紧腾出的宽度若还不够放下「下一个小节的完整内容」，折行点不变、
    // 本行仍撑满，视觉上暂时不产生变化；能放下时才重新断行按新字距显示。
    // 末行、显式 justifyMax 与超宽探测排版（justify:false）保留平衡上限，
    // 否则探测排版会把小节拉伸到 1e9 宽、污染墨迹测量。
    const lastBar = widths[to - 1];
    // 行末小节线的墨迹（竖线居中）要落在右锚线上，格子按占位公式探出半格；
    // 基准必须与 barlineWidthOf 同源，否则负字间距下右缘会多探出 5px
    const edge = lastBar?.ev.kind === 'barline' && !opts.fitWidth ? lastBar.w / 2 : 0;
    // 行内容消耗的是 maxX 口径（contentWidth − 2×padding），换算回 contentWidth 要补双倍 padding，
    // 少补会让临界行在贴紧宽度下被折行（chorus_02 实测 16 行变 20 行）
    naturalMax = Math.max(naturalMax, 2 * padding + lead + natural - edge);
    const isLastRow = li + 1 === starts.length;
    const fullRow = !isLastRow && opts.justify !== false && opts.justifyMax === undefined;
    const fitted = fitSpacing(units, maxX - lead + edge, true, fullRow ? Number.POSITIVE_INFINITY : opts.justifyMax);
    const advances = new Map<number, number>();
    if (!opts.positions) units.forEach((u, ui) => {
      const members = widths.slice(cuts[ui], cuts[ui + 1]);
      const timed = members.filter(it => it.ev.kind === 'note' || it.ev.kind === 'rest');
      const stretchWeight = (it: typeof members[number]) => !opts.staffPitchMode && groupContinues(it.ev, nextEvent.get(it.ev.id)) ? .3 : 1;
      const totalStretch = timed.reduce((sum, it) => sum + stretchWeight(it), 0);
      const slack = timed.reduce((sum, it) => sum + it.w - it.min, 0);
      const delta = fitted[ui] - u.ideal;
      // 余量分布到全小节，拍间比拍内更易拉伸，保留节奏组轮廓。
      // 小节内没有音符（纯小节线/记号）时余量给末项，保证总宽仍等于 fitted。
      // 压缩（fitWidth 窄屏）仍按可压缩量分摊，避免单格被压穿。
      members.forEach((it, index) => {
        const flexible = it.ev.kind === 'note' || it.ev.kind === 'rest';
        const share = delta >= 0
          ? (timed.length ? (flexible ? stretchWeight(it) / totalStretch : 0)
            : (index === members.length - 1 ? 1 : 0))
          : flexible ? (it.w - it.min) / Math.max(1e-9, slack) : 0;
        advances.set(cuts[ui] + index, it.w + delta * share);
      });
    });

    for (let i = from; i < to; i += 1) {
      const { ev } = widths[i];
      const w = advances.get(i) ?? widths[i].w;
      if (opts.positions) cx = opts.positions.get(ev.id)?.x ?? cx;

      if (ev.kind === 'note' || ev.kind === 'rest') {
        const item: PlacedItem = {
          eventId: ev.id,
          kind: ev.kind,
          eventIndex: i,
          x: cx,
          w,
          ticks: ev.ticks,
          dashXs: opts.positions?.get(ev.id)?.dashXs,
        };
        // 隐藏休止（8）：占位宽度照算，字形由绘制层跳过
        if (ev.kind === 'rest' && ev.hidden) item.hidden = true;
        if (ev.kind === 'rest' && ev.x) item.xnote = true;
        if (ev.gray) item.gray = true;
        if (ev.kind === 'note') {
          const n = ev as NoteEvent;
          item.degree = n.degree;
          item.octave = n.octave;
          if (n.accidental) {
            item.accidental = n.accidental;
          }
          if (accWidthOf(n)) item.accW = accWidthOf(n);
          // 连音的减时线不按每个音自己的 ticks 算（连音音值不是 2 的幂，会是 0 条），
          // 按「这组连音顶替的常规音符级别」算：3 连音占 1 拍 → 1 条线，占半拍 → 2 条线
          // 带附点的按**去点后的基准**算线数：附点八分（36 tick）该有 1 条线 + 点，
          // 直接拿 36 算是 0 条，会画成「数字 + 点」缺线的错样
          const gid = groupOfEvent.get(n.id);
          const g = gid ? groupById.get(gid) : undefined;
          item.beams = g?.tuplet
            ? tupletBeamCount(g.totalTicks, g.tuplet)
            : beamCount(undotTicks(n.ticks, n.dot ?? 0));
          item.dot = n.dot ?? 0;
          item.dashes = dashCountOf(n.ticks, item.dot);
          if (n.tongue) item.tongue = n.tongue;
          if (n.fermata) item.fermata = true;
          if (n.keyChange) item.keyChange = n.keyChange;
          if (n.graceBefore?.length) {
            item.graceBefore = n.graceBefore;
            item.graceInk = staffInk?.get(n.id)?.before ?? n.graceBefore.length * glyph.graceW + glyph.graceGap;
          }
          if (n.graceAfter?.length) item.graceAfter = n.graceAfter;
          if (staffInk) item.staffAfterInk = staffInk.get(n.id)?.after ?? 0;
          if (n.articulations?.includes('staccato')) item.staccato = true;
          if (n.techniques?.length) item.techniques = n.techniques;
          if (n.mark) item.custom = n.mark;
          if (n.dynamic) item.dynamic = n.dynamic;
          if (n.hairpin && !n.hairpinTo) item.hairpin = n.hairpin;
          if (n.fingering) item.fingering = n.fingering;
          if (n.arpeggio) {
            // 琶音（GB/T 46845—2025 §7.7）：波状竖线挂在音符左侧，占位宽度回传 paint
            item.arpeggio = true;
            item.arpW = arpWidthOf(n);
          }
          if (n.tremolo) item.tremolo = n.tremolo;
          if (n.trillEnd) item.trillEnd = true;
          if (n.octava) {
            // 高/低八度演奏段（GB/T 46845—2025 §6.2.6）：起点挂标记，paint 画 8 + 虚线
            item.octava = n.octava;
            item.octavaTo = n.octavaTo;
          }
          if (n.lyrics?.length) item.lyrics = n.lyrics;
        } else {
          // 休止符与音符一样带时值记号：减时线 / 增时线 / 附点（线数同音符按去点基准算）
          const gid = groupOfEvent.get(ev.id);
          const g = gid ? groupById.get(gid) : undefined;
          item.beams = g?.tuplet
            ? tupletBeamCount(g.totalTicks, g.tuplet)
            : beamCount(undotTicks(ev.ticks, ev.dot ?? 0));
          item.dot = ev.dot ?? 0;
          item.dashes = dashCountOf(ev.ticks, item.dot);
          const rest = ev as RestEvent;
          if (rest.multibar) item.multibar = rest.multibar;
          if (rest.multibarCont) item.multibarCont = true;
          if (rest.repeatBar) item.repeatBar = true;
        }
        items.push(item);
        anyTimed = true;
      } else if (isBarrier(ev)) {
        // 反复记号 / 房子是这条线的**属性**：还是一根小节线，
        // 只是多挂几个绘制标记（反复点、房子的 1 / 2）
        const bar = ev as BarlineEvent;
        items.push({
          eventId: ev.id,
          kind: 'barline',
          eventIndex: i,
          x: cx,
          w,
          final: bar.style === 'final',
          double: bar.style === 'double',
          // 小节号：这条线**结束**的是第几小节（与报错「第 N 小节」同口径）。
          // 谱面开头那根线是第 1 小节的左边界，不编号也不推进计数——否则所有
          // 小节号会偏一位（|: 开头的谱实测踩到）
          measure: anyTimed ? measureNo : undefined,
          ...(bar.hidden ? { hidden: true } : {}),
          ...(bar.dashed ? { dashed: true } : {}),
          ...(bar.breath ? { breath: true } : {}),
          ...(bar.free ? { freeAfter: true } : {}),
          ...(bar.partial ? { partial: true } : {}),
          ...(bar.beatAfter ? { beatAfter: bar.beatAfter } : {}),
          ...(bar.bpmAfter !== undefined ? { bpmAfter: bar.bpmAfter } : {}),
          ...(bar.patchAfter !== undefined ? { patchAfter: bar.patchAfter } : {}),
          ...(bar.unisonAfter?.length ? { unisonAfter: bar.unisonAfter } : {}),
          ...(bar.splitAfter ? { splitAfter: true } : {}),
          ...(bar.breakAfter ? { breakAfter: bar.breakAfter } : {}),
          ...(bar.repeat ? { repeat: bar.repeat } : {}),
          ...(bar.repeat === 'end' && bar.times ? { repeatTimes: bar.times } : {}),
          ...(bar.volta ? { volta: bar.volta, ...(bar.voltaOpen ? { voltaOpen: true } : {}) } : {}),
        });
        // 这条线结束的是第 measureNo 小节，下一根线就是下一小节（开头那根不算）
        if (anyTimed) measureNo += 1;
      } else if (ev.kind === 'directive') {
        // 文字装饰记号（(前奏) 之类）把括号画出来，和力度记号区分开
        const value = ev.type === 'text' ? `(${ev.value})` : ev.value;
        items.push({ eventId: ev.id, kind: 'directive', eventIndex: i, x: cx, w, value });
      } else if (ev.kind === 'jump') {
        items.push({ eventId: ev.id, kind: 'jump', eventIndex: i, x: cx, w, mark: ev.mark });
      }

      cx += w;
    }

    // 小节拍数校验徽标（§7.2）：挂在每条小节线上。
    // 只校验完整落在本行的小节：万一某个小节比整行还宽被迫劈开，
    // 前半段不能当成"少拍"来报假警告。
    // 首尾小节允许不足拍，不要求显式弱起标记；中间不足拍仍报 ⚠，超出报 ✗。
    //   弱起线的两种写法都豁免：|{partial} 放在小节**开头**（measurePartial，
    //   豁免本小节）或**结尾**（it.partial，豁免刚结束的这小节）——后者是
    //   更顺手的书写顺序（先写弱起的音、再收线），此前只认前者会误报。
    const badges: PlacedBadge[] = [];
    {
      let acc = 0;
      let open = false;
      let measureStartIndex = -1;
      let barX = padding + lead;
      const startsNewMeasure = from === 0 || isBarrier(widths[from - 1].ev);
      let complete = startsNewMeasure;
      /** 本小节是否以弱起线开头 */
      let measurePartial = false;
      let expectedOpts = beatOptionsOf(meterAt(score, from));
      // 散板（GB/T 46845—2025 §6.3.11.7）：散板段里的小节不做拍数校验
      // （自由拍子不满 / 超满是常态），直到某根线写「拍N/M」声明新拍号
      let freeMode = false;
      for (const it of items) {
        if (it.kind === 'note' || it.kind === 'rest') {
          if (!open) measureStartIndex = it.eventIndex;
          acc += it.ticks ?? 0;
          open = true;
        } else if (it.kind === 'barline') {
          if (open && complete && !(measurePartial || it.partial) && !freeMode) {
            const beats = acc / TICKS_PER_BEAT;
            // 交替拍子（6/8|9/8）：小节拍数满足任一段即正确；否则按「超所有段 ✗ /
            // 少所有段 ⚠（弱起豁免）/ 夹在两段之间 ✗」报
            const expList = expectedOpts.map((t) => t / TICKS_PER_BEAT);
            const label = expList.map(trimNum).join('或');
            if (!expList.some((o) => Math.abs(o - beats) < 1e-6)) {
              const underAll = expList.every((o) => beats < o);
              if (!underAll) {
                // 超过所有备选拍号，或夹在两段之间（哪段都不对）→ ✗
                badges.push({ x: barX, text: `${trimNum(beats)}/${label} ✗`, level: 'error' });
              } else if (measureStartIndex !== firstTimedIndex && lastTimedIndex >= it.eventIndex) {
                // 比所有备选都少 → ⚠；按全曲事件位置判断首尾，不受断行或终止线样式影响。
                badges.push({ x: barX, text: `${trimNum(beats)}/${label} ⚠`, level: 'warn' });
              }
            }
          }
          acc = 0;
          open = false;
          complete = true;
          measurePartial = !!it.partial;
          barX = it.x;
          if (it.beatAfter) {
            expectedOpts = beatOptionsOf(it.beatAfter);
            freeMode = false; // 新拍号声明 = 退出散板
          } else if (it.freeAfter) {
            freeMode = true;
          }
        }
      }
    }

    // 减时线：由 BeatGroup 驱动（§6.5），组外单音按自身 ticks 画
    const beams: PlacedBeam[] = [];
    const tuplets: PlacedTuplet[] = [];
    const itemById = new Map(items.map((it) => [it.eventId, it]));
    const seenGroups = new Set<string>();
    /**
     * 减时线端点必须按**数字墨迹**算，不能按单元格：数字固定在格内
     * pad 处起笔（变音记号 / 前倚音再右移），而单元格宽随字间距伸缩——
     * 字间距为负时格宽收窄，单元格右缘缩进数字墨迹内侧，线端就「够不到」
     * 最后一个音、整条线相对音符偏左（用户实测：间距 −10 时组线左移）。
     * 悬伸量收窄（用户实测：出头太多，还要再向中间收 5px）：
     * 线比数字墨迹**每端各缩进 2.5px**（左 +1.5 / 右 −0.5）——
     * 线略短于数字，两端不再出头。
     */
    const inkLeft = (m: PlacedItem) =>
      m.x + glyph.pad + (m.accW ?? 0) + (m.graceInk ?? 0);
    const beamX0 = (m: PlacedItem) => inkLeft(m) + 1.5;
    // 线的右端：默认止于数字墨迹右缘；**末成员带附点时延伸到附点下面**——
    // 记谱上减时线覆盖整个音（含附点），停在数字右缘会显得附点悬在线外
    //（用户实测「3.」的线只到 3）。附点位置与 paint.drawGlyph 的公式一致：
    // gx + gw + 5 + i·dotGap，末颗半径 dotR，再留 1px 让线盖住点的中心
    const beamX1 = (m: PlacedItem) => {
      const end = inkLeft(m) + glyph.nominalWidth - 0.5;
      if (!m.dot) return end;
      return inkLeft(m) + glyph.nominalWidth + 5 + (m.dot - 1) * glyph.dotGap + glyph.dotR + 1;
    };
    /** 整个字形簇（数字 + 附点 + 增时线）的右缘：连线末端要盖到最后一个增时线 */
    const clusterRight = (m: PlacedItem): number => {
      const s = clusterSpan(m, glyph.nominalWidth, glyph);
      return s.x + s.w;
    };

    for (const it of items) {
      if (it.kind !== 'note' && it.kind !== 'rest') continue;
      const gid = groupOfEvent.get(it.eventId);
      const g = gid ? groupById.get(gid) : undefined;

      if (!g) {
        // 休止符与音符一样画减时线（简谱惯例：0 下加一条线 = 八分休止）——
        // 上面 item.beams 已给 rest 算好，这里漏了 kind 判断之外没别的差别
        if ((it.beams ?? 0) >= 1) {
          const x0 = beamX0(it);
          const x1 = beamX1(it);
          beams.push({ x0, x1, level: 1, gray: it.gray });
          if ((it.beams ?? 0) >= 2) beams.push({ x0, x1, level: 2, gray: it.gray });
          if ((it.beams ?? 0) >= 3) beams.push({ x0, x1, level: 3, gray: it.gray });
        }
        continue;
      }
      if (seenGroups.has(g.id)) continue;
      seenGroups.add(g.id);

      const members = g.memberIds
        .map((id) => itemById.get(id))
        .filter((m): m is PlacedItem => !!m);
      if (members.length === 0) continue;

      // 组内成员**全部**灰显时减时线才跟着灰（混着普通音就保持墨色）
      const groupGray = members.every((m) => m.gray);
      const first = members[0];
      const last = members[members.length - 1];
      const x0 = beamX0(first);
      const x1 = beamX1(last);

      // 连音组（三连音 / 六连音）：标号必画；减时线级数取 tupletBeamCount——
      // 1 拍内三连音成员是八分外形（1 条线），跨拍连音（<3:2 …> 三个四分均分
      // 2 拍、<3:4 …> 三个二分均分 4 拍）成员是四分/二分外形，没有减时线
      // （GB/T 46845—2025 §6.3.12，手册 §3.2 两拍三连音外形 3 个四分）。
      // 连音成员的 item.beams 在上面就是按 tupletBeamCount 算的，直接用。
      if (g.tuplet) {
        for (let level = 1; level <= Math.max(0, first.beams ?? 0); level++) beams.push({ x0, x1, level, gray: groupGray });
        tuplets.push({ x0, x1, text: String(g.tuplet) });
        continue;
      }
      // 组内没人被细分（全 ≥ 1 拍）就不画减时线
      if (members.every((m) => (m.beams ?? 0) < 1)) continue;

      // 每一级线只连接实际具有该级线数的**连续**成员。一级线不能例外：
      // 复拍子的连通组（9/8 的 1½ 拍）里混着 beams=0 的整拍成员——
      // 「1 拍 + 2×1/4 拍」= 四分 + 两个十六分，一级线若贯穿全组，
      // 四分音符看起来就成了八分。与 GroupGlyph 预览的 runs 逻辑同构。
      for (let level = 1; level <= Math.max(...members.map((m) => m.beams ?? 0)); level++) {
        let s = 0;
        while (s < members.length) {
          if ((members[s].beams ?? 0) < level) { s++; continue; }
          let end = s;
          while (end < members.length && (members[end].beams ?? 0) >= level) end++;
          beams.push({ x0: beamX0(members[s]), x1: beamX1(members[end - 1]), level, gray: groupGray });
          s = end;
        }
      }
    }

    // 增时线的真实横坐标要先算出来：连线端点要盖到**最后一个增时线**，
    // 而 clusterSpan 没有 dashXs 时只能退回墨迹右缘（会停在末音数字后面）。
    // positionDashes 幂等（已有 dashXs 就跳过），提前调用不会重复计算。
    positionDashes(items, glyph);

    const arcs: PlacedArc[] = [];

    /**
     * 音符上方是否画了「气息与技法」记号（吐音 T/K、技法、断音 ·、
     * 延长音 ⌒、自定义记号）——连音线要不要进入「贴字母让位」就看这个。
     * 具体抬多少由绘制层按字母实测墨顶算，排版层只给开关。
     */
    const hasMarks = (m: PlacedItem): boolean =>
      !!m.tongue || !!(m.techniques?.length) || !!m.custom || !!m.staccato || !!m.fermata;

    /**
     * 连线被断行切断、且这一行只剩一个成员时，在本成员上方补一段弧。
     * 少了这段，跨小节 / 跨行的连线会整条凭空消失——
     * (3 | 3) 这种跨小节连线正好会掉进这个情况。
     * 弧盖住**这个成员的整个字形簇**（数字+附点+增时线）：早期用固定
     * ±26/±48px 的短弧，长音（2---）盖不住增时线；起点往左退时还会
     * 退到 padding——总谱里谱行左缘在声部名右侧，弧会伸到括号外（用户实测）。
     */
    const pushStub = (it: PlacedItem, cutBefore: boolean, cutAfter: boolean): void => {
      if (!cutBefore && !cutAfter) return;
      const x0 = inkLeft(it);
      const x1 = clusterRight(it);
      if (x1 - x0 < 10) return;
      // 短弧画成平线（长音拱弧会太高），但**只有断口那一端是平的**：
      // 前一段（链首在本行）留左端弧、右端断开；后一段（链尾在本行）左端断开、
      // 留右端弧——两端弧都留会看成一条独立弧线，两端都平又看不出延续（用户实测）。
      // 高度与整条平线连线同口径（7 + 跨度×0.04，上限随字母让位），接缝才齐平
      arcs.push({
        x0,
        x1,
        lift: Math.min(hasMarks(it) ? 12 : 9, 7 + (x1 - x0) * 0.04),
        kind: 'slur',
        octaveUp: it.octave ?? 0,
        tight: !hasMarks(it),
        flat: true,
        // 中间段（前后都断）两端都平；只有一侧断就只开那一侧
        ...(cutBefore ? { openStart: true } : {}),
        ...(cutAfter ? { openEnd: true } : {}),
      });
    };

    const pushArc = (
      a: PlacedItem,
      b: PlacedItem,
      chain: PlacedItem[],
      kind: 'slur' | 'tie',
    ): void => {
      // 端点 = 首音数字墨迹**正上方**（中心）→ 末音数字墨迹正上方（中心）：
      // 弧关于音符组对称，不再偏向一侧（旧版从首音右缘起到末音簇右缘，
      // 整条弧挂在整个音符组的右侧，用户实测不对）。
      // 复用减时线的 inkLeft（与绘制层数字起笔公式一致，变音/倚音自动对准）。
      const x0 = inkLeft(a) + glyph.nominalWidth / 2;
      const x1 = inkLeft(b) + glyph.nominalWidth / 2;
      const span = x1 - x0;
      if (span < 10) return;
      // tight（链上无技法记号）弧贴近音符，拱高上限也压小：
      // 弧顶 = ay − lift，下压 5px 后再取大 lift 会扫到下方的数字
      const tight = !chain.some(hasMarks);
      // 平线画法的判据：**连线覆盖的总时值超过 3 拍**（不是音符个数）。
      // 个数判据漏掉长音符：`(1--- 1---)` 只有 2 个音却横跨 8 拍，
      // 大弧会拱得很高；按拍数算，长音符自然落入平线（实测用户要求）。
      // 小节线不计时值，但跨越它说明连线横穿了小节，一并计入元素数
      let beats = 0;
      if (kind === 'slur' && chain.length > 1) {
        for (const m of chain) {
          const ev = byId.get(m.eventId);
          if (ev && 'ticks' in ev) beats += (ev as { ticks: number }).ticks;
        }
      }
      arcs.push({
        x0,
        x1,
        // 跨度越大弧越明显，但整体压扁（用户实测：上限 16→12、基数 10→7），
        // 给上方的换气 / 吐音标记留位置；tight 弧上限再压到 9（tie 5）
        lift: kind === 'slur' ? Math.min(tight ? 9 : 12, 7 + span * 0.04) : tight ? 5 : 11,
        kind,
        octaveUp: chain.reduce((m, i) => Math.max(m, i.octave ?? 0), 0),
        flat: kind === 'slur' && (beats > 3 * TICKS_PER_BEAT || span > 160 * k),
        // 整条链上没有任何气息技法符号 → 弧线贴近音符画；有符号时绘制层
        // 按字母实际墨顶贴着让位（不再整条抬到记号行之上）
        tight,
        // 链首带 slideH → 弧线中央标 h。只在本行段含该音时为真，
        // 跨行续段不会重复标；断行 stub 弧不走 pushArc，也不标。
        ...(kind === 'slur' && chain.some((i) => (i.techniques ?? []).includes('slideH')) ? { h: true } : {}),
      });
    };

    // 整条链按段处理：同一条连线被断行切成几段时，每段各画一条弧，
    // 落在本行只有一个音的那段用 pushStub 补短弧，保证两端都看得到。
    for (const chain of slurChains) {
      const onLine = chain
        .map((id) => itemById.get(id))
        .filter((m): m is PlacedItem => !!m);
      if (onLine.length === 0) continue;
      const cutBefore = chain.indexOf(onLine[0].eventId) > 0;
      const cutAfter =
        chain.lastIndexOf(onLine[onLine.length - 1].eventId) < chain.length - 1;
      if (onLine.length >= 2) {
        pushArc(onLine[0], onLine[onLine.length - 1], onLine, 'slur');
      } else {
        pushStub(onLine[0], cutBefore, cutAfter);
      }
    }

    for (const it of items) {
      const ev = byId.get(it.eventId);
      if (!ev || ev.kind !== 'note') continue;
      for (const t of ev.ties ?? []) {
        if (t.kind !== 'tie') continue;
        const target = itemById.get(t.to);
        if (!target) continue; // 跨行连线由 §7.3 约束 3 处理（M7）
        pushArc(it, target, [it, target], 'tie');
      }
    }

    // 连音弧贴近音符：组内没有任何气息 / 技法记号、也没有连线经过时，
    // 不必停在标记行——降到与连线端点同高（紧挨音符上方，用户实测要求）。
    // 有记号（弧要给记号让位）或有连线（会撞弧）就保持原来的标记行高度。
    for (const t of tuplets) {
      const marked = items.some(
        (it) => (it.kind === 'note' || it.kind === 'rest') && it.x + it.w >= t.x0 && it.x <= t.x1 && hasMarks(it),
      );
      const crossed = arcs.some((a) => a.x0 <= t.x1 && a.x1 >= t.x0);
      if (!marked && !crossed) t.low = true;
    }

    // 命中框：按字形锚点做 Voronoi 划分，每个音符的可点区域以字形为中心。
    // 直接用音符的时值宽度当命中框会有问题：长音（比如 1· 占 103px）的框会
    // 吞掉后面紧邻音符字形左侧的一小段，导致那个音很难被单独选中。
    // （dashXs 已在弧线计算前由 positionDashes 填好，这里不再重复调用）
    const chain: PlacedItem[] = [];
    const anchors: number[] = [];
    for (const it of items) {
      if (it.kind === 'directive') continue; // 力度画在谱行下方，单独给框
      chain.push(it);
      // 锚点要落在**字形**上：前倚音把主音字形整体推右了 graceInk，
      // 不加上它锚点会停在倚音那一侧——点在主音数字上反而落进下一格
      anchors.push(
        it.kind === 'barline' ? it.x + it.w / 2
          : opts.staffPitchMode && (it.kind === 'note' || it.kind === 'rest')
            ? it.x + glyph.pad + glyph.nominalWidth / 2 + (it.accW ?? 0) + (it.graceInk ?? 0)
            : it.x + 10 + (it.graceInk ?? 0),
      );
    }
    for (let k = 0; k < chain.length; k += 1) {
      const prevDashes = chain[k - 1]?.dashXs;
      const dashes = chain[k].dashXs;
      const left = k === 0 ? -1e4 : ((prevDashes?.length ? prevDashes[prevDashes.length - 1] : anchors[k - 1]) + anchors[k]) / 2;
      const right = k === chain.length - 1 ? 1e4 : ((dashes?.length ? dashes[dashes.length - 1] : anchors[k]) + anchors[k + 1]) / 2;
      hitIndex.push({
        eventId: chain[k].eventId,
        x: left,
        y: y - lineHeight / 2,
        w: right - left,
        h: lineHeight,
      });
    }
    for (const it of items) {
      if (it.kind !== 'directive') continue;
      hitIndex.push({ eventId: it.eventId, x: it.x, y: y + 14, w: it.w, h: 30 });
    }

    const previous = score.events[from - 1];
    // 本行歌词锚：行内有渐变楔形退到 64k，有力度文字退到 42k，都没有贴紧 30k
    // （直接查本行事件区间——渐变起音带 hairpinTo 时不落 item.hairpin）
    const lineEvents = score.events.slice(from, to);
    const lineHasHairpin = lineEvents.some((e) => e.kind === 'note' && (e.hairpin || e.hairpinTo));
    const lineHasDynamic = lineEvents.some((e) => e.kind === 'note' && e.dynamic);
    const lyricYOff = lineHasHairpin ? 74 * k : lineHasDynamic ? 54 * k : plainLyricOffset;
    lines.push({
      index: li,
      y,
      lyricYOff,
      items,
      beams,
      arcs,
      badges,
      tuplets,
      voltas: [],
      pageBreakBefore: previous?.kind === 'barline' && previous.breakAfter === 'page',
      // 拍号画在让出来的那段空隙中间（右侧照旧离第一颗音有一点距离）
      ...(leadMeter ? { leadingMeter: { meter: leadMeter, x: padding + lead * 0.45 } } : {}),
      // 行前小节线（上一行行末那根）：连谱号 / 行首拍号的点击与高亮都挂在它身上
      ...(prevLineEnd && prevLineEnd.kind === 'barline'
        ? { leadingBarlineId: prevLineEnd.id, leadingBarlineIndex: from - 1 }
        : {}),
      meterMoved,
    });
  }

  // 跨音力度范围在每一行分段，楔形开口沿全跨度连续变化。
  const position = new Map(lines.flatMap((line, li) => line.items.map((it) => [it.eventId, { li, it }] as const)));
  for (const e of score.events) {
    if (e.kind !== 'note' || !e.hairpin || !e.hairpinTo) continue;
    const a = position.get(e.id);
    const b = position.get(e.hairpinTo);
    if (!a || !b || b.li < a.li) continue;
    const segments = [];
    for (let li = a.li; li <= b.li; li++) {
      const line = lines[li];
      const x0 = li === a.li ? a.it.x + 10 * k + (a.it.graceInk ?? 0) : line.items[0]?.x ?? padding;
      const x1 = li === b.li ? b.it.x + 20 * k + (b.it.graceInk ?? 0) : Math.max(x0, ...line.items.map((it) => it.x + it.w));
      segments.push({ li, x0, x1 });
    }
    const length = segments.reduce((sum, s) => sum + Math.max(1, s.x1 - s.x0), 0);
    let done = 0;
    // 楔形开口：固定视觉高度（不随跨度变扁）——开口过大显得笨重，过小像断线，
    // 8k 是实测的用户认可比例
    const opening = (fraction: number) => 8 * k * (e.hairpin === 'cresc' ? fraction : 1 - fraction);
    for (const s of segments) {
      const span = Math.max(1, s.x1 - s.x0);
      (lines[s.li].hairpins ??= []).push({ x0: s.x0, x1: s.x1, kind: e.hairpin, startOpen: opening(done / length), endOpen: opening((done + span) / length) });
      done += span;
    }
  }

  /*
   * 房子的括线——放在行循环**之后**统一算：房子经常跨行，收口那根 `:|`
   * 落在下一行时，逐行算只能画到行尾、尾巴就丢了（实测：宽 900 时第二间房
   * 只剩墙所在行一段，收口段整个没画出来）。
   *
   * 画法（用户提案 + 跨行）：
   *   - 一段 = 一个「同号连续标记」的房；横线画到段尾标记线**后面的第一根线**
   *     （标记线是它所罩小节的开头，罩到下一根线正好盖满这个小节）。
   *     未标记的后续小节不画线，但演奏仍隐式延续到 :| / 下一间房
   *   - 右端开合自动判断：那根线是 :| → 拉过去封闭右钩；否则开放
   *   - 跨行：墙所在行画到行尾（无右钩），中间行 / 收口行画延续段
   *     （从行首起、无左钩），收口行按开合决定要不要右钩
   *   - voltaOpen 手动强制开放
   */
  {
    /** 事件下标 → 它落在哪一行、什么位置 */
    const barPos = new Map<number, { li: number; x: number; w: number }>();
    lines.forEach((ln, li) => {
      for (const it of ln.items) {
        if (it.kind === 'barline') barPos.set(it.eventIndex, { li, x: it.x, w: it.w });
      }
    });
    /** 某行内容的右边界（房子跨行时横线画到这里为止） */
    const rightEdge = (li: number): number => {
      let r = padding;
      for (const it of lines[li].items) r = Math.max(r, it.x + it.w);
      return r;
    };

    for (const [wall, last] of voltaRunLast) {
      const wallBar = score.events[wall] as BarlineEvent;
      const numbers = wallBar.volta ?? [];
      const manualOpen = wallBar.voltaOpen ?? false;
      // 横线画到段尾标记线**后面的第一根线**（标记线是它所罩小节的开头，
      // 罩到下一根线正好盖满这个小节）。那根线是 :| 就拉过去封闭右钩，否则开放
      const nb = nextBarIdxOf(last);
      const closes =
        nb >= 0 && (score.events[nb] as BarlineEvent).repeat === 'end' && !manualOpen;
      const endIdx = nb >= 0 ? nb : last;
      const wpRaw = barPos.get(wall);
      if (!wpRaw) continue;
      // 换行记号优先于 volta 的断行规则（measureCuts：breakAfter → cut=i+1），
      // 房子线会被留在**上一行的行末**。此时房子内容全在下一行——墙段必须
      // 挪到下一行、从内容左缘（连谱号 / 声部名右边、第一个音符处）起笔，
      // 并照常画左竖钩（用户 2026-11-06 实测：横线悬在声部名上方且没竖线）
      const wallLine = lines[wpRaw.li];
      const wallAtLineEnd =
        wallLine.items[wallLine.items.length - 1]?.eventIndex === wall &&
        wpRaw.li + 1 < lines.length;
      // 括线在本行的起笔 x：**第一个音符**（用户 2026-11-06：即使行首有小节线 /
      // 拍号条目，横线也要从音符处向右画，不从连谱号左侧起）。多声部时坐标
      // 已含声部名 / 连谱号让位
      const firstNoteX = (li: number): number => {
        const ln = lines[li];
        const first = ln.items.find((it) => it.kind === 'note' || it.kind === 'rest') ?? ln.items[0];
        return first ? first.x : padding;
      };
      const wp = wallAtLineEnd
        ? { li: wpRaw.li + 1, x: firstNoteX(wpRaw.li + 1), w: 0 }
        : wpRaw;
      const ep = barPos.get(endIdx);
      const to = Math.max(wp.li, ep ? ep.li : wp.li);
      for (let li = wp.li; li <= to; li += 1) {
        const isWallSeg = li === wp.li;
        const isEndSeg = li === to;
        // 只有收口行（且真的封闭在 :| 上）才画右钩；其余一律开放
        const open = !(closes && isEndSeg);
        // 跨行延续段同样从本行第一个音符起笔，绝不用裸 padding——
        // 那会画到连谱号 / 声部名左边去
        const x0 = isWallSeg ? wp.x + wp.w / 2 : firstNoteX(li);
        const x1 = isEndSeg && ep ? ep.x + ep.w / 2 : rightEdge(li);
        if (x1 - x0 <= 10) continue;
        lines[li].voltas.push({
          x0,
          x1,
          numbers,
          ...(open ? { open: true } : {}),
          ...(isWallSeg ? {} : { cont: true }),
          // 开放段尾若是「非末遍房子」的跳回点（如 [1] 后面跟 [2]），标结构化 jump；
          // 封闭在真正 :| 上的房子不用标——那根线本身就是跳回记号。
          // 这个标记只进数据层，绘制层不再写「跳回」文字。
          ...(isEndSeg && open && houseJumps(wall, numbers) ? { jump: true } : {}),
        });
      }
    }
  }

  // 八度段跨行（GB/T 46845—2025 §6.2.6）：段起点在前面行、结束音在后面行时，
  // 中间每行**第一个段内音**打 octavaCont 续行标记（paint 在那里画「(8)」并让虚线重新起步）；
  // 结束音本身也在段内（]8 收在它后面），所以先标记再关段。
  // carried = 进入本行时就有上一行遗留的开放段——**起始行不打续标**：
  // 起点音后面的同一行段内音只是普通段内音，画 (8) 会落到第二个音头上（用户实测）。
  // 段不允许嵌套 / 交叉（解析与 setOctavaRange 都保证），open 里至多一段，用数组只是防御。
  {
    const open: { endId: string; kind: NonNullable<PlacedItem['octava']> }[] = [];
    for (const line of lines) {
      const carried = open.length > 0;
      let contMarked = false;
      for (const it of line.items) {
        if (it.kind !== 'note') continue;
        if (!it.octava && !contMarked && carried) {
          const seg = open[0]!;
          it.octavaCont = seg.kind;
          it.octavaContTo = seg.endId;
          contMarked = true;
        }
        if (it.octava && it.octavaTo) open.push({ endId: it.octavaTo, kind: it.octava });
        for (let si = open.length - 1; si >= 0; si -= 1) {
          if (open[si]!.endId === it.eventId) open.splice(si, 1);
        }
      }
    }
  }

  // 简谱逐行计算行带；显式行高、总谱预定位与五线谱维持原有统一行高。
  let rowsBottom = padTop + titleHeight;
  if (!opts.lineHeight && !opts.positions && !opts.staffPitchMode) {
    const boxesByEvent = new Map<string, HitBox[]>();
    for (const box of hitIndex) {
      const boxes = boxesByEvent.get(box.eventId) ?? [];
      boxes.push(box);
      boxesByEvent.set(box.eventId, boxes);
    }
    for (const line of lines) {
      const rowNotes = line.items.filter(it => it.kind === 'note');
      const rowVerses = Math.max(0, ...rowNotes.map(it => Math.max(
        ...(it.lyrics ?? []).map((word, i) => word ? i + 1 : 0),
        ...(byId.get(it.eventId)?.kind === 'note' ? (byId.get(it.eventId) as NoteEvent).lyricLinks ?? [] : []).map((link, i) => link ? i + 1 : 0), 0)));
      const hairpin = !!line.hairpins?.length || rowNotes.some(it => it.hairpin);
      const dynamic = rowNotes.some(it => it.dynamic);
      const lowBottom = Math.max(21, ...rowNotes.map(it => (it.octave ?? 0) < 0 ? 19 - (it.octave ?? 0) * 7 : 0));
      line.lyricYOff = Math.max(hairpin ? 74 * k : dynamic ? 54 * k : plainLyricOffset, lowBottom * k + lyricFont * .65);
      const up = Math.max(24, hasCue ? CUE_UP_NEED : 0,
        ...line.arcs.map(a => 38 + a.octaveUp * 7),
        line.tuplets.length ? 38 : 0,
        line.voltas.length ? 44 : 0,
        line.items.some(it => it.kind === 'jump' || it.breath || it.bpmAfter || it.patchAfter || it.unisonAfter || it.splitAfter) ? 54 : 0,
        ...rowNotes.map(it => (it.custom || it.tongue || it.fermata || it.staccato || it.techniques?.length || it.keyChange || it.octava || it.octavaCont)
          ? 54 + Math.max(0, it.octave ?? 0) * 7 : 17 + Math.max(0, it.octave ?? 0) * 7));
      const down = Math.max(21, hairpin ? 56 : dynamic ? 40 : 0,
        ...rowNotes.map(it => (it.octave ?? 0) < 0 ? 19 + -(it.octave ?? 0) * 7 : 0),
        rowVerses ? line.lyricYOff / k + ((rowVerses - 1) * lyricStep + lyricFont * .6) / k : 0);
      // 行间距增量（@lineGap）：负值把行带一路收到内容相交（相邻行允许轻微重叠），
      // 底是 MIN_ROW_BAND——再负行带就变负数，行序会倒、命中框也失效。
      const rowGap = Math.max(12 + lineGap, MIN_ROW_BAND - (up + down));
      const rowHeight = up + down + rowGap;
      // above 必须留在行带内（负 @lineGap 时上沿可以压进内容里，但不能越出行带）
      line.above = Math.max(0, Math.min(rowHeight, up + rowGap / 2)) * k;
      line.height = rowHeight * k;
      if (line.index === 0 && title && !hasCue && !line.voltas.length && !rowNotes.some(it => it.tongue || it.fermata || it.custom || it.techniques?.length || it.octava)) {
        const titleBottom = Math.max(title.subY + lyricFont * .6, title.tempoY + lyricFont * .6,
          title.rightLines.length ? title.colY + 4 + (title.rightLines.length - 1) * title.rowH + lyricFont * .6 : 0);
        const baseline = Math.max(title.y + notationDigitInkHeight(fontSize) * 9.17, titleBottom + notationDigitInkHeight(fontSize) * 2.2 + 4 * k);
        const oldAbove = line.above;
        line.above = Math.min(oldAbove, baseline - titleBottom - 4 * k);
        line.height += line.above - oldAbove;
        rowsBottom = baseline - line.above;
        title.height = baseline - padTop - oldAbove;
      }
      const oldY = line.y;
      line.y = rowsBottom + line.above;
      for (const it of line.items) for (const box of boxesByEvent.get(it.eventId) ?? []) {
        if (box.h === lineHeight) { box.y = rowsBottom; box.h = line.height; }
        else box.y += line.y - oldY;
      }
      rowsBottom += line.height;
    }
  } else rowsBottom += lines.length * lineHeight;
  addPlaybackAnchors(lines, glyph);
  const lyricLines = projectLyricLines(score.events, lines.map(line => ({
    left: line.items[0]?.x ?? padding,
    right: Math.max(padding, ...line.items.map(it => it.x + it.w)),
    notes: line.items.filter(it => it.kind === 'note').map(it => {
      // 与 paint 画歌词、drawGlyph 画数字、五线谱 staff.ts 共用同一个数字字形中心，
      // 且歌词是居中排版（不是左对齐），延长线 / 连字符的起止才跟文字对得上。
      return { id: it.eventId, x: noteDigitCenter(it, glyph),
        widths: (it.lyrics ?? []).map(word => lyricTextWidth(word, lyricFont)),
        offsets: (it.lyrics ?? []).map(word => lyricTextOffset(word, lyricFont)) };
    }),
  })), lyricFont);
  lines.forEach((line, i) => { if (lyricLines[i].length) line.lyricLines = lyricLines[i]; });
  if (score.part?.lyricColors?.some((c) => c)) lines.forEach((line) => { line.lyricColors = score.part!.lyricColors; });
  const cues = placeCueStaves(score, { lines, lineHeight, unit, fontSize });
  return {
    lines,
    unit,
    lineHeight,
    glyph,
    hitIndex,
    title,
    width: opts.contentWidth,
    height: rowsBottom + padBottom,
    naturalWidth: naturalMax,
    ...(cues.length ? { cues } : {}),
  };
}

/**
 * 小字谱（ossia）排布：把每条 cue 的迷你排版行线性映射到锚定小节的
 * 水平范围上，画在锚行行带顶部。cue 行依次对应锚定范围内的第 1、2…行
 * （锚定跨行时 cue 也分段跟随）；cue 行数多于锚行时多余的不画。
 */
/**
 * 音符**数字字形**的中心横坐标，与 paint.drawGlyph 的 `gx + gw/2` 同口径：
 * `gx = it.x + glyph.pad + accW + graceInk`（变音记号 / 前倚音把数字整体推右）。
 * 不能用 `it.x + it.w/2`：格子宽度按时值和增时线撑开，中心会落到数字右侧的
 * 延音线上——小字谱黄色三角指偏就是这么来的（用户实测）。
 */
export function noteDigitCenter(it: PlacedItem, g: GlyphMetrics = GLYPH): number {
  return it.x + g.pad + (it.accW ?? 0) + (it.graceInk ?? 0) + g.nominalWidth / 2;
}

export function placeCueStaves(
  score: Score,
  ctx: { lines: LayoutLine[]; lineHeight: number; unit: number; fontSize: number },
): PlacedCue[] {
  const cues = (score.cues ?? []).filter((c) => c.events?.length);
  if (!cues.length) return [];
  const out: PlacedCue[] = [];
  const g = deriveGlyph(ctx.fontSize);
  for (const cue of cues) {
    // 锚定两种：音符 id（0.4.41 界面录入，从锚音符的 x 起画）或小节起止（文本写法）
    let rows: { line: LayoutLine; x0: number; x1: number; anchorX: number; anchorY: number; anchorItem?: PlacedItem }[] = [];
    if (cue.anchorId) {
      const line = ctx.lines.find((ln) => ln.items.some((it) => it.eventId === cue.anchorId));
      const item = line?.items.find((it) => it.eventId === cue.anchorId);
      if (line && item) {
        const x1 = line.items[line.items.length - 1];
        rows.push({ line, x0: item.x, x1: x1.x + x1.w,
          anchorX: noteDigitCenter(item, g), anchorY: line.y, anchorItem: item });
      }
    } else {
      // 锚行收集：行内小节集合（barline.measure，与 measureAt 同口径）与锚范围有交集的行
      for (const line of ctx.lines) {
        const bars = line.items.filter((it): it is PlacedItem & { measure: number } =>
          it.kind === 'barline' && it.measure !== undefined);
        const inRange = bars.filter((b) => b.measure >= (cue.anchorStart ?? 1) && b.measure <= (cue.anchorEnd ?? cue.anchorStart ?? 1));
        if (!inRange.length) continue;
        const firstM = Math.min(...inRange.map((b) => b.measure));
        const prev = bars.find((b) => b.measure === firstM - 1);
        const lastBar = inRange.reduce((a, b) => (b.measure > a.measure ? b : a));
        const x0 = prev ? prev.x + prev.w : line.items[0]?.x ?? 0;
        // 文本锚没有音符 id：指示三角落在锚段左界后的第一颗音的**数字正下方**。
        // 多小节休止 / 隐藏休止 / 小节反复号都不画数字字形，跳过它们免得三角指空。
        const firstNote = line.items.filter((it) => (it.kind === 'note' || it.kind === 'rest')
          && !it.hidden && !it.multibar && !it.multibarCont && !it.repeatBar && it.x + it.w >= x0)
          .reduce<PlacedItem | undefined>((a, b) => (!a || b.x < a.x ? b : a), undefined);
        rows.push({
          line,
          // 锚段左边界 = 前一小节线右缘（第 1 小节或行首没有前线时用行首）
          x0,
          x1: lastBar.x + lastBar.w,
          anchorX: firstNote ? noteDigitCenter(firstNote, g) : x0,
          anchorY: line.y,
          ...(firstNote ? { anchorItem: firstNote } : {}),
        });
      }
    }
    if (!rows.length) continue;
    // 迷你排版：contentWidth 给足（单行不折行），字号约主谱 0.62 倍
    const cueFont = Math.max(12, ctx.fontSize * 0.62);
    const mini = layoutScore(
      { version: 2, meta: { ...score.meta, title: '', sub: '', notes: [] }, events: cue.events!, groups: cue.groups ?? [] },
      { contentWidth: 1_000_000, fitWidth: true, showTitle: false, padding: 0, rightPadding: 0, justify: false, fontSize: cueFont, unit: ctx.unit * 0.62 },
    );
    // 小字谱一律按「主谱基线 + 固定上方净空」定位，不按锚音符标记分叉，也不随行带下伸漂移。
    // 旧版按「锚音符有没有上方标记（连线 / 技法 / 倚音…）」分叉：有标记走行带顶、
    // 没有就贴到主音数字上方（tightY）。同一份谱只是有没有连线，小字谱就一远一近
    // （用户实测：无连线时几乎压在主音上）；而且锚在声部 2+ 时 score.events 里
    // 找不到锚音符，也会误判成「无标记」而贴下去。
    // 改成一律贴行带顶后又暴露新问题：行带半高取 max(上伸, 下伸)，两段歌词 / 力度 /
    // @lineGap 把下伸撑大，小字谱就跟着行带顶越抬越高（实测两行歌词时间距 44px→80px）。
    // 所以定位只用 CUE_UP_NEED 这么大的「上半行带」，多出来的高度留给上一行的歌词。
    for (let ri = 0; ri < Math.min(rows.length, mini.lines.length); ri += 1) {
      const row = rows[ri];
      const items = mini.lines[ri].items.filter((it) => it.kind === 'note' || it.kind === 'rest' || it.kind === 'barline');
      if (!items.length) continue;
      const cx0 = items[0].x;
      const cx1 = items[items.length - 1].x + items[items.length - 1].w;
      // 拉伸/压缩到可用宽度：压缩下限 0.5（再窄宁可右溢也不挤成一团）；
      // 拉伸上限 1.3（与主谱 justify 平衡口径一致——短 cue 不硬拉满整行）
      const avail = row.x1 - row.x0;
      const natural = cx1 - cx0;
      const ratio = avail / Math.max(1, natural);
      const scale = natural >= avail ? Math.max(0.5, ratio) : Math.min(ratio, 1.3);
      const mapX = (x: number) => row.x0 + (x - cx0) * scale;
      // 迷你排版里的**绝对横坐标**必须跟着 items 一起映射，只改 x / w 不够：
      // dashXs 是增时线中心（drawGlyph 直接拿它画线），playXs 是播放定位点。
      // 漏掉 dashXs 时 3--- 的数字跟着小字谱走，--- 却留在迷你坐标（≈画布最左），
      // 看起来就像增时线画到前面去了（用户实测）。
      const mapped = items.map((it) => ({
        ...it,
        x: mapX(it.x),
        w: it.w * scale,
        ...(it.dashXs ? { dashXs: it.dashXs.map(mapX) } : {}),
        ...(it.playXs ? { playXs: it.playXs.map((p) => ({ ...p, x: mapX(p.x) })) } : {}),
      }));
      // 减时线段随 items 一起缩放平移（不画的话插入主谱后八分/十六分没有下划线）
      const beams = mini.lines[ri].beams.map((b) => ({
        ...b,
        x0: mapX(b.x0),
        x1: mapX(b.x1),
      }));
      const ck = cueFont / 21;
      const k = ctx.fontSize / 21;
      // 上半行带只按「小字谱自身需要的净空」算：下伸（歌词 / 力度 / 渐变 / @lineGap）
      // 撑高行带时不参与定位；行带比它还矮时（五线谱模式、显式 lineHeight、负 @lineGap）
      // 退回真正的行带顶，墨顶才不会越过行带、压住上一行内容。
      const bandHalf = Math.min(row.line.above ?? ctx.lineHeight / 2, (CUE_UP_NEED + 4) * k);
      // 行带顶 + 小字谱自身上伸（≈21ck）再留 4px：墨顶刚好落在行带内，
      // 也不挤主谱的上方标记。带低八度点的小字谱下伸深，再抬高 2k 留净空——
      // 位置只由上方净空决定，不随锚音符标记有无、也不随歌词行数跳动。
      const hasLowDots = cue.events!.some((e) => e.kind === 'note' && (e as { octave?: number }).octave !== undefined && (e as { octave: number }).octave < 0);
      const looseY = row.line.y - bandHalf + 22 * ck + 4 - (hasLowDots ? 2 * k : 0);
      const leftEdge = Math.min(row.x0, mapped[0]?.x ?? row.x0);
      const rightEdge = Math.max(...mapped.map((it) => it.x + it.w), leftEdge);
      out.push({
        lineIndex: row.line.index,
        ...(cue.name ? { name: cue.name } : {}),
        y: looseY,
        nameX: row.x0,
        items: mapped,
        beams,
        glyph: mini.glyph,
        cueId: cue.id,
        ...(cue.anchorId ? { anchorId: cue.anchorId } : {}),
        anchorX: row.anchorX,
        anchorY: row.anchorY,
        ...(row.anchorItem ? { anchorItem: row.anchorItem } : {}),
        hit: {
          x0: leftEdge - 8 * ck,
          y0: looseY - cueFont * 0.9,
          x1: rightEdge + 8 * ck,
          y1: looseY + cueFont * 1.3, // 减时线画在基线下方
        },
      });
    }
  }
  return out;
}

/**
 * 小字谱命中（画布双击编辑用）。小字谱不在 hitIndex 里——它的 item.eventId
 * 属于小谱自己的事件，不是 score.events 下标，不能走 pickAt 的索引回查。
 * 命中盒由 placeCueStaves 按墨迹范围填好；调用方须在 pickAt 之前判它。
 */
export function pickCueAt(layout: LayoutResult, x: number, y: number): PlacedCue | null {
  // 同一渲染行可以有好几条小字谱段，命中盒会互相压住（OCR 分段后常见）。
  // 取离点击点最近的那条：直接 return 第一个命中会让后段永远打不开编辑弹窗。
  let best: PlacedCue | null = null;
  let bestDist = Infinity;
  for (const cue of layout.cues ?? []) {
    const h = cue.hit;
    if (!h || x < h.x0 || x > h.x1 || y < h.y0 || y > h.y1) continue;
    const d = Math.abs(x - (h.x0 + h.x1) / 2) + Math.abs(y - (h.y0 + h.y1) / 2);
    if (d < bestDist) { bestDist = d; best = cue; }
  }
  return best;
}

/**
 * 插入点坐标（坐标属于 layout 层，paint 只负责画）。
 *
 * 取缝隙两侧「已经画出来的记号」的中点，而不是按下一项的左缘减几个像素：
 * 小节线的竖线画在自己格子的正中，按下一项左缘算偏移的话，
 * 插入点会正好压在那条竖线上（实测只差 1px），两者糊成一团，
 * 看不出光标到底在哪。
 */
export function caretAt(
  layout: LayoutResult,
  cursor: number,
): { x: number; y: number } | null {
  const g = layout.glyph;
  for (const line of layout.lines) {
    const k = line.items.findIndex((it) => it.eventIndex === cursor);
    if (k < 0) continue;

    // 力度记号的墨迹在谱行下方，不占插入点所在的高度带，算边界时要跳过——
    // 否则 `5 mf |` 里那个力度记号会把插入点挤到贴着竖线
    const prev = neighborInBand(line.items, k - 1, -1);
    const next = neighborInBand(line.items, k, 1);

    const prevEdge = prev
      ? prev.kind === 'barline'
        ? prev.x + prev.w / 2
        : clusterRight(prev, g)
      : null;
    const nextEdge = next
      ? next.kind === 'barline'
        ? next.x + next.w / 2
        : clusterLeft(next, g)
      : null;

    if (prevEdge === null && nextEdge === null) {
      return { x: line.items[0]?.x ?? 40, y: line.y };
    }
    if (prevEdge === null) return { x: nextEdge! - g.caretTail, y: line.y };
    if (nextEdge === null) return { x: prevEdge + g.caretTail, y: line.y };
    return { x: (prevEdge + nextEdge) / 2, y: line.y };
  }

  // 光标在谱末：贴在**最后一个有记号的行**的末尾。
  // 多声部里本声部结束后的那些系统，该声部行是空的（没有 item），
  // 直接取最后一行会把光标画到整曲最后一行的声部名左边（用户实测）。
  const last = [...layout.lines].reverse().find((line) => line.items.length > 0)
    ?? layout.lines[layout.lines.length - 1];
  if (!last) return null;
  const lastItem = last.items[last.items.length - 1];
  if (!lastItem) return { x: 40, y: last.y };
  const edge =
    lastItem.kind === 'barline' ? lastItem.x + lastItem.w / 2 : clusterRight(lastItem, g);
  return { x: edge + g.caretTail, y: last.y };
}

/**
 * 一个音符**整个字形簇**在格子里的左右缘：变音记号 + 前倚音 + 数字 + 附点 /
 * 增时线 + 后倚音。
 *
 * 插入点必须按簇算，不能按数字算：前倚音画在数字左边，插入点若按数字左缘
 * 算就会落到倚音小音符上（实测踩到过）；后倚音画在数字右边，簇的右缘也要跟着它。
 */
function clusterLeft(it: PlacedItem, g: GlyphMetrics): number {
  return it.x + g.pad;
}

function clusterRight(it: PlacedItem, g: GlyphMetrics): number {
  // 后倚音右对齐到格内（与绘制层的 5px 内缩一致，随字号缩放）
  if (it.graceAfter?.length) return it.x + it.w - 5 * (g.fontSize / 21);
  // 其余与 clusterSpan 同口径：增时线按真实横坐标（dashXs）算右缘——
  // 长音（6--）的增时线摊满整个格子，只算到数字右侧固定 22px 的话，
  // 插入光标会画进增时线中间（用户实测）
  const s = clusterSpan(it, g.nominalWidth, g);
  return s.x + s.w;
}

/** 从 from 起按 dir 找最近的、墨迹落在谱行高度带里的记号 */
function neighborInBand(
  items: PlacedItem[],
  from: number,
  dir: 1 | -1,
): PlacedItem | null {
  for (let i = from; i >= 0 && i < items.length; i += dir) {
    const it = items[i];
    if (it.kind !== 'directive') return it;
  }
  return null;
}

/** 一次命中的结果 */
export interface LayoutPick {
  index: number;
  partId?: string;
  /** over = 点在字形上（方块，输入替换）；insert = 点在空隙里（I 形，输入插入） */
  mode: 'over' | 'insert';
  /** 缝隙下标；over 模式下 events[cursor-1] 就是被选中的音 */
  cursor: number;
}

/** 配对用的「谱面开头」虚拟靶标 id——不是真实事件 id */
export const SCORE_START_ID = '__scoreStart__';

/**
 * 谱面开头那根**虚拟线**的位置，只在**对轨配对**时存在。
 *
 * 简谱开头不画小节线（小节线是分隔记号、不是边界记号），但绑定需要一个
 * 跟「谱面第 0 拍」对应的靶标：否则点了音频最前面的节奏点，谱面上却没有
 * 可以点的东西——总不能为它单开一个按钮，那跟点线绑就是两套交互了。
 * 所以画一个和小节线同款的靶标，点它 = 绑定第 0 拍；它不写进谱面、不参与排版。
 */
export function scoreStartTarget(
  layout: LayoutResult,
): { x: number; y: number; half: number } | null {
  const ln = layout.lines[0];
  if (!ln) return null;
  const first = ln.items[0];
  return { x: (first?.x ?? 0) - 6, y: ln.y, half: layout.glyph.barHalf };
}

/** 点是否落在开头靶标上（它在谱面最左边缘、没有宽度，容差给得比小节线宽） */
export function hitScoreStart(layout: LayoutResult, x: number, y: number): boolean {
  const t = scoreStartTarget(layout);
  if (!t) return false;
  return Math.abs(x - t.x) <= 9 && Math.abs(y - t.y) <= t.half + 8;
}

/**
 * 命中测试：点在音符字形上 → over；点在字形之外的空隙 → insert。
 * 感知区只覆盖字形墨迹，剩下的空白全部让给插入，音符之间的缝才点得进去。
 */
export function pickAt(layout: LayoutResult, x: number, y: number): LayoutPick | null {
  const pick = pickSingleAt(layout, x, y);
  if (!pick) return null;
  // pick 自己带了声部（多点声部连谱号 / 跨声部小节线时已解析到首声部）就认它——
  // 用最近事件反推会把焦点落到别的声部的音上，选中的线就丢了
  if (pick.partId) return pick;
  const id = hitTest(layout, x, y);
  const partId = layout.lines.find((line) => line.items.some((it) => it.eventId === id))?.partId;
  return partId ? { ...pick, partId } : pick;
}

function pickSingleAt(layout: LayoutResult, x: number, y: number): LayoutPick | null {
  const k = layout.glyph.fontSize / 21;

  /**
   * 首声部 id（多声部时）。小节线的结构属性——拍号、反复、房子——由它控制，
   * 其余声部在面板上只读（canEditConductor 门）；谱中换音色是声部私有的。
   */
  const firstPartId = layout.lines.find((ln) => ln.partId)?.partId;

  // 多声部连谱号（行首那条竖线，含它右侧的细竖线）与行首拍号：
  // 点它们 = 选中**行前那根小节线**（layout 已记录 leadingBarlineIndex）。
  // 归属首声部（属性归它管），焦点才不会落到别的声部的音上。
  const pickLeadingBarline = (line: LayoutLine): LayoutPick | null => {
    // 必须取**首声部那一行**的行前小节线：各声部的事件序列各自编号，
    // 拿二声部的下标去首声部找会指到别的音上
    const src = firstPartId
      ? (layout.lines.find((ln) => ln.partId === firstPartId && ln.system === line.system) ?? line)
      : line;
    if (src.leadingBarlineIndex === undefined || src.leadingBarlineIndex < 0) return null;
    return {
      index: src.leadingBarlineIndex,
      mode: 'over',
      cursor: src.leadingBarlineIndex + 1,
      ...(src.partId ? { partId: src.partId } : {}),
    };
  };
  for (const s of layout.systems ?? []) {
    if (x < s.bracketX - 8 * k || x > s.bracketX + 14 * k) continue;
    if (y < s.top || y > s.bottom) continue;
    const line = layout.lines.find(
      (ln) => Math.abs(y - ln.y) <= layout.lineHeight / 2 && ln.index >= s.from && ln.index < s.to,
    );
    if (!line) continue;
    // 谱头（第一行）前面没有小节线：点连谱号不做事，也不落到任何音符上
    if (line.leadingBarlineIndex === undefined) return null;
    const hit = pickLeadingBarline(line);
    if (hit) return hit;
  }
  for (const line of layout.lines) {
    if (!line.leadingMeter) continue;
    if (Math.abs(x - line.leadingMeter.x) <= 12 * k && Math.abs(y - line.y) <= 22 * k) {
      const hit = pickLeadingBarline(line);
      if (hit) return hit;
    }
  }

  // 变拍号与所属小节线共用编辑设置，数字墨迹也可直接选中。
  for (const line of layout.lines) for (const it of line.items) {
    if (it.kind !== 'barline' || !it.beatAfter) continue;
    const meterX = it.x + it.w / 2 + 14 * k;
    if (Math.abs(x - meterX) <= 10 * k && Math.abs(y - line.y) <= 20 * k) {
      return { index: it.eventIndex, mode: 'over', cursor: it.eventIndex + 1 };
    }
  }
  // 总谱里某个声部**整首都是空的**（新建空白谱后马上新增第二声部时用户实测）：
  // 该声部的行没有命中盒，hitTest 的跨声部最近邻会抓到别的声部覆盖整行的
  // 插入盒（x 从 -1e4 到 1e4），于是点它的行带永远选中别的声部、空声部
  // 无法编辑。只在「总谱 + 该声部全谱无任何 item」这个窄条件下接管；
  // 有声部的谱（含提前结束的短声部）完全沿用原有命中逻辑。
  if (layout.systems) {
    const half = layout.lineHeight / 2;
    const band = layout.lines.find((ln) => ln.partId
      && y >= ln.y - (ln.above ?? half)
      && y < ln.y - (ln.above ?? half) + (ln.height ?? layout.lineHeight));
    if (band?.partId && !layout.lines.some((ln) => ln.partId === band.partId && ln.items.length > 0)) {
      return { index: 0, mode: 'insert', cursor: 0, partId: band.partId };
    }
  }
  const id = hitTest(layout, x, y);
  if (!id) return null;

  for (const line of layout.lines) {
    const it = line.items.find((i) => i.eventId === id);
    if (!it) continue;

    if (it.kind === 'barline') {
      // 点竖线 = **选中这条线**（反复 / 终止线 / 房子都是它的属性，点它才能改）。
      // 多声部：**点到哪根就选中哪根**（0.4.23）——谱中换音色（patchAfter）是
      // 声部私有的，必须能选中自己声部的线才改得了；拍号 / 反复 / 房子这些
      // 首声部专属属性，面板对非首声部本来就只给提示不给控件（canEditConductor），
      // 所以不再需要「映射回首声部」。早先映射是音色还全局同步时代的产物。
      // 线的两侧留作插入点：只有正中那一小条是「选线」，免得想插音却选中了线。
      // 插入时必须留在**被点击的声部**：不能被指挥映射拽到首声部——
      // 否则在圆号末尾的空小节后点一下，光标会跳进小号声部（用户实测）。
      const mid = it.x + it.w / 2;
      if (x >= mid - 5 && x <= mid + 5) {
        return {
          index: it.eventIndex,
          mode: 'over',
          cursor: it.eventIndex + 1,
          ...(line.partId ? { partId: line.partId } : {}),
        };
      }
      return {
        index: it.eventIndex,
        mode: 'insert',
        cursor: x < mid ? it.eventIndex : it.eventIndex + 1,
        ...(line.partId ? { partId: line.partId } : {}),
      };
    }

    if (it.kind !== 'note' && it.kind !== 'rest') {
      // 力度等没有字形的记号：按左右半边决定插在它前面还是后面
      return {
        index: it.eventIndex,
        mode: 'insert',
        cursor: x < it.x + it.w / 2 ? it.eventIndex : it.eventIndex + 1,
      };
    }

    // 墨迹范围同样要加上变音记号与前倚音的位移（绘制层就是这么摆的）
    const span = clusterSpan(it, layout.glyph.nominalWidth, layout.glyph);
    const x0 = span.x;
    const x1 = span.x + span.w;
    if (x >= x0 && x <= x1) {
      return { index: it.eventIndex, mode: 'over', cursor: it.eventIndex + 1 };
    }
    return {
      index: it.eventIndex,
      mode: 'insert',
      cursor: x < x0 ? it.eventIndex : it.eventIndex + 1,
    };
  }
  return null;
}

function trimNum(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/**
 * 命中测试：用 layout 坐标反向查表，不依赖 DOM 事件（§7.1）。
 * 先做包含判断；落在行间空隙（比如拖拽时）再退回最近邻，
 * 保证拖拽过程中不会因为没有命中而卡住。
 */
export function hitTest(layout: LayoutResult, x: number, y: number): string | null {
  for (const b of layout.hitIndex) {
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b.eventId;
  }

  let best: HitBox | null = null;
  let bestScore = Infinity;
  for (const b of layout.hitIndex) {
    const dy = y < b.y ? b.y - y : y > b.y + b.h ? y - (b.y + b.h) : 0;
    const dx = x < b.x ? b.x - x : x > b.x + b.w ? x - (b.x + b.w) : 0;
    const score = dy * 1000 + dx; // 先按行收敛，再按列
    if (score < bestScore) {
      bestScore = score;
      best = b;
    }
  }
  return best ? best.eventId : null;
}
