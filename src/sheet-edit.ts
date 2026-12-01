// Edits to the sheet as written, for edit mode: chords, words, lines and sections. Each returns the new lines and,
// for each, the line it was before (-1 when new), so reharm and orders can follow the lines that moved

import { pair, type Line, type Piece, type Placed } from './parse.ts';

type Lyric = Extract<Line, { kind: 'lyric' }>;

export interface Change {
    lines: Line[];
    /** each new line's index before the change, -1 for one that's new */
    from: number[];
}

/** a lyric line as its words and where each chord falls in them */
function spread(line: Lyric): { text: string; chords: Placed[] } {
    let text = '';
    const chords: Placed[] = [];
    for (const p of line.units.flat()) {
        if (p.chord) chords.push({ col: text.length, name: p.chord });
        text += p.text;
    }
    return { text, chords };
}

/** words and chords back to a line, chords exactly where they fall; words gone leave a line of chords, or nothing */
function rebuild(text: string, chords: Placed[]): Line | null {
    const words = text.trimEnd();
    const sorted = [...chords].sort((a, b) => a.col - b.col);
    if (!words.trim())
        return sorted.length
            ? { kind: 'chords', items: sorted.map((c) => ({ chord: c.name, text: '' })) }
            : null;
    return { kind: 'lyric', units: pair(words, sorted, false), chords: sorted.length > 0 };
}

/** where the kth piece of a line starts in its words */
export function pieceCol(line: Line, k: number): number {
    if (line.kind !== 'lyric') return 0;
    let col = 0;
    line.units.flat().forEach((p, i) => {
        if (i < k) col += p.text.length;
    });
    return col;
}

/** the kth piece of a line */
export function pieceAt(line: Line | undefined, k: number): Piece | null {
    if (line?.kind === 'lyric') return line.units.flat()[k] ?? null;
    if (line?.kind === 'chords') return line.items[k] ?? null;
    return null;
}

/** the piece holding the chord at col, after a change has moved it */
export function chordPiece(line: Line | undefined, col: number): number {
    if (line?.kind !== 'lyric') return -1;
    let at = 0;
    return line.units.flat().findIndex((p) => {
        const here = at;
        at += p.text.length;
        return here === col && p.chord !== null;
    });
}

/** a line's words, as typed */
export function wordsOf(line: Line | undefined): string {
    return line?.kind === 'lyric' ? spread(line).text.trimEnd() : '';
}

/** lines from start, count of them out, add in their place; a single line swapped for one keeps its place */
function splice(lines: readonly Line[], start: number, count: number, add: Line[]): Change {
    const next = [...lines.slice(0, start), ...add, ...lines.slice(start + count)];
    const from = [
        ...lines.slice(0, start).map((_, i) => i),
        ...add.map((_, i) => (count === 1 && add.length === 1 && i === 0 ? start : -1)),
        ...lines.slice(start + count).map((_, i) => start + count + i),
    ];
    return tidy({ lines: next, from });
}

/** no blank lines at the ends, nor two in a row */
function tidy(c: Change): Change {
    const lines: Line[] = [];
    const from: number[] = [];
    c.lines.forEach((line, i) => {
        const before = lines[lines.length - 1];
        if (line.kind === 'blank' && (!before || before.kind === 'blank')) return;
        // words under a line of chords would read as sung to them: a blank keeps them apart, as the text does
        if (line.kind === 'lyric' && !line.chords && before?.kind === 'chords') {
            lines.push({ kind: 'blank' });
            from.push(-1);
        }
        lines.push(line);
        from.push(c.from[i] ?? -1);
    });
    while (lines[lines.length - 1]?.kind === 'blank') {
        lines.pop();
        from.pop();
    }
    return { lines, from };
}

const same = (lines: readonly Line[]): Change => ({ lines: [...lines], from: lines.map((_, i) => i) });

/** the chord of the kth piece renamed, or taken away with null */
export function setChord(lines: readonly Line[], row: number, k: number, name: string | null): Change {
    const line = lines[row];
    if (line?.kind === 'chords') {
        const items = line.items.flatMap((p, i) => (i !== k ? [p] : name ? [{ ...p, chord: name }] : []));
        const left = items.some((p) => p.chord);
        return splice(lines, row, 1, left ? [{ kind: 'chords', items }] : []);
    }
    if (line?.kind !== 'lyric') return same(lines);
    const { text, chords } = spread(line);
    const col = pieceCol(line, k);
    const j = line.units
        .flat()
        .slice(0, k)
        .filter((p) => p.chord).length;
    if (chords[j]?.col !== col) return same(lines);
    const kept = name
        ? chords.map((c, i) => (i === j ? { ...c, name } : c))
        : chords.filter((_, i) => i !== j);
    const out = rebuild(text, kept);
    return splice(lines, row, 1, out ? [out] : []);
}

/** a new chord at col in a line's words, or after the kth chord of a line of chords */
export function addChord(lines: readonly Line[], row: number, at: number, name: string): Change {
    const line = lines[row];
    if (line?.kind === 'chords') {
        const items: Piece[] = [...line.items];
        items.splice(Math.min(at + 1, items.length), 0, { chord: name, text: '' });
        return splice(lines, row, 1, [{ kind: 'chords', items }]);
    }
    if (line?.kind !== 'lyric') return same(lines);
    const { text, chords } = spread(line);
    const out = rebuild(text, [...chords.filter((c) => c.col !== at), { col: at, name }]);
    return splice(lines, row, 1, out ? [out] : []);
}

/** the kth piece's chord moved along: a letter or a word each way in the words, a place each way on a line of
 *  chords. Returns where it landed in the words, for its next move */
export function moveChord(
    lines: readonly Line[],
    row: number,
    k: number,
    by: -1 | 1,
    word: boolean,
): Change & { col: number } {
    const line = lines[row];
    if (line?.kind === 'chords') {
        const to = k + by;
        if (to < 0 || to >= line.items.length) return { ...same(lines), col: k };
        const items = [...line.items];
        [items[k], items[to]] = [items[to]!, items[k]!];
        return { ...splice(lines, row, 1, [{ kind: 'chords', items }]), col: to };
    }
    if (line?.kind !== 'lyric') return { ...same(lines), col: 0 };
    const { text, chords } = spread(line);
    const col = pieceCol(line, k);
    const j = chords.findIndex((c) => c.col === col);
    if (j < 0) return { ...same(lines), col };
    const taken = new Set(chords.filter((_, i) => i !== j).map((c) => c.col));
    const starts = [...text.matchAll(/\S+/g)].map((m) => m.index);
    let to = col;
    if (word) {
        const options = by > 0 ? starts.filter((s) => s > col) : starts.filter((s) => s < col).reverse();
        to = options.find((s) => !taken.has(s)) ?? col;
    } else {
        do to += by;
        while (taken.has(to) && to >= 0 && to <= text.length);
        if (to < 0 || to > text.length) to = col;
    }
    const out = rebuild(
        text,
        chords.map((c, i) => (i === j ? { ...c, col: to } : c)),
    );
    return { ...splice(lines, row, 1, out ? [out] : []), col: to };
}

/** a line's words typed again; its chords stay on the words they were on, by what changed between the two */
export function setWords(lines: readonly Line[], row: number, words: string): Change {
    const line = lines[row];
    if (line?.kind !== 'lyric') return same(lines);
    const { text, chords } = spread(line);
    const next = words.replace(/\s+/g, ' ').trim();
    let head = 0;
    while (head < text.length && head < next.length && text[head] === next[head]) head++;
    let tail = 0;
    while (
        tail < text.length - head &&
        tail < next.length - head &&
        text[text.length - 1 - tail] === next[next.length - 1 - tail]
    )
        tail++;
    const grown = next.length - text.length;
    const middle = next.length - head - tail;
    const moved = chords.map((c) => ({
        ...c,
        col:
            c.col < head
                ? c.col
                : c.col >= text.length - tail
                  ? c.col + grown
                  : head + Math.min(c.col - head, Math.max(0, middle)),
    }));
    const out = rebuild(next, moved);
    return splice(lines, row, 1, out ? [out] : []);
}

/** a line put in before row at, or at the end; before a heading it goes above the blank there, so it ends the
 *  section before rather than floating between the two */
function insert(lines: readonly Line[], at: number, line: Line): Change {
    let to = at;
    if (lines[at]?.kind === 'section') while (to > 0 && lines[to - 1]?.kind === 'blank') to--;
    return splice(lines, to, 0, [line]);
}

/** a line of words before row at */
export function insertWords(lines: readonly Line[], at: number, words: string): Change {
    const out = rebuild(words.replace(/\s+/g, ' ').trim(), []);
    return out ? insert(lines, at, out) : same(lines);
}

/** a line of chords before row at, starting with one; at a section's start or end, a tag */
export function insertChords(lines: readonly Line[], at: number, name: string): Change {
    return insert(lines, at, { kind: 'chords', items: [{ chord: name, text: '' }] });
}

export function removeLine(lines: readonly Line[], row: number): Change {
    return splice(lines, row, 1, []);
}

export function renameSection(lines: readonly Line[], row: number, label: string): Change {
    const line = lines[row];
    if (line?.kind !== 'section' || !label.trim()) return same(lines);
    return splice(lines, row, 1, [{ ...line, label: label.trim() }]);
}

/** where the section a row is in ends: the next heading, or the end */
const sectionEnd = (lines: readonly Line[], row: number): number => {
    const next = lines.findIndex((l, i) => i > row && l.kind === 'section');
    return next < 0 ? lines.length : next;
};

/** a new heading before row at: mid-section, the lines below go with it; before another heading, it's empty */
export function insertSection(lines: readonly Line[], at: number, label: string): Change {
    const made: Line = { kind: 'section', label: label.trim() };
    return splice(lines, at, 0, [{ kind: 'blank' }, made, ...(lines[at]?.kind === 'section' ? [{ kind: 'blank' } as const] : [])]);
}

/** a section's heading and everything under it */
export function removeSection(lines: readonly Line[], row: number): Change {
    return splice(lines, row, sectionEnd(lines, row) - row, []);
}
