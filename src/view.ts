// The sheet as shown: arranged, moved by its key changes, reharmed per occurrence, and compacted to play

import { arrange, keyIn, type Sections } from './arrange.ts';
import { transposeChord } from './music/theory.ts';
import type { Line } from './parse.ts';
import { applyEdits, spots, type Edit, type Spot } from './edits.ts';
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
    /** each row: one of a tag, played that time round only */
    tag: boolean[];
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
    let tag: boolean[] = lines.map(() => false);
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
        tag = built.tag;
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
    const partial = { raw, origin, occ, lift, tag, blocks };
    const shown = applyEdits(raw, rowEdits(partial, edits, keys));
    /** a block's own rows, its tags aside, without the blanks at its end: what makes it a copy or not */
    const own = (list: readonly Line[], b: Block): Line[] => {
        const kept = list.slice(b.start, b.end).filter((_, i) => !tag[b.start + i]);
        while (kept[kept.length - 1]?.kind === 'blank') kept.pop();
        return kept;
    };
    for (const b of blocks) {
        b.sig = JSON.stringify(own(shown, b));
        b.reharmed = b.sig !== JSON.stringify(own(raw, b));
    }
    return { ...partial, lines: shown };
}

/** a block's rows parted: the tag before its words, its own rows, the tag after */
function rounds(view: View, b: Block): { lead: number[]; own: number[]; tail: number[] } {
    const lead: number[] = [];
    const own: number[] = [];
    const tail: number[] = [];
    for (let r = b.start; r < b.end; r++) {
        if (!view.tag[r]) own.push(r);
        // past the heading and before any words: the lead tag
        else if (own.every((o) => view.lines[o]?.kind !== 'lyric' && view.lines[o]?.kind !== 'tab')) lead.push(r);
        else tail.push(r);
    }
    return { lead, own, tail };
}

/** a tag as its chords, to draw each different one once */
const tagSig = (view: View, rows: readonly number[]): string =>
    JSON.stringify(rows.map((r) => view.lines[r]).filter((l) => l?.kind !== 'blank'));

/** each different block once; steps jump back to repeats. A key change is always drawn, and a section
 *  again in a new key is drawn again, once, named by its key. Each round's tags are drawn with the section, each
 *  different one once, and played only on their round */
export function compact(view: View): Compact {
    const lines: Line[] = [];
    const lift: number[] = [];
    const keyOf = (b: Block): string => (keyIn(b.id) !== null ? `${b.id}@${b.start}` : `${b.id}|${b.sig}`);
    // each drawn block: the compact rows of its own rows, in order
    const drawn = new Map<string, number[]>();
    // each different tag drawn: its compact rows, by block and its chords
    const tags = new Map<string, number[]>();
    // the key each section was first drawn in
    const ids = new Map<string, number>();
    // sections drawn more than once, as their copies differ
    const sigs = new Map<string, Set<string>>();
    for (const b of view.blocks) sigs.set(b.id, (sigs.get(b.id) ?? new Set()).add(b.sig));
    const put = (r: number, line: Line): number => {
        lines.push(line);
        lift.push(view.lift[r] ?? 0);
        return lines.length - 1;
    };
    view.blocks.forEach((b) => {
        const key = keyOf(b);
        if (drawn.has(key)) return;
        const change = keyIn(b.id) !== null;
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
        const copies = view.blocks.filter((x) => keyOf(x) === key);
        /** every different tag at this end, among all the copies, drawn once */
        const drawTags = (end: 'lead' | 'tail'): void => {
            for (const x of copies) {
                const rows = rounds(view, x)[end];
                const id = `${key}|${end}|${tagSig(view, rows)}`;
                if (!rows.length || tags.has(id)) continue;
                tags.set(
                    id,
                    rows.flatMap((r) => {
                        const line = view.lines[r];
                        return line ? [put(r, line)] : [];
                    }),
                );
            }
        };
        const own = rounds(view, b).own;
        const at: number[] = [];
        own.forEach((r, i) => {
            const line = view.lines[r];
            if (!line) return;
            at.push(
                put(
                    r,
                    variant && i === 0 && line.kind === 'section' ? { ...line, label: `${line.label} · ${note}` } : line,
                ),
            );
            // a lead tag goes right under the heading
            if (i === 0 && line.kind === 'section') drawTags('lead');
        });
        if (view.lines[own[0] ?? -1]?.kind !== 'section') drawTags('lead');
        drawTags('tail');
        drawn.set(key, at);
    });
    // each spot by the row it's on
    const on = new Map<number, Spot[]>();
    for (const sp of spots(view.lines)) on.set(sp.line, [...(on.get(sp.line) ?? []), sp]);
    const steps: Step[] = [];
    view.blocks.forEach((b, i) => {
        const key = keyOf(b);
        const at = drawn.get(key) ?? [];
        const parts = rounds(view, b);
        /** each of this round's rows, and where it's drawn */
        const where: [number, number | undefined][] = [];
        const tagRows = (end: 'lead' | 'tail'): void => {
            const rows = parts[end];
            const drawnAt = tags.get(`${key}|${end}|${tagSig(view, rows)}`) ?? [];
            rows.forEach((r, k) => where.push([r, drawnAt[k]]));
        };
        const own = parts.own;
        if (view.lines[own[0] ?? -1]?.kind === 'section') {
            where.push([own[0]!, at[0]]);
            tagRows('lead');
            own.slice(1).forEach((r, k) => where.push([r, at[k + 1]]));
        } else {
            tagRows('lead');
            own.forEach((r, k) => where.push([r, at[k]]));
        }
        tagRows('tail');
        for (const [r, row] of where) {
            if (row === undefined) continue;
            for (const sp of on.get(r) ?? [])
                steps.push({ row, piece: sp.piece, chord: sp.chord, block: i, src: r });
        }
    });
    const variant = view.blocks.map(
        (b) =>
            view.blocks.find((x) => keyOf(x) === keyOf(b)) === b &&
            view.blocks.some((x) => x.id === b.id && x.start < b.start),
    );
    return { lines, steps, variant, lift };
}

/** the sheet to print: every block in order, as compact draws it the first time; a repeat is a "To Chorus" line
 *  pointing back to it, repeats in a row are one, "To Chorus ×2", and a section again straight after itself is
 *  "Repeat ×2". A reharmed copy is drawn again under the same name: on paper the chords say what's different. A
 *  round's tags go with it, around its "To Chorus" when it's a repeat */
export function printed(
    view: View,
    /** a section's name, for one with no heading of its own (the start) */
    name: (id: string) => string,
    /** a chord written into the endings' words, as the sheet draws it under that key change */
    chord: (name: string, lift: number) => string = (n) => n,
): { lines: Line[]; lift: number[] } {
    const lines: Line[] = [];
    const lift: number[] = [];
    // each block drawn: what its heading says, to point back to
    const named = new Map<string, string>();
    const ids = new Map<string, number>();
    // the run the last line points to: "Repeat" straight after the section, or "To" one further back
    let last: { key: string; times: number; repeat: boolean } | null = null;
    // the block before, written out or pointed to; one with a tag is never the same again
    let before = '';
    // each block written out: its tags there
    const written = new Map<string, string>();
    const row = (r: number): void => {
        const line = view.lines[r];
        if (!line) return;
        lines.push(line);
        lift.push(view.lift[r] ?? 0);
    };
    const { endings, exits } = waysOut(view, name, chord);
    view.blocks.forEach((b, i) => {
        const change = keyIn(b.id) !== null;
        const key = change ? `${b.id}@${b.start}` : `${b.id}|${b.sig}`;
        const head = view.lines[b.start];
        const label = head?.kind === 'section' ? head.label : name(b.id);
        const back = named.get(key);
        const whole = rounds(view, b);
        // a tag on the way out that the endings line already says
        const parts = exits.has(i) ? { ...whole, tail: [] } : whole;
        const tags = tagSig(view, [...parts.lead, ...parts.tail]);
        // a repeat with the tags written out where it points needs no more: "To Chorus" says it
        const same = back !== undefined && written.get(key) === tags;
        const tagged = parts.lead.length + parts.tail.length > 0 && !same;
        const again = before === key && !tagged;
        before = tagged ? '' : key;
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
            // this round's own tags, played on the way in and out
            if (tagged) parts.lead.forEach(row);
            lines.push({ kind: 'section', label: again ? 'Repeat ×2' : `To ${back}`, jump: true });
            lift.push(b.lift);
            if (tagged) parts.tail.forEach(row);
            last = tagged ? null : { key, times: 1, repeat: again };
            return;
        }
        last = null;
        const was = ids.get(b.id);
        if (!ids.has(b.id)) ids.set(b.id, b.lift);
        // the same section again in another key says so
        const moved = !change && was !== undefined && was !== b.lift && b.key;
        const heading = moved && head?.kind === 'section' ? `${label} · in ${b.key}` : label;
        named.set(key, heading);
        written.set(key, tags);
        if (lines.length && lines[lines.length - 1]?.kind !== 'blank') {
            lines.push({ kind: 'blank' });
            lift.push(b.lift);
        }
        // written out in its own order: heading, this round's lead tag, its rows, this round's tail tag
        const headed = parts.own[0] === b.start && head?.kind === 'section';
        if (headed && head) {
            lines.push({ ...head, label: heading });
            lift.push(view.lift[b.start] ?? 0);
        }
        parts.lead.forEach(row);
        (headed ? parts.own.slice(1) : parts.own).forEach(row);
        parts.tail.forEach(row);
        const ways = endings.get(key);
        if (ways) {
            lines.push({ kind: 'section', label: ways, endings: true });
            lift.push(b.lift);
        }
    });
    return { lines, lift };
}

const ordinal = (n: number): string => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;

/** where a section goes each time it's played, when that isn't always the same: "1st → Verse 2 · 2nd → Bridge ·
 *  3rd → G D Em C → Outro". A run of it back to back is one time; its tag on the way out is said there. exits:
 *  the blocks whose way out it says */
function waysOut(
    view: View,
    name: (id: string) => string,
    chord: (name: string, lift: number) => string,
): { endings: Map<string, string>; exits: Set<number> } {
    const keyOf = (b: Block): string => (keyIn(b.id) !== null ? `${b.id}@${b.start}` : `${b.id}|${b.sig}`);
    const labelOf = (b: Block): string => {
        const head = view.lines[b.start];
        return head?.kind === 'section' ? head.label : name(b.id);
    };
    const chords = (rows: readonly number[]): string =>
        rows
            .flatMap((r) => {
                const line = view.lines[r];
                const lift = view.lift[r] ?? 0;
                return line?.kind === 'chords'
                    ? [line.items.flatMap((p) => (p.chord ? [chord(p.chord, lift)] : [])).join(' ')]
                    : [];
            })
            .join(' | ');
    const times = new Map<string, { block: number; tail: string; next: string }[]>();
    view.blocks.forEach((b, i) => {
        const key = keyOf(b);
        const after = view.blocks[i + 1];
        if (keyIn(b.id) !== null || (after && keyOf(after) === key)) return;
        const tail = chords(rounds(view, b).tail);
        times.set(key, [...(times.get(key) ?? []), { block: i, tail, next: after ? labelOf(after) : 'End' }]);
    });
    const endings = new Map<string, string>();
    const exits = new Set<number>();
    for (const [key, list] of times) {
        // the song simply ending is no different way out: the page shows that
        const ways = new Set(list.filter((t) => t.tail || t.next !== 'End').map((t) => `${t.tail}|${t.next}`));
        if (list.length < 2 || ways.size < 2) continue;
        endings.set(key, list.map((t, n) => [ordinal(n + 1), t.tail, t.next].filter(Boolean).join(' → ')).join(' · '));
        for (const t of list) exits.add(t.block);
    }
    return { endings, exits };
}
