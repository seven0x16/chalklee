import { describe, expect, it } from "vitest";
import { descendants, readXml, type XmlNode } from "../xml";
import { choiceSettings } from "./choices";
import { Binary, canvasTail, readCanvasAnchor } from "./binary";
import { readPictures } from "./pictures";
import { picturePlacement } from "./embedded";
import { lineCap } from "./lineCaps";
import { readFrame } from "./formText";
import { paperScale } from "./metrics";
import { dimension } from "./dimensions";
import { readDimensionStyles } from "./dimensionStyles";
import { StyleReader } from "./styleReader";
import { draw, type DrawingStyles } from "./drawing";

const word = (v: number) => [v & 255, v >>> 8 & 255];
const int = (v: number) => [...word(v), ...word(v >>> 16)];
const float = (v: number) => [...new Uint8Array(new Float32Array([v]).buffer)];
const zero = (n: number) => Array(n).fill(0);
const styles = { fonts: new Map(), theme: "#2080ff", palette: ["#000000", "#ffffff", "#008000"] };
const pen = [...int(0xff01), ...int(0), ...int(80)];
const vertices = (xy: number[]) => [...word(xy.length / 2), ...xy.flatMap(int)];
function segment(tag: number, points: number[], payload: number[] = [], matrix = [0], liquid: number[] = []) {
  return [...word(0x330f), 207, 16, 7, 4, ...word(65535), ...pen, liquid.length ? 32 : 0, ...word(1), ...int(1),
    ...word(tag), ...matrix, ...vertices(points), ...payload, ...liquid, 100];
}
const points = (tag: number, pts: number[], fields: number[], stroke = pen) =>
  [...word(0x3109), 7, 0, 2, 4, ...word(65535), ...word(tag), 0, ...vertices(pts), ...fields, ...stroke];
const dot = points(0x6001, [300, 400], []);
function canvas(shapes: number[][], guides: number[] = [], inline = true) {
  return [...word(0x2020), ...word(65535), ...word(16), ...zero(10), ...word(guides.length), ...word(0),
    ...guides.flatMap(int), ...zero(8), ...int(shapes.length), ...shapes.flat(), ...zero(9), ...zero(inline ? 4 : 0)];
}
function group(child: number[], mode = 0, tiles: number[] = [], transform = [0]) {
  return [...word(0x3008), ...word(7 | mode), 7, 4, ...word(12), ...word(0xb001), ...transform, ...vertices([100,200,4000,4000]),
    ...zero(25), ...tiles, ...word(1), ...child, ...zero(3)];
}
function render(frame: number[], stream: "inline" | "floating" = "inline", following: number[] = [],
                pictures: Parameters<typeof draw>[3] = new Map(), format: DrawingStyles = styles) {
  const bytes = Uint8Array.from([...zero(8), ...int(0x02000837), ...frame, ...following]), original = bytes.slice();
  const result = draw(new Binary(bytes), 12, bytes.length, pictures, format, { stream })!;
  expect(result.incomplete).toBe(false);
  expect(result.end).toBe(12 + frame.length);
  expect(bytes).toEqual(original);
  return new TextDecoder().decode(result.asset.bytes);
}

it("places custom wrap vertices relative to the solid center and reads the following transform", () => {
  const frame = canvas([segment(0x4701, [210, 330, 1600, 1400])], [], false).slice(0, -9);
  frame.splice(20, 2, ...word(0x200a));
  const points = vertices([-2000, -1000, 1000, 0, -2000, 1000]);
  const bytes = Uint8Array.from([...zero(8), ...int(0x02000837), ...frame, ...points,
    0x30, ...float(500), ...float(-120), ...word(0x2888)]);
  const data = new Binary(bytes), start = 12 + frame.length;
  const art = draw(data, 12, bytes.length, new Map(), styles, { stream: "floating" })!;
  expect(art.contour).toEqual([[0, 0], [1, .5], [0, 1]]);
  expect(art.paperWidth).toBeCloseTo(3000 * paperScale);
  expect(art.paperHeight).toBeCloseTo(2000 * paperScale);
  expect(art.origin).toEqual({ x: -595, y: -255 });
  expect(data.word(art.end)).toBe(0x2888);
  expect(() => canvasTail(data, 32, start, start + points.length - 1, false)).toThrow(RangeError);
});

it("preserves the outline origin of a translated floating canvas independently of its local image", () => {
  const frame = canvas([segment(0x4701, [210, 330, 1600, 1400])], [], false);
  const bytes = (x: number, y: number) => Uint8Array.from([...zero(8), ...int(0x02000837),
    ...frame.slice(0, -9), ...word(30), ...word(8), ...zero(4), 0x30, ...float(x), ...float(y)]);
  const read = (data: Uint8Array) => draw(new Binary(data), 12, data.length, new Map(), styles, { stream: "floating" })!;
  const a = read(bytes(0, 0)), b = read(bytes(600, -720));
  expect(a.origin).toEqual({ x: 90, y: 298 });
  expect(b.origin).toEqual({ x: 690, y: -422 });
  expect(a.asset.bytes).toEqual(b.asset.bytes);
});

it("rotates the bounds of a floating illustration before applying the placement once", () => {
  const local = canvas([segment(0x4701, [210, 330, 1600, 1400])], [], false);
  const read = (x: number) => {
    const bytes = Uint8Array.from([...zero(8), ...int(0x02000837), ...local.slice(0, -1),
      63, ...[0, 1, -1, 0, x, 200].flatMap(float), ...word(0x2001)]);
    const result = draw(new Binary(bytes), 12, bytes.length, new Map(), styles, { stream: "floating" })!;
    expect(result.end).toBe(bytes.length - 2);
    return result;
  };
  const a = read(1800), b = read(1900);
  expect(a.origin).toEqual({ x: 400, y: 410 });
  expect(b.origin).toEqual({ x: 500, y: 410 });
  expect(a.asset.bytes).toEqual(b.asset.bytes);
  const svg = new TextDecoder().decode(a.asset.bytes);
  expect(svg).toContain('viewBox="-1400 210 1070 1390"');
  expect(svg).toContain('matrix(0 1 -1 0 0 0)');
});

it("keeps the first page layer fixed and transforms later layers independently", () => {
  const layer = (x: number) => [...canvas([points(0x6001, [x, 400], [])], [], false).slice(0, -1),
    63, ...[0, 2, -1, 0, x * 10, 100].flatMap(float)];
  const frame = [...word(0x2011), ...word(3), ...layer(300), ...layer(500), ...layer(700)];
  const bytes = Uint8Array.from([...zero(8), ...int(0x02000837), ...frame, ...word(0x2001)]);
  const cursor = { end: 0 };
  const page = draw(new Binary(bytes), 16, bytes.length, new Map(), styles, { cursor })!;
  expect(page.incomplete).toBe(false);
  expect(cursor.end).toBe(bytes.length - 2);
  const svg = new TextDecoder().decode(page.asset.bytes);
  expect(svg).not.toContain("3000 100)");
  expect(svg).toMatch(/cx="300".*matrix\(0 2 -1 0 5000 100\).*cx="500".*matrix\(0 2 -1 0 7000 100\).*cx="700"/);
});

it("paints a floating canvas background below the drawing only when its color is set", () => {
  const frame = canvas([dot], [800], false);
  const bare = render(frame, "floating");
  frame.splice(28, 4, ...int(0xff03));
  const filled = render(frame, "floating");
  expect(bare).not.toContain("#008000");
  expect(filled).toMatch(/<svg [^>]+><rect [^>]+fill="#008000"/);
  expect(filled.slice(filled.indexOf("/>") + 2)).toBe(bare.slice(bare.indexOf(">") + 1));
});

it("keeps each holder's opacity and image settings separate from its resource key", () => {
  const read = (version: number, record: number[]) => {
    const bytes = Uint8Array.from([...zero(8), ...int(version), ...record, ...word(0x3008)]);
    const reader = new StyleReader(new Binary(bytes), 12, bytes.length - 2);
    const image = picturePlacement(reader.data, n => reader.take(n));
    expect(reader.pos).toBe(bytes.length - 2);
    return image;
  };
  const neutral = [255, ...word(4), 0,128,128,0, ...int(0)];
  expect(read(0x02000837, neutral)).toEqual({ key: 4, adjustments: undefined });
  const modern = [114, ...word(4), 2,143,91,1, ...int(0xff03)];
  const current = read(0x0106080c, modern);
  expect(current).toEqual({ key: 4, adjustments: { opacity: 114, contrast: 143, brightness: 91, filter: 1, options: 2, tint: 0xff03 } });
  const older = read(0x0106070b, [114,7, ...int(0), ...int(1), ...int(0x8f5b23), ...word(4)]);
  expect(older).toEqual({ key: 4, adjustments: { ...current.adjustments, filter: 0 } });
  expect(() => read(0x0106080c, modern.slice(0,-1))).toThrow(RangeError);
});

it("applies the image descent only to a single automatically aligned inline picture", () => {
  const gif = [...Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64")];
  const entry = [...word(1), ...word(4), ...word(4), ...int(96), ...int(gif.length), ...gif];
  const resource = (version: number, tail: number[]) => {
    const data = new Binary(Uint8Array.from([...zero(8), ...int(version), ...entry, ...tail, ...word(0x1234)]));
    const reader = new StyleReader(data, 12, data.byteLength);
    const images = readPictures(reader);
    expect(images.get(4)?.bytes).toEqual(Uint8Array.from(gif));
    expect(reader.word()).toBe(0x1234);
    return images;
  };
  const modern = resource(0x0106070b, int(400)), old = resource(0x0106060a, []);
  const frame = (matrix = [0]) => [...word(0x3908), 7, 16, 0, 4, ...word(65535), ...word(0xa010), ...matrix,
    ...vertices([0, 0, 1000, 3000]), ...zero(7), 255, ...word(4), 0, 128, 128, 0, ...zero(20)];
  const read = (items: number[][], mode = 0, images = modern) => {
    const bytes = canvas(items);
    bytes.splice(-7, 2, ...word(25)); // 100 units of bottom inset
    bytes.splice(-4, 4, ...int(mode));
    const buffer = Uint8Array.from([...zero(8), ...int(0x02000837), ...bytes]);
    const result = draw(new Binary(buffer), 12, buffer.length, images, styles, { stream: "inline" });
    expect(result).toMatchObject({ end: buffer.length, incomplete: false });
    return result?.baseline;
  };
  expect(read([frame()])).toBe(-501);
  expect(read([frame([8, ...float(2)])])).toBe(-901);
  expect(read([frame()], 3)).toBe(3);
  expect(read([frame()], -71)).toBe(-71);
  expect(read([group(frame())])).toBe(0);
  expect(read([frame(), dot])).toBe(0);
  expect(read([frame()], 0, old)).toBe(0);
  expect(read([frame()], 0, resource(0x02000837, int(3000)))).toBe(0);
});

it("retains the crop of a picture independently of its paper bounds and direction", () => {
  const frame = [...word(0x3908), 7, 16, 0, 4, ...word(65535), ...word(0xa010), 0,
    ...vertices([6000, 100, 1000, 3100, 1000 | 2000 << 16, 2500 | 500 << 16]), ...zero(7), 255, ...word(4), 0,128,128,0, ...zero(20)];
  const bytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>');
  const svg = render(canvas([frame, dot]), "inline", [], new Map([[4, { mime: "image/svg+xml", bytes }]]));
  expect(svg).toContain('translate(6000 100) scale(-1 1)');
  expect(svg).toContain('width="5000" height="3000" viewBox="1000 2500 7000 7000"');
  expect(svg).toContain("data:image/svg+xml;base64," + Buffer.from(bytes).toString("base64"));
  expect(svg).toContain('cx="300"');
});

it("keeps labels and formulas editable in reused, cropped and reflected vector pictures", () => {
  const frame = (x: number) => [...word(0x3908), 7, 16, 0, 4, ...word(65535), ...word(0xa010), 0,
    ...vertices([x, 100, x - 5000, 3100, 1000 | 2000 << 16, 2500 | 500 << 16]), ...zero(7),
    255, ...word(4), 0,128,128,0, ...zero(20)];
  const source = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 5 100 60" width="100" height="60">' +
    '<defs><clipPath id="a"><rect width="40" height="20"/></clipPath></defs>' +
    '<g clip-path="url(#a)"><text x="3" y="12">A &amp; B</text></g>' +
    '<g data-chalklee-math="x+2" data-chalklee-box="12 18 10 4 #123456"><text>x+2</text></g></svg>';
  const images = new Map([[4, { mime: "image/svg+xml", bytes: new TextEncoder().encode(source) }]]);
  const root = readXml(render(canvas([frame(6000), frame(13000)]), "inline", [], images));
  const clips = descendants(root, "clipPath").map(node => node.attrs.id);
  expect(new Set(clips).size).toBe(2);
  const groups = descendants(root, "g");
  expect(groups.flatMap(g => g.attrs["clip-path"] ?? [])).toEqual(clips.map(id => `url(#${id})`));
  expect(groups.flatMap(g => g.attrs["data-chalklee-math"] ?? [])).toEqual(["x+2", "x+2"]);
  expect(descendants(root, "text").map(node => node.text)).toEqual(["A & B", "x+2", "A & B", "x+2"]);
  const boxes = descendants(root, "svg").slice(1).map(node => node.attrs.viewBox);
  expect(boxes).toEqual(Array(2).fill(["1000 2500 7000 7000", "-10 5 100 60"]).flat());
});

it("clips a page title to its fitted viewport when its slot is wider", () => {
  const bytes = Uint8Array.from([...zero(8), ...int(0x02000837), ...canvas([dot], [], false)]);
  const source = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="30 -50 100 50"><text x="30" y="-8">标题</text></svg>';
  const asset = { mime: "image/svg+xml", bytes: new TextEncoder().encode(source) };
  const title = { asset, x: 10 * paperScale, y: 20 * paperScale, width: 400 * paperScale, height: 100 * paperScale };
  const art = draw(new Binary(bytes), 12, bytes.length, new Map(), styles,
    { artwork: { layers: [{ start: 12, end: bytes.length }], fills: [], title } })!;
  const doc = readXml(new TextDecoder().decode(art.asset.bytes));
  expect(descendants(doc, "text").map(node => node.text)).toEqual(["标题"]);
  const box = descendants(doc, "svg")[1].attrs;
  expect(box.overflow).toBe("hidden");
  expect([box.x, box.y, box.width, box.height].map(Number)).toEqual([110, 20, 200, 100]);
});

/** One ordinary presentation stream holding a 44 by 31 DIB. */
function presentationStorage() {
  const storage = Buffer.alloc(12 * 512), end = 0xfffffffe;
  storage.set([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]);
  storage.set([3,0,0xfe,0xff,9,0,6,0], 26);
  storage.fill(255, 76, 1024);
  storage.writeUInt32LE(1, 44);
  storage.writeUInt32LE(1, 48);
  storage.writeUInt32LE(4096, 56);
  storage.writeUInt32LE(0, 76);
  storage.writeUInt32LE(0xfffffffd, 512);
  storage.writeUInt32LE(end, 516);
  for (let i = 2; i <= 10; i++) storage.writeUInt32LE(i < 10 ? i + 1 : end, 512 + i * 4);
  const size = 40 + 44 * 31 * 3;
  const entry = (at: number, name: string, root: boolean) => {
    storage.set(Buffer.from(name, "utf16le"), at);
    storage.writeUInt16LE((name.length + 1) * 2, at + 64);
    storage[at + 66] = root ? 5 : 2;
    storage.fill(255, at + 68, at + 80);
    if (root) storage.writeUInt32LE(1, at + 76);
    storage.writeUInt32LE(root ? end : 2, at + 116);
    storage.writeUInt32LE(root ? 0 : size + 40, at + 120);
  };
  entry(1024, "Root Entry", true);
  entry(1152, "\x02OlePres000", false);
  storage.set([...int(-1), ...int(8), ...int(4), ...int(1), ...int(-1), ...zero(8), ...int(44), ...int(31), ...int(size),
    ...int(40), ...int(44), ...int(31), ...word(1), ...word(24)], 1536);
  return storage;
}

function labelGlyphs(svg: string) {
  const glyphs: { value: string; x: number; y: number; size: number; height: number }[] = [];
  function collect(node: XmlNode, x: number, y: number, stretch: number) {
    const t = node.attrs.transform ?? "";
    const [, dx, dy] = t.match(/translate\(([-.\d]+) ([-.\d]+)\)/) ?? [];
    x += Number(dx ?? 0);
    y += Number(dy ?? 0) * stretch;
    stretch *= Number(t.match(/scale\(1 ([-.\d]+)\)/)?.[1] ?? 1);
    const size = Number(node.attrs["font-size"]);
    if (node.name === "text") glyphs.push({ value: node.text, x, y, size, height: size * stretch });
    for (const child of node.children) collect(child, x, y, stretch);
  }
  collect(readXml(svg), 0, 0, 1);
  return glyphs;
}

describe("EE canvas records", () => {
  it("keeps the passive presentation of an embedded object and the stroke after its size records", () => {
    const storage = presentationStorage();
    const shape = [...word(0x3700), ...zero(4), ...word(65535), ...word(0xd083), 0, ...vertices([0,0,7000,5000]),
      ...zero(5), ...pen, ...int(0x100), ...zero(14), ...int(storage.length), ...storage, ...zero(16)];
    const svg = render(canvas([shape, group(shape), dot]));
    expect(svg.match(/data:image\/bmp;base64,/g)).toHaveLength(2);
    expect(svg).toContain('cx="300"');
    const corrupt = shape.slice();
    corrupt[corrupt.length - storage.length - 16] = 0;
    const bytes = Uint8Array.from([...zero(8), ...int(0x02000837), ...canvas([corrupt, dot])]);
    const image = draw(new Binary(bytes), 12, bytes.length, new Map(), styles, { stream: "inline" });
    expect(image).toMatchObject({ incomplete: true, end: bytes.length });
    expect(new TextDecoder().decode(image?.asset.bytes)).toContain('cx="300"');
  });

  it("keeps media posters, skips counted links and preserves the following shape", () => {
    const holder = (type: number) => [...word(0x3908), 7,16,0,4, ...word(65535), ...word(type), 0];
    const photo = (type: number) => [...holder(type), ...vertices([0,0,900,1200]), ...zero(7), 255, ...word(9), 0,128,128,0, ...zero(4)];
    const tail = zero(16), link = "示例.mp4";
    const video = [...photo(0xa030), ...int(5), 255,254,255,link.length, ...Buffer.from(link,"utf16le"), ...tail];
    const audio = [...holder(0xa040), ...word(0), ...[800,1200,2500,0].flatMap(float), ...int(0), 3, ...Buffer.from("snd"), ...tail];
    const pictures = new Map([[9, { mime: "image/png", bytes: Uint8Array.of(1,2) }]]);
    const svg = render(canvas([video, audio, [...photo(0xa100), ...tail], dot]), "inline", [], pictures);
    expect(svg.match(/data:image\/png;base64,/g)).toHaveLength(2);
    expect(svg).not.toContain(link);
    expect(svg).not.toContain("snd");
    expect(svg).toContain("translate(1200 2500)");
    expect(svg).toContain('cx="300"');
  });

  it("reserves a standalone rotation path in an inline frame without drawing the handle", () => {
    const rotation = (radius: number) => [...word(0x3a08), ...zero(4), ...word(65535), ...word(0x7108),
      0x39, ...[2, .5, -10, 5].flatMap(float), ...vertices([0, 1000]), ...word(0), ...zero(12),
      ...[1000, 1000, radius].flatMap(int)];
    const svg = render(canvas([dot, rotation(1000)]));
    expect(svg).toContain('viewBox="-10 5 4000 1000"');
    const plain = render(canvas([dot]));
    expect(svg.slice(svg.indexOf(">"))).toBe(plain.slice(plain.indexOf(">")));
    expect(render(canvas([dot, group(rotation(1000))]))).toContain('viewBox="100 200 3900 3800"');
    expect(render(canvas([dot, rotation(60000)]))).toBe(plain);
  });

  it("advances past movement bounds, control points and an independent vertical scale", () => {
    const control = (type: number, fields: number[]) => [...word(0x3a08), 7,0,0,4, ...word(65535), ...word(type),
      0, ...vertices([30,50]), ...vertices([20,40]), ...fields];
    const axis = [...word(0x320b), 7,0,0,4, ...word(65535), ...word(0x5003), 0,
      ...vertices([100,200,0,4000]), ...word(0), ...word(100), 0, ...pen, ...zero(4)];
    const frame = points(0xc081, [500,600,800,1000], []);
    const link = (tag: number) => [...word(0x3a08), 7,0,0,4, ...word(65535), ...word(tag), 0, ...vertices([-8000,12000])];
    const controls = [0x7101, 0x7102, 0x7103, 0x7104, 0x7105, 0x7107, 0x710d].map(type => control(type, []));
    const svg = render(canvas([link(0x7001), group(link(0x7002)), ...controls, control(0x7106, [0,0,5000,5000].flatMap(int)),
      control(0x7108, zero(24)), control(0x7109, zero(8)), control(0x710a, int(1)),
      control(0x710b, int(2)), control(0x710c, int(3)), axis, frame, dot]));
    expect(svg).not.toContain("12000");
    expect(svg).toContain("M100,0L100,4000");
    expect(svg).toContain('width="300" height="400"');
    expect(svg).toContain('cx="300"');
  });

  it("distinguishes two axes, single scales, radial lines, arrows and hatched surfaces", () => {
    const scale = (tag: number, xy: number[], fields: number[]) => [...word(0x320b), 7,0,0,4,
      ...word(65535), ...word(tag), 0, ...vertices(xy), ...fields, ...pen, ...zero(4)];
    const ticks = [...word(100), ...word(50), 3];
    const axes = scale(0x5001, [0,0,-500,1000,2000,-500], ticks);
    const axis = scale(0x5002, [100,200,0,4000], ticks);
    const arrow = scale(0x5004, [0,200,500,200,500,400], [1]);
    const radial = scale(0x5005, [0,0,500,500], [...int(1), ...float(500), ...float(0), ...float(0),
      ...int(1000), ...int(1000), 4, ...float(150)]);
    const surface = points(0x6005, [0,300,1000,300], word(250));
    const values = points(0x600b, [500,0,-1000,1000], [...word(0), ...word(100), 0, ...int(0), ...int(50)]);
    const svg = render(canvas([group(axes), axis, arrow, radial, surface, values, dot]));
    expect(svg).toMatch(/M-500,0L2000,0.*M0,-500L0,1000.*M0,200L4000,200/);
    expect(svg).toMatch(/M0,200L250,200L500,200L500,300L500,400.*M1000,500L1000,850.*M1500,1000L1150,1000/);
    expect(svg).toMatch(/M250,300L0,550.*x="500" y="1000"[^>]*>[^<]*0.5.*cx="300"/);
  });

  it("paints empty swatches and styled cells inside a figure without consuming the next object", () => {
    const cell = (x: number, text: string) => [...word(16), ...int(1), ...word(1), ...int(text.length),
      ...Buffer.from(text, "utf16le"), ...(text ? [...word(text.length), ...word(1)] : []),
      ...word(0), ...word(0), ...word(100), ...zero(5), ...word(65535), ...zero(3),
      ...[x, 0, x + 1, 1, x].flatMap(word), ...zero(3)];
    const grid = [...word(0x3908), 7, 16, 0, 4, ...word(65535), ...word(0xa001), 0,
      ...vertices([0, 0, 16000, 4000]), ...zero(11), ...word(0x180), ...int(2), ...word(2), ...word(1),
      ...cell(0, ""), ...cell(1, "12.45"), ...int(0x3302), ...zero(10), ...int(8000), ...int(8000), ...int(4000), ...zero(16)];
    const gold = { type: 1, width: 4, ink: 0xffffcc00 };
    const blank = Array.from({ length: 6 }, () => undefined);
    const svg = render(canvas([grid, dot]), "inline", [], new Map(), { ...styles,
      fonts: new Map([[1, { size: 14, color: "#ffffff" }]]),
      tableFormat: { paragraphs: new Map([[0, { align: "right" }]]), cells: new Map([
        [0, { fill: 0x8003, rules: [...blank.slice(0, 4), gold, undefined] }],
        [1, { fill: 0xff102030, rules: blank }]
      ]) }
    });
    expect(svg).toMatch(/fill="#ffffff33".*fill="#00800080".*fill="#102030".*stroke="#ffcc00"/);
    expect(svg).toMatch(/fill="#ffffff"[^>]*>12\.45<\/text>/);
    expect(svg).toContain('cx="300"');
  });

  it.each([8, 2])("honors a local answer rule inside a diagram cell and text box (%i)", mode => {
    const row = (key: number, value: string) => [...word(1), ...int(value.length), ...Buffer.from(value, "utf16le"),
      ...word(value.length), ...word(1), ...word(key), ...word(0), ...word(100), ...zero(5)];
    const frame = [...word(0x3908), 7, 16, 0, 4, ...word(65535), ...word(0xa004), 0, ...vertices([0,0,8000,4000]),
      ...zero(7), ...int(7), ...int(2), ...row(1, "答案甲"), ...row(2, "注释"), ...word(65535), ...zero(6), ...zero(16)];
    const grid = [...word(0x3908), 7, 16, 0, 4, ...word(65535), ...word(0xa001), 0, ...vertices([0,4000,8000,8000]),
      ...zero(11), ...word(0x180), ...int(1), ...word(1), ...word(1), ...word(16), ...int(2), ...row(1, "答案乙"), ...row(2, "结论"),
      ...word(65535), ...zero(3), ...[0,0,1,1,0].flatMap(word), ...zero(3), ...int(0x3302), ...zero(10),
      ...int(8000), ...int(4000), ...zero(16)];
    const paragraphs = new Map([[1, { type: 9 }], [2, { type: 0 }]]);
    const fields = new Uint8Array(46);
    const view = (bits: number) => {
      fields[10] = bits;
      const exam = choiceSettings(new Binary(fields), 0, []);
      return render(canvas([frame, grid, dot]), "inline", [], new Map(), {
        ...styles, paragraphs, tableFormat: { paragraphs }, exam, fonts: new Map([[1, { size: 14 }]])
      });
    };
    expect(view(0)).toMatch(/答案甲.*注释.*答案乙.*结论/);
    const visible = view(mode);
    expect(visible).not.toContain("答案");
    expect(visible).toMatch(/注释.*结论.*cx="300"/);
  });

  it("reads either compact path form independently of the canvas version", () => {
    const line = segment(0x4701, [10,20,200,300]);
    const one = [...line.slice(0,20), 2, ...line.slice(27)];
    const list = [...line.slice(0,20), 1, ...line.slice(23)];
    const svg = render(canvas([one, list, dot]));
    expect(svg.match(/M10,20L200,300/g)).toHaveLength(2);
    expect(svg).toContain('cx="300"');
  });

  it("rotates the full set of terminal markers with the first nonzero tangent", () => {
    const marker = (kind: number, tail = false) => {
      const extents: number[][] = [];
      const ink = lineCap(0x400 | kind, [[0, 0], [0, 0], [1000, 0]], tail, 20, "#223344", "#ffffff", p => extents.push(p));
      return { ink, extents };
    };
    for (let k = 1; k <= 47; k++) {
      const { ink, extents } = marker(k);
      expect(ink).toBeTruthy();
      expect(extents.length).toBeGreaterThan(1);
      expect(extents.flat().every(Number.isFinite)).toBe(true);
      const reflected = marker(k, true).extents.map(([x]) => 1000 - x);
      expect(reflected.sort((a, b) => a - b)).toEqual(extents.map(([x]) => x).sort((a, b) => a - b));
    }
    expect(marker(10, true).ink).toContain('d="M880,80L1000,0L880,-80" fill="none"');
    expect(marker(19).ink).toContain('fill="#ffffff"');
    expect(marker(20).ink).toContain('fill="#223344"');
    expect(marker(31).ink).toContain('r="40"');
    expect(marker(40).ink).toContain('cx="160"');
    expect(marker(48).ink).toBeUndefined();
  });

  it("routes straight, alternating and curved connectors with separate terminal caps", () => {
    const connector = (tag: number, route: number[]) => [...word(0x3a03), 7, 0, 2, 4, ...word(65535),
      ...word(tag), 0, ...vertices([0,0,4000,2000]), ...zero(8), ...route, ...pen, ...word(0), ...word(0x302)];
    const svg = render(canvas([connector(0x9001, []), connector(0x9002, [0x12, ...int(900), ...int(2200)]),
      connector(0x9003, [0x80]), dot]));
    // A 60-unit arrowhead takes 738 units off the shaft. The
    // two endpoints of the cap itself do not move with the shaft.
    expect(svg).toContain("M0,0L3340,1670");
    expect(svg).toContain("M0,0L0,900L2200,900L2200,2000L3262,2000");
    expect(svg).toContain("M4000,2000L3220,1760L3220,2240Z");
    expect(svg).toContain("M0,0C0,972 1407,1789 3255,1964");
    expect(svg).toContain('cx="300"');
  });

  it("bridges long wire crossings in either direction without consuming the next object", () => {
    const wire = (points: number[]) => [...word(0x3a03), 7, 0, 2, 4, ...word(65535), ...word(0x9404),
      0, ...vertices(points), ...zero(8), ...pen, ...zero(4)];
    const svg = render(canvas([wire([0,0,1000,0,2000,0,2000,1000,2000,2000]),
      wire([0,1000,0,700,0,0]), wire([0,2000,0,1000,0,0]), dot]));
    expect(svg).toContain("M0,0L600,0C600,-221 779,-400 1000,-400C1221,-400 1400,-221 1400,0L2000,0");
    expect(svg).toContain("M0,1000L0,700L0,0");
    expect(svg).toContain("M0,2000L0,1400C221,1400 400,1221 400,1000C400,779 221,600 0,600L0,0");
    expect(svg).toContain('cx="300" cy="400"');
  });

  it("trims bonds at a later atom label and preserves the second stroke and wedge direction", () => {
    const atom = [...word(0x3908), 7,16,0,4, ...word(65535), ...word(0xa002), 9, ...zero(21),
      ...word(128), ...int(1), ...word(1), ...int(1), ...word(67), ...word(1), ...word(1), ...word(0),
      ...word(65535), ...word(100), ...zero(16)];
    const bond = (y: number, flags: number) => points(0x6010, [0,y,4000,y], [flags, ...word(40)]);
    const svg = render(canvas([bond(0, 0), atom, bond(2500, 17), bond(4000, 0x20 | 13), dot]));
    expect(svg).toMatch(/M[1-9][\d.]*,0L4000,0/);
    expect(svg).toContain(">C</text>");
    expect(svg).toContain("M0,2500L4000,2500M200,2100L3800,2100");
    expect(svg).toContain("M4000,4000L-66,4200L-66,3800Z");
    expect(svg).toContain('cx="300"');
  });

  it("quantizes tick limits at either end and lays out signed fractions on a reversed ruler", () => {
    const axis = (flags: number, increment: number, step = 2400) => [
       ...word(0x320b), 183, 0, 7, 4, ...word(65535), ...word(0x5006), 0, ...vertices([0,0,-6400,0,6400,0]),
       ...word(flags), ...word(step), ...int(10), ...int(increment), ...zero(12), 0,
       ...word(400), ...word(60), ...word(20), ...int(0xff01), ...int(0xff01), ...zero(25), 3,
       ...float(1), ...float(1), ...word(1), ...zero(24), 0, ...pen, ...word(0x400), ...word(0x302)
    ];
    const half = render(canvas([axis(0x121, 0x80010002), dot]));
    expect(half).toContain('aria-label="−1"');
    expect(half).not.toContain('aria-label="1"');
    expect(half).toContain('aria-label="1/2"');
    expect(half).toMatch(/aria-label="−1\/2"><path[^>]*\/><text[^>]*>1<\/text><path[^>]*\/><text[^>]*>2<\/text>/);
    expect(half).toContain('d="M4800,');
    expect(half).not.toContain('d="M-4800,');
    const decimal = render(canvas([axis(0x520, 5000, 24), dot]));
    expect(decimal).toContain('aria-label="0.5"');
    expect(decimal).toContain('d="M1200,');
    expect(decimal).not.toContain('d="M600,');
    expect(decimal).not.toContain('aria-label="1"');
  });

  it("keeps section ticks on one baseline, circular rulers and concentric arcs", () => {
    const ticks = points(0x6004, [100,500,-100,400,350,700], int(200));
    const rings = points(0x6003, [0,0,0,0], [...int(1), ...float(1000), ...zero(8), ...int(100), ...int(200),
      ...int(300), ...float(400)]);
    const ruler = points(0x6009, [-1000,0,0,-1000,1000,0], [...word(200), ...word(300), 1]);
    const svg = render(canvas([ticks, rings, ruler, dot]));
    expect(svg).toContain("M-100,500L350,500");
    expect(svg).toContain("M100,500L100,300M-100,500L-100,300M350,500L350,300");
    expect(svg.match(/cx="100" cy="200" r="/g)).toHaveLength(3);
    expect(svg).toMatch(/r="1000".*r="700".*r="400"/);
    expect(svg).toContain('cx="300"');
  });

  it("keeps the terminal straight segments of a winding and the curved edge of a surface", () => {
    const coil = segment(0x410d, [0,0,1600,0], [...int(200), ...int(200)]);
    const band = segment(0x480f, [-1000,0,0,-1000,1000,0], [...word(250), 0]);
    const svg = render(canvas([coil, band, dot]));
    expect(svg).toMatch(/M0,0L200,0C[^"]+1400,0L1600,0/);
    expect(svg).toMatch(/M-1000,0C[^"]*1000,0/);
    expect(svg).toContain('cx="300"');
  });

  it.each([1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])("reads only the fields of dimension style %i before a sparse key", type => {
    const txt = type === 11 || type === 13;
    const raw = [...zero(8), ...int(0x02000837), ...word(2), ...word(12),
      ...word(0), type, ...word(0x3ff7), 3, ...int(0xff112233), ...word(70), ...int(44), ...int(0xffabcdef),
      ...txt ? [] : word(45), ...type <= 3 ? [4] : [], ...type <= 2 ? [6, ...int(0xff334455), ...[10,20,30,40].flatMap(word)] : [],
      ...word(12), 1, ...word(0)];
    const reader = new StyleReader(new Binary(Uint8Array.from(raw)), 12, raw.length);
    const map = readDimensionStyles(reader), first = map.get(0)!;
    expect(reader.pos).toBe(raw.length);
    expect(first).toMatchObject({ type, pattern: 3, width: 70, text: 44 });
    expect(first.tip).toBe(txt ? undefined : 45);
    expect(first.secondTip).toBe(type <= 3 ? 4 : undefined);
    expect(first.extension?.width).toBe(type <= 2 ? 20 : undefined);
    expect(map.get(12)).toMatchObject({ type: 1, width: 40, ink: 0xff01 });
  });

  it("uses distinct dimension and witness pens and scales legacy widths once", () => {
    const raw = [...zero(8), ...int(0x01070612), ...word(1), ...word(9), ...word(9), 1, ...word(0xa07),
      3, ...int(0xff123456), ...word(142), ...int(0xff56789a), ...word(25)];
    const dimensions = readDimensionStyles(new StyleReader(new Binary(Uint8Array.from(raw)), 12, raw.length));
    const caption = [...word(16), ...int(1), ...word(1), ...int(1), ...word(65),
      ...word(1), ...word(1), ...word(0), ...word(65535), ...word(0)];
    const horizontal = [...word(0x3e00), 7, 0, 2, 4, ...word(65535), ...word(0x8001), 0,
      ...vertices([10,20]), ...word(9), ...int(0), 1, ...caption, ...zero(8), ...int(6000), ...int(30), 0, ...int(3000), 0];
    const svg = render(canvas([horizontal, dot]), "inline", [], new Map(), { ...styles, dimensions });
    expect(svg).toMatch(/M10,272L10,3500"[^>]*stroke="#56789a" stroke-width="25"/);
    expect(svg).toMatch(/M3005,3000L1313,3000"[^>]*stroke="#123456" stroke-width="71" stroke-dasharray="284 213"/);
    expect(svg).toMatch(/M3005,3000L4697,3000"[^>]*stroke="#123456" stroke-width="71" stroke-dasharray="284 213"/);
    expect(svg).toMatch(/>A<.*cx="300"/);
  });

  it("spaces secondary dimensions relative to the first line and shares the starting witness", () => {
    const interval = (x: number, level: number, c: number) => [
      ...word(8), ...int(1), ...word(1), ...int(1), ...word(c), ...word(1), ...word(1),
      ...word(0), ...word(65535), ...word(0), ...zero(8), ...int(x), ...int(0), 0, ...int(level), 0
    ];
    const shape = [...word(0x3e00), 7, 0, 2, 4, ...word(65535), ...word(0x8001), 0,
      ...vertices([200,0]), ...word(4), ...float(0), 3, ...interval(6000, 6000, 65),
      ...interval(8000, 1200, 66), ...interval(12000, -1799, 67)];
    const raw = [...zero(8), ...int(0x02000837), ...word(1), ...word(4), ...word(4), 1, ...word(0x3400),
      ...word(800), ...word(100), ...word(300)];
    const dimensions = readDimensionStyles(new StyleReader(new Binary(Uint8Array.from(raw)), 12, raw.length));
    const svg = render(canvas([shape, dot]), "inline", [], new Map(), { ...styles, dimensions });
    expect(svg.match(/M200,100L200,7900/g)).toHaveLength(1);
    for (const [x, y] of [[6000, 6000], [8000, 7600], [12000, 4400]]) {
      const center = (200 + x) / 2;
      expect(svg).toContain(`M${center},${y}L938,${y}`);
      expect(svg).toContain(`M${center},${y}L${x - 738},${y}`);
    }
    expect(svg).toContain("M8000,100L8000,7900");
    expect(svg).toMatch(/>A<.*>B<.*>C<.*cx="300"/);
  });

  it("reads angular branches after the direction flag and keeps chained arcs on the same radius", () => {
    const record = (name: number, angle: number, branches = 0) => [
      ...word(8), ...int(1), ...word(1), ...int(1), ...word(name), ...word(1), ...word(1),
      ...word(0), ...word(65535), ...word(0), ...zero(8), ...float(angle), ...int(4400), branches, 1
    ];
    const arc = [...word(0x3e00), 7, 0, 2, 4, ...word(65535), ...word(0x8002), 0,
      ...vertices([0,0]), ...word(0), ...float(0), ...int(4500), 1, ...record(65, 1, 1),
      ...record(66, 1.5), ...int(-1600), 0, ...int(4000), 1, ...record(67, 2)];
    const svg = render(canvas([arc, dot]));
    expect(svg.match(/A4000 4000/g)).toHaveLength(2);
    expect(svg).toContain("A2400 2400");
    expect(svg).toMatch(/>A<.*>B<.*>C<.*cx="300"/);
  });

  it("reads labels, angle chains, circled numbers and braces without consuming the next shape", () => {
    const label = (c: string) => [...word(16), ...int(1), ...word(1), ...int(1), ...word(c.charCodeAt(0)),
      ...word(1), ...word(1), ...word(0), ...word(65535), ...word(0)];
    const dim = (tag: number, pts: number[], fields: number[]) => [...word(0x3e00), 7, 0, 2, 4,
      ...word(65535), ...word(tag), 0, ...vertices(pts), ...word(0), ...fields];
    const angle = dim(0x8002, [0,0], [...float(0), ...int(3500), 1, ...label("α"), ...zero(8),
      ...float(Math.PI / 2), ...int(3500), 0, 1, ...int(2500), 0]);
    const numbered = dim(0x8004, [0,0,1000,0], [1, ...label("2"), 2]);
    const brace = dim(0x800b, [0,2000,4000,2000], [1, ...label("b"), ...int(-800), ...float(0)]);
    const oblique = dim(0x8003, [0,0,2000,2000], [1, ...label("斜"), ...word(1)]);
    const straight = dim(0x8103, [0,0,0,2000], [1, ...label("直"), ...word(2)]);
    const inner = dim(0x800a, [0,0,1000,1000], [1, ...label("内"), ...float(0), ...int(500), ...int(500)]);
    const svg = render(canvas([angle, group(numbered), brace, oblique, straight, inner, dot]));
    expect(svg).toMatch(/>斜<.*>直<.*>内<.*cx="300"/);
    expect(svg).toMatch(/A2500 2500 [^>]+.*>α</);
    expect(svg).toMatch(/r="1250".*>2</);
    expect(svg).toMatch(/Q2000,1680 2000,1200.*>b</);
    expect(svg).toContain('cx="300"');
  });

  it("builds surface finish symbols from one anchor or a leader and rotates each label with it", () => {
    const finish = (flags: number, angle: number, text = "", pts = [0, 0]) => [
      ...word(0x3e00), 7, 0, 2, 4, ...word(65535), ...word(0x800c), 0, ...vertices(pts), ...word(0), text.length,
      ...Array.from(text).flatMap(c => [...word(16), ...int(1), ...word(1), ...int(1), ...word(c.charCodeAt(0)),
        ...word(1), ...word(1), ...word(0), ...word(65535), ...word(0)]),
      ...word(flags), ...float(angle)
    ];
    const bare = render(canvas([finish(0, 0), dot]));
    expect(bare).toContain("M-807,-1398L0,0L1615,-2796");
    const svg = render(canvas([finish(0x11, Math.PI / 2, "a"), finish(0x76, Math.PI, "bcd", [0, 0, -4000, 800]), dot]));
    expect(svg).toMatch(/rotate\(90\).*<path [^>]+L0,0L.*>a<.*translate\(-5615 800\).*rotate\(180\).*<circle .*<circle .*?>b<.*>c<.*>d<.*cx="300"/);
    const right = render(canvas([finish(4, Math.PI / 6, "", [0, 0, 4000, 800]), dot]));
    expect(right).toMatch(/translate\(5615 800\).*M-5615,-800L-1615,0L1615,0.*<circle .*cx="300"/);
    for (const [i, mark] of ["=", "⊥", "X", "M", "C", "R", "P"].entries()) {
      const shape = render(canvas([group(finish((i + 1) << 8, Math.PI * 1.5)), dot]));
      expect(shape).toContain(">" + mark + "</text>");
      expect(shape).toContain('cx="300"');
    }
  });

  it("rejects invalid surface finish angles and incomplete records before the next shape", () => {
    const read = (angle: number, short = 0) => {
      const bytes = new Binary(Uint8Array.from([...vertices([0, 0]), ...word(0), 0, ...word(1), ...float(angle)]));
      return dimension(bytes, 0x800c, 0, 19 - short, () => {}, styles, () => "", () => { throw new Error(); });
    };
    expect(read(0).end).toBe(19);
    expect(() => read(0, 1)).toThrow(RangeError);
    expect(() => read(NaN)).toThrow(RangeError);
  });

  it("places a long dimension label beyond the end and keeps rotated or reversed tips pointing at the witness", () => {
    const box = (s: string) => [...word(16), ...int(1), ...word(1), ...int(s.length),
      ...Buffer.from(s, "utf16le"), ...word(s.length), ...word(1), ...word(0), ...word(65535), ...word(0)];
    function shape(from: number, to: number, text: string, angle = 0, chain?: number, fit = 0) {
      const record = [...word(0x3e00), 7, 0, 2, 4, ...word(65535), ...word(0x8001), 0,
        ...vertices([from, 0]), ...word(6), ...float(angle), 1, ...box(text), ...zero(8), ...int(to), ...int(0), 0,
        ...int(2500), ...chain === undefined ? [0] : [1, ...box("Q"), ...zero(8), ...int(chain), ...int(0), 0]];
      const dimensions = new Map([[6, { type: 1, pattern: 0, width: 40, ink: 0xff01, text: 0x280050 | fit << 16, background: 0, tip: 0x301 }]]);
      return render(canvas([record, dot]), "inline", [], new Map(), { ...styles, dimensions });
    }
    const centers = (svg: string) => [...svg.matchAll(/translate\(([-.\d]+) [-.\d]+\)"><g font-family=/g)].map(m => Number(m[1]));
    expect(centers(shape(0, 16000, "12345"))).toEqual([8000]);
    const small = shape(0, 2100, "12345", 90);
    expect(centers(small)[0]).toBeGreaterThan(2100 + 1200);
    expect(small).toMatch(/M0,2500L-780,.*M2100,2500L2880,.*>12345<.*cx="300"/);
    const reversed = shape(2100, 0, "12345");
    expect(centers(reversed)[0]).toBeLessThan(-1200);
    const pair = centers(shape(0, 2100, "12345", 0, 15000));
    expect(pair[0]).toBeLessThan(0);
    expect(pair[1]).toBe(8550);
    // The label and the two tips fit separately but not together.
    const sample = (fit: number) => shape(0, 4000, "1234", 0, undefined, fit);
    for (const mode of [0, 1, 4]) {
      expect(centers(sample(mode))).toEqual([2000]);
      expect(sample(mode)).toMatch(/M0,2500L-780,.*M4000,2500L4780,/);
    }
    expect(centers(sample(2))[0]).toBeGreaterThan(4000);
    expect(sample(2)).toMatch(/M0,2500L780,.*M4000,2500L3220,/);
    expect(centers(sample(3))[0]).toBeGreaterThan(centers(sample(2))[0]);
    expect(sample(3)).toMatch(/M0,2500L-780,.*M4000,2500L4780,/);
  });

  it("keeps a horizontal label upright and interrupts the shaft at the rotated text box", () => {
    const box = [...word(16), ...int(1), ...word(1), ...int(1), ...word(65),
      ...word(1), ...word(1), ...word(0), ...word(65535), ...word(0)];
    const record = [...word(0x3e00), 7, 0, 2, 4, ...word(65535), ...word(0x8001), 0,
      ...vertices([0,0]), ...word(6), ...float(90), 1, ...box, ...zero(8), ...int(10000), ...int(0), 0, ...int(2500), 0];
    function shape(text: number) {
      const dimensions = new Map([[6, { type: 1, pattern: 0, width: 40, ink: 0xff01, text, background: 0, tip: 0x301 }]]);
      return render(canvas([record, dot]), "inline", [], new Map(), { ...styles, dimensions });
    }
    const horizontal = shape(0x280010);
    expect(horizontal).toContain("rotate(90 5000 2500)");
    const arms = [...horizontal.matchAll(/M(\d+),2500L(738|9262),2500"/g)].map(m => +m[1]);
    expect(arms).toHaveLength(2);
    expect(arms[1] - arms[0]).toBeGreaterThan(1100);
    expect(arms[0] + arms[1]).toBe(10000);
    const parallel = shape(0x280050);
    expect(parallel).toContain("M5000,2500L738,2500");
    expect(parallel).toContain("M5000,2500L9262,2500");
    const suppressed = shape(0x280550);
    expect(suppressed).not.toContain("M5000,2500L738,2500");
    expect(suppressed).not.toContain("M0,252L0,3000");
    expect(suppressed).toContain("M5000,2500L9262,2500");
    expect(suppressed).toContain("M10000,252L10000,3000");
  });

  it("keeps upper and lower tolerances in a stacked label and uses the two dimension end styles", () => {
    const tolerance = (n: string) => [...word(16), ...int(1), ...word(1), ...int(n.length), ...Buffer.from(n, "utf16le"),
      ...word(n.length), ...word(1), ...word(0), ...word(65535), ...word(0)];
    const upper = tolerance("+0.2"), lower = tolerance("-0.1");
    const label = [...word(16), ...int(1), ...word(1), ...int(1), ...word(8), ...word(0x11), ...word(1),
      ...word(4), 2, ...upper, ...lower, ...word(0), ...word(65535), ...word(0)];
    const record = [...word(0x3e00), 7, 0, 2, 4, ...word(65535), ...word(0x8001), 0,
      ...vertices([0,0]), ...word(6), ...float(0), 1, ...label, ...zero(8), ...int(16000), ...int(0), 0, ...int(2500), 0];
    const dimensions = new Map([[6, { type: 1, pattern: 0, width: 40, ink: 0xff123456, text: 0x280050,
      background: 0, tip: 0x301, secondTip: 16 }]]);
    const svg = render(canvas([record, dot]), "inline", [], new Map(), { ...styles, dimensions });
    expect(svg).toContain("M0,2500L780,2680L780,2320Z");
    expect(svg).toContain('cx="16000" cy="2500" r="210"');
    const glyphs: { text: string; y: number; size: number }[] = [];
    function collect(node: XmlNode, y = 0) {
      const dy = node.attrs.transform?.match(/^translate\([^ ]+ ([-.\d]+)\)$/)?.[1];
      y += Number(dy ?? 0);
      if (node.name === "text") glyphs.push({ text: node.text, y, size: Number(node.attrs["font-size"]) });
      for (const child of node.children) collect(child, y);
    }
    collect(readXml(svg));
    expect(glyphs.map(c => c.text).join("")).toMatch(/^\+0\.2[−-]0\.1$/);
    expect(glyphs[0].y).toBeLessThan(glyphs.at(-1)!.y);
    expect(Math.max(...glyphs.map(c => c.y + c.size / 2))).toBeCloseTo(2500 - 20);
    expect(svg).toContain('cx="300"');
  });

  it("reads all label boxes before dimension fields, including an unlabelled leader", () => {
    const box = (c: string) => [...word(8), ...int(1), ...word(1), ...int(1), ...word(c.charCodeAt(0)),
      ...word(1), ...word(1), ...word(0), ...word(65535), ...word(0)];
    const mark = (tag: number, payload: number[]) => [...word(0x3e00), 7, 0, 2, 4, ...word(65535),
      ...word(tag), 0, ...vertices([0,0,3000,0]), ...word(0), ...payload];
    const pair = mark(0x8004, [2, ...box("甲"), ...box("乙"), 2]);
    const bare = mark(0x8003, [0, ...word(4)]);
    const svg = render(canvas([pair, bare, dot]));
    expect(svg).toMatch(/>甲<.*>乙<.*M0,0L3000,0.*cx="300"/);
    expect(svg.match(/r="1250"/g)).toHaveLength(2);
  });

  it("keeps diameter, radius, datum, leader and tolerance labels separate from the next segment", () => {
    const mark = (index: number, suffix: number[]) => [...word(0x3e00), 7, 0, 2, 4, ...word(65535), ...word(0x8000+index),
      0, ...vertices([0,0,3000,0]), ...word(0), 1, ...word(16), ...int(1), ...word(1), ...int(1),
      ...word(64 + index), ...word(1), ...word(1), ...word(0), ...word(65535), ...word(0), ...suffix];
    const limits = [0, 0, 1000, 350].flatMap(int).concat(float(0));
    const cut = [...word(0x3e00), 7,0,2,4, ...word(65535), ...word(0x800e), 0,
      ...vertices([0,0,0,4000]), ...word(0), 4, 1, ...word(0), ...word(65)];
    const svg = render(canvas([mark(6, limits), mark(7, limits), mark(8, int(0)), mark(9, []),
      mark(12, zero(6)), mark(13, [...float(0), ...int(50), ...int(100)]), mark(15, word(0)), cut, dot]));
    expect(svg).toMatch(/M-1000,0L1000,0.*>F<.*M0,0L1000,0.*>G<.*>H<.*>I<.*>L<.*>M<.*>O</);
    expect(svg).toMatch(/M0,0L0,4000.*>A<.*>A<.*cx="300"/);
  });

  it("unions a custom canvas extent with the padded ink independently on each axis", () => {
    const box = canvas([segment(0x4701, [0,0,500,500])]);
    box[21] = 0x10;
    box.splice(box.length - 13, 8, ...[-1000, -8000, 200, -8000].flatMap(int));
    expect(render(box)).toContain('viewBox="-1000 -400 1900 1300"');
  });

  it("keeps layers in page order and skips empty paragraph models and holder transforms", () => {
    const line = [...word(1), ...int(1), ...word(65), ...word(1), ...word(1), ...zero(11)];
    const models = [...word(65535), 0, 128, ...zero(4), ...word(0), ...int(1), ...word(1), ...int(0), ...zero(14), ...word(65535)];
    const label = [...word(0x3908), 7, 16, 0, 4, ...word(1), ...word(0xa004), 0, ...vertices([0,0,500,900]),
      ...zero(7), ...int(7), ...int(1), ...line, ...models, ...pen, ...int(0xa0000000), ...word(3), ...zero(40)];
    const front = points(0x6001, [800, 900], []);
    const bytes = Uint8Array.from([...zero(8), ...int(0x02000837), ...word(0x2011), ...word(2),
      ...canvas([label, dot], [], false), ...canvas([front], [], false), ...dot]);
    const page = draw(new Binary(bytes), 16, bytes.length, new Map(), styles)!;
    const svg = new TextDecoder().decode(page.asset.bytes);
    expect(page.incomplete).toBe(false);
    expect(svg).toMatch(/>A<\/text>.*cx="300".*cx="800"/);
    expect(svg.match(/<circle /g)).toHaveLength(2);
  });

  function textHolder(tag: number, code: number, flags = 0, tail: number[] = []) {
    return [...word(0x3908), 7,16,0,4, ...word(1), ...word(tag), 0, ...vertices([0,0,2000,900]),
      ...zero(7), ...int(7), ...int(1), ...word(1), ...int(1), ...word(code), ...word(1), ...word(1), ...zero(11),
      ...word(65535), 0, 128, ...zero(4), ...word(0), ...int(1), ...word(1), ...int(0), ...zero(14), ...word(65535),
      ...zero(12), ...int(flags), ...tail];
  }

  it("keeps text and text holders inside a diagram in stream order", () => {
    const literal = points(0x6006, [0,0,1200,900], [...zero(10), 1, ...word(88)], zero(16));
    const svg = render(canvas([literal, group(textHolder(0xa008, 89)), textHolder(0xafff, 90), dot]));
    expect(svg).toMatch(/>X<.*>Y<.*>Z<.*cx="300"/);
  });

  it.each([0xa004, 0xa008, 0xafff])("reads optional holder and content keys independently for %i", tag => {
    const reference = (value: string) => value ? [...word(7), ...word(0), ...int(1),
      ...word(1), ...int(1), ...word(value.charCodeAt(0)), ...word(1), ...word(1), ...zero(11), ...word(65535), ...zero(6)]
      : word(0);
    const box = (hint: string, body: string) => [...word(0x3908), 7, 16, 0, 4, ...word(1), ...word(tag), 0,
      ...vertices([0, 0, 5200, 3000]), ...zero(5), ...reference(hint), ...reference(body), ...zero(16)];
    const svg = render(canvas([box("甲", "乙"), box("丙", ""), box("", ""), box("", "丁"), dot]));
    expect(svg).toMatch(/>乙<.*>丁<.*cx="300"/);
    expect(svg).not.toMatch(/[甲丙]/);
  });

  it("uses the current placement of a text holder and continues past its saved geometry", () => {
    const old = [...[400,5000,3000,7000].flatMap(int), ...[1,0,0,1,1200,-550].flatMap(float)];
    const drawFrame = (flags: number, tail: number[]) =>
      render(canvas([group(textHolder(0xa008, 89, flags, tail)), dot]));
    const expected = drawFrame(1, []);
    expect(expected).toMatch(/>Y<.*cx="300"/);
    expect(drawFrame(0x20000001, word(21))).toBe(expected);
    expect(drawFrame(0x80000001, old)).toBe(expected);
    expect(drawFrame(0xa0000001, [...word(21), ...old])).toBe(expected);
  });

  it("draws a separate rule at each empty line's snapped lower edge in a text frame", () => {
    const line = (style: number) => [...word(1), ...int(0), ...word(style), ...word(25), ...word(200), ...zero(5)];
    const box = [...word(0x3908), 7, 16, 0, 4, ...word(65535), ...word(0xa004), 0, ...vertices([0,0,8000,16000]),
      ...zero(7), ...int(7), ...int(3), ...line(1), ...line(2), ...line(1), ...word(65535), 0, 0, ...word(400), ...word(200), ...zero(16)];
    const svg = render(canvas([box, dot]), "inline", [], new Map(), { ...styles,
      fonts: new Map([[1, { font: "宋体", size: 14 }]]), paragraphs: new Map([[1, { frame: 5 }]]),
      rowRules: new Map([[5, { ink: 0xff03, dash: 2 }]]) });
    const rules = [...svg.matchAll(/<path d="M400 ([.\d]+) L7600 [^"]+"[^>]*stroke="#008000"[^>]*stroke-dasharray="360 180"/g)];
    expect(rules.map(match => Number(match[1]))).toEqual([3080, 8840]);
    expect(svg).toContain('cx="300"');
  });

  it("lays out text from the inset origin, preserving type size and aligning the next run to its tab", () => {
    const renderAt = (text: string, width: number, extra: Partial<DrawingStyles> = {}) => {
      const line = [...word(1), ...int(text.length), ...Buffer.from(text, "utf16le"), ...word(text.length), ...word(1),
        ...word(1), ...word(0), ...word(100), ...zero(5)];
      const box = [...word(0x3908), 7, 16, 0, 4, ...word(65535), ...word(0xa004), 0, ...vertices([100,200,100+width,4000]),
        ...zero(7), ...int(7), ...int(1), ...line, ...word(65535), 0, 0, ...word(400), ...word(200), ...zero(16)];
      return render(canvas([box, dot]), "inline", [], new Map(), { ...styles, fonts: new Map([[1, { size: 1000 * paperScale }]]), ...extra });
    };
    const narrow = renderAt("甲", 1300);
    expect(narrow).toMatch(/<text x="500" y="900" [^>]*>甲<.*cx="300"/);
    expect(Number(narrow.match(/font-size="([^"]+)"/)?.[1])).toBeCloseTo(1000);
    expect(renderAt("甲\t乙", 9000)).toMatch(/x="500".*>甲<.*x="3500".*>乙</);
    const lined = renderAt("甲\t乙", 9000, {
      paragraphs: new Map([[1, { tabs: 7 }]]), tabs: new Map([[1, 4]]),
      tabStops: new Map([[7, [{ position: 5400 * paperScale, align: "right" as const }]]])
    });
    expect(lined).toMatch(/translate\(500 400\) scale\(1\).*甲<.*stroke-dasharray=.*乙<.*cx="300"/);
    expect(Number(lined.match(/translate\(([-.\d]+) 0\)"><text [^>]*>乙</)?.[1])).toBeCloseTo(4400);
  });

  it("keeps the drawing after a text frame with its own roles, box settings and paragraph models", () => {
    const text = (value: string) => [...word(1), ...int(1), ...word(value.charCodeAt(0)), ...word(1), ...word(1)];
    const frame = [...word(0x3908), 7, 16, 0, 4, ...word(3), ...word(0xa004), 0, ...vertices([0,0,2000,900]),
      ...zero(7), ...int(7), ...int(1), ...text("甲"), ...zero(11), ...word(12), 2, ...int(0x9007), 128, ...zero(4),
      ...word(0), ...int(2), ...text("乙"), ...word(0x8002), ...word(5), 7, ...zero(10),
      ...word(1), ...int(0), ...zero(14), ...word(13), ...zero(16)];
    const sheet = canvas([frame, dot]);
    sheet.splice(2, 2, ...word(14));
    const svg = render(sheet);
    expect(svg).toMatch(/>甲<.*cx="300"/);
    expect(svg).not.toContain("乙");
  });

  it.each([0x0109072a, 0x0109082b, 0x02000331, 0x02000432])(
    "reads the versioned model list separately from visible frame content in %i", version => {
      const run = [...word(1), ...int(1), ...word(88), ...word(1), ...word(1)];
      const tail = version === 0x0109072a ? 8 : version === 0x0109082b ? 10 : version === 0x02000331 ? 7 : 11;
      const models = version < 0x0109082b ? [2, ...[5, 6, 1, 2].flatMap(word)]
        : [...word(0), ...int(1), ...run, ...word(0x8002), ...word(30), 3, ...zero(version < 0x02000432 ? 6 : 10), ...word(17)];
      const raw = [...zero(8), ...int(version), ...int(7), ...int(1), ...run, ...zero(tail), ...word(33),
        ...version >= 0x02000331 ? [2, ...int(0xf00)] : [], 128, ...word(450), ...word(210), ...models];
      const data = new Binary(Uint8Array.from([...raw, ...word(0xabcd)]));
      const read = (limit: number) => readFrame(data, 12, limit, styles, () => { throw new RangeError(); });
      expect(read(raw.length)).toMatchObject({ rows: [{ text: "X" }], inset: [450, 210], end: raw.length });
      expect(() => read(raw.length - 1)).toThrow(RangeError);
    });

  it("consumes the solid color of a default brush before the next shape", () => {
    for (const type of [0, 3, 23, 255]) {
      const path = [...word(0x330f), 207, 16, 7, 4, ...word(65535), ...pen, 16, ...word(1), ...int(1),
        ...word(0x4701), 0, ...vertices([0, 0, 900, 800]), type, 255, ...int(0xff56ab78), 100];
      expect(render(canvas([path, dot]))).toMatch(/fill="#56ab78".*cx="300"/);
    }
  });

  it("reads compact early slide labels without a per-line tail or canvas matrix", () => {
    const label = [...word(0x3908), 7, 16, 0, 4, ...word(65535), ...word(0xa002), 4, ...zero(21),
      ...word(8), ...int(2), ...[65, 66].flatMap(c => [...word(1), ...int(1), ...word(c), ...word(1), ...word(1)]),
      ...word(65535), ...word(200), ...zero(16)];
    const bytes = Uint8Array.from([...zero(8), ...int(0x0106070b), ...word(0x2020), ...zero(12),
      ...word(0x1005), ...int(2), ...label, ...dot, ...zero(16), ...dot]);
    const page = draw(new Binary(bytes), 12, bytes.length, new Map(), styles)!;
    const svg = new TextDecoder().decode(page.asset.bytes);
    expect(svg).toMatch(/>A<\/text>.*>B<\/text>.*<circle /);
    expect(svg.match(/<circle /g)).toHaveLength(1);
  });

  it.each([0, 1, 2, 4, 7])("advances over early picture fields selected by mask %i", mask => {
    const optional = [1, 2, 4].flatMap(bit => mask & bit ? int(bit) : []);
    const frame = [...word(0x3908), 7, 16, 0, 4, ...word(65535), ...word(0xa010), 0,
      ...vertices([100, 100, 1000, 2000]), ...zero(7), 3, mask, ...optional, ...word(4), ...zero(16)];
    const bytes = Uint8Array.from([...zero(8), ...int(0x0106070b), ...word(0x2020), ...zero(12),
      ...word(0x1005), ...int(2), ...frame, ...dot, ...zero(16), ...dot]);
    const image = { mime: "image/svg+xml", bytes: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>') };
    const page = draw(new Binary(bytes), 12, bytes.length, new Map([[4, image]]), styles)!;
    expect(page.incomplete).toBe(false);
    const svg = new TextDecoder().decode(page.asset.bytes);
    expect(svg).toMatch(/<image.*cx="300"/);
    expect(svg.match(/<circle /g)).toHaveLength(1);
  });

  it("rotates child joints with the trunk and keeps a separate head fill", () => {
    const pose = [...int(0x8000ff00), ...int(2600), ...float(Math.PI / 2), ...zero(48), ...Array(13).fill(100).flatMap(word)];
    const svg = render(canvas([points(0x600e, [0,0], pose), dot]));
    expect(svg).toContain('fill="#00ff00"');
    expect(svg).toContain("M0,0L100,0M100,0L200,0M200,0L300,0");
    expect(svg).toContain('cx="300" cy="400"');
    expect(() => render(canvas([points(0x600e, [0,0], pose.slice(0, -32))]))).toThrow(RangeError);
  });

  function versionedShapes(version: number, ...shapes: number[][]) {
    const first = version === 0x0106070b || version === 0x0106080c;
    const bytes = Uint8Array.from([...zero(8), ...int(version), ...word(0x2020), ...word(65535),
      ...zero(first ? 12 : version < 0x01090629 ? 18 : 24), ...int(shapes.length + 1), ...shapes.flat(), ...dot,
      ...zero(first ? 8 : 9), ...word(0xabcd)]);
    const result = draw(new Binary(bytes), 12, bytes.length, new Map(), styles, { stream: "floating" })!;
    expect(result).toMatchObject({ incomplete: false, end: bytes.length - 2 });
    const svg = new TextDecoder().decode(result.asset.bytes);
    expect(svg).toContain('cx="300"');
    return svg;
  }

  it.each([0x01080115, 0x01080216])("consumes both media headers and counted paths in version %i", version => {
    const holder = (type: number) => [...word(0x3908), 7,16,0,4, ...word(65535), ...word(type), 0];
    const flags = version < 0x01080216 ? [3] : int(5);
    const link = "海浪.mp4", sound = "wave".repeat(88);
    const video = [...holder(0xa030), ...vertices([0,0,900,1200]), ...zero(7), 255, ...word(9), 0,128,128,0,
      ...zero(4), ...flags, 255,254,255,link.length, ...Buffer.from(link,"utf16le"), ...zero(16)];
    const audio = [...holder(0xa040), ...word(0), ...[800,1200,2500,0].flatMap(float), ...flags, 255,
      ...word(sound.length), ...Buffer.from(sound), ...zero(16)];
    const svg = versionedShapes(version, video, audio);
    expect(svg).toContain("translate(1200 2500)");
    expect(svg).not.toContain(link);
    expect(svg).not.toContain(sound);
  });

  it.each([
    [0x0107010e, 0x80000000, false, -404, 128],
    [0x01070210, 0, true, -401, 131],
    [0x0109092d, 0, true, -401, 131],
    [0x0200002e, 0, false, -401, 131],
    [0x02000837, 0x80000000, true, -401, 131]
  ] as const)("reads the floating reference and coordinates in %i", (version, flags, relativeToOutline, x, y) => {
    const raw = Uint8Array.from([...zero(8), ...int(version), ...int(-401), ...int(131), ...word(0x2020), ...word(65535),
      ...zero(12), ...word(1), ...word(0), ...int(800), ...int(flags | 0x20e)]);
    expect(readCanvasAnchor(new Binary(raw), 20)).toEqual({ x, y, horizontal: 14, align: 2, relativeToOutline });
  });

  it("separates captions, borders and dots across the point-label versions", () => {
    const label = (layer: number, flags: number) => {
      const record = points(0x600d, [3000,2000],
        [...word(2), ...word(50), 1,0,0,flags, 5, ...zero(8), ...word(65)]);
      record[5] |= layer;
      return record;
    };
    expect(versionedShapes(0x02000634, label(0, 0x14))).not.toContain('cx="3000"');
    expect(versionedShapes(0x02000735, label(0, 0x14))).toMatch(/>A<.*cx="3000"/);
    const hidden = [...word(0x3908), 7,16,0,0x14, ...word(65535), ...word(0xa002), 4, ...zero(21),
      ...word(8), ...int(1), ...word(1), ...int(1), ...word(66), ...word(1), ...word(1),
      ...word(0), ...word(65535), ...word(0), ...zero(16)];
    const marks = versionedShapes(0x02000735, label(0x10, 0x35), hidden);
    expect(marks).toMatch(/<polygon .*cx="3000"/);
    expect(marks).not.toContain("<text ");
    const caption = versionedShapes(0x02000735, label(0x20, 0x35));
    expect(caption).toMatch(/<polygon .*>A</);
    expect(caption).not.toContain('cx="3000"');
  });

  it.each([0x0109092d, 0x0200002e])("distinguishes joins from arrow subdivisions in %i", version => {
    const arrows = (mode: number, tail = 0x410) => {
      const shape = [...word(0x320b), 7,0,0,4, ...word(65535), ...word(0x5004), 0,
        ...vertices([0,0,1001,0,1001,-2001]), mode, ...pen, ...word(0x410), ...word(tail)];
      return Array.from(versionedShapes(version, shape).matchAll(/<circle cx="([^"]+)" cy="([^"]+)"/g),
        m => [Number(m[1]), Number(m[2])]).slice(0, -1);
    };
    const divisions = [[1001,-1000],[500,0],[500,0],[1001,-1000]];
    const all = [...divisions.slice(0,2), [1001,0], [1001,0], ...divisions.slice(2), [0,0], [1001,-2001]];
    expect(arrows(1)).toEqual(version < 0x0200002e ? all : divisions);
    expect(arrows(129)).toEqual(all);
    expect(arrows(128, 0)).toEqual([]);
    expect(arrows(0)).toHaveLength(version < 0x0200002e ? 4 : 2);
  });

  it.each([0x0106070b, 0x0107010e, 0x02000735])("keeps circular ends across angle zero in %i", version => {
    const arc = (forward: number) => [...word(0x330f), 207,16,7,4, ...word(65535), ...pen, 10, ...word(0x4306),
      ...version < 0x0107010e ? [] : vertices([-999,0,-707,-707,0,-998]),
      ...int(forward), ...float(1000), ...float(-Math.PI/2), ...float(2*Math.PI), ...int(0), ...int(0), 0, 100];
    const short = versionedShapes(version, arc(1)), long = versionedShapes(version, arc(0));
    expect(short).toMatch(version < 0x0107010e ? /M-1000,0C.* 0,-1000/ : /M-999,0C.* 0,-998/);
    expect(short.match(/C/g)).toHaveLength(1);
    expect(long.match(/C/g)).toHaveLength(3);
  });

  it.each([0x01090124, 0x01090326])("keeps the sign and hundredths of a ruler step in %i", version => {
    const old = version < 0x01090326;
    const values = (sign: number) => points(0x600a, [0,200,-1000,1000],
      [...word(old ? 2 : 0), ...word(100), old && sign < 0 ? 8 : 0,
        ...int(old ? 3 : 300), ...old ? [] : int(200 * sign)]);
    const labels = (sign: number) => Array.from(versionedShapes(version, values(sign)).matchAll(/<text [^>]*>([^<]*)</g), m => m[1]);
    expect(labels(1)).toEqual(["1","3","5"]);
    expect(labels(-1)).toEqual(["5","3","1"]);
  });

  it("formats signed ruler values from the stored precision, alignment and zero padding", () => {
    const values = (flags: number, origin: number, step: number, vertical = false) => {
      const record = points(vertical ? 0x600b : 0x600a, [0,0,-1000,1000],
        [...word(0), ...word(100), flags, ...int(origin), ...int(step)]);
      const svg = versionedShapes(0x02000735, record);
      if (flags & 2) expect(svg).toContain('text-anchor="end"');
      return Array.from(svg.matchAll(/<text [^>]*>([^<]*)<\/text>/g), m => m[1]);
    };
    expect(values(0, 5, 5)).toEqual(["0", "0.05", "0.1"]);
    expect(values(7, 5, 5, true)).toEqual(["0.10", "0.05", "0.00"]);
    expect(values(4, 16, 50)).toEqual(["-0.3", "0.1", "0.6"]);
    expect(values(0, -5, 105)).toEqual(["-1.1", "-0.05", "1"]);
  });

  it.each([0x0106070b, 0x01070511, 0x01070612, 0x01080318])(
    "reads a role after each stored contour list but not a directly stored segment in %i", version => {
      const head = [...word(0x330f), 207, 16, 7, 4, ...word(65535), ...pen];
      const stroke = [...word(0x4701), ...vertices([0,0,400,300])];
      const list = (role: number) => [...int(1), ...stroke, ...version < 0x01070612 ? word(role) : []];
      const slide = version === 0x0106070b;
      const data = Uint8Array.from([...zero(8), ...int(version), ...word(0x2020), ...word(65535),
        ...zero(slide ? 10 : 16), ...word(0), ...int(4),
        ...head, 9, ...list(17), 0, 100,
        ...head, 8, ...word(2), ...list(65535), ...list(9), 0, 100,
        ...head, 10, ...stroke, 0, 100, ...dot, ...zero(slide ? 8 : 9), ...word(0x2001)]);
      const result = draw(new Binary(data), 12, data.length, new Map(), styles, { stream: "floating" })!;
      expect(result.incomplete).toBe(false);
      expect(result.end).toBe(data.length - 2);
      expect(new TextDecoder().decode(result.asset.bytes)).toContain('cx="300"');
    });

  it("reads a role-bearing group and ignores signatures in guides and in subsequent objects", () => {
    const frame = canvas([group(group(dot)), segment(0x4701, [0,0,500,0])], [0x330f, -65536, 0x6001], false);
    const svg = render(frame, "floating", dot);
    expect(svg.match(/<circle /g)).toHaveLength(1);
    expect(svg).toContain("M0,0L500,0");
    expect(() => render(frame.slice(0, -1), "floating")).toThrow(RangeError);
  });

  it("composes enabled group transforms between parent and child without moving a sibling", () => {
    const child = group(dot, 0, [], [1, ...float(2)]);
    child.splice(-3, 1, 16, ...float(100));
    for (const enabled of [false, true]) {
      child[5] = enabled ? 12 : 4;
      const original = canvas([group(child, 0, [], [16, ...float(50)]), dot]);
      const centers: number[] = [];
      function visit(node: XmlNode, scale: number, offset: number) {
        const m = node.attrs.transform?.match(/^matrix\((.*)\)$/)?.[1].split(" ").map(Number);
        if (m) { offset += scale * m[4]; scale *= m[0]; }
        if (node.name === "circle") centers.push(scale * Number(node.attrs.cx) + offset);
        for (const item of node.children) visit(item, scale, offset);
      }
      visit(readXml(render(original)), 1, 0);
      expect(centers).toEqual([enabled ? 750 : 650, 300]);
    }
  });

  it.each([0x0106070b, 0x01070511, 0x01070615, 0x0109092d])("reads both repeater origins and the group tail in %i", version => {
    const early = version < 0x01070511;
    const tile = [...early ? [] : [...int(70), ...int(180)], ...int(1000), ...int(820),
      ...word(20), ...word(-10), ...word(2), ...word(2)];
    const head = [...word(0x3008), ...word(0x3007), 7, 4, ...word(13), ...word(0xb001),
      1, ...float(2), ...vertices([100, 200, 2200, 2200]), ...zero(version < 0x0109092d ? 5 : 25)];
    const tail = [16, ...float(42), ...version < 0x01070615 ? [] : word(7)];
    const slides = version === 0x0106070b;
    const data = Uint8Array.from([...zero(8), ...int(version), ...word(0x2020), ...word(65535),
      ...zero(slides ? 12 : version >= 0x01090629 ? 24 : 18), ...int(2), ...head, ...tile, ...word(1), ...dot,
      ...tail, ...dot, ...zero(slides ? 8 : 9), ...word(0xabcd)]);
    const result = draw(new Binary(data), 12, data.length, new Map(), styles, { stream: "floating" })!;
    expect(result).toMatchObject({ incomplete: false, end: data.length - 2 });
    const svg = new TextDecoder().decode(result.asset.bytes);
    expect(svg.match(/<circle /g)).toHaveLength(2);
    expect(svg.match(/<use /g)).toHaveLength(4);
    expect(svg).toContain(early ? 'x="1120" y="1010"' : 'x="2100" y="830"');
  });

  it("repeats edge tiles in transformed coordinates and limits nested expansion", () => {
    const tiles = (n: number) => [...[100, 200, 900, 900].flatMap(int), ...word(100), ...word(-100), ...word(n), ...word(n)];
    const svg = render(canvas([group(dot, 0x7000, tiles(3), [1, ...float(1.5)]), dot]));
    expect(svg.match(/<use /g)).toHaveLength(8);
    expect(svg).toContain('x="3000" y="800"');
    expect(svg).not.toContain('x="1500" y="800"');
    expect(svg.match(/<circle /g)).toHaveLength(2);
    const repeat = (child: number[]) => group(child, 0x3000, tiles(40));
    expect(() => render(canvas([repeat(repeat(dot))]))).toThrow(RangeError);
  });

  it("keeps nested icons in the formula row and resumes at the trailing text", () => {
    const label = [...word(0x3908), 7, 16, 0, 4, ...word(65535), ...word(0xa002), 4, ...zero(21),
      ...word(8), ...int(1), ...word(1), ...int(2), ...word(8), ...word(65), ...word(1), ...word(1),
      ...word(64), ...int(0), ...canvas([dot]), ...word(0), ...word(65535), ...word(0), ...zero(16)];
    const svg = render(canvas([label, dot]));
    expect(svg).toMatch(/<image href="data:image\/svg\+xml;base64,.*?>A<\/text>.*?<circle /);
    expect(svg.match(/<circle /g)).toHaveLength(1);
  });

  it("draws all rows of an anchored formula label, including fractions, empty rows and trailing text", () => {
    const row = (value: string, object: number[] = []) => [
      ...word(1), ...int(value.length), ...Buffer.from(value, "utf16le"),
      ...(value && !object.length ? [...word(value.length), ...word(1)] : []), ...object, ...word(0)
    ];
    const part = (value: string) => [...word(16), ...int(1), ...row(value), ...word(65535), ...word(0)];
    const fraction = [...word(0x11), ...word(1), ...word(0), 2, ...part("3"), ...part("4")];
    const bytes = Uint8Array.from([...Array(8).fill(0), ...int(0x02000837), ...Array(16).fill(0), ...int(1),
      ...word(0x3908), 7, 16, 0, 4, ...word(65535), ...word(0xa002), 0x74, ...int(0),
      ...int(1000), ...int(2000), ...float(200), ...float(.5), 0, ...word(8), ...int(3),
      ...row("\x08", fraction), ...row(""), ...row("x<y"), ...word(65535), ...word(0)]);
    const image = draw(new Binary(bytes), 0, bytes.length, new Map(), styles)!;
    const svg = new TextDecoder().decode(image.asset.bytes);
    expect(svg).toMatch(/>3<\/text>.*<path .*?>.*>4<\/text>.*>x&lt;y<\/text>/);
    expect(svg).toContain('data-chalklee-math="\\frac{3}{4}"');
    const [upper, lower, last] = labelGlyphs(svg);
    expect(last.x).toBeCloseTo(1000 + 200 + 50);
    expect(upper.y).toBeLessThan(lower.y);
    expect(lower.y).toBeLessThan(2000);
    expect(last.y - upper.y).toBeGreaterThan(3200);
  });

  describe("equations inside a diagram", () => {
    const slot = (item: string | number[]) => {
      const text = typeof item === "string" ? item : "\x08";
      const body = typeof item === "string" ? [...word(text.length), ...word(1)] : item;
      return [...word(16), ...int(1), ...word(1), ...int(text.length), ...Buffer.from(text, "utf16le"), ...body,
        ...word(0), ...word(65535), ...word(0)];
    };
    const record = (code: number, kind: number, ...items: (string | number[])[]) =>
      [...word(code), ...word(1), ...word(kind), items.length, ...items.flatMap(slot)];
    it("fills the formula label behind its characters before painting the next shape", () => {
      const paint = (ink: number) => render(canvas([[...word(0x3908), 7, 16, 0, 4, ...word(65535), ...word(0xa002),
        4, ...int(ink), ...zero(17), ...slot("abc"), ...zero(16)], dot]));
      expect(paint(0x80ff6020)).toMatch(/<rect [^>]*fill="#ff6020" fill-opacity="0\.5019[^"]*"\/>.*>abc<\/text>.*cx="300"/);
      expect(paint(0xff02)).toMatch(/<rect [^>]*fill="#ffffff" fill-opacity="1"\/>.*>abc<\/text>/);
      expect(paint(0)).not.toContain("<rect ");
    });

    function label(item: number[], changes: Partial<DrawingStyles> = {}) {
      const shape = [...word(0x3908), 7, 16, 0, 4, ...word(65535), ...word(0xa002), 4, ...zero(21), ...slot(item), ...zero(16)];
      const svg = render(canvas([shape, dot]), "inline", [], new Map(), { ...styles, ...changes });
      expect(svg).toContain('cx="300"');
      expect(svg).not.toMatch(/NaN|Infinity/);
      return { glyphs: labelGlyphs(svg), svg };
    }
    const typography = { punctuation: "mixed" as const, minimumWidth: 1, script: .57, nestedScript: .45 };

    it("paints nested circles and formats choice fields inside formula labels", () => {
      const ring = record(0x1f, 0, "3");
      const direct = label(ring);
      expect(direct.svg.match(/<circle /g)).toHaveLength(2);
      expect(direct.svg).toContain(">3<");
      const answer = [...word(0x26), ...int(0), ...word(0x3000), 0, 1, ...word(84)];
      const expr = record(0x11, 0, ring, answer);
      const opts = choiceSettings(new Binary(new Uint8Array(46)), 0, ["（", "）", "", "", "", ""])!;
      const print = (hideEmbedded: boolean) => label(expr, {
        exam: { ...opts, hideEmbedded, judgment: { ...opts.judgment!, yes: 0x221a, no: 0xd7 } }
      }).svg;
      const shown = print(false);
      expect(shown).toContain(">3<");
      expect(shown).toContain("（√）");
      expect(print(true)).toContain("（　　）");
    });

    it("keeps the requested answer view in a table sharing a canvas with other shapes", () => {
      const blank = [...record(0x10, 24, "42"), ...word(0)];
      const answer = [...word(0x26), ...int(0), 30, 32, 0, 1, ...word(66)];
      const cell = [...word(16), ...int(1), ...word(1), ...int(3), ...[8, 8, 0x3002].flatMap(word),
        ...word(1), ...word(1), ...blank, ...answer, ...zero(11), ...word(65535), ...zero(3),
        ...[0, 0, 1, 1, 0].flatMap(word), ...zero(3)];
      const grid = [...word(0x3908), 7, 16, 0, 4, ...word(65535), ...word(0xa001), 0,
        ...vertices([0, 0, 16000, 4000]), ...zero(11), ...word(0x180), ...int(1), ...word(1), ...word(1),
        ...cell, ...zero(14), ...int(16000), ...int(4000), ...zero(16)];
      const exam = choiceSettings(new Binary(new Uint8Array(46)), 0, ["（", "）", "", "", "", ""])!;
      const text = (hideEmbedded: boolean) => render(canvas([grid, dot]), "inline", [], new Map(), {
        ...styles, exam: { ...exam, hideEmbedded }
      }).replace(/<[^>]+>/g, "");
      expect(text(false)).toContain("42（B）。");
      expect(text(true)).toBe("________（　　）。");
    });

    it("keeps current and final page fields out of the fixed ink of a master table", () => {
      const field = (key: number) => [...word(0x24), ...word(1), ...word(key), ...int(0x3f800000), 0];
      const cell = [...word(16), ...int(1), ...word(1), ...int(3), ...[8, 47, 8].flatMap(word),
        ...word(1), ...word(1), ...field(1), ...field(4), ...zero(11), ...word(65535), ...zero(3),
        ...[0, 0, 1, 1, 0].flatMap(word), ...zero(3)];
      const grid = [...word(0x3908), 7, 16, 0, 4, ...word(65535), ...word(0xa001), 0,
        ...vertices([0, 0, 16000, 4000]), ...zero(11), ...word(0x180), ...int(1), ...word(1), ...word(1),
        ...cell, ...zero(14), ...int(16000), ...int(4000), ...zero(16)];
      const frame = canvas([grid, dot]);
      const bytes = Uint8Array.from([...zero(8), ...int(0x02000837), ...frame]);
      const page = { width: 700, height: 900, left: 40, right: 40, top: 40, bottom: 40 };
      const fields: import("../model").WordPaperLayer["fields"] = [];
      const art = draw(new Binary(bytes), 12, bytes.length, new Map(), styles, { stream: "inline", master: { page, fields } })!;
      expect(art.incomplete).toBe(false);
      expect(fields).toMatchObject([{ parts: [{ reference: "current" }, { text: "/" }, { reference: "last" }] }]);
      expect(new TextDecoder().decode(art.asset.bytes)).not.toContain("□");
      const numbered = render(frame, "inline", [], new Map(), { ...styles, numbering: { number: 7, last: 24 } });
      expect(numbered.replace(/<[^>]+>/g, "")).toBe("7/24");
    });

    it("keeps the same operands and subsequent text in a label and in a text frame", () => {
      const fraction = record(0x11, 0, "p", "q"), root = record(0x12, 2, "3", "r");
      const fence = record(0x13, 0x44c4, "x"), power = record(0x16, 0x50, "v", "4");
      const compactIndex = [...word(0x21), ...word(1), 5, 2];
      const func = [...record(0x18, 0), ...int(0x3f800000), 3, ...Buffer.from("sin", "utf16le")];
      const value = [...record(0x30, 0, "w"), ...word(6)];
      const blank = [...record(0x10, 24, "z"), ...word(0)];
      const tokens = [8,8,8,8,97,8,8,8,8,0x672b];
      const row = [...word(1), ...int(tokens.length), ...tokens.flatMap(word), ...word(2), ...word(1),
        ...fraction, ...root, ...fence, ...power, ...compactIndex, ...func, ...value, ...blank];
      const box = [...word(0x3908), 7, 16, 0, 4, ...word(65535), ...word(0xa002), 4, ...zero(21),
        ...word(8), ...int(1), ...row, ...word(0), ...word(65535), ...word(0), ...zero(16)];
      const frame = [...word(0x3908), 7, 16, 0, 4, ...word(5), ...word(0xa004), 0, ...vertices([0,0,64000,18000]),
        ...zero(7), ...int(7), ...int(1), ...row, ...zero(11), ...word(65535), ...zero(6), ...pen, ...zero(4)];
      for (const item of [box, frame]) {
        const svg = render(canvas([item, dot]));
        expect(svg.replace(/<[^>]+>/g, "")).toBe("pq3r(x)v4a5sinwz末");
        expect(svg).toContain('cx="300"');
      }
    });

    it("stretches both parentheses around the stack and raises a separate root index", () => {
      const cube = record(0x12, 2, "3", "x");
      const fraction = record(0x11, 0, cube, "y");
      const { glyphs } = label(record(0x13, 0x44c4, fraction), { typography });
      expect(glyphs.map(g => g.value)).toEqual(["(", "3", "x", "y", ")"]);
      const [left, index, x, y, right] = glyphs;
      expect(index.size / x.size).toBeCloseTo(.57);
      expect(index.x).toBeLessThan(x.x);
      expect(index.y).toBeLessThan(x.y);
      expect(x.y).toBeLessThan(y.y);
      expect(left.height).toBeGreaterThan(y.y - x.y + x.size * .8);
      expect(right.height).toBe(left.height);
    });

    it("retains matrix columns, separators, superscripts and both reaction labels", () => {
      const matrix = [...record(0x17, 0x8122, "a", "b", "c", record(0x16, 0x50, "d", "2")), 2, 0x11, 0xb1];
      const { glyphs, svg } = label(matrix, { typography });
      expect(glyphs.map(g => g.value)).toEqual(["a", "b", "c", "d", "2"]);
      const [a,b,c,d,n] = glyphs;
      expect(a.y).toBe(b.y);
      expect(c.y).toBe(d.y);
      expect(a.x).toBe(c.x);
      expect(b.x).toBeGreaterThan(a.x);
      expect(n.y).toBeLessThan(d.y);
      expect(n.size / d.size).toBeCloseTo(.57);
      expect(svg).toContain("stroke-dasharray");
      const arrows = label(record(0x15, 0x3323, "P", "Q"));
      const [above, below] = arrows.glyphs;
      expect(above.value).toBe("P");
      expect(below.value).toBe("Q");
      expect(above.y + above.size).toBeLessThan(below.y);
    });

    it("keeps both the paint and the foreground in a framed formula", () => {
      const frame = { shape: 1, width: 1, line: "solid" as const, minimum: 1, insetX: 2, gapX: 1,
        insetY: 0, gapY: 2, pen: 0xff123456, brush: 0xffedfedc };
      const { glyphs, svg } = label([...record(0x30, 0, "I"), ...word(3)], { boxes: new Map([[3, frame]]) });
      expect(glyphs.map(g => g.value)).toEqual(["I"]);
      expect(svg).toContain('fill="#edfedc"');
      expect(svg).toContain('stroke="#123456"');
    });
  });

  it("keeps text, literal # and three page fields together in master labels and frames", () => {
    const field = (kind: number) => [...word(0x24), ...word(1), ...word(kind), ...int(0x3f800000), 1, ...word(57)];
    const chars = Array.from("#第\x08页，续\x08／共\x08页", c => c.charCodeAt(0));
    const line = [...word(1), ...int(chars.length), ...chars.flatMap(word), ...word(chars.length - 3),
      ...word(1), ...field(1), ...field(2), ...field(4)];
    const label = [...word(0x3908), 7, 16, 0, 4, ...word(65535), ...word(0xa002), 4, ...zero(21),
      ...word(8), ...int(1), ...line, ...word(0), ...word(65535), ...word(0), ...zero(16)];
    const frame = [...word(0x3908), 7, 16, 0, 4, ...word(5), ...word(0xa004), 0, ...vertices([0,0,32000,18000]),
      ...zero(7), ...int(7), ...int(1), ...line, ...zero(11), ...word(65535), ...zero(6), ...pen, ...zero(4)];
    const bytes = Uint8Array.from([...zero(8), ...int(0x02000837), ...canvas([label, frame, dot])]);
    const page = { width: 700, height: 900, left: 50, right: 50, top: 40, bottom: 40 };
    const fields: import("../model").WordPaperLayer["fields"] = [];
    const art = draw(new Binary(bytes), 12, bytes.length, new Map(), styles, { stream: "inline", master: { page, fields } })!;
    expect(art.incomplete).toBe(false);
    const parts = [{ text: "#第" }, { reference: "current" }, { text: "页，续" }, { reference: "next" },
      { text: "／共" }, { reference: "last" }, { text: "页" }];
    expect(fields).toMatchObject([{ parts }, { parts }]);
    expect(new TextDecoder().decode(art.asset.bytes)).toContain("<circle ");
    const fixed = draw(new Binary(bytes), 12, bytes.length, new Map(), styles,
      { stream: "inline", master: { page, number: 8, last: 17, centered: new Set() } })!;
    const svg = new TextDecoder().decode(fixed.asset.bytes);
    expect(svg.replace(/<[^>]+>/g, "")).toBe("#第8页，续9／共17页".repeat(2));
    expect(svg).toContain("<circle ");
  });

  it("retains a text frame's inline picture, question field and subsequent option labels", () => {
    const option = [...word(0x27), ...word(1), ...word(0x8000)];
    const row = (chars: number[], objects: number[]) => [
      ...word(1), ...int(chars.length), ...chars.flatMap(word), ...word(chars.filter(c => c > 8).length),
      ...word(1), ...objects, ...zero(11)
    ];
    const label = [...word(0x3908), 7, 16, 0, 4, ...word(5), ...word(0xa004), 0, ...vertices([0,0,32000,18000]),
      ...zero(7), ...int(7), ...int(2), ...row([8, 120, 8], [...word(64), ...int(0), ...canvas([dot]), ...word(0x26), ...zero(8)]),
      ...row([8, 49, 8, 50], [...option, ...option]), ...word(65535), ...zero(6), ...pen, ...zero(4)];
    const svg = render(canvas([label, dot]));
    expect(svg).toMatch(/<image href="data:image\/svg\+xml;base64,.*?>x<\/text>.*?>（　　）<\/text>/);
    expect(svg).toMatch(/>A．<\/text>.*?>1<\/text>.*?>B．<\/text>.*?>2<\/text>.*?<circle /);
    expect(svg.match(/<circle /g)).toHaveLength(1);
  });

  it("draws splines through their knots and keeps the front of a perspective ellipse solid", () => {
    const curve = segment(0x4708, [0,0,300,400,900,1200]);
    curve[3] = 0;
    const ellipse = segment(0x4a8a, [100,300,1100,700]);
    ellipse[12] = 3;
    const band = segment(0x4c0e, [100,100,500,100,500,600], [...word(80), 0]);
    const svg = render(canvas([curve, ellipse, band, dot]));
    expect(svg).toContain("M0,0C0,0 150,200 300,400C600,800 900,1200 900,1200");
    expect(svg).toContain('<ellipse cx="600" cy="500" rx="500" ry="200"');
    expect(svg).toContain('stroke-dasharray="none" d="M1100,500C');
    expect(svg).toContain("M100,100L500,100L500,600L420,600L420,180L100,180Z");
    expect(svg).toContain('cx="300" cy="400"');
  });

  it("measures the ink of scaled cubic curves and keeps dashes in paper units", () => {
    const curve = segment(0x4703, [0,0,0,400,1000,400,1000,0], [], [9, ...float(2), ...float(.5)]);
    curve[3] = 0;
    curve[12] = 3;
    const svg = render(canvas([curve]));
    expect(svg).toContain('viewBox="0 0 2000 150"');
    expect(svg).toContain("M0,0C0,200 2000,200 2000,0");
    expect(svg).toContain('stroke-width="80" stroke-dasharray="320 240"');
    expect(svg).not.toContain('matrix(2 0 0 0.5');
  });

  it.each([0x4306, 0x4307, 0x4282, 0x42c1])("keeps the winding and the exact endpoints of circular arc %i", tag => {
    const arc = (turn: number) => segment(tag, [0,-1000,707,-707,1000,0],
      [...int(turn), ...float(1000), ...float(0), ...float(Math.PI / 2), ...int(0), ...int(0)]);
    const short = render(canvas([arc(1)])), long = render(canvas([arc(0)]));
    expect(short).toContain('viewBox="0 -1000 1000 1000"');
    expect(short).toMatch(/M0,-1000C552\..*? 1000,0/);
    expect(long).toMatch(/M0,-1000C-552\..*? 1000,0/);
    expect(long.match(/[C]/g)).toHaveLength(3);
  });

  it("respects the shape counts of stars, polygons and circles with independent radii", () => {
    const regular = (tag: number, data: number[]) => [...word(0x330f), 207,16,7,4, ...word(65535), ...pen,
      0, ...word(1), ...int(1), ...word(tag), 0, ...data, 100];
    const star = regular(0x4087, [5, ...int(0), ...int(0), ...float(0), ...int(1200), ...int(0), ...int(500)]);
    const polygon = regular(0x4286, [7, ...int(0), ...int(0), ...float(0), ...int(2000)]);
    const circle = regular(0x4284, [...word(2), ...float(500), ...float(1000), ...float(-1000), ...float(0)]);
    const svg = render(canvas([star, polygon, circle, dot]));
    expect([...svg.matchAll(/<path [^>]*?d="([^"]+)"/g)].map(m => m[1].split("L").length)).toEqual([10, 6]);
    expect(svg).toMatch(/<circle cx="1000" cy="-1000" r="500".*cx="300"/);
  });

  it("retains independent curves, arcs and closed walls in one container", () => {
    const box = segment(0x4283, [0,0,800,400], [...int(100), ...zero(12)]);
    const oval = segment(0x4285, [0,0,800,400]);
    const wall = segment(0x4488, [500,700,1500,700], int(100));
    const corner = segment(0x4705, [0,0,600,0,600,800], int(100));
    const spring = segment(0x410c, [0,0,0,1000], [...int(50), ...int(100), 2]);
    const svg = render(canvas([group(group(box)), oval, wall, corner, spring, dot]));
    expect(svg).toMatch(/<rect [^>]+width="800" height="400"[^>]+rx="100"/);
    expect(svg).toContain('<ellipse cx="400" cy="200" rx="400" ry="200"');
    expect(svg).toMatch(/M500,750L1500,750L1500,650L500,650Z/);
    const end = svg.match(/L500,0C[^"]*?600,([\d.]+)L600,800/);
    expect(Number(end?.[1])).toBeCloseTo(100);
    expect(svg).toMatch(/M0,0L0,100C[^"]*L0,1000.*cx="300"/);
  });

  it("preserves axes with broken scales, rounded tubes and grid pen attributes", () => {
    const zigzag = segment(0x410b, [0,0,0,1000], [...int(50), ...int(100), 2]);
    const tube = segment(0x4489, [0,0,500,0,500,500], [...int(100), ...int(150)]);
    const grid = points(0x6002, [0,0,500,1000], [0, ...float(.5), 2, 4], [...int(0x32ff03), ...int(3), ...int(60)]);
    const svg = render(canvas([zigzag, tube, grid]));
    expect(svg).toContain("M0,0L0,100L-50,200L50,400L-50,600L50,800L0,900L0,1000");
    expect(svg).toMatch(/M0,50L350,50C.*L450,500L550,500.*C.*L0,-50Z/);
    expect(svg).toContain("M250 0V1000");
    expect(svg).toContain('stroke="#7fbf7f" stroke-opacity="1" stroke-width="60" stroke-dasharray="240 180"');
  });

  it("transforms the grid before stroking the frame and each subdivision", () => {
    const grid = points(0x6002, [0,0,1200,800], [0, ...float(.5), 3, 0], [...int(0xff01), ...int(3), ...int(80)]);
    const rotated = [15, ...float(0), ...float(2), ...float(-.5), ...float(0)];
    const svg = render(canvas([group(grid, 0, [], rotated)]));
    expect(svg).toContain('d="M0,0L0,2400L-400,2400L-400,0ZM0 800H-400M0 1600H-400"');
    expect(svg).toContain('stroke-width="80" stroke-dasharray="320 240"');
  });

  it("keeps a label's background, frame and point separate and reads the following shape", () => {
    const label = points(0x600d, [3000,2000], [...word(2), ...word(100), 1,0,0,0x35, 5,
      ...float(0), ...float(0), ...word(65)]);
    const frame = canvas([label, dot]);
    frame.splice(-4, 4, ...int(2));
    const bytes = Uint8Array.from([...zero(8), ...int(0x02000837), ...frame]);
    const result = draw(new Binary(bytes), 12, bytes.length, new Map(),
      { ...styles, backgrounds: new Map([[2, 0xff03]]) }, { stream: "inline" })!;
    expect(result.end).toBe(bytes.length);
    expect(result.baseline).toBe(2);
    const svg = new TextDecoder().decode(result.asset.bytes);
    expect(svg).toMatch(/<polygon [^>]+fill="#008000"[^>]+stroke="#000000"/);
    expect(svg).toContain('cx="3000" cy="2000" r="160"');
    expect(svg).toContain('cx="300" cy="400" r="80"');
    expect(Number(svg.match(/font-size="([^"]+)"/)?.[1])).toBeCloseTo(10.5 * 10160 / 72);
  });

  it("keeps a point round and sizes connector tips in the same units after a stretch", () => {
    const link = [...word(0x3a03), 7, 0, 2, 4, ...word(65535), ...word(0x9001),
      0, ...vertices([0,0,300,400]), ...zero(8), ...pen, ...word(0), ...word(0x410)];
    const stretch = [9, ...float(2), ...float(.5)];
    const svg = render(canvas([group(dot, 0, [], stretch), group(link, 0, [], stretch)]));
    expect(svg).toContain('cx="600" cy="200" r="80"');
    expect(svg).toContain("M0,0L358,120");
    expect(svg).toContain('cx="600" cy="200" r="280"');
  });

  it("keeps the surface level after rotating a partly filled vessel", () => {
    const water = [...int(0xff01), ...int(0x800080ff), ...int(0x070a0200), ...word(250)];
    const vessel = segment(0x4281, [0,0,4000,2000], zero(5), [15, ...[0,1,-1,0].flatMap(float)], water);
    const svg = render(canvas([vessel]));
    expect(svg).toMatch(/<clipPath .*?matrix\(0 1 -1 0 0 0\).*?<rect /);
    expect(svg).toContain('x="-2000" y="3000" width="2000" height="1000" fill="#0080ff"');
    expect(svg).toContain("M-2000 3000H0");
  });

  it("keeps liquid textures horizontal, with staggered and variable dashes separate from hatching", () => {
    const liquid = (kind: number, seed = 0, size = 7) => {
      const water = [...int(0xff01), ...int(0x800080ff), ...int(size << 24 | 10 << 16 | kind << 8 | seed), ...word(750)];
      return render(canvas([segment(0x4281, [0,0,12000,8000], zero(5), [0], water), dot]));
    };
    const staggered = liquid(1), varied = liquid(2, 9);
    expect(staggered).toContain('width="560" height="560"');
    expect(staggered).toContain("M0 0H280M280 280H560M0 560H280");
    const rows = [...varied.matchAll(/M(\d+) (\d+)h(\d+)/g)];
    expect(rows.length).toBeGreaterThan(30);
    expect(rows.every(([, , y, length]) => +y % 280 === 0 && +length % 3 === 0)).toBe(true);
    expect(varied).toEqual(liquid(2, 9));
    expect(varied).not.toEqual(liquid(2, 10));
    expect(liquid(3, 255)).toEqual(liquid(3, 3));
    expect(liquid(3, 0)).not.toEqual(liquid(3, 3));
    for (const plain of [liquid(1, 0, 0), liquid(2, 0, 0), liquid(4)]) {
      expect(plain).not.toContain("<pattern");
      expect(plain).toContain('fill="#0080ff"');
      expect(plain).toContain('cx="300"');
    }
  });

  it("reads paired ruler limits and numeric intervals in hundredths", () => {
    const marks = points(0x6007, [0,0,-2000,4000], [...word(400), ...word(200), 13]);
    const numbers = points(0x600a, [0,800,-2000,4000], [...word(0), ...word(200), 0, ...int(0), ...int(25)]);
    const svg = render(canvas([marks, numbers]));
    expect(svg).toContain("M-2000,-400L-2000,0");
    expect(svg).toContain("M1000,-300L1000,0");
    expect(svg).toMatch(/>-0\.25<\/text>.*>0<\/text>.*>0\.25<\/text>.*>0\.5<\/text>/);
  });
});
