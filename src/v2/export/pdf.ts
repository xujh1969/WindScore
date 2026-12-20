/** A4 尺寸（PDF 点，1pt = 1/72 inch） */
export const A4_PT = { w: 595.28, h: 841.89 } as const;

/** 一页的可用纵向区间（**排版坐标**，不是像素） */
export interface PageBand {
  top: number;
  bottom: number;
}

/** 一页装哪些行，以及为了把首行摆到带顶要平移多少 */
export interface PagePlan {
  /** 行下标区间 [from, to) */
  from: number;
  to: number;
  /** 绘制时把版面整体上移这个量（排版坐标） */
  offset: number;
}

/**
 * 按「每页可用带」把谱面行分页。
 *
 * 每页都有一个 offset：绘制时把版面整体上移这么多，让**该页首行落在带顶**。
 * 这不是可有可无的偏移——不摆齐的话，换页后那一行的绝对 y 仍可能落在带底之下，
 * 于是永远开不出新页（死循环 / 空页）。
 *
 * @param lineY    每行的基线 y（排版坐标，必须递增）
 * @param lineH    行高。半行高之外再多留 6px：房子的遍数数字会画到行顶上方约 39px
 * @param firstBand 首页可用带
 * @param restBand 其余页可用带
 * @param firstOffset 首页的 offset。首页要保住标题块，所以一般不摆齐（传 0）；
 *                   标题顶到页边时传一个正值把内容整体下移
 */
export function planPages(
  lineY: readonly number[],
  lineH: number,
  firstBand: PageBand,
  restBand: PageBand,
  firstOffset = 0,
): PagePlan[] {
  if (lineY.length === 0) return [];
  const half = lineH / 2 + 6;
  const pages: PagePlan[] = [];
  let from = 0;
  let band = firstBand;
  let offset = firstOffset;

  for (let i = 0; i < lineY.length; i += 1) {
    if (i > from && lineY[i]! - offset + half > band.bottom) {
      pages.push({ from, to: i, offset });
      from = i;
      band = restBand;
      // 新的一页从带顶开始摆：让首行的**上沿**（不是基线）贴住带顶，
      // 否则它上方的减时线 / 房子数字会探出版心
      offset = lineY[i]! - band.top - half;
      continue;
    }
    // 带高连一行都装不下（单行就高过整页）：硬放这一页，别开空白页也别死循环
    if (i === from && lineY[i]! - offset + half > band.bottom) {
      pages.push({ from, to: i + 1, offset });
      from = i + 1;
    }
  }
  if (from < lineY.length) pages.push({ from, to: lineY.length, offset });
  return pages;
}
