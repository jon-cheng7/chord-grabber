// A song made ready to print, as its screen would show it: its order, its key and capo, its reharm, chords simple
// or as numbers. For the song's own Print and for a whole set's

import { findSections, keyIn } from './arrange.ts';
import type { Edit } from './edits.ts';
import { shiftKey, usesFlats } from './music/theory.ts';
import { parseSheet, type Line } from './parse.ts';
import type { Printable } from './print.ts';
import { sheetKey } from './reharm.ts';
import { renderSheet } from './render.ts';
import type { Saved } from './store.ts';
import { numberLines, simplifyLines, transposeLines } from './transpose.ts';
import { buildView, printed, type Keys } from './view.ts';

export interface PrintAs {
    /** the key as heard, in semitones from the sheet's */
    shift: number;
    capo: number;
    /** null for as written */
    order: string[] | null;
    edits: readonly Edit[];
    simple: boolean;
    numbers: boolean;
}

/** a set's song as it opens there: the entry's key and order, a sheet written for a capo on it */
export function asInSet(s: Saved, entry: { shift: number; arrangement?: string[] | null }, o: { simple: boolean; numbers: boolean }): PrintAs {
    const fresh = s.fret === undefined && s.capo ? s.capo : 0;
    return {
        shift: entry.shift + fresh,
        capo: s.fret ?? fresh,
        order: entry.arrangement !== undefined ? entry.arrangement : (s.arrangement ?? null),
        edits: s.edits ?? [],
        ...o,
    };
}

export function printable(s: Saved, o: PrintAs): Printable {
    const lines = parseSheet(s.sheet);
    const written = sheetKey(s.key, lines, s.capo);
    const look = o.shift - o.capo;
    const sections = findSections(lines);
    const arrangeable = sections.library.length >= 2;
    const keyed: Keys | undefined = written
        ? { name: (n) => shiftKey(written, o.shift + n), flats: (n) => usesFlats(written, n) }
        : undefined;
    const view = buildView(lines, arrangeable ? sections : null, o.order ?? sections.order, o.edits, keyed);
    /** a line as drawn: in the key played, under its key change, simple or as numbers */
    const draw = (line: Line, n: number): Line => {
        const moved = transposeLines([line], look, written ? usesFlats(written, look + n) : false);
        const plain = o.simple ? simplifyLines(moved) : moved;
        const out = o.numbers && written ? numberLines(plain, shiftKey(written, look + n)) : plain;
        return out[0] ?? line;
    };
    const sheet = printed(
        view,
        (id) => sections.library.find((x) => x.id === id)?.label ?? id,
        (chord, n) => {
            const line = draw({ kind: 'chords', items: [{ chord, text: '' }] }, n);
            return line.kind === 'chords' ? (line.items[0]?.chord ?? chord) : chord;
        },
    );
    const sign = o.shift > 0 ? '+' : '−';
    const key = written ? `KEY ${shiftKey(written, o.shift)}` : `KEY${o.shift ? ` ${sign}${Math.abs(o.shift)}` : ' —'}`;
    return {
        song: s,
        sheet: renderSheet(sheet.lines.map((line, r) => draw(line, sheet.lift[r] ?? 0))),
        key: o.capo ? `${key} · CAPO ${o.capo}` : key,
        // the order as the bar shows it; a song of one part has none
        order: arrangeable
            ? view.blocks.map((b) =>
                  keyIn(b.id) !== null ? `→${b.key || b.lift}` : (sections.library.find((x) => x.id === b.id)?.short ?? '?'),
              )
            : [],
    };
}
