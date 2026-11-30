declare module "opentype.js" {
  type Cmd = { type: string; x?: number; y?: number; x1?: number; y1?: number; x2?: number; y2?: number };
  interface Glyph {
    advanceWidth?: number;
    getPath(x: number, y: number, fontSize: number): { commands: Cmd[] };
  }
  interface Font {
    unitsPerEm: number;
    charToGlyph(ch: string): Glyph;
  }
  const opentype: { parse(buffer: ArrayBuffer): Font };
  export default opentype;
}
