// A QR code for a short link, as an SVG: byte mode, low error correction, versions 1 to 9 (up to 230 bytes)

/** per version: the error codewords per block, then the blocks' data codewords */
const BLOCKS: [number, number[]][] = [
    [7, [19]],
    [10, [34]],
    [15, [55]],
    [20, [80]],
    [26, [108]],
    [18, [68, 68]],
    [20, [78, 78]],
    [24, [97, 97]],
    [30, [116, 116]],
];

/** where alignment patterns sit, per version */
const ALIGN: number[][] = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46]];

// GF(256) for Reed-Solomon
const EXP: number[] = [];
const LOG: number[] = [];
for (let i = 0, x = 1; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
}
const mul = (a: number, b: number): number => (a && b ? EXP[(LOG[a]! + LOG[b]!) % 255]! : 0);

/** the error codewords for one block */
function ecc(data: number[], n: number): number[] {
    let gen = [1];
    for (let i = 0; i < n; i++) {
        const next = new Array<number>(gen.length + 1).fill(0);
        gen.forEach((g, j) => {
            next[j] = next[j]! ^ g;
            next[j + 1] = next[j + 1]! ^ mul(g, EXP[i]!);
        });
        gen = next;
    }
    const rest = [...data, ...new Array<number>(n).fill(0)];
    for (let i = 0; i < data.length; i++) {
        const f = rest[i]!;
        if (f) gen.forEach((g, j) => (rest[i + j] = rest[i + j]! ^ mul(g, f)));
    }
    return rest.slice(data.length);
}

/** the modules, true for dark, a row at a time */
export function qrModules(text: string): boolean[][] {
    const bytes = [...new TextEncoder().encode(text)];
    const v = BLOCKS.findIndex(([, b]) => b.reduce((a, n) => a + n, 0) - 2 >= bytes.length) + 1;
    if (!v) throw new Error('Too long for a QR code');
    const [ecn, blocks] = BLOCKS[v - 1]!;
    const room = blocks.reduce((a, n) => a + n, 0);

    // the data: mode, count, bytes, terminator, then padding
    const bits: number[] = [];
    const put = (n: number, len: number): void => {
        for (let i = len - 1; i >= 0; i--) bits.push((n >>> i) & 1);
    };
    put(4, 4);
    put(bytes.length, 8);
    for (const b of bytes) put(b, 8);
    put(0, Math.min(4, room * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    const data: number[] = [];
    for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
    for (let pad = 0xec; data.length < room; pad ^= 0xec ^ 0x11) data.push(pad);

    // split into blocks, each with its error codewords, then interleaved
    const parts: number[][] = [];
    let at = 0;
    for (const n of blocks) {
        parts.push(data.slice(at, at + n));
        at += n;
    }
    const checks = parts.map((p) => ecc(p, ecn));
    const words: number[] = [];
    for (let i = 0; i < Math.max(...blocks); i++) for (const p of parts) if (i < p.length) words.push(p[i]!);
    for (let i = 0; i < ecn; i++) for (const c of checks) words.push(c[i]!);

    const size = v * 4 + 17;
    const dark = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
    const fixed = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
    const set = (x: number, y: number, on: boolean): void => {
        dark[y]![x] = on;
        fixed[y]![x] = true;
    };

    for (let i = 0; i < size; i++) {
        set(6, i, i % 2 === 0);
        set(i, 6, i % 2 === 0);
    }
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]] as const)
        for (let dy = -4; dy <= 4; dy++)
            for (let dx = -4; dx <= 4; dx++) {
                const x = cx + dx;
                const y = cy + dy;
                const d = Math.max(Math.abs(dx), Math.abs(dy));
                if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
            }
    const spots = ALIGN[v - 1]!;
    for (const ax of spots)
        for (const ay of spots) {
            const corner = (ax === 6 && ay === 6) || (ax === 6 && ay === spots[spots.length - 1]) || (ay === 6 && ax === spots[spots.length - 1]);
            if (corner) continue;
            for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }

    const format = (mask: number): void => {
        const d = (1 << 3) | mask;
        let rem = d;
        for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
        const f = ((d << 10) | rem) ^ 0x5412;
        const bit = (i: number): boolean => ((f >>> i) & 1) === 1;
        for (let i = 0; i <= 5; i++) set(8, i, bit(i));
        set(8, 7, bit(6));
        set(8, 8, bit(7));
        set(7, 8, bit(8));
        for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
        for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
        for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
        set(8, size - 8, true);
    };
    format(0);
    if (v >= 7) {
        let rem = v;
        for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
        const all = (v << 12) | rem;
        for (let i = 0; i < 18; i++) {
            const on = ((all >>> i) & 1) === 1;
            const a = size - 11 + (i % 3);
            const b = Math.floor(i / 3);
            set(a, b, on);
            set(b, a, on);
        }
    }

    // the codewords, up and down in two-column strips from the bottom right
    let i = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        for (let vert = 0; vert < size; vert++)
            for (let j = 0; j < 2; j++) {
                const x = right - j;
                const y = (right + 1) & 2 ? vert : size - 1 - vert;
                if (fixed[y]![x] || i >= words.length * 8) continue;
                dark[y]![x] = ((words[i >>> 3]! >>> (7 - (i & 7))) & 1) === 1;
                i++;
            }
    }

    const MASKS: ((x: number, y: number) => boolean)[] = [
        (x, y) => (x + y) % 2 === 0,
        (_, y) => y % 2 === 0,
        (x) => x % 3 === 0,
        (x, y) => (x + y) % 3 === 0,
        (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
        (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
        (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
        (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
    ];
    const flip = (m: number): void => {
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y]![x] && MASKS[m]!(x, y)) dark[y]![x] = !dark[y]![x];
    };
    /** how hard the pattern is to read: long runs, blocks, and too much of one colour */
    const penalty = (): number => {
        let p = 0;
        for (let a = 0; a < size; a++) {
            let rowRun = 1;
            let colRun = 1;
            for (let b = 1; b < size; b++) {
                rowRun = dark[a]![b] === dark[a]![b - 1] ? rowRun + 1 : 1;
                colRun = dark[b]![a] === dark[b - 1]![a] ? colRun + 1 : 1;
                if (rowRun === 5) p += 3;
                else if (rowRun > 5) p++;
                if (colRun === 5) p += 3;
                else if (colRun > 5) p++;
            }
        }
        let on = 0;
        for (let y = 0; y < size; y++)
            for (let x = 0; x < size; x++) {
                if (dark[y]![x]) on++;
                if (x && y) {
                    const c = dark[y]![x];
                    if (c === dark[y - 1]![x] && c === dark[y]![x - 1] && c === dark[y - 1]![x - 1]) p += 3;
                }
            }
        return p + Math.floor(Math.abs((on * 20) / (size * size) - 10)) * 10;
    };
    let best = 0;
    let least = Infinity;
    for (let m = 0; m < 8; m++) {
        flip(m);
        format(m);
        const p = penalty();
        if (p < least) {
            least = p;
            best = m;
        }
        flip(m);
    }
    flip(best);
    format(best);
    return dark;
}

/** the code as an SVG, dark on light with its quiet border */
export function qrSvg(text: string): string {
    const m = qrModules(text);
    const n = m.length + 8;
    let d = '';
    m.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x + 4} ${y + 4}h1v1h-1z`)));
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
