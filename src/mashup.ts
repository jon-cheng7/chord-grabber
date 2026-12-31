// Mashup: another song's sections brought into this one make a song of its own, neither host nor import. Its
// sheet is the host's with the borrowed sections written in under their own headings, already in the host's key
// and with their reharm as plain chords, so from then on it reads, reharms and shares like any other song

import { borrowedSong, findSections, keyIn, sameSections, type Section } from './arrange.ts';
import { sheetText } from './editor.ts';
import { applyEdits } from './edits.ts';
import { keyDistance, usesFlats } from './music/theory.ts';
import { parseSheet, type Line } from './parse.ts';
import { writtenKey } from './reharm.ts';
import type { Saved } from './store.ts';
import type { Credit } from './ug.ts';
import { transposeLines } from './transpose.ts';

/** another song's sections, ready to borrow: ids song/section */
export function borrowable(other: Saved): Section[] {
    return findSections(parseSheet(other.sheet)).library.map((s) => ({
        ...s,
        id: `${other.id}/${s.id}`,
        from: other.title,
    }));
}

/** the song a mashup's section was brought in from, by its heading's "· Title"; null for the host's own */
export function cameFrom(label: string, made: readonly string[]): string | null {
    const at = label.lastIndexOf(' · ');
    if (at < 0) return null;
    // a long heading's title is cut short
    const tail = label.slice(at + 3);
    return made.slice(1).find((t) => tail && t.startsWith(tail)) ?? null;
}

/** one of a mashup's songs: the title it's known by in the sheet, and its credit */
export type Part = { key: string; title: string; artist: string; ccli?: string };

/** each song a mashup is made of, the one it started as first: its credit as kept, else its own song's */
export function partsOf(s: Pick<Saved, 'mashup' | 'credits' | 'artist' | 'ccli'>, all: readonly Saved[]): Part[] {
    return (s.mashup ?? []).map((key, i) => {
        const kept = s.credits?.[key];
        if (kept) return { ...kept, key, title: kept.title || key };
        const own = all.find((x) => x.title === key && !x.mashup);
        return {
            key,
            title: key,
            artist: own?.artist ?? (i === 0 ? s.artist : ''),
            ccli: own?.ccli ?? (i === 0 ? s.ccli : undefined),
        };
    });
}

/** a mashup's name and artist, made of its songs': "Way Maker / Oceans" */
export const mashTitle = (parts: readonly Part[]): string => parts.map((p) => p.title).join(' / ');
export const mashArtist = (parts: readonly Part[]): string =>
    [...new Set(parts.map((p) => p.artist).filter(Boolean))].join(' / ');

/** its songs' credits as kept, by the title each is known by */
export const creditsOf = (parts: readonly Part[]): Record<string, Credit> =>
    Object.fromEntries(parts.map(({ key, ...c }) => [key, c]));

export interface Mashup {
    sheet: string;
    /** each of its lines' place in the host's sheet, for reharm to follow; -1 for a new one */
    rows: number[];
    /** the order with every borrowed section pointing at its copy in the new sheet */
    order: string[];
    /** the titles of the songs borrowed from, in the order they first come */
    from: string[];
}

/** a sheet with no headings gets one over each part, or the first one borrowed would make all of it one section */
function headed(sheet: string, lines: readonly Line[]): { sheet: string; rows: number[] } {
    if (lines.some((l) => l.kind === 'section')) return { sheet, rows: lines.map((_, i) => i) };
    const starts = new Map(findSections(lines).library.map((s) => [s.rows[0], s.label]));
    const labels = [...starts.values()];
    let last = '';
    const text = sheet.split(/\r\n?|\n/).flatMap((line) => {
        const bare = line.replace(/\[\/?tab\]/g, '').trim();
        const head = bare && !last ? [`[${labels.shift() ?? 'Part'}]`] : [];
        last = bare;
        return [...head, line];
    });
    return {
        sheet: text.join('\n'),
        rows: lines.flatMap((_, i) => (starts.has(i) ? [-1, i] : [i])),
    };
}

/** the host's sheet with the sections its order borrows written in; null if none could be found */
export function mashUp(
    host: Saved,
    lines: readonly Line[],
    /** the key the host is written in */
    key: string | null,
    order: readonly string[],
    find: (id: string) => Saved | null,
): Mashup | null {
    const used = [...new Set(order.filter((t) => borrowedSong(t)))];
    const extra: Line[] = [];
    // each borrowed section's heading in the new sheet
    const heading = new Map<string, string>();
    const from: string[] = [];
    for (const t of used) {
        const [id, part] = t.split('/');
        const other = find(id ?? '');
        if (!other) continue;
        const theirs = parseSheet(other.sheet);
        const section = findSections(theirs).library.find((x) => x.id === part);
        if (!section) continue;
        // its reharm as it plays every time round, into the host's key the short way
        const own = applyEdits(
            theirs,
            (other.edits ?? []).filter((e) => !e.occ),
        );
        const was = writtenKey(other, theirs);
        const n = key && was ? keyDistance(was, key) : 0;
        const moved = transposeLines(own, n, key ? usesFlats(key, 0) : false);
        // a heading reads back only up to 40 characters
        const label = `${section.label} · ${other.title}`.slice(0, 40).trim();
        extra.push({ kind: 'blank' }, { kind: 'section', label });
        for (const r of section.rows) {
            const line = moved[r];
            if (line && line.kind !== 'section') extra.push(line);
        }
        heading.set(t, label);
        if (!from.includes(other.title)) from.push(other.title);
    }
    if (!heading.size) return null;

    const mine = headed(host.sheet, lines);
    const sheet = `${mine.sheet.replace(/\s+$/, '')}\n${sheetText(extra)}`;
    const next = parseSheet(sheet);
    const library = findSections(next).library;
    // the host's own sections by name; each borrowed one by its heading, the nth of a name for the nth used
    const own = sameSections(lines, next);
    const taken = new Map<string, number>();
    const copy = new Map<string, string>();
    for (const t of used) {
        const label = heading.get(t);
        if (!label) continue;
        const k = taken.get(label) ?? 0;
        taken.set(label, k + 1);
        const hit = library.filter((x) => x.label === label)[k];
        if (hit) copy.set(t, hit.id);
    }
    return {
        sheet,
        rows: mine.rows,
        order: order.flatMap((t): string[] => {
            if (keyIn(t) !== null) return [t];
            const to = borrowedSong(t) ? copy.get(t) : own.get(t);
            return to ? [to] : [];
        }),
        from,
    };
}
