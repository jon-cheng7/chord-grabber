// Arrange: the song cut into sections, then put back in any order. An order may also hold another song's
// sections (song/section) and key changes (key:n), which split the sheet into two keys

import type { Line } from './parse.ts';

export interface Section {
    /** the header's line index: stable as long as the sheet is */
    id: string;
    label: string;
    short: string;
    /** lines it owns, header included */
    rows: number[];
    /** borrowed: the title of the song it comes from */
    from?: string;
}

/** a key change in an order: from here on, n semitones from the song's key */
export const keyToken = (n: number): string => `key:${n}`;
export const keyIn = (token: string): number | null =>
    token.startsWith('key:') ? Number(token.slice(4)) || 0 : null;
/** another song's section in an order: its song's id, then the section's */
export const borrowedSong = (token: string): string | null =>
    token.includes('/') ? (token.split('/')[0] ?? null) : null;

export interface Sections {
    /** each different section once */
    library: Section[];
    /** the order the sheet itself plays them in */
    order: string[];
    /** for each of the order's entries, the heading row it comes from; -1 for a "Repeat Chorus" line */
    heads?: number[];
    /** each section's tags, the nth for the nth time it comes round in the sheet; a time round past those plays
     *  the first's */
    tags?: Record<string, Tag[]>;
}

/** a line or two of chords on the start or end of a section with words, played that time round only: not part of
 *  the section, not in the order */
export interface Tag {
    lead: number[];
    tail: number[];
}

const NO_TAG: Tag = { lead: [], tail: [] };

/** a section's rows parted into its tags and the rest: chords-only lines right after its heading or at its end,
 *  when it has words. One of only chords is an instrumental, all its own */
function parted(lines: readonly Line[], rows: readonly number[]): { core: number[]; tag: Tag } {
    const kind = (r: number): Line['kind'] | undefined => lines[r]?.kind;
    if (!rows.some((r) => kind(r) === 'lyric')) return { core: [...rows], tag: NO_TAG };
    const body = rows.filter((r) => kind(r) !== 'section');
    /** the chords lines at one end, with the blanks out past them; a blank between them and the words stays in */
    const end = (list: number[]): number[] => {
        let last = -1;
        for (let i = 0; i < list.length; i++) {
            const k = kind(list[i]!);
            if (k === 'chords') last = i;
            else if (k !== 'blank') break;
        }
        return list.slice(0, last + 1);
    };
    const lead = end(body);
    const tail = end([...body].reverse()).reverse();
    const tagged = new Set([...lead, ...tail]);
    return { core: rows.filter((r) => !tagged.has(r)), tag: { lead, tail } };
}

const SHORT: [RegExp, string][] = [
    [/^pre[\s-]?chorus/i, 'PC'],
    [/^post[\s-]?chorus/i, 'PoC'],
    [/^chorus/i, 'C'],
    [/^verse/i, 'V'],
    [/^bridge/i, 'B'],
    [/^intro/i, 'In'],
    [/^outro|^ending/i, 'Out'],
    [/^interlude/i, 'Int'],
    [/^instrumental/i, 'Inst'],
    [/^tag/i, 'Tag'],
    [/^refrain/i, 'R'],
    [/^turnaround/i, 'TA'],
    [/^vamp/i, 'Vamp'],
];

function shortName(label: string): string {
    const num = /(\d+)/.exec(label)?.[1] ?? '';
    for (const [re, s] of SHORT) if (re.test(label.trim())) return `${s}${num}`;
    // anything else: a short word whole, several by their initials ("Final Chorus" → FC)
    const words = label.trim().split(/\s+/).filter(Boolean);
    if (words.length > 1)
        return words.map((w) => w[0]!.toUpperCase()).join('').slice(0, 4);
    return label.trim().length <= 6 ? label.trim() : label.trim().slice(0, 4);
}

/** "Chorus 2", "CHORUS:", "Chorus (x2)" → "chorus" */
const base = (label: string): string =>
    label
        .toLowerCase()
        .replace(/\(.*?\)|[:\d]/g, '')
        .trim();

/** a heading as said, whatever its case or trimmings: "CHORUS 2:" and "Chorus 2" are one name */
const named = (label: string): string =>
    label
        .toLowerCase()
        .replace(/\(.*?\)|:/g, '')
        .replace(/\s+/g, ' ')
        .trim();

/** "Repeat Chorus", "(Chorus x2)", "REPEAT BRIDGE" */
const REPEAT = /^\(?\s*repeat\s+(.+?)\s*(?:x\s*(\d))?\s*\)?$/i;

function lineText(line: Line | undefined): string {
    if (!line) return '';
    if (line.kind === 'lyric')
        return line.units
            .flat()
            .map((p) => `${p.chord ? `[${p.chord}]` : ''}${p.text}`)
            .join('');
    if (line.kind === 'chords')
        return line.items.map((p) => p.chord ?? p.text).join(' ');
    if (line.kind === 'tab') return line.text;
    return '';
}

export function findSections(lines: readonly Line[]): Sections {
    interface Raw {
        id: string;
        label: string;
        rows: number[];
        repeats: string[];
    }
    const raws: Raw[] = [];
    let cur: Raw | null = null;
    lines.forEach((line, i) => {
        if (line.kind === 'section') {
            cur = { id: String(i), label: line.label, rows: [i], repeats: [] };
            raws.push(cur);
            return;
        }
        const repeat = REPEAT.exec(lineText(line).trim());
        if (!cur) {
            if (line.kind === 'blank') return;
            // anything above the first heading
            cur = { id: String(i), label: 'Start', rows: [], repeats: [] };
            raws.push(cur);
        }
        if (repeat?.[1]) {
            const times = Number(repeat[2] ?? 1);
            for (let t = 0; t < times; t++) cur.repeats.push(repeat[1]);
            return;
        }
        cur.rows.push(i);
    });

    // no headings at all: paragraphs become parts
    if (raws.length === 1 && raws[0]!.label === 'Start') {
        raws.length = 0;
        let part: Raw | null = null;
        lines.forEach((line, i) => {
            if (line.kind === 'blank') {
                if (part) part.rows.push(i);
                part = null;
                return;
            }
            if (!part) {
                part = {
                    id: String(i),
                    label: `Part ${raws.length + 1}`,
                    rows: [],
                    repeats: [],
                };
                raws.push(part);
            }
            part.rows.push(i);
        });
    }

    // tags aside: they don't make a section a different one
    const parts = new Map(raws.map((r) => [r, parted(lines, r.rows)]));
    const tags: Record<string, Tag[]> = {};
    const round = (id: string, tag: Tag): void => {
        (tags[id] ??= []).push(tag);
    };
    const body = (r: Raw): string =>
        (parts.get(r)?.core ?? r.rows)
            .filter((i) => lines[i]?.kind !== 'section')
            .map((i) => lineText(lines[i]))
            .join('\n')
            .trim();
    const library: Section[] = [];
    const order: string[] = [];
    const heads: number[] = [];
    // each section's words and chords, to tell a copy from a different section of the same name
    const bodies = new Map<string, string>();
    const byName = new Map<string, Section>();
    const byLabel = new Map<string, Section>();
    const find = (label: string): Section | undefined =>
        byLabel.get(base(label)) ??
        library.find((s) => base(s.label).startsWith(base(label)));
    const num = (label: string): string => /\d+/.exec(label)?.[0] ?? '';
    /** a bare heading: the section it names again, unless both are numbered and the numbers differ (Verse 2 is
     *  not Verse 1) */
    const again = (label: string): Section | undefined => {
        const s = byName.get(named(label)) ?? find(label);
        return s && num(label) && num(s.label) && num(label) !== num(s.label) ? undefined : s;
    };

    for (const r of raws) {
        const text = body(r);
        // one section only when it has the same name and the same words and chords; a bare heading plays the one
        // it names again. Same name, different words: two sections, called the same
        const same = text
            ? library.find((s) => named(s.label) === named(r.label) && bodies.get(s.id) === text)
            : again(r.label);
        // a bare heading plays the section as first written, its tags too
        const tag = text ? (parts.get(r)?.tag ?? NO_TAG) : (same && tags[same.id]?.[0]) || NO_TAG;
        if (same) {
            order.push(same.id);
            heads.push(Number(r.id));
            round(same.id, tag);
        } else if (text || r.rows.length) {
            const s: Section = {
                id: r.id,
                label: r.label,
                short: shortName(r.label),
                rows: parts.get(r)?.core ?? r.rows,
            };
            library.push(s);
            bodies.set(s.id, text);
            if (!byName.has(named(r.label))) byName.set(named(r.label), s);
            if (!byLabel.has(base(r.label))) byLabel.set(base(r.label), s);
            order.push(s.id);
            heads.push(Number(r.id));
            round(s.id, tag);
        }
        for (const ref of r.repeats) {
            const s = find(ref);
            if (s) {
                order.push(s.id);
                heads.push(-1);
                round(s.id, tags[s.id]?.[0] ?? NO_TAG);
            }
        }
    }
    // two differently named sections both "V": number them apart; two of one name keep it
    const names = new Map<string, Set<string>>();
    for (const s of library) names.set(s.short, (names.get(s.short) ?? new Set()).add(named(s.label)));
    for (const [short, all] of names) {
        if (all.size < 2 || /\d$/.test(short)) continue;
        const each = [...all];
        for (const s of library) if (s.short === short) s.short = `${short}${each.indexOf(named(s.label)) + 1}`;
    }
    return { library, order, heads, tags };
}

/** after a sheet's edited: each old section's id to the new one with the same name the same time round */
export function sameSections(
    before: readonly Line[],
    after: readonly Line[],
): Map<string, string> {
    const ranked = (lines: readonly Line[]): [string, string][] => {
        const seen = new Map<string, number>();
        return findSections(lines).library.map((s) => {
            const b = base(s.label);
            const n = seen.get(b) ?? 0;
            seen.set(b, n + 1);
            return [`${b}#${n}`, s.id];
        });
    };
    const now = new Map(ranked(after));
    return new Map(
        ranked(before).flatMap(([k, id]): [string, string][] => {
            const to = now.get(k);
            return to ? [[id, to]] : [];
        }),
    );
}

/**
 * the sheet in this order; origin maps each new line to its old one, start is each entry's first row (-1 if it
 * isn't there), lift each row's key change. name: a key change's divider, from its n
 */
export function arrange(
    lines: readonly Line[],
    sections: Sections,
    order: readonly string[],
    name: (n: number) => string = (n) => `Key change ${n > 0 ? '+' : ''}${n}`,
): { lines: Line[]; origin: number[]; start: number[]; lift: number[]; tag: boolean[] } {
    const out: Line[] = [];
    const origin: number[] = [];
    const start: number[] = [];
    const lifts: number[] = [];
    // each row: one of a tag
    const tag: boolean[] = [];
    const put = (line: Line, from: number, isTag = false): void => {
        out.push(line);
        origin.push(from);
        tag.push(isTag);
    };
    const gap = (): void => {
        if (out.length && out[out.length - 1]?.kind !== 'blank') put({ kind: 'blank' }, -1);
    };
    // how many times each section has come round so far: the nth time takes the sheet's nth tags
    const times = new Map<string, number>();
    for (const id of order) {
        const n = keyIn(id);
        if (n !== null) {
            gap();
            start.push(out.length);
            put({ kind: 'section', label: name(n), change: true }, -1);
            continue;
        }
        const s = sections.library.find((x) => x.id === id);
        if (!s) {
            start.push(-1);
            continue;
        }
        gap();
        start.push(out.length);
        const k = times.get(id) ?? 0;
        times.set(id, k + 1);
        // past the times the sheet writes it out, as first written
        const t = sections.tags?.[id]?.[k] ?? sections.tags?.[id]?.[0] ?? NO_TAG;
        const rows = (list: readonly number[], isTag: boolean): void => {
            for (const i of list) {
                const line = lines[i];
                if (line) put(line, i, isTag);
            }
        };
        // a part with no heading of its own still gets one
        const headed = lines[s.rows[0] ?? -1]?.kind === 'section';
        if (headed) rows(s.rows.slice(0, 1), false);
        else put({ kind: 'section', label: s.label }, -1);
        rows(t.lead, true);
        rows(headed ? s.rows.slice(1) : s.rows, false);
        rows(t.tail, true);
    }
    while (out[out.length - 1]?.kind === 'blank') {
        out.pop();
        origin.pop();
        tag.pop();
    }
    // every row takes the key change above it
    let at = 0;
    let now = 0;
    const marks = order
        .map((id, k) => ({ n: keyIn(id), row: start[k] ?? -1 }))
        .filter((m): m is { n: number; row: number } => m.n !== null);
    for (let r = 0; r < out.length; r++) {
        while (at < marks.length && marks[at]!.row <= r) now = marks[at++]!.n;
        lifts.push(now);
    }
    return { lines: out, origin, start, lift: lifts, tag };
}
