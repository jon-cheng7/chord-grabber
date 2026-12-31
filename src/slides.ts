// Lyric slides from a song as it's played: just the words, a section's lines split evenly over slides that never
// cross into the next section, save a short tag that rides along with the slide before

import { keyIn } from './arrange.ts';
import type { Line } from './parse.ts';
import type { View } from './view.ts';

/** the longest a slide's line runs, and the shortest it may be */
export const MAX_LINE = 36;
export const MIN_LINE = 12;
const MAX_LINES = 4;

/** a sung word, and whether a chord lands on it: chords mark where phrases start */
interface Word {
    text: string;
    chord: boolean;
}

type Lyric = Word[];

// little words a line reads better starting on than ending on
const SMALL = new Set(
    'a an the and but or nor for so yet to of in on at by with from into onto upon as if than that who whom whose which when where while my your his her its our their thy thine you i we he she it'.split(
        ' ',
    ),
);

const say = (l: Lyric): string => l.map((w) => w.text).join(' ');
const bare = (w: Word | undefined): string => (w?.text ?? '').toLowerCase().replace(/[^a-z']/g, '');

// sheet notes, not words: (x2), x3, 2x, (Repeat)
const NOTES = /\(\s*(?:\d+\s*[x×]|[x×]\s*\d+|repeat[^)]*)\s*\)|(?<!\S)(?:\d+\s*[x×]|[x×]\s*\d+)(?!\S)/gi;

/** a lyric line's words, without its chords or notes like (x2); null when there are none */
export function lyric(line: Line): Lyric | null {
    if (line.kind !== 'lyric') return null;
    const words: Lyric = [];
    for (const unit of line.units) {
        const text = unit.map((p) => p.text).join('').replace(NOTES, ' ').trim();
        const chord = unit.some((p) => p.chord);
        if (!text) continue;
        // a unit can hold more than one word once notes are gone
        text.split(/\s+/).forEach((t, i) => words.push({ text: t, chord: chord && i === 0 }));
    }
    return words.length ? words : null;
}

const DASH = /^[-–]$/;
const cut1 = (t: string, end: boolean): string => (end ? t.replace(/[-–]$/, '') : t.replace(/^[-–]/, ''));

/** the song's whole words, not the halves of one split for its chords, to tell "fore ver" from two words */
function wordsOf(lines: readonly Lyric[]): Set<string> {
    const out = new Set<string>();
    for (const l of lines)
        l.forEach((w, i) => {
            const split = /^[-–]|[-–]$/.test(w.text) || DASH.test(l[i + 1]?.text ?? '') || DASH.test(l[i - 1]?.text ?? '');
            if (!split) out.add(bare(w));
        });
    return out;
}

/**
 * a word split for its chords made whole: "Ho - ly", "Ho- ly", and "fore ver" with a chord on "ver" when the
 * song has "forever" whole somewhere. A hyphen joins when a chord lands on the second half or the song knows the
 * word; a lone dash between whole words stays
 */
export function mend(l: Lyric, known: ReadonlySet<string>): Lyric {
    const out: Word[] = [];
    const knows = (a: string, b: string): boolean => known.has(bare({ text: a + b, chord: false }));
    for (let i = 0; i < l.length; i++) {
        const w = l[i]!;
        const prev = out[out.length - 1];
        const next = l[i + 1];
        if (prev && next && DASH.test(w.text) && (next.chord || knows(prev.text, next.text))) {
            prev.text += next.text;
            i++;
        } else if (prev && /[-–]$/.test(prev.text) && !DASH.test(prev.text) && (w.chord || knows(cut1(prev.text, true), w.text))) {
            prev.text = cut1(prev.text, true) + w.text;
        } else if (prev && /^[-–]./.test(w.text) && (w.chord || knows(prev.text, cut1(w.text, false)))) {
            prev.text += cut1(w.text, false);
        } else if (prev && w.chord && !/[^\w']$/.test(prev.text) && knows(prev.text, w.text)) {
            prev.text += w.text;
        } else out.push({ ...w });
    }
    return out;
}

/** where to break a long line: after punctuation, before a little word or a chord, halves near even */
function cut(l: Lyric): [Lyric, Lyric] | null {
    let best: { at: number; score: number } | null = null;
    for (let at = 1; at < l.length; at++) {
        const left = say(l.slice(0, at));
        const right = say(l.slice(at));
        if (left.length < MIN_LINE || right.length < MIN_LINE) continue;
        let score = Math.abs(left.length - right.length);
        if (/[,;:—–-]$/.test(left)) score -= 15;
        if (SMALL.has(bare(l[at]))) score -= 8;
        if (l[at]?.chord) score -= 6;
        if (SMALL.has(bare(l[at - 1]))) score += 25;
        if (!best || score < best.score) best = { at, score };
    }
    // nowhere keeps both halves long enough: the middle word
    const at = best?.at ?? Math.ceil(l.length / 2);
    return l.length > 1 ? [l.slice(0, at), l.slice(at)] : null;
}

/** a long line in pieces that fit */
function fit(l: Lyric): Lyric[] {
    if (say(l).length <= MAX_LINE) return [l];
    const parts = cut(l);
    return parts ? parts.flatMap(fit) : [l];
}

/** a section's lines as they'll show: short ones joined to a neighbour, long ones broken */
export function shape(lines: Lyric[]): string[] {
    const out = lines.map((l) => [...l]);
    for (let i = 0; i < out.length; i++) {
        const l = out[i]!;
        if (say(l).length >= MIN_LINE && l.length > 1) continue;
        const next = out[i + 1];
        const prev = out[i - 1];
        if (next && say([...l, ...next]).length <= MAX_LINE) {
            out.splice(i, 2, [...l, ...next]);
            i--;
        } else if (prev && say([...prev, ...l]).length <= MAX_LINE) {
            out.splice(i - 1, 2, [...prev, ...l]);
            i -= 2;
        }
    }
    return out.flatMap(fit).map(say);
}

/** n lines over as few slides as hold them, evenly, the fuller ones first */
function spread(lines: string[]): string[][] {
    const n = Math.ceil(lines.length / MAX_LINES);
    const out: string[][] = [];
    let at = 0;
    for (let k = 0; k < n; k++) {
        const size = Math.ceil((lines.length - at) / (n - k));
        out.push(lines.slice(at, at + size));
        at += size;
    }
    return out;
}

const plain = (s: string): string => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();

/** a slide's last line when it's one line sung over: "(x3)" */
export const TIMES = /^\(x\d+\)$/;

/**
 * a song's slides from its sections as played, each a list of lines; a part with no words has none. A tag (one line, or a repeat of the end of the part before) joins the slide before when there's room
 */
export function songSlides(sections: readonly (readonly Line[])[]): string[][] {
    return slidesAt(sections).map((s) => s.lines);
}

/** the same, each slide with the section it opens, by its place in sections; null when it carries one on */
export function slidesAt(sections: readonly (readonly Line[])[]): { lines: string[]; part: number | null }[] {
    const slides: string[][] = [];
    const starts: (number | null)[] = [];
    const add = (part: number | null, ...more: string[][]): void => {
        more.forEach((s, i) => {
            slides.push(s);
            starts.push(i ? null : part);
        });
    };
    let before: string[] = [];
    let lead: string[] | null = null;
    let leadAt = 0;
    const all = sections.map((rows) => rows.flatMap((r) => { const l = lyric(r); return l ? [l] : []; }));
    const known = wordsOf(all.flat());
    for (const [at] of sections.entries()) {
        const sung = (all[at] ?? []).map((l) => mend(l, known));
        const lines = shape(sung);
        // a part with no words has no slide: the words before stay up
        if (!lines.length) {
            before = [];
            continue;
        }
        // a part that's one line over and over is that line once, and how many times
        const said = sung.map((l) => plain(l.map((w) => w.text).join(' ')));
        if (said.length > 1 && said.every((l) => l === said[0])) {
            if (lead) add(leadAt, lead);
            lead = null;
            const once = shape([sung[0]!]);
            add(at, [...once, `(x${sung.length})`]);
            before = once;
            continue;
        }
        const last = slides[slides.length - 1];
        const echo = lines.length <= 2 && before.length > 0 && lines.every((l) => before.some((b) => plain(b).endsWith(plain(l))));
        const tag = lines.length === 1 || echo;
        if (tag && last?.length && last.length + lines.length <= MAX_LINES) last.push(...lines);
        else if (tag && !slides.some((s) => s.length)) {
            if (!lead) leadAt = at;
            lead = [...(lead ?? []), ...lines];
        } else {
            const parts = spread(lines);
            // a line or two opening the song goes on its first slide
            const first = parts[0]!;
            if (lead && first.length + lead.length <= MAX_LINES) add(leadAt, [...lead, ...first], ...parts.slice(1));
            else {
                if (lead) add(leadAt, lead);
                add(at, ...parts);
            }
            lead = null;
        }
        before = lines;
    }
    if (lead) add(leadAt, lead);
    return slides.map((lines, i) => ({ lines, part: starts[i] ?? null }));
}

/** a view's rows, section by section as played; key changes aside */
export function sectionsOf(view: View): Line[][] {
    return view.blocks
        .filter((b) => keyIn(b.id) === null)
        .flatMap((b) => {
            // a song of one part is one block: its headings still part it
            const parts: Line[][] = [[]];
            for (const line of view.lines.slice(b.start, b.end)) {
                if (line.kind === 'section' && parts[parts.length - 1]!.length) parts.push([]);
                parts[parts.length - 1]!.push(line);
            }
            return parts;
        });
}

/** a slide of a whole show: its lines ([] for blank), and its song's title and credit */
export interface ShowSlide {
    lines: string[];
    /** which song of the set, by its place there */
    at: number;
    title: string;
    /** the CCLI line, when there's a licence and the song's number */
    credit: string | null;
    /** the part this slide opens, by name; null when it carries one on */
    part: string | null;
}
