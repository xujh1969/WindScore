import { Zlib } from 'fflate';
import { crc32 } from '../pack';

function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(data.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(out.length - 4, crc32(out.subarray(4, -4)));
  return out;
}

// 每条只保留当前的 RGB 扫描行。所有 IDAT 块共用一个 zlib 流，不分配整谱画布。
export function pngWriter(width: number, height: number, dpi: number) {
  const header = new Uint8Array(13);
  const dimensions = new DataView(header.buffer);
  dimensions.setUint32(0, width);
  dimensions.setUint32(4, height);
  header.set([8, 2], 8);
  const density = new Uint8Array(9);
  const ppm = Math.round(dpi / 0.0254);
  const physical = new DataView(density.buffer);
  physical.setUint32(0, ppm);
  physical.setUint32(4, ppm);
  density[8] = 1;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('pHYs', density)];
  const stream = new Zlib({ level: 3 }, data => parts.push(chunk('IDAT', data)));
  let rows = 0;
  return {
    write(image: ImageData) {
      if (image.width !== width || rows + image.height > height) throw new Error('PNG 条带尺寸不符');
      const rgb = new Uint8Array((width * 3 + 1) * image.height);
      let src = 0, dst = 0;
      for (let y = 0; y < image.height; y++) {
        dst++; // 无滤波
        for (let x = 0; x < width; x++) {
          rgb[dst++] = image.data[src++];
          rgb[dst++] = image.data[src++];
          rgb[dst++] = image.data[src++];
          src++;
        }
      }
      rows += image.height;
      stream.push(rgb, rows === height);
    },
    finish() {
      if (rows !== height) throw new Error('PNG 图片不完整');
      parts.push(chunk('IEND', new Uint8Array()));
      const file = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
      let offset = 0;
      for (const part of parts) { file.set(part, offset); offset += part.length; }
      return file;
    },
  };
}
