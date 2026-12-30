// Wraps H.264 frames in an MP4 file: one silent video track, header first, so phones and Instagram open it like any other video.
const u8 = (...v) => v, u16 = (...v) => v.flatMap(x => [x >> 8 & 255, x & 255]), u32 = (...v) => v.flatMap(x => [x >>> 24, x >>> 16 & 255, x >>> 8 & 255, x & 255]), none = n => Array(n).fill(0), str = s => [...s].map(c => c.charCodeAt(0));
const join = parts => { const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; } return all; };
const box = (name, ...parts) => join([u32(8 + parts.reduce((n, p) => n + p.length, 0)), str(name), ...parts]);
const TICKS = 512, MATRIX = u32(65536, 0, 0, 0, 65536, 0, 0, 0, 0x40000000);

/** frames: [{ data: Uint8Array, key: boolean }] in order. avcc: the encoder's decoderConfig.description. */
export function mp4({ width, height, fps, avcc, frames }) {
  const n = frames.length, scale = fps * TICKS, long = n * TICKS, keys = frames.flatMap((f, i) => f.key ? [i + 1] : []), bytes = frames.reduce((s, f) => s + f.data.length, 0);
  const avc1 = box('avc1', none(6), u16(1), none(16), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), none(32), u16(24, 0xffff), box('avcC', new Uint8Array(avcc)));
  const moov = at => box('moov',
    box('mvhd', u32(0, 0, 0, scale, long, 65536), u16(256), none(10), MATRIX, none(24), u32(2)),
    box('trak', box('tkhd', u32(3, 0, 0, 1, 0, long), none(16), MATRIX, u32(width * 65536, height * 65536)),
      box('mdia', box('mdhd', u32(0, 0, 0, scale, long), u16(0x55c4, 0)), box('hdlr', u32(0, 0), str('vide'), none(12), str('video'), u8(0)),
        box('minf', box('vmhd', u32(1, 0, 0)), box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))),
          box('stbl', box('stsd', u32(0, 1), avc1), box('stts', u32(0, 1, n, TICKS)), box('stss', u32(0, keys.length, ...keys)), box('stsc', u32(0, 1, 1, n, 1)), box('stsz', u32(0, 0, n), frames.flatMap(f => u32(f.data.length))), box('stco', u32(0, 1, at)))))));
  const type = box('ftyp', str('isom'), u32(512), str('isomiso2avc1mp41')), head = moov(type.length + moov(0).length + 8);
  return join([type, head, u32(bytes + 8), str('mdat'), ...frames.map(f => f.data)]);
}
