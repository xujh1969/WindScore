import assert from 'node:assert/strict';
import { a4Geometry } from '../src/v2/export/tasks';
import { pngWriter } from '../src/v2/export/png';
import { unzlibSync } from 'fflate';
import { fromText } from '../src/v2/io';
import { saveScore } from '../src/v2/io';
import { regionHasInk } from '../src/v2/export/render';

for (const landscape of [false, true]) for (const dpi of [96, 150, 300, 600]) {
  const geo = a4Geometry(landscape, dpi, 1);
  assert.ok(Number.isInteger(geo.pageW) && Number.isInteger(geo.pageH), `PDF 图片尺寸必须为整数：${dpi}dpi ${geo.pageW}×${geo.pageH}`);
}
assert.equal(a4Geometry(false, 600, 1).pageW, 4961);
assert.equal(a4Geometry(true, 600, 1).pageW, 7016);
for (const dpi of [150, 300, 600]) {
  const png = pngWriter(1, 2, dpi);
  for (const r of [10, 20]) png.write({ width: 1, height: 1, data: new Uint8ClampedArray([r, 0, 0, 255]) } as ImageData);
  const bytes = Buffer.from(png.finish());
  const idat = [];
  for (let i = 8; i < bytes.length; i += 12 + bytes.readUInt32BE(i)) {
    if (bytes.toString('ascii', i + 4, i + 8) === 'IDAT') idat.push(bytes.subarray(i + 8, i + 8 + bytes.readUInt32BE(i)));
  }
  const offset = bytes.indexOf('pHYs') + 4;
  assert.equal(bytes.readUInt32BE(offset), Math.round(dpi / 0.0254));
  assert.equal(bytes.readUInt32BE(offset + 4), bytes.readUInt32BE(offset));
  assert.equal(bytes[offset + 8], 1);
  assert.deepEqual([...unzlibSync(Buffer.concat(idat))], [0, 10, 0, 0, 0, 20, 0, 0]);
}
// 用结构性错误（版本不支持）：局部记号错误按新语义仍有可用谱面，不会走「解析失败」恢复路径
const raw = '@format 2\r\n@title 待修复\r\n\r\n5 6 |\r\n';
const opened = fromText(raw, '原始文件', 'C:/scores/原始文件.jps');
assert.equal(opened.score, null);
assert.ok(opened.errors.length > 0);
assert.equal(opened.text, raw, '解析失败仍完整保留原文、换行和未知记号');
assert.equal(opened.path, 'C:/scores/原始文件.jps');
let written = '';
const saved = await saveScore(raw, '待修复.jps', {
  name: '待修复.jps', getFile: async () => { throw new Error('不应读文件'); },
  createWritable: async () => ({ write: async (text) => { written = text; }, close: async () => {} }),
});
assert.ok(saved.ok && saved.inPlace);
assert.equal(written, raw, '含错误的草稿必须原样写回，不序列化部分解析结果');
Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => ({ getContext: () => null }) } });
assert.throws(() => regionHasInk({} as HTMLCanvasElement, 0, 0, 100, 100, '#ffffff', true), /校验画布/);
delete (globalThis as unknown as { document?: unknown }).document;
console.log('PDF 整数尺寸与源码修复入口检查通过');
