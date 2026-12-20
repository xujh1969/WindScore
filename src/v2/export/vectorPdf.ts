import fontkit, { type Font } from '@pdf-lib/fontkit';
import { PDFDocument, type PDFPage, concatTransformationMatrix as matrix,
  pushGraphicsState as push, popGraphicsState as pop, rgb, setLineJoin } from 'pdf-lib';
import { SvgCanvas } from './svg';

async function readFont(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`无法读取 PDF 字体：${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

function color(style: string) {
  const hex = style.length === 4 ? style.slice(1).replace(/./g, '$&$&') : style.slice(1);
  const n = parseInt(hex, 16);
  return rgb((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255);
}

// 复用 SVG 的路径构造、文字测量和画笔状态。PDF 原点在左下，谱面原点在左上。
class PdfCanvas extends SvgCanvas {
  private transformMatrix = new DOMMatrix();
  private matrices: DOMMatrix[] = [];

  constructor(private page: PDFPage, private text: Font, private digits: Font, private music: Font) {
    super();
  }
  save() { super.save(); this.matrices.push(this.transformMatrix); }
  restore() { super.restore(); this.transformMatrix = this.matrices.pop() ?? this.transformMatrix; }
  setTransform(...args: [number, number, number, number, number, number]) { this.transformMatrix = new DOMMatrix(args); }
  translate(x: number, y: number) { this.transformMatrix = this.transformMatrix.translate(x, y); }
  scale(x: number, y: number) { this.transformMatrix = this.transformMatrix.scale(x, y); }

  private begin() {
    const { a, b, c, d, e, f } = this.transformMatrix;
    this.page.pushOperators(push(), matrix(a, b, c, d, e, f));
  }
  fillRect(x: number, y: number, width: number, height: number) {
    this.begin();
    this.page.drawRectangle({ x, y, width, height, color: color(this.fillStyle), opacity: this.globalAlpha });
    this.page.pushOperators(pop());
  }
  drawSvgPath(path: string, fill: boolean, stroke: boolean) {
    if (!path) return;
    this.begin();
    this.page.pushOperators(matrix(1, 0, 0, -1, 0, 0), setLineJoin(this.lineJoin === 'round' ? 1 : this.lineJoin === 'bevel' ? 2 : 0));
    this.page.drawSvgPath(path, {
      color: fill ? color(this.fillStyle) : undefined,
      borderColor: stroke ? color(this.strokeStyle) : undefined,
      borderWidth: stroke ? this.lineWidth : 0, borderDashArray: this.lineDash,
      borderLineCap: this.lineCap === 'round' ? 1 : this.lineCap === 'square' ? 2 : 0,
      opacity: this.globalAlpha, borderOpacity: this.globalAlpha,
    });
    this.page.pushOperators(pop());
  }
  fillText(value: string, x: number, y: number, maxWidth = Infinity) {
    if (!value.trim()) return;
    const size = Number(this.font.match(/([\d.]+)px/)?.[1] ?? 10);
    const metrics = this.measureText(value);
    const width = Math.min(maxWidth, metrics.width);
    if (!width) return;
    if (this.textAlign === 'center') x -= width / 2;
    if (this.textAlign === 'right' || this.textAlign === 'end') x -= width;
    const face = /[\u{1d100}-\u{1d1ff}]/u.test(value) ? this.music
      : this.font.includes('Notation Digits') && [...value].every(c => this.digits.hasGlyphForCodePoint(c.codePointAt(0)!)) ? this.digits : this.text;
    const run = face.layout(value);
    const unit = size / face.unitsPerEm;
    const advance = run.advanceWidth * unit;
    if (!advance) return;
    // 以预览字形的墨迹中心定位，音符与减时线、八度点共用同一基线。
    const center = (metrics.actualBoundingBoxDescent - metrics.actualBoundingBoxAscent) / 2;
    const height = run.bbox.maxY - run.bbox.minY;
    if (!Number.isFinite(height) || height <= 0) return;
    const unitY = face === this.music ? (metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent) / height : unit;
    y += center + (run.bbox.maxY + run.bbox.minY) * unitY / 2;
    this.begin();
    this.page.pushOperators(matrix(width / advance, 0, 0, -1, x, y));
    const style = { color: color(this.fillStyle), opacity: this.globalAlpha };
    let pen = 0;
    for (const [i, glyph] of run.glyphs.entries()) {
      const pos = run.positions[i];
      const path = glyph.path.toSVG();
      if (path) {
        this.page.pushOperators(push(), matrix(unit, 0, 0, -unitY, (pen + pos.xOffset) * unit, pos.yOffset * unitY));
        this.page.drawSvgPath(path, style);
        this.page.pushOperators(pop());
      }
      pen += pos.xAdvance;
    }
    this.page.pushOperators(pop());
  }
}

export async function createVectorPdf(title: string, paper: { ptW: number; ptH: number; pageW: number; pageH: number }) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  const base = import.meta.env.BASE_URL + 'fonts/';
  const [textBytes, digitBytes, musicBytes] = await Promise.all([
    readFont(base + 'notation-text.woff2'), readFont(base + 'notation-digits.woff2'), readFont(base + 'notation-music.woff'),
  ]);
  const text = fontkit.create(textBytes);
  const digits = fontkit.create(digitBytes);
  const music = fontkit.create(musicBytes);
  const { ptW, ptH, pageW, pageH } = paper;
  return {
    addPage() {
      const page = doc.addPage([ptW, ptH]);
      page.pushOperators(matrix(ptW / pageW, 0, 0, -ptH / pageH, 0, ptH));
      return new PdfCanvas(page, text, digits, music) as unknown as CanvasRenderingContext2D;
    },
    async save() {
      const bytes = await doc.save();
      // 桌面端写后校验要求 EOF 后带换行。
      const file = new Uint8Array(bytes.length + 1);
      file.set(bytes);
      file[bytes.length] = 10;
      return file;
    },
  };
}
