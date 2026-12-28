/** 导出相关测试（纯计算部分，不需要 canvas） */
import { planPages, A4_PT } from '../src/v2/export/pdf';
import { a4Geometry, planExport, safeFileName } from '../src/v2/export/tasks';
import { isInkPixel } from '../src/v2/export/render';
import { videoGeometry, VIDEO_RATIOS as RATIOS, videoCanvasSize as canvasSize } from '../src/v2/export/video';
import { estimateBitrate, planCodecs } from '../src/v2/export/encode';
import { mixStems, peakOf, synthNotes, type PcmSource } from '../src/v2/export/mix';


import { parseDsl } from '../src/v2/dsl';
import { expandScore } from '../src/v2/expand';
import { buildTimeline, timelineTicks } from '../src/v2/timeline';
import { constantTempo } from '../src/v2/tempo';
import type { LayoutResult } from '../src/v2/layout';
import { lineTickRanges, recordSeconds, scrollTargetY, type VideoRatio } from '../src/v2/export/video';
import { buildStrip, SYSTEM_GAP, scrollTargetX, stripTickRanges } from '../src/v2/export/strip';
import { layoutScore } from '../src/v2/layout';
import { TICKS_PER_BEAT } from '../src/v2/ticks';

let failed = 0;
function check(name: string, ok: boolean, extra = ''): void {
  if (ok) console.log(`  ok  ${name}`);
  else {
    failed += 1;
    console.log(`  XX  ${name}${extra ? ' — ' + extra : ''}`);
  }
}

console.log('[导出 · 分页]');
{
  // 30 行、行高 86、每页能放 7 行（带高 700）
  const ys = Array.from({ length: 30 }, (_, i) => 50 + i * 86);
  const band = { top: 0, bottom: 700 };
  const pages = planPages(ys, 86, band, band);
  const flat = pages.flatMap((p) => ys.slice(p.from, p.to));
  check('分页后总行数不变', flat.length === ys.length, `${flat.length} / ${ys.length}`);
  check('分页不重不漏且顺序正确', flat.every((y, i) => y === ys[i]));
  check('首页确实装不下 30 行', pages.length > 1, `${pages.length} 页`);
  check(
    '换页后首行上沿精确落在带顶',
    pages
      .slice(1)
      .every((p) => Math.abs(ys[p.from]! - p.offset - 86 / 2 - 6 - band.top) < 0.001),
    JSON.stringify(pages.slice(1, 3)),
  );
  check(
    '每页末行都在带底之上',
    pages.every((p) => ys[p.to - 1]! - p.offset + 86 / 2 + 6 <= band.bottom + 0.001),
    JSON.stringify(pages.map((p) => [ys[p.from], ys[p.to - 1], p.offset])),
  );
  check(
    '每页首行不会伸到页边之上',
    pages.slice(1).every((p) => ys[p.from]! - p.offset - 86 / 2 - 6 >= band.top - 0.001),
  );

  // 单行就高过整页：不能开空白页，也不能死循环
  const tall = planPages([40, 3000], 86, band, band);
  check('单行高过整页时不产生空白页', tall.every((p) => p.to > p.from), JSON.stringify(tall));
  check('高行也被收了进去', tall.reduce((n, p) => n + (p.to - p.from), 0) === 2);
  check('空谱面不产生页', planPages([], 86, band, band).length === 0);
}

console.log('[导出 · 谱面切页]');
{
  // 新净空隙口径下四小节能排进一页宽，改成十二小节确保真的排出多行
  const bars = Array.from({ length: 12 }, (_, i) => i % 2 ? '5 6 5 6' : '1 2 3 4').join(' | ');
  const score = parseDsl(`@beat 4/4\n\n${bars} ||\n`).score!;
  const geo = a4Geometry(false, 150, 1.55);
  check('A4 纵向比例正确', Math.abs(geo.pageW / geo.pageH - A4_PT.w / A4_PT.h) < 0.01);
  check('A4 横向宽高互换', a4Geometry(true, 150, 1.55).pageW === geo.pageH);
  const { layout, plans } = planExport(score, geo, true);
  check('排出多行', layout.lines.length > 1, `${layout.lines.length} 行`);
  const covered = plans.flatMap((p) => Array.from({ length: p.to - p.from }, (_, i) => p.from + i));
  check(
    '切页覆盖每一行且不重复',
    covered.length === layout.lines.length && covered.every((v, i) => v === i),
    `${covered.length} / ${layout.lines.length}`,
  );
  check('首页偏移非负（标题不会被推到页外）', plans.length > 0 && plans[0]!.offset >= 0);
  // 字号缩放越大，每页行数越少 → 页数变多
  const small = planExport(score, a4Geometry(false, 150, 1.2), true).plans.length;
  const big = planExport(score, a4Geometry(false, 150, 2.2), true).plans.length;
  check('字号越大页数越多', big >= small, `${small} → ${big}`);
}

console.log('[导出 · 17 连音密集小节分页]');
{
  const notes17 = Array.from({ length: 17 }, (_, i) => String((i % 7) + 1)).join(' ');
  const measures = Array.from({ length: 8 }, () => `<17:1 ${notes17}> 0--`).join(' | ');
  const score = parseDsl(`@format 3\n@beat 4/4\n\n${measures} ||\n`).score!;
  const geo = a4Geometry(false, 150, 1.55);
  const { layout, plans } = planExport(score, geo, true);
  check('17 连音密集小节排出多行且标号齐全', layout.lines.length > 1
    && layout.lines.flatMap((ln) => ln.tuplets).filter((t) => t.text === '17').length === 8,
    `${layout.lines.length} 行 / ${layout.lines.flatMap((ln) => ln.tuplets).length} 标号`);
  const items = layout.lines.flatMap((ln) => ln.items);
  check('分页排版坐标均为有限值', items.every((it) => Number.isFinite(it.x) && Number.isFinite(it.w) && it.w > 0));
  const covered = plans.flatMap((p) => Array.from({ length: p.to - p.from }, (_, i) => p.from + i));
  check('分页覆盖所有行且不重复', covered.length === layout.lines.length && covered.every((v, i) => v === i),
    `${covered.length} / ${layout.lines.length}`);
  check('每页首行落在版心内', plans.every((p) => Number.isFinite(p.offset)));
}

console.log('[导出 · 视频比例]');
{
  // 九档比例：竖屏短边=宽，横屏短边=高，方形两边相等（短边 1080）
  const cases: [VideoRatio, number, number][] = [
    ['r9x16', 1080, 1080, 1920],
    ['r16x9', 1080, 1920, 1080],
    ['r16x10', 1080, 1728, 1080],
    ['r10x16', 1080, 1080, 1728],
    ['r4x3', 1080, 1440, 1080],
    ['r3x4', 1080, 1080, 1440],
    ['r3x2', 1080, 1620, 1080],
    ['r2x3', 1080, 1080, 1620],
    ['r1x1', 1080, 1080, 1080],
  ];
  check(
    '九档比例的画布尺寸都对',
    cases.every(([r, side, w, h]) => {
      const s = canvasSize(r, side);
      return s.w === w && s.h === h;
    }),
    JSON.stringify(cases.map(([r, s]) => [r, canvasSize(r, s)])),
  );
  check(
    '宽高都是偶数（H.264 要求）',
    RATIOS.every((r) =>
      [720, 1080, 1440].every((s) => {
        const c = canvasSize(r.id, s);
        return c.w % 2 === 0 && c.h % 2 === 0;
      }),
    ),
  );

  // 编码协商：mp4 优先，声音必须跟容器配套（mp4+AAC / webm+Opus）
  const all = { avc: true, aac: true, vp9: true, vp8: true, opus: true };
  check('全都有 → mp4 + avc + aac', JSON.stringify(planCodecs(all, true)) === JSON.stringify({ container: 'mp4', video: 'avc', audio: 'aac' }), JSON.stringify(planCodecs(all, true)));
  check('无声时也要 mp4（avc + 无音轨）', planCodecs(all, false)?.audio === null);
  check('没有 aac → 退 webm + opus', JSON.stringify(planCodecs({ ...all, aac: false }, true)) === JSON.stringify({ container: 'webm', video: 'vp9', audio: 'opus' }));
  check('只有 vp8 → webm 仍可用', planCodecs({ avc: false, aac: false, vp9: false, vp8: true, opus: true }, true)?.video === 'vp8');
  check('无声 + 只有 vp8 → webm 无音轨', planCodecs({ avc: false, aac: false, vp9: false, vp8: true, opus: false }, false)?.container === 'webm');
  check('要声音但只剩「有画面没声音」的组合 → 明确失败', planCodecs({ avc: true, aac: false, vp9: true, vp8: true, opus: false }, true) === null);
  check('什么都没有 → null', planCodecs({ avc: false, aac: false, vp9: false, vp8: false, opus: false }, false) === null);
  check('码率随分辨率上升', estimateBitrate(1920, 1080, 30) > estimateBitrate(640, 360, 30));
  check('码率有上下限', estimateBitrate(320, 240, 15) >= 1.5e6 && estimateBitrate(7680, 4320, 60) <= 16e6);

  const vg = videoGeometry('r9x16', 1080);
  check('视频版面按画布尺寸给', vg.geo.pageW === 1080 && vg.geo.pageH === 1920);
  check('视频字号随短边放大', vg.geo.scale > 1.9 && vg.geo.scale < 2.3, String(vg.geo.scale));
  check('文件名去掉非法字符', safeFileName('灰姑娘/复:印') === '灰姑娘_复_印', safeFileName('灰姑娘/复:印'));
}

console.log('[导出 · 滚动跟随]');
{
  // 假版面：3 行，行距 86
  const layout = {
    lines: [
      { y: 50, items: [{ eventId: 'a' }] },
      { y: 136, items: [{ eventId: 'b' }] },
      { y: 222, items: [{ eventId: 'c' }] },
    ],
  } as unknown as LayoutResult;
  const timeline = [
    { eventId: 'a', startTick: 0, endTick: 100, midi: 60 },
    { eventId: 'b', startTick: 100, endTick: 200, midi: 62 },
    { eventId: 'c', startTick: 200, endTick: 300, midi: 64 },
  ] as never;
  const ranges = lineTickRanges(layout, timeline);
  check('三行都映射到时间区间', ranges.length === 3, JSON.stringify(ranges));
  check('区间首尾相接不留缝', ranges[0]!.from === 0 && ranges[1]!.from === 100 && ranges[2]!.to === 300);

  const h = 200;
  check('开头不滚（内容还没超过屏高）', scrollTargetY(ranges, 0, 1, h, 86) === 0);
  check('第二行滚到屏上 38% 处', Math.abs(scrollTargetY(ranges, 100, 1, h, 86) - 60) < 0.01);
  // 本行前 60% 停住，后 40% smoothstep 滑向下一行——
  // 旧版「匀速爬半行 + 换行瞬间跳剩下半行」在多声部（一行很高）会突然大跳
  const mid = scrollTargetY(ranges, 130, 1, h, 86); // p=0.3 → 停在本行
  check('行内前段停在本行', mid === 60, String(mid));
  const late = scrollTargetY(ranges, 180, 1, h, 86); // p=0.8 → 滑过一半
  check('行尾平滑滑向下一行', late > 60 && late < 146, String(late));
  const justBefore = scrollTargetY(ranges, 199.9, 1, h, 86);
  const atNext = scrollTargetY(ranges, 200, 1, h, 86);
  check('换行瞬间滚动量连续（不跳）', Math.abs(justBefore - atNext) < 0.5, `${justBefore.toFixed(2)} vs ${atNext.toFixed(2)}`);
  check('缩放越大滚得越远', scrollTargetY(ranges, 200, 2, h, 86) > scrollTargetY(ranges, 200, 1, h, 86));
  check('没有版面就不滚', scrollTargetY([], 100, 1, h, 86) === 0);
}

console.log('[导出 · 反复展开的滚动跟随]');
{
  // 展开反复：显示时间线把每一遍都映射回原谱 id（a/b/c 各响两遍），
  // 第二遍 tick 继续往后走。行的区间必须按遍分段，滚动才会跟着跳回反复起点
  const layout = {
    lines: [
      { y: 50, items: [{ eventId: 'a' }] },
      { y: 136, items: [{ eventId: 'b' }] },
      { y: 222, items: [{ eventId: 'c' }] },
    ],
  } as unknown as LayoutResult;
  const timeline = [
    { eventId: 'a', startTick: 0, endTick: 100 },
    { eventId: 'b', startTick: 100, endTick: 200 },
    { eventId: 'c', startTick: 200, endTick: 300 },
    { eventId: 'a', startTick: 300, endTick: 400 },
    { eventId: 'b', startTick: 400, endTick: 500 },
    { eventId: 'c', startTick: 500, endTick: 600 },
  ] as never;
  const ranges = lineTickRanges(layout, timeline);
  check('反复的每一遍各成一段（6 段，不是 3 段）', ranges.length === 6, JSON.stringify(ranges));
  check('第二遍回到第一行的 y', ranges[3]!.y === 50 && ranges[3]!.from === 300, JSON.stringify(ranges[3]));
  // 第二遍放第一行时（tick 350），滚动目标应回到谱面上方（第一行），
  // 而不是停在最后一段的 y 上不动
  const y = scrollTargetY(ranges, 350, 1, 200, 86);
  check('第二遍滚动跟着光标回头', Math.abs(y - 50) < 86, String(y));
}

console.log('[导出 · 时长]');
{
  const score = parseDsl('@beat 4/4\n@tmp 120\n1 2 3 4 | 1 2 3 4 ||\n').score!;
  const timeline = buildTimeline(score);
  const synth = recordSeconds({
    timeline,
    fromTick: 0,
    bpm: 120,
    tempo: null,
    stems: [],
    audio: 'synth',
  });
  // 120 BPM 两小节 = 4 秒，再加 0.4 秒尾巴
  check('合成音时长 = 谱长 + 尾巴', Math.abs(synth - 4.4) < 0.01, String(synth));
  check(
    '静音时长同合成音',
    recordSeconds({ timeline, fromTick: 0, bpm: 120, tempo: null, stems: [], audio: 'none' }) ===
      synth,
  );
  // 音频模式以音频放完为准：给一条 10 秒的 stem，就是 10 秒而不是谱长
  const stemSec = recordSeconds({
    timeline,
    fromTick: 0,
    bpm: 120,
    tempo: constantTempo(120, 0, 0),
    stems: [{ buffer: { duration: 10 } as never, gain: 1 }],
    audio: 'stems',
  });
  check('音频模式以音频长度为准', Math.abs(stemSec - 10.4) < 0.01, String(stemSec));
  check(
    '没 tempo 就退回谱长（不会崩）',
    recordSeconds({
      timeline,
      fromTick: 0,
      bpm: 120,
      tempo: null,
      stems: [{ buffer: { duration: 10 } as never, gain: 1 }],
      audio: 'stems',
    }) === synth,
  );

  // 只录一段：录制是 1× 实时的，段落选择是唯一能立刻少等几倍的办法
  // TICKS_PER_BEAT=48、4/4 → 一小节 192 tick；120 BPM → 96 tick/秒 → 192 tick = 2 秒
  const tp = constantTempo(120, 0, 0);
  const whole = timelineTicks(timeline);
  check(
    '指定 toTick：只算那一段（第二小节 = 2 秒）',
    Math.abs(
      recordSeconds({
        timeline,
        fromTick: whole / 2,
        toTick: whole,
        bpm: 120,
        tempo: tp,
        stems: [],
        audio: 'synth',
      }) - 2.4,
    ) < 0.01,
    String(
      recordSeconds({
        timeline,
        fromTick: whole / 2,
        toTick: whole,
        bpm: 120,
        tempo: tp,
        stems: [],
        audio: 'synth',
      }),
    ),
  );
  check(
    '选了段落就以 tick 为界（不再被谱长/音频长度截断）',
    Math.abs(
      recordSeconds({
        timeline,
        fromTick: 0,
        toTick: whole / 2, // 2 秒
        bpm: 120,
        tempo: tp,
        stems: [{ buffer: { duration: 10 } as never, gain: 1 }],
        audio: 'stems',
      }) - 2.4,
    ) < 0.01,
    String(
      recordSeconds({
        timeline,
        fromTick: 0,
        toTick: whole / 2,
        bpm: 120,
        tempo: tp,
        stems: [{ buffer: { duration: 10 } as never, gain: 1 }],
        audio: 'stems',
      }),
    ),
  );
  check(
    'toTick 早于 fromTick 也不会崩（钳到 0.1 秒）',
    recordSeconds({
      timeline,
      fromTick: whole,
      toTick: whole / 2,
      bpm: 120,
      tempo: tp,
      stems: [],
      audio: 'synth',
    }) === 0.5,
  );
}

console.log('[导出 · 离线混音]');
{
  // 假 AudioBuffer：全 1 的直流信号，方便验增益与偏移
  const dc = (n: number): PcmSource => ({
    numberOfChannels: 1,
    length: n,
    sampleRate: 1000,
    getChannelData: () => new Float32Array(n).fill(1),
  });

  const m = mixStems({ stems: [{ buffer: dc(1000), gain: 0.5 }], durationSec: 1, sampleRate: 1000 });
  check('混音长度 = 时长 × 采样率', m.length === 1000 && m.channels.length === 2, String(m.length));
  check('单声道 stem 复制到两声道', m.channels[0]![10] === 0.5 && m.channels[1]![10] === 0.5, String(m.channels[0]![10]));

  // 只录第 40 小节起：伴奏要从 startSec 处开始（前面几十秒要剪掉）
  const off = mixStems({
    stems: [{ buffer: dc(1000), gain: 1 }],
    durationSec: 0.5,
    sampleRate: 1000,
    offsetSec: 0.25,
  });
  check('offsetSec 裁切源音频，视频开头立即有声音', off.channels[0]![0] === 1 && off.channels[0]![200] === 1);
  check('裁切后声音持续到目标时长', off.channels[0]![300] === 1, String(off.channels[0]![300]));

  const mute = mixStems({ stems: [{ buffer: dc(100), gain: 0 }], durationSec: 0.1, sampleRate: 1000 });
  check('gain 0 的 stem 被跳过（静音轨不进混音）', peakOf(mute) === 0, String(peakOf(mute)));

  const over = mixStems({ stems: [{ buffer: dc(1000), gain: 1 }], durationSec: 0.2, sampleRate: 1000 });
  check('伴奏比目标长时截断，不越界', over.length === 200 && over.channels[0]![199] === 1);

  // 合成音：钢琴音色（泛音列各自衰减 + 槌击噪声 + 制音器余韵）
  const s = synthNotes({ notes: [{ startSec: 0.5, endSec: 1, midi: 69 }], durationSec: 2, sampleRate: 8000 });
  check('合成音：起点之前静音', s.channels[0]![100] === 0);
  check('合成音：音内非零', peakOf(s) > 0.05, String(peakOf(s)));
  check('合成音：包络渐入（前 1ms 明显小于中段）', s.channels[0]![4000]! < Math.abs(s.channels[0]![6000]!));
  check('合成音：松键后有制音器余韵（不是立刻断掉）', s.channels[0]![8100] !== 0);
  check('合成音：余韵之后静音', s.channels[0]![9000] === 0);
  const short = synthNotes({ notes: [{ startSec: 0, endSec: 0.001, midi: 60 }], durationSec: 0.5, sampleRate: 8000 });
  check('极短的音也有 60ms 尾巴（不会被吃掉）', peakOf(short) > 0, String(peakOf(short)));
  const over2 = synthNotes({ notes: [{ startSec: 5, endSec: 6, midi: 60 }], durationSec: 1, sampleRate: 8000 });
  check('超出时长的音被丢掉（不会越界写）', peakOf(over2) === 0, String(peakOf(over2)));
  const two = synthNotes({
    notes: [
      { startSec: 0, endSec: 1, midi: 60 },
      { startSec: 0, endSec: 1, midi: 67 },
    ],
    durationSec: 1,
    sampleRate: 8000,
  });
  check('同刻两个音叠加（和声不会被覆盖）', peakOf(two) > 0.15, String(peakOf(two)));
}

console.log('\n[视频 · 横向长条（strip）]');
{
  const { score } = parseDsl('@format 3\n@title 条\n@key 1=C\n@beat 4/4\n@bpm 96\n\n1 2 3 4 | 5 6 7 1^ | 换行 2 3 4 5 | 6 6 5 4 ||');
  const layout = layoutScore(score, { contentWidth: 600 });
  const strip = buildStrip(layout);
  check('单声部长条行数不变（每行横向接续）', strip.layout.lines.length === layout.lines.length);
  check('长条比按版心宽度拼接更紧凑', strip.width < layout.width * layout.lines.length, `${strip.width} vs ${layout.width * layout.lines.length}`);
  check('长条高约等于一行高', Math.abs(strip.height - layout.lineHeight * 2) < layout.lineHeight, `${strip.height} vs ${layout.lineHeight}`);
  check('title 清空（不重复画标题）', strip.layout.title === null);
  check('声部名不进入长条', strip.layout.lines.every((ln) => ln.partName === undefined));
  // 原谱换行处只剩固定间隙：上一行行尾墨迹 → 下一行行首墨迹
  const itemRight = (ln: LayoutResult['lines'][number]): number => Math.max(...ln.items.map((it) => it.x + it.w));
  const breakGaps = strip.layout.lines.slice(1).map((ln, i) => (ln.items[0]?.x ?? 0) - itemRight(strip.layout.lines[i]!));
  check(
    '换行处不留版心空白（只剩固定间隙）',
    breakGaps.every((g) => g >= SYSTEM_GAP - 1 && g <= SYSTEM_GAP + 40 * (layout.glyph.fontSize / 21)),
    breakGaps.map((g) => Math.round(g)).join(','),
  );
  // 多声部：构造 systems 把两行并成一个系统
  const ensLayout: LayoutResult = {
    ...layout,
    lines: [{ ...layout.lines[0], partName: '主旋律' }, { ...layout.lines[1], y: layout.lines[0].y + layout.lineHeight, partName: '和声' }],
    systems: [{ from: 0, to: 2, top: 0, bottom: 0, bracketX: 0 }],
  };
  const ens = buildStrip(ensLayout);
  check('两行同系统 → 拼成一组', ens.layout.lines.length === 2);
  check('多声部声部名也不进入长条', ens.layout.lines.every((ln) => ln.partName === undefined));
  check(
    '组内上下相对位置保留',
    Math.abs((ens.layout.lines[1].y - ens.layout.lines[0].y) - layout.lineHeight) < 1,
  );
  // tick → x 映射与滚动
  const tl = buildTimeline(score, constantTempo(96, 0, 0));
  const ranges = stripTickRanges(strip.layout, tl);
  check('时间线条目都能映射到长条 x', ranges.length >= 8, String(ranges.length));
  check('x 随音乐单调不减', ranges.every((r, i) => i === 0 || r.x >= ranges[i - 1].x));
  // 换行处的横向步长不再明显大于常规音距（旧版是整个版心行宽 + 间隙）
  const steps = ranges.slice(1).map((r, i) => r.x - ranges[i]!.x).sort((a, b) => a - b);
  const medianStep = steps[Math.floor(steps.length / 2)] ?? 0;
  const maxStep = steps[steps.length - 1] ?? 0;
  check(
    '换行处滚动步长不超过常规音距的 2 倍',
    maxStep <= Math.max(medianStep * 2, medianStep + SYSTEM_GAP),
    `max ${Math.round(maxStep)} / median ${Math.round(medianStep)}`,
  );
  const x0 = scrollTargetX(ranges, 0, 2, 800, strip.width);
  const xEnd = scrollTargetX(ranges, timelineTicks(tl), 2, 800, strip.width);
  check('起点滚动为 0', x0 === 0, String(x0));
  check('终点钳到长条末端', xEnd <= strip.width * 2 - 800 + 1, `${xEnd} vs max ${strip.width * 2 - 800}`);
  const xMid = scrollTargetX(ranges, timelineTicks(tl) / 2, 2, 800, strip.width);
  check('中段滚动位置在起点与终点之间', xMid >= x0 && xMid <= xEnd, String(xMid));
}

console.log('\n[视频 · 长条滚动跟随倚音（倚音+本音算一个音簇）]');
{
  // 倚音不占时值：同一音的倚音与主音必须并成一个滚动锚点，在本音时值内从左边界
  // 平滑扫到下一音——旧版给倚音单独设锚点，几帧内扫过倚音再跳到本音（用户实测顿挫）。
  // 多声部 + 原谱换行处前倚音：也不能因为另一声部更靠右而先到右边再退回。
  const { score } = parseDsl(
    '@format 3\n@title 倚音\n@key 1=C\n@beat 4/4\n@bpm 96\n\n'
    + '1 2 3 4 | 5 6 7 1^ | 2 3 4 5 | 6 7 1 2^ | 3 4 5 6 | 7 1 2 3 | 1 {5}3 3 4 | 5 6 5 4 | 3 3{5} 2 1 | 1 1 2 2 ||',
  );
  const layout = layoutScore(score, { contentWidth: 900 });
  const strip = buildStrip(layout);
  const tl = buildTimeline(score, constantTempo(96, 0, 0));
  const ranges = stripTickRanges(strip.layout, tl);
  const mains = tl.filter((e) => !e.grace);
  check('每个音只产出一个锚点（倚音不单独占锚点）', ranges.length === mains.length, `${ranges.length} vs ${mains.length}`);
  const tps = (96 / 60) * TICKS_PER_BEAT;
  const at = (tick: number): number => scrollTargetX(ranges, tick, 2, 300, strip.width);
  const step = tps / 30;
  const items = strip.layout.lines.flatMap((l) => l.items);
  const graces = tl.filter((e) => e.grace);
  const mainOf = (e: { eventId: string }): (typeof tl)[number] => tl.find((m) => !m.grace && m.eventId === e.eventId)!;
  const cases: [string, (typeof tl)[number]][] = [
    ['前倚音', graces.find((e) => e.endTick === mainOf(e).startTick)!],
    ['后倚音', graces.find((e) => e.startTick === mainOf(e).endTick)!],
  ];
  for (const [label, graceEntry] of cases) {
    const mainEntry = mainOf(graceEntry);
    const host = items.find((it) => it.eventId === mainEntry.eventId)!;
    const clusterStart = Math.min(graceEntry.startTick, mainEntry.startTick);
    const clusterEnd = Math.max(graceEntry.endTick, mainEntry.endTick);
    const anchor = ranges.find((r) => r.from === clusterStart);
    // 前倚音从 paint 的 it.x + 5 起画；后倚音时左边界就是数字墨迹左缘（it.x + pad）
    const expectedLeft = label === '前倚音' ? host.x + 5 : host.x + layout.glyph.pad;
    check(`${label}：锚点落在整簇左边界、音簇内无第二个锚点`,
      !!anchor && Math.abs(anchor.x - expectedLeft) < 0.01
      && !ranges.some((r) => r.from > clusterStart && r.from < clusterEnd),
      `${anchor?.x.toFixed(1)} vs ${expectedLeft.toFixed(1)}`);
    // 在整个音簇时值内逐帧采样：位移均匀（旧版倚音段速度是主音段 5 倍以上）
    const deltas: number[] = [];
    let prev: number | null = null;
    for (let tick = clusterStart; tick <= clusterEnd + 1e-6; tick += step) {
      const x = at(tick);
      if (prev !== null) deltas.push(x - prev);
      prev = x;
    }
    const maxD = Math.max(...deltas);
    const minD = Math.min(...deltas);
    check(`${label}：本音时值内滚动匀速连续（无中途顿挫）`,
      minD > 0.3 && maxD <= minD * 1.3 + 0.05,
      `${minD.toFixed(2)}..${maxD.toFixed(2)} px/帧`);
  }
  // 多声部换行处带前倚音：同一时刻取最左、无回退
  const { score: ens } = parseDsl(
    '@format 3\n@title 倚音\n@key 1=C\n@beat 4/4\n@bpm 96\n\n'
    + '@part 1 "主旋律"\n1 2 3 4 | 5 6 7 1^ | 换行 {5}3 3 4 5 | 6 6 5 4 ||\n\n'
    + '@part 2 "和声"\n3- 3- | 4- 3- | 1- 1- | 7v- 1- ||',
  );
  const ensStrip = buildStrip(layoutScore(ens, { contentWidth: 600 }));
  const ensRanges = stripTickRanges(ensStrip.layout, buildTimeline(ens, constantTempo(96, 0, 0)));
  check('多声部 + 换行：同一时刻只留一个锚点', new Set(ensRanges.map((r) => r.from)).size === ensRanges.length);
  check('多声部 + 换行：x 逐音不减', ensRanges.every((r, i) => i === 0 || r.x >= ensRanges[i - 1]!.x));
}

console.log('\n[视频 · 长条滚动跟随反复]');
{
  const stepScale = 2;
  const viewportW = 300;
  const frameTicks = ((96 / 60) * TICKS_PER_BEAT) / 30;
  const sampleScroll = (
    ranges: ReturnType<typeof stripTickRanges>,
    stripW: number,
    totalTicks: number,
  ): { tick: number; x: number }[] => {
    const out: { tick: number; x: number }[] = [];
    for (let f = 0; f * frameTicks <= totalTicks; f += 1) {
      const tick = f * frameTicks;
      out.push({ tick, x: scrollTargetX(ranges, Math.min(totalTicks, tick), stepScale, viewportW, stripW) });
    }
    return out;
  };

  // 原谱视图 + |: :|：展开后的第二遍沿用原谱 id，tick 在后、位置在前
  {
    const { score } = parseDsl('@format 3\n@title 反复\n@key 1=C\n@beat 4/4\n@bpm 96\n\n|: 1 2 3 4 | 5 6 7 1^ :| 2 2 3 4 ||');
    const playScore = expandScore(score, { tolerateEnsemble: true }).score ?? score;
    const tl = buildTimeline(playScore, { mergeTies: false });
    const strip = buildStrip(layoutScore(score, { contentWidth: 900 }));
    const ranges = stripTickRanges(strip.layout, tl);
    const repeatAt = 2 * 4 * TICKS_PER_BEAT; // 两小节反复段结束 → 第二遍从第 1 小节重来
    const first = ranges.find((r) => r.from === 0)!;
    const again = ranges.find((r) => r.from === repeatAt)!;
    check('|: :| 第二遍映射回原谱位置（同一小节同一个 x）', !!first && !!again && Math.abs(again.x - first.x) < 0.01,
      `${again?.x} vs ${first?.x}`);
    const series = sampleScroll(ranges, strip.width, timelineTicks(tl));
    const jump = series.find((s, i) => i > 0 && s.x < series[i - 1]!.x - 30);
    check('|: :| 反复处滚动往回跳（回滚到反复起点）', !!jump, jump ? `tick ${Math.round(jump.tick)}` : '无回退');
    // 回滚后继续向前推进：反复段内滚动量与第一遍同小节一致
    const inRepeat = series.find((s) => s.tick >= repeatAt + frameTicks * 5)!;
    const inFirst = series.find((s) => s.tick >= frameTicks * 5)!;
    check('反复段内滚动位置与第一遍同步（光标可见）', Math.abs(inRepeat.x - inFirst.x) < 40,
      `${inRepeat.x.toFixed(0)} vs ${inFirst.x.toFixed(0)}`);
  }

  // 小节反复 %：克隆条目带 +rb 后缀，也要找回原谱锚点并回滚
  {
    const { score } = parseDsl('@format 3\n@title 反复\n@key 1=C\n@beat 4/4\n@bpm 96\n\n1 2 3 4 | 5 6 5 4 | % | % ||');
    const tl = buildTimeline(score, { mergeTies: false });
    check('时间线含 % 反复克隆', tl.some((e) => e.eventId.includes('+rb')));
    const strip = buildStrip(layoutScore(score, { contentWidth: 900 }));
    const ranges = stripTickRanges(strip.layout, tl);
    const repeatAt = 2 * 4 * TICKS_PER_BEAT;
    const first = ranges.find((r) => r.from === 0)!;
    const again = ranges.find((r) => r.from === repeatAt)!;
    check('% 反复克隆找回原谱锚点', !!again && Math.abs(again.x - first.x) < 0.01, `${again?.x} vs ${first?.x}`);
    const series = sampleScroll(ranges, strip.width, timelineTicks(tl));
    check('% 反复处滚动往回跳', series.some((s, i) => i > 0 && s.x < series[i - 1]!.x - 30));
  }

  // 展开谱视图：反复段已物理展开成第二份谱，滚动应一直向前、不回跳
  {
    const { score } = parseDsl('@format 3\n@title 反复\n@key 1=C\n@beat 4/4\n@bpm 96\n\n|: 1 2 3 4 | 5 6 7 1^ :| 2 2 3 4 ||');
    const playScore = expandScore(score, { tolerateEnsemble: true }).score ?? score;
    const tl = buildTimeline(playScore, { ids: 'own', mergeTies: false });
    const strip = buildStrip(layoutScore(playScore, { contentWidth: 900 }));
    const ranges = stripTickRanges(strip.layout, tl);
    check('展开谱：x 单调不减', ranges.every((r, i) => i === 0 || r.x >= ranges[i - 1]!.x));
    const series = sampleScroll(ranges, strip.width, timelineTicks(tl));
    check('展开谱：滚动全程不回跳', series.every((s, i) => i === 0 || s.x >= series[i - 1]!.x - 0.01));
  }
}

console.log('\n[导出 · 墨迹自检判据]');
{
  // 透明像素（丢失/未落地的内容在探针画布上读出来是全透明）必须按背景算，不能算墨。
  // 只比 RGB 的话整页丢失 = 「整页黑墨」，自检假阳性放行空白页（0.4.18 PDF 空白根因）
  const white: [number, number, number] = [255, 255, 255];
  const dark: [number, number, number] = [24, 24, 28];
  check('全透明不算墨', !isInkPixel(0, 0, 0, 0, white));
  check('低透明度（<16）不算墨', !isInkPixel(0, 0, 0, 15, white));
  check('不透明黑是墨', isInkPixel(0, 0, 0, 255, white));
  check('与背景同色不算墨', !isInkPixel(255, 255, 255, 255, white));
  check('接近背景（总差 ≤60）不算墨', !isInkPixel(240, 240, 240, 255, white));
  check('刚过阈（总差 >60）算墨', isInkPixel(230, 230, 230, 255, white));
  check('深底浅字算墨', isInkPixel(255, 255, 255, 255, dark));
  check('深底全透明也不算墨', !isInkPixel(24, 24, 28, 0, dark));
}

console.log(failed === 0 ? '\n导出测试全部通过' : `\n导出测试失败 ${failed} 项`);
if (failed > 0) process.exit(1);
