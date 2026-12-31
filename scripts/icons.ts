// The app's icons: a chord box (six strings, the nut, four frets, and C major's three fingers in the accent green) on
// the app's near-black. For the browser tab, bookmarks, and a phone's home screen when it's added as an app. Writes
// them, and the app manifest, into public/
//   pnpm icons

import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const OUT = 'public';
const BG = '#0a0a0a';
const LINE = '#8a8a8a';
const FG = '#ececec';
const GREEN = '#c5fb45';

/** drawn on a 100-unit square, from the middle out */
type Shape =
    | { kind: 'rect'; x: number; y: number; w: number; h: number; fill: string }
    | { kind: 'dot'; x: number; y: number; r: number; fill: string };

// low E on the left to high E on the right; frets a quarter of the box each
const LEFT = 27;
const RIGHT = 73;
const TOP = 27;
const FRET = 12.5;
const string = (n: number): number => LEFT + ((RIGHT - LEFT) / 5) * n;
const fret = (n: number): number => TOP + FRET * (n - 0.5);

const SHAPES: Shape[] = [
    ...[0, 1, 2, 3, 4, 5].map((n): Shape => ({ kind: 'rect', x: string(n) - 1, y: TOP, w: 2, h: FRET * 4, fill: LINE })),
    ...[1, 2, 3, 4].map((n): Shape => ({ kind: 'rect', x: LEFT - 1, y: TOP + FRET * n - 1, w: RIGHT - LEFT + 2, h: 2, fill: LINE })),
    // the nut, heavier than the frets
    { kind: 'rect', x: LEFT - 1, y: TOP - 4, w: RIGHT - LEFT + 2, h: 5, fill: FG },
    // C major: A string at the third fret, D at the second, B at the first
    { kind: 'dot', x: string(1), y: fret(3), r: 5, fill: GREEN },
    { kind: 'dot', x: string(2), y: fret(2), r: 5, fill: GREEN },
    { kind: 'dot', x: string(4), y: fret(1), r: 5, fill: GREEN },
];

/** the shapes shrunk about the middle: how much of the square they may take, 1 as drawn */
const fit = (k: number): Shape[] =>
    SHAPES.map((s) => {
        const m = (v: number): number => 50 + (v - 50) * k;
        return s.kind === 'rect'
            ? { ...s, x: m(s.x), y: m(s.y), w: s.w * k, h: s.h * k }
            : { ...s, x: m(s.x), y: m(s.y), r: s.r * k };
    });

/** the icon as SVG, on a square rounded this much */
function svg(k: number, round: number): string {
    return [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">',
        `<rect width="100" height="100" rx="${100 * round}" fill="${BG}"/>`,
        ...fit(k).map((s) =>
            s.kind === 'rect'
                ? `<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" fill="${s.fill}"/>`
                : `<circle cx="${s.x}" cy="${s.y}" r="${s.r}" fill="${s.fill}"/>`,
        ),
        '</svg>',
    ].join('');
}

const hex = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});
const crc = (bytes: Buffer): number => {
    let c = 0xffffffff;
    for (const b of bytes) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
};

// samples a side within each pixel, for smooth edges
const AA = 4;

/** the icon on a full square, size pixels a side */
function png(size: number, k: number): Buffer {
    const shapes = fit(k);
    const bg = hex(BG);
    const raw = Buffer.alloc((size * 4 + 1) * size);
    for (let y = 0; y < size; y++) {
        const row = y * (size * 4 + 1);
        for (let x = 0; x < size; x++) {
            const sum = [0, 0, 0];
            for (let sy = 0; sy < AA; sy++)
                for (let sx = 0; sx < AA; sx++) {
                    const u = ((x + (sx + 0.5) / AA) / size) * 100;
                    const v = ((y + (sy + 0.5) / AA) / size) * 100;
                    // the last shape drawn over a point is the one seen
                    let colour = bg;
                    for (const s of shapes) {
                        const hit =
                            s.kind === 'rect'
                                ? u >= s.x && u < s.x + s.w && v >= s.y && v < s.y + s.h
                                : (u - s.x) ** 2 + (v - s.y) ** 2 <= s.r ** 2;
                        if (hit) colour = hex(s.fill);
                    }
                    for (let c = 0; c < 3; c++) sum[c]! += colour[c]!;
                }
            raw.set([...sum.map((c) => Math.round(c / (AA * AA))), 255], row + 1 + x * 4);
        }
    }
    const chunk = (type: string, data: Buffer): Buffer => {
        const len = Buffer.alloc(4);
        len.writeUInt32BE(data.length);
        const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
        const sum = Buffer.alloc(4);
        sum.writeUInt32BE(crc(body));
        return Buffer.concat([len, body, sum]);
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(size, 0);
    head.writeUInt32BE(size, 4);
    head.set([8, 6, 0, 0, 0], 8);
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', head),
        chunk('IDAT', deflateSync(raw)),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}

mkdirSync(OUT, { recursive: true });
// the tab: the box filling more of a softly rounded square
writeFileSync(`${OUT}/icon.svg`, svg(1.25, 0.2));
writeFileSync(`${OUT}/favicon-32.png`, png(32, 1.3));
// home screens round the corners themselves: a plain square, the box with room round it
writeFileSync(`${OUT}/apple-touch-icon.png`, png(180, 1));
writeFileSync(`${OUT}/icon-192.png`, png(192, 1));
writeFileSync(`${OUT}/icon-512.png`, png(512, 1));
// cut to any shape a phone likes: the box kept inside the middle, where nothing's cut away
writeFileSync(`${OUT}/icon-maskable-512.png`, png(512, 0.8));
writeFileSync(
    `${OUT}/manifest.webmanifest`,
    `${JSON.stringify(
        {
            name: 'Charts',
            short_name: 'Charts',
            id: '/',
            start_url: '/',
            // installed on Android, Charts is in the share menu; a shared page comes as /?share-url=…
            share_target: {
                action: '/',
                method: 'GET',
                params: { title: 'share-title', text: 'share-text', url: 'share-url' },
            },
            display: 'standalone',
            background_color: BG,
            theme_color: BG,
            icons: [
                { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
                { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
                { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
                { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
            ],
        },
        null,
        4,
    )}\n`,
);
console.log(`icons written to ${OUT}/`);
