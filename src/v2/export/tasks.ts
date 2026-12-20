import type { LayoutResult } from '../layout';
import type { MeasureNumberSetting, Score } from '../types';
import { isTauri, saveBytesAsFile, type SaveResult } from '../io';
import { logPdfExport } from './pdfDiagnostic';
import { A4_PT, type PagePlan } from './pdf';
import {
  exportLayout,
  exportTheme,
  paintExportPage,
  planScorePages,
  prepareExportLayout,
  footerText,
  type ExportLayoutResult,
  type ExportNotation,
  type PageGeometry,
} from './render';

/** 文件名里不能有的字符（Windows 最严） */
export function safeFileName(name: string): string {
  return (name || '未命名').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
}

declare const __WS_VERSION__: string;

/** 报错时附上内部版本号：区分用户跑的是新包还是 WebView2 缓存的旧脚本 */
const DIAG = (): string =>
  `（WindScore ${typeof __WS_VERSION__ === 'undefined' ? 'dev' : __WS_VERSION__}）`;

/** A4 页面几何（像素）。横竖屏只差一个宽高比 */
export function a4Geometry(
  landscape: boolean,
  dpi: number,
  scale: number,
): PageGeometry & { ptW: number; ptH: number } {
  const ptW = landscape ? A4_PT.h : A4_PT.w;
  const ptH = landscape ? A4_PT.w : A4_PT.h;
  const pageW = Math.round((ptW / 72) * dpi);
  const pageH = Math.round((ptH / 72) * dpi);
  return {
    pageW,
    pageH,
    ptW,
    ptH,
    scale,
    marginX: pageW * 0.075,
    marginTop: pageH * 0.055,
    // 底部留出页脚（歌名-页号/总页数）
    marginBottom: pageH * 0.085,
  };
}

/** 导出的排版参数：宽度按「排版坐标」给，绘制时再乘 scale 放大 */
export function exportLayoutFor(
  score: Score,
  geo: PageGeometry,
  showTitle: boolean,
  unit?: number,
  notation: ExportNotation = {},
): ExportLayoutResult {
  const contentWidth = (geo.pageW - geo.marginX * 2) / geo.scale;
  return exportLayout(score, { contentWidth, showTitle, ...(unit ? { unit } : {}), ...notation });
}

/** 排一次版并把行切页 */
export function planExport(
  score: Score,
  geo: PageGeometry,
  showTitle: boolean,
  visibleLayout?: LayoutResult,
  notation: ExportNotation = {},
): { layout: ExportLayoutResult; plans: PagePlan[]; geo: PageGeometry } {
  const base: ExportLayoutResult = visibleLayout ? { ...visibleLayout, title: showTitle ? visibleLayout.title : null } : exportLayoutFor(score, geo, showTitle, undefined, notation);
  const layout = base.staff ? { ...base, staff: { ...base.staff, title: base.title } } : prepareExportLayout(score, base, notation);
  const fitted = visibleLayout ? { ...geo, scale: (geo.pageW - geo.marginX * 2) / layout.width } : geo;
  return { layout, plans: planScorePages(layout, fitted, showTitle), geo: fitted };
}

export interface PdfExportOptions extends ExportNotation {
  score: Score;
  /** 页面已经排好的谱面，保持每行内容与字形比例，仅适配纸张并分页。 */
  layout?: LayoutResult;
  /** 用在页脚与文档标题上的歌名 */
  name: string;
  landscape?: boolean;
  /** 版面缩放：谱面 21px 字号在纸面上变成 21 × scale */
  scale?: number;
  showTitle?: boolean;
  showMeasureNumbers?: MeasureNumberSetting;
  dark?: boolean;
  onProgress?: (ratio: number, note: string) => void;
}

export interface PdfExportResult {
  bytes: Uint8Array;
  pageCount: number;
  diagnosticPath?: string;
}

async function within<T>(job: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  try { return await Promise.race([job, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${label}超时，请重试或提供诊断日志`)), 20_000); })]); }
  finally { clearTimeout(timer!); }
}

/** 导出 PDF：A4 分页 + 每页页脚「歌名-页号/总页数」 */
export async function exportScorePdf(opts: PdfExportOptions): Promise<PdfExportResult> {
  const diagnosticPath = await logPdfExport({ phase: 'start', version: DIAG(), userAgent: navigator.userAgent, visibility: document.visibilityState,
    landscape: opts.landscape ?? false, notation: opts.notation ?? 'jianpu', events: opts.score.events.length }, true);
  try {
  // 字体没就绪就画页，标题/音符字符会用回退字形
  await within(document.fonts.ready, '字体准备');
  const paper = a4Geometry(opts.landscape ?? false, 150, opts.scale ?? 1.55);
  const showTitle = opts.showTitle ?? true;
  const { layout, plans, geo } = planExport(opts.score, paper, showTitle, opts.layout, opts);
  if (plans.length === 0) throw new Error('谱面是空的，没什么可导出的');

  const theme = exportTheme(opts.dark ?? false);
  const { createVectorPdf } = await import('./vectorPdf');
  const pdf = await createVectorPdf(opts.name, paper);
  await logPdfExport({ phase: 'planned', pages: plans.length, width: geo.pageW, height: geo.pageH, scale: geo.scale, rows: layout.lines.length, fonts: document.fonts.status });
  for (let i = 0; i < plans.length; i += 1) {
    opts.onProgress?.(i / plans.length, `正在画第 ${i + 1} / ${plans.length} 页`);
    await logPdfExport({ phase: 'page-render', page: i + 1, from: plans[i].from, to: plans[i].to });
    const ctx = pdf.addPage();
    paintExportPage(ctx, layout, theme, plans[i], geo, {
      showMeasureNumbers: opts.showMeasureNumbers ?? true,
      footer: footerText(opts.name, i + 1, plans.length),
    });
    // 让出主线程，几十页时界面才不会卡住
    await new Promise((r) => setTimeout(r, 0));
  }
  opts.onProgress?.(1, '正在生成 PDF 文件');
  const bytes = await pdf.save();
  await logPdfExport({ phase: 'pdf-built', bytes: bytes.length, pages: plans.length });
  return { bytes, pageCount: plans.length, diagnosticPath };
  } catch (error) {
    await logPdfExport({ phase: 'error', message: String(error) });
    throw new Error(
      `${error instanceof Error ? error.message : error} ${DIAG()}${diagnosticPath ? `；诊断日志：${diagnosticPath}` : ''}`,
      { cause: error },
    );
  }
}

/** 导出 PDF 并落盘 */
export async function exportScorePdfToFile(
  opts: PdfExportOptions,
): Promise<SaveResult & { pageCount: number }> {
  const { bytes, pageCount, diagnosticPath } = await exportScorePdf(opts);
  try {
  await logPdfExport({ phase: 'save-start', bytes: bytes.length });
  const res = await saveBytesAsFile(bytes, `${safeFileName(opts.name)}.pdf`, {
    ext: 'pdf',
    mime: 'application/pdf',
    label: 'PDF 文件',
  });
  if (res.ok && res.path && isTauri()) {
    const { invoke } = await import('@tauri-apps/api/tauri');
    await invoke('verify_pdf_export', { path: res.path, expectedSize: bytes.length });
  }
  await logPdfExport({ phase: res.ok ? 'save-complete' : 'save-cancelled', bytes: bytes.length, pageCount, diskVerified: res.ok && !!res.path && isTauri() });
  return { ...res, pageCount };
  } catch (error) {
    await logPdfExport({ phase: 'save-error', message: String(error) });
    throw new Error(`${error instanceof Error ? error.message : error}${diagnosticPath ? `；诊断日志：${diagnosticPath}` : ''}`);
  }
}
