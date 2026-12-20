/**
 * PNG / SVG 导出：**连续长图**（不分页）。
 *
 * 与 PDF 共用同一套排版（layout/geo 与 planExport 的产物），但不再按页切开：
 * 整谱从上到下一次画完，标题在最上，没有页脚页号，也没有页间分隔。
 * 宽 = 版面宽 + 左右边距（与 PDF 版心同宽）。
 *
 * PNG 按目标像素直接画到小画布，逐行验墨后流式编码。
 */

import type { MeasureNumberSetting } from '../types';
import { saveBytesAsFile, type SaveResult } from '../io';
import { exportTheme, paintExportImageBand, isInkPixel, type PageGeometry, type ExportLayoutResult } from './render';
import { safeFileName } from './tasks';
import { pngWriter } from './png';
import { SvgCanvas } from './svg';
import { embeddedNotationFontCss } from '../notationFont';

declare const __WS_VERSION__: string;

/** 报错时附上内部版本号：区分用户跑的是新包还是 WebView2 缓存的旧脚本 */
const DIAG = `（WindScore ${__WS_VERSION__}）`;

const BAND = 512;

async function within<T>(job: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  try { return await Promise.race([job, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${label}超时，请重试或降低 dpi ${DIAG}`)), 20_000); })]); }
  finally { clearTimeout(timer!); }
}

export async function exportScoreImageToFile(opts: {
  name: string;
  format: 'png' | 'svg';
  dpi: number;
  dark: boolean;
  showMeasureNumbers: MeasureNumberSetting;
  layout: ExportLayoutResult;
  geo: PageGeometry;
}): Promise<SaveResult> {
  await within(document.fonts.ready, '字体准备');
  const { layout, geo } = opts;
  const theme = exportTheme(opts.dark);
  const width = geo.pageW;
  const height = Math.ceil(geo.marginTop + layout.height * geo.scale + geo.marginTop);
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 || !Number.isFinite(geo.scale) || geo.scale <= 0) {
    throw new Error(`图片排版尺寸无效 ${DIAG}`);
  }

  let bytes: Uint8Array;
  if (opts.format === 'svg') {
    const ctx = new SvgCanvas();
    paintExportImageBand(ctx as unknown as CanvasRenderingContext2D, layout, theme, geo, {
      bandTop: 0,
      bandW: width,
      bandH: height,
      showMeasureNumbers: opts.showMeasureNumbers,
    });
    bytes = new TextEncoder().encode(ctx.toSvg(width, height, opts.name, await embeddedNotationFontCss()));
  } else {
    const png = pngWriter(width, height, opts.dpi);
    const bg = [1, 3, 5].map(i => parseInt(theme.bg.slice(i, i + 2), 16)) as [number, number, number];
    const rows = layout.lines.filter(row => row.items.some(it =>
      (it.kind === 'note' || it.kind === 'rest') && !it.hidden)).map(row => {
      // 只查音符所在的中心带，避免相邻行歌词或小节号掩盖丢失。
      const radius = layout.staff ? 2 * layout.staff.sp : layout.glyph.fontSize / 2;
      return {
        top: Math.floor(geo.marginTop + (row.y - radius) * geo.scale),
        bottom: Math.ceil(geo.marginTop + (row.y + radius) * geo.scale),
        ink: false,
      };
    });
    const canvas = document.createElement('canvas');
    try {
      canvas.width = width;
      canvas.height = BAND;
      const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
      if (!ctx) throw new Error('拿不到 2D 画布');
      for (let bandTop = 0; bandTop < height; bandTop += BAND) {
        const bandH = Math.min(BAND, height - bandTop);
        paintExportImageBand(ctx, layout, theme, geo, { bandTop, bandW: width, bandH, showMeasureNumbers: opts.showMeasureNumbers });
        const image = ctx.getImageData(0, 0, width, bandH);
        if (ctx.isContextLost?.()) throw new Error(`图片绘制上下文已丢失 ${DIAG}`);
        // 校验实际交给编码器的像素，跨条谱行在任一条有墨即可。
        for (const row of rows) {
          if (row.ink || row.bottom <= bandTop || row.top >= bandTop + bandH) continue;
          const end = Math.min(bandH, row.bottom - bandTop) * width * 4;
          for (let i = Math.max(0, row.top - bandTop) * width * 4; i < end; i += 4) {
            if (isInkPixel(image.data[i], image.data[i + 1], image.data[i + 2], image.data[i + 3], bg)) {
              row.ink = true;
              break;
            }
          }
        }
        png.write(image);
        await new Promise(r => setTimeout(r, 0));
      }
      if (rows.some(row => !row.ink)) throw new Error(`谱面内容丢失，已阻止保存不完整的 PNG ${DIAG}`);
      bytes = png.finish();
    } finally { canvas.width = 0; canvas.height = 0; }
  }
  return saveBytesAsFile(bytes, `${safeFileName(opts.name)}.${opts.format}`, {
    ext: opts.format,
    mime: opts.format === 'png' ? 'image/png' : 'image/svg+xml',
    label: `${opts.format.toUpperCase()} 长图（连续不分页）`,
  });
}
