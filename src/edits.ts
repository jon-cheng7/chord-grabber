// Edits: chord changes kept as a layer over the sheet, never written into it

import type { Line, Piece } from './parse.ts';

/** a chord set on one word; null removes the one that was there */
export interface Edit {
    line: number;
    piece: number;
    chord: string | null;
    /** inserted where there was no chord */
    added?: boolean;
    /** only this time round the section; absent for every time */
    occ?: number;
}

/** a chord and where it sits */
export interface Spot {
    line: number;
    piece: number;
    chord: string;
}

export const pieces = (line: Line): Piece[] =>
    line.kind === 'lyric'
        ? line.units.flat()
        : line.kind === 'chords'
          ? line.items
          : [];

export function applyEdits(
    lines: readonly Line[],
    edits: readonly Edit[],
): readonly Line[] {
    if (!edits.length) return lines;
    return lines.map((line, i): Line => {
        const mine = edits.filter((e) => e.line === i);
        if (!mine.length) return line;
        const set = (p: Piece, k: number): Piece => {
            const e = mine.find((m) => m.piece === k);
            return e ? { ...p, chord: e.chord } : p;
        };
        if (line.kind === 'lyric') {
            let k = 0;
            const units = line.units.map((u) => u.map((p) => set(p, k++)));
            const chords = units.some((u) => u.some((p) => p.chord));
            return { ...line, units, chords };
        }
        if (line.kind === 'chords')
            return { ...line, items: line.items.map((p, k) => set(p, k)) };
        return line;
    });
}

/** every chord in order, with where it sits */
export function spots(lines: readonly Line[]): Spot[] {
    const out: Spot[] = [];
    lines.forEach((line, i) =>
        pieces(line).forEach((p, k) => {
            if (p.chord) out.push({ line: i, piece: k, chord: p.chord });
        }),
    );
    return out;
}

export function chordAt(
    lines: readonly Line[],
    line: number,
    piece: number,
): string | null {
    const l = lines[line];
    return l ? (pieces(l)[piece]?.chord ?? null) : null;
}

/** where each piece of a line starts in its words */
const starts = (line: Line): number[] => {
    let col = 0;
    return pieces(line).map((p) => {
        const at = col;
        col += p.text.length;
        return at;
    });
};

const words = (line: Line): string => pieces(line).map((p) => p.text).join('');

/** a column in one line's words to the same place in another's, by what they share at each end */
function shift(before: string, after: string, col: number): number {
    let head = 0;
    while (head < before.length && head < after.length && before[head] === after[head]) head++;
    let tail = 0;
    while (
        tail < before.length - head &&
        tail < after.length - head &&
        before[before.length - 1 - tail] === after[after.length - 1 - tail]
    )
        tail++;
    if (col < head) return col;
    if (col >= before.length - tail) return col + after.length - before.length;
    // inside what was retyped: no sure place
    return -1;
}

/** the piece an edit sat on, found again in a line that's changed; -1 when it's gone. A changed chord is
 *  followed as the same chord the same time in its line; an added one by the word it sat on */
function follow(before: Line, after: Line, piece: number): number {
    const was = pieces(before)[piece];
    if (!was) return -1;
    const now = pieces(after);
    const col = shift(words(before), words(after), starts(before)[piece] ?? 0);
    const at = col < 0 ? -1 : starts(after).indexOf(col);
    if (!was.chord) return at >= 0 && !now[at]?.chord ? at : -1;
    const name = was.chord;
    const nth = pieces(before)
        .slice(0, piece)
        .filter((p) => p.chord === name).length;
    const old = pieces(before).filter((p) => p.chord === name).length;
    const same = now.flatMap((p, k) => (p.chord === name ? [k] : []));
    // as many of that chord as before: it's still there, wherever it moved
    if (same.length === old) return same[nth] ?? -1;
    return at >= 0 && now[at]?.chord === name ? at : -1;
}

/** reharm carried through an edit to the sheet: each change follows its line and its word, and goes only when
 *  they do, or when the chord under it was changed since, which is newer. from: each new line's old index */
export function carry(
    edits: readonly Edit[],
    before: readonly Line[],
    after: readonly Line[],
    from: readonly number[],
): Edit[] {
    return edits.flatMap((e) => {
        const line = from.indexOf(e.line);
        const was = before[e.line];
        const now = after[line];
        if (line < 0 || !was || !now) return [];
        if (JSON.stringify(was) === JSON.stringify(now)) return [{ ...e, line }];
        const piece = follow(was, now, e.piece);
        return piece < 0 ? [] : [{ ...e, line, piece }];
    });
}

/** each line of a sheet typed again to the line it was, -1 for new: the lines that didn't change, in order,
 *  and between them, changed lines paired off where as many went as came */
export function lineMap(before: readonly Line[], after: readonly Line[]): number[] {
    const a = before.map((l) => JSON.stringify(l));
    const b = after.map((l) => JSON.stringify(l));
    // longest run in common, from the end
    const run: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
    for (let i = a.length - 1; i >= 0; i--)
        for (let j = b.length - 1; j >= 0; j--)
            run[i]![j] = a[i] === b[j] ? run[i + 1]![j + 1]! + 1 : Math.max(run[i + 1]![j]!, run[i]![j + 1]!);
    const from = b.map(() => -1);
    let i = 0;
    let j = 0;
    let gapA = 0;
    let gapB = 0;
    const pairGap = (): void => {
        if (i - gapA === j - gapB) for (let k = 0; k < j - gapB; k++) from[gapB + k] = gapA + k;
    };
    while (i < a.length && j < b.length) {
        if (a[i] === b[j]) {
            pairGap();
            from[j++] = i++;
            gapA = i;
            gapB = j;
        } else if (run[i + 1]![j]! >= run[i]![j + 1]!) i++;
        else j++;
    }
    i = a.length;
    j = b.length;
    pairGap();
    return from;
}
