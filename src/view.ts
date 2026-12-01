// The sheet as shown: arranged, moved by its key changes, reharmed per occurrence, and compacted to play

import { arrange, keyIn, type Sections } from './arrange.ts';
import { transposeChord } from './music/theory.ts';
import type { Line } from './parse.ts';
import { applyEdits, spots, type Edit } from './edits.ts';
import { transposeLines } from './transpose.ts';

/** a key change's key, n semitones from the song's, and whether it's spelt in flats */
export interface Keys {
    name: (n: number) => string;
    flats: (n: number) => boolean;
}

export interface Block {
    id: string;
    /** nth time this section comes round */
    occ: number;
    start: number;
    end: number;
    /** same section and same chords: plays from the first copy */
    sig: string;
    /** its chords changed by reharm, this time round */
    reharmed: boolean;
    /** semitones it's moved by the key change above it */
    lift: number;
    /** the key it's in, by name, once there's a key change */
    key: string;
}

export interface View {
    /** arranged, no reharm */
    raw: readonly Line[];
    lines: readonly Line[];
    /** each row's line in the sheet as written, -1 for added headings */
    origin: number[];
    occ: number[];
    /** each row's key change, in semitones; edits are kept without it */
    lift: number[];
    blocks: Block[];
}

export interface Step {
    /** row in the compact sheet */
    row: number;
    piece: number;
    chord: string;
    /** which block of the arrangement this step plays */
    block: number;
    /** the row in the full view it stands for */
    src: number;
}

export interface Compact {
    lines: readonly Line[];
    steps: Step[];
    /** per block of the arrangement: a reharmed copy of an earlier section */
    variant: boolean[];
    /** each row's key change, as the view's */
    lift: number[];
}

/** an edit for one occurrence beats one for every occurrence; under a key change it moves with the rows */
function rowEdits(
    view: Omit<View, 'lines'>,
    edits: readonly Edit[],
    keys: Keys | undefined,
): Edit[] {
    const out: Edit[] = [];
    view.origin.forEach((line, row) => {
        if (line < 0) return;
        const mine = edits.filter((e) => e.line === line);
        const pieces = new Set(mine.map((e) => e.piece));
        for (const piece of pieces) {
            const at = mine.filter((e) => e.piece === piece);
            const e =
                at.find((x) => x.occ === view.occ[row]) ??
                at.find((x) => x.occ === undefined);
            const n = view.lift[row] ?? 0;
            if (e)
                out.push({
                    ...e,
                    line: row,
                    chord:
                        e.chord && n
                            ? transposeChord(e.chord, n, keys?.flats(n) ?? false)
                            : e.chord,
                });
        }
    });
    return out;
}

export function buildView(
    lines: readonly Line[],
    sections: Sections | null,
    order: readonly string[],
    edits: readonly Edit[],
    keys?: Keys,
): View {
    let raw: readonly Line[] = lines;
    let origin = lines.map((_, i) => i);
    const occ: number[] = lines.map(() => 0);
    let lift: number[] = lines.map(() => 0);
    const blocks: Block[] = [];
    const name = (n: number): string => keys?.name(n) ?? '';
    if (sections) {
        const built = arrange(
            lines,
            sections,
            order,
            keys && ((n) => `Key change · ${keys.name(n)}`),
        );
        origin = built.origin;
        lift = built.lift;
        // the rows under a key change move with it
        raw = built.lines.map((line, r) => {
            const n = lift[r] ?? 0;
            return n
                ? (transposeLines([line], n, keys?.flats(n) ?? false)[0] ?? line)
                : line;
        });
        const seen = new Map<string, number>();
        order.forEach((id, k) => {
            const start = built.start[k] ?? -1;
            if (start < 0) return;
            const n = seen.get(id) ?? 0;
            seen.set(id, n + 1);
            const up = lift[start] ?? 0;
            blocks.push({ id, occ: n, start, end: start, sig: '', reharmed: false, lift: up, key: name(up) });
        });
        blocks.forEach((b, i) => {
            b.end = blocks[i + 1]?.start ?? raw.length;
            for (let r = b.start; r < b.end; r++) occ[r] = b.occ;
        });
    } else {
        blocks.push({ id: 'all', occ: 0, start: 0, end: raw.length, sig: '', reharmed: false, lift: 0, key: name(0) });
    }
    const partial = { raw, origin, occ, lift, blocks };
    const shown = applyEdits(raw, rowEdits(partial, edits, keys));
    for (const b of blocks) {
        // the sheet's last block loses the blank under it: blanks at the end don't make it a different copy
        let end = b.end;
        while (end > b.start && shown[end - 1]?.kind === 'blank') end--;
        b.sig = JSON.stringify(shown.slice(b.start, end));
        b.reharmed = b.sig !== JSON.stringify(raw.slice(b.start, end));
    }
    return { ...partial, lines: shown };
}

/** each different block once; steps jump back to repeats. A key change is always drawn, and a section
 *  again in a new key is drawn again, once, named by its key */
export function compact(view: View): Compact {
    const lines: Line[] = [];
    const lift: number[] = [];
    const firstOf = new Map<string, number>();
    // full-view row → compact row, for the blocks that are drawn
    const place = new Map<number, number>();
    // the key each section was first drawn in
    const ids = new Map<string, number>();
    // sections drawn more than once, as their copies differ
    const sigs = new Map<string, Set<string>>();
    for (const b of view.blocks) sigs.set(b.id, (sigs.get(b.id) ?? new Set()).add(b.sig));
    view.blocks.forEach((b) => {
        const change = keyIn(b.id) !== null;
        const key = change ? `${b.id}@${b.start}` : `${b.id}|${b.sig}`;
        if (firstOf.has(key)) return;
        firstOf.set(key, b.start);
        const was = ids.get(b.id);
        if (!ids.has(b.id)) ids.set(b.id, b.lift);
        // the same section again in another key; otherwise only the copy reharm changed says so
        const moved = was !== undefined && was !== b.lift && b.key;
        const note = moved ? `in ${b.key}` : 'reharmed';
        const variant = !change && (moved || (b.reharmed && (sigs.get(b.id)?.size ?? 0) > 1));
        if (lines.length && lines[lines.length - 1]?.kind !== 'blank') {
            lines.push({ kind: 'blank' });
            lift.push(b.lift);
        }
        for (let r = b.start; r < b.end; r++) {
            place.set(r, lines.length);
            const line = view.lines[r];
            if (!line) continue;
            lines.push(
                variant && r === b.start && line.kind === 'section'
                    ? { ...line, label: `${line.label} · ${note}` }
                    : line,
            );
            lift.push(view.lift[r] ?? 0);
        }
    });
    const all = spots(view.lines);
    const steps: Step[] = [];
    view.blocks.forEach((b, i) => {
        const from = firstOf.get(`${b.id}|${b.sig}`) ?? b.start;
        for (const sp of all) {
            if (sp.line < from || sp.line >= from + (b.end - b.start)) continue;
            const row = place.get(sp.line);
            if (row === undefined) continue;
            steps.push({
                row,
                piece: sp.piece,
                chord: sp.chord,
                block: i,
                src: b.start + (sp.line - from),
            });
        }
    });
    const variant = view.blocks.map(
        (b) =>
            firstOf.get(`${b.id}|${b.sig}`) === b.start &&
            view.blocks.some((x) => x.id === b.id && x.start < b.start),
    );
    return { lines, steps, variant, lift };
}

/** the sheet to print: every block in order, as compact draws it the first time; a repeat is a "To Chorus" line
 *  pointing back to it, repeats in a row are one, "To Chorus ×2", and a section again straight after itself is
 *  "Repeat ×2". A reharmed copy is drawn again under the same name: on paper the chords say what's different */
export function printed(
    view: View,
    /** a section's name, for one with no heading of its own (the start) */
    name: (id: string) => string,
): { lines: Line[]; lift: number[] } {
    const lines: Line[] = [];
    const lift: number[] = [];
    // each block drawn: what its heading says, to point back to
    const named = new Map<string, string>();
    const ids = new Map<string, number>();
    // the run the last line points to: "Repeat" straight after the section, or "To" one further back
    let last: { key: string; times: number; repeat: boolean } | null = null;
    // the block before, written out or pointed to
    let before = '';
    view.blocks.forEach((b) => {
        const change = keyIn(b.id) !== null;
        const key = change ? `${b.id}@${b.start}` : `${b.id}|${b.sig}`;
        const head = view.lines[b.start];
        const label = head?.kind === 'section' ? head.label : name(b.id);
        const back = named.get(key);
        const again = before === key;
        before = key;
        if (back !== undefined) {
            if (again && last?.key === key) {
                last.times++;
                lines[lines.length - 1] = {
                    kind: 'section',
                    label: last.repeat ? `Repeat ×${last.times + 1}` : `To ${back} ×${last.times}`,
                    jump: true,
                };
                return;
            }
            lines.push({ kind: 'section', label: again ? 'Repeat ×2' : `To ${back}`, jump: true });
            lift.push(b.lift);
            last = { key, times: 1, repeat: again };
            return;
        }
        last = null;
        const was = ids.get(b.id);
        if (!ids.has(b.id)) ids.set(b.id, b.lift);
        // the same section again in another key says so
        const moved = !change && was !== undefined && was !== b.lift && b.key;
        const heading = moved && head?.kind === 'section' ? `${label} · in ${b.key}` : label;
        named.set(key, heading);
        if (lines.length && lines[lines.length - 1]?.kind !== 'blank') {
            lines.push({ kind: 'blank' });
            lift.push(b.lift);
        }
        for (let r = b.start; r < b.end; r++) {
            const line = view.lines[r];
            if (!line) continue;
            lines.push(r === b.start && line.kind === 'section' ? { ...line, label: heading } : line);
            lift.push(view.lift[r] ?? 0);
        }
    });
    return { lines, lift };
}
