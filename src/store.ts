// Saved songs, sets and settings, this device only

import type { Edit } from './edits.ts';
import type { Groove } from './groove.ts';
import type { Credit, SongSource } from './ug.ts';

export interface Saved extends SongSource {
    id: string;
    added: number;
    /** semitones the reader moved it */
    shift?: number;
    /** the reader's own capo; the sheet shows the shapes */
    fret?: number;
    /** reharm changes, in the key the sheet is written in */
    edits?: Edit[];
    /** section ids in playing order; absent for the sheet's own */
    arrangement?: string[] | null;
    /** how playing loops each chord: pattern, time signature, tempo */
    groove?: Groove;
    /** a mashup, a song of its own: the titles of the songs it's made of, host first */
    mashup?: string[];
}

const SONGS = 'cg-songs';
const SIZE = 'cg-size';
const MAX_SONGS = 60;

function read<T>(key: string, fallback: T): T {
    try {
        const raw = localStorage.getItem(key);
        return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
        return fallback;
    }
}

function write(key: string, value: unknown): void {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch {
        // full or blocked: the song still shows, it just isn't kept
    }
}

/** same sheet → same id, so re-imports don't duplicate */
export function idFor(song: SongSource): string {
    let h = 2166136261;
    for (const ch of `${song.title}\n${song.artist}\n${song.sheet}`) {
        h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
    }
    return (h >>> 0).toString(36);
}

export function songs(): Saved[] {
    return read<Saved[]>(SONGS, []);
}

export function song(id: string): Saved | null {
    return songs().find((s) => s.id === id) ?? null;
}

export function save(source: SongSource): Saved {
    const id = idFor(source);
    const old = song(id);
    const saved: Saved = {
        ...source,
        id,
        added: Date.now(),
        own: source.own ?? old?.own,
        ccli: source.ccli ?? old?.ccli,
        credits: source.credits ?? old?.credits,
        shift: old?.shift,
        fret: old?.fret,
        edits: old?.edits,
        arrangement: old?.arrangement,
    };
    const rest = songs().filter((s) => s.id !== id);
    write(SONGS, trim([saved, ...rest]));
    return saved;
}

/** newest first; songs in a set are never dropped */
function trim(list: Saved[]): Saved[] {
    const kept = new Set(sets().flatMap((s) => s.entries.map((e) => e.song)));
    return list.filter((s, i) => i < MAX_SONGS || kept.has(s.id));
}

/** a whole song from a file, with what was done to it there */
export function restore(file: Saved): Saved {
    const id = idFor(file);
    const restored: Saved = { ...file, id, added: Date.now() };
    const rest = songs().filter((s) => s.id !== id);
    write(SONGS, trim([restored, ...rest]));
    return restored;
}

export function setShift(id: string, shift: number): void {
    write(
        SONGS,
        songs().map((s) => (s.id === id ? { ...s, shift } : s)),
    );
}

/** the key it's written in, by hand; null to trust the chords again */
export function setOwn(id: string, own: string | null): void {
    write(
        SONGS,
        songs().map((s) =>
            s.id === id ? { ...s, own: own ?? undefined } : s,
        ),
    );
}

/** a mashup's credits, song by song */
export function setCredits(id: string, credits: Record<string, Credit>): void {
    write(
        SONGS,
        songs().map((s) => (s.id === id ? { ...s, credits } : s)),
    );
}

/** its CCLI song number; empty to clear */
export function setCcli(id: string, ccli: string): void {
    write(
        SONGS,
        songs().map((s) => (s.id === id ? { ...s, ccli: ccli || undefined } : s)),
    );
}

export function setGroove(id: string, groove: Groove): void {
    write(
        SONGS,
        songs().map((s) => (s.id === id ? { ...s, groove } : s)),
    );
}

export function setFret(id: string, fret: number): void {
    write(
        SONGS,
        songs().map((s) => (s.id === id ? { ...s, fret } : s)),
    );
}

/** new sheet text, keeping what still fits */
export function updateSheet(
    id: string,
    sheet: string,
    edits: Edit[],
    arrangement: string[] | null,
): Saved | null {
    let updated: Saved | null = null;
    write(
        SONGS,
        songs().map((s) => {
            if (s.id !== id) return s;
            updated = { ...s, sheet, edits, arrangement };
            return updated;
        }),
    );
    return updated;
}

/** a section played somewhere new in the sheet, by its neighbours there: each the nth time that section comes round */
export interface Added {
    id: string;
    prev: { id: string; n: number } | null;
    next: { id: string; n: number } | null;
}

/** where the nth time an id comes round sits in an order; past the last time, the last */
const nth = (order: readonly string[], id: string, n: number): number => {
    let at = -1;
    let seen = 0;
    order.forEach((t, i) => {
        if (t !== id) return;
        if (seen <= n) at = i;
        seen++;
    });
    return at;
};

/** an order with its sections' new ids. A key change goes with the last of its sections, and so does one after it
 *  that only led back to the key before */
function followed(order: readonly string[], moved: ReadonlyMap<string, string>): string[] {
    const next: string[] = [];
    let key = 'key:0';
    let emptied = false;
    for (let i = 0; i < order.length; ) {
        const token = order[i]!.startsWith('key:') ? order[i++]! : null;
        const from = i;
        while (i < order.length && !order[i]!.startsWith('key:')) i++;
        const kept = order.slice(from, i).flatMap((t) => moved.get(t) ?? []);
        if (token && i > from && !kept.length) {
            emptied = true;
            continue;
        }
        if (token && !(emptied && token === key)) next.push(token);
        key = token ?? key;
        emptied = false;
        next.push(...kept);
    }
    return next;
}

/** a song's sheet was edited: its orders, its own and its set entries', follow the moved ids; a section gone
 *  from it leaves them, a new one goes in where it sits in the sheet, and an order with no sections left goes
 *  back to as written */
export function renameSections(songId: string, moved: Map<string, string>, added: readonly Added[] = []): void {
    const follow = (order: string[] | null | undefined): string[] | null | undefined => {
        if (!order) return order;
        const next = followed(order, moved);
        // after the section it follows in the sheet, that same time round; else before the one after it; else last
        for (const a of added) {
            const after = a.prev ? nth(next, a.prev.id, a.prev.n) : -1;
            const before = a.next ? nth(next, a.next.id, a.next.n) : -1;
            next.splice(after >= 0 ? after + 1 : before >= 0 ? before : next.length, 0, a.id);
        }
        return next.some((t) => !t.startsWith('key:')) ? next : null;
    };
    write(
        SONGS,
        songs().map((s) =>
            s.id === songId ? { ...s, arrangement: follow(s.arrangement) } : s,
        ),
    );
    writeSets(
        sets().map((set) => ({
            ...set,
            entries: set.entries.map((e) =>
                e.song === songId && e.arrangement !== undefined
                    ? { ...e, arrangement: follow(e.arrangement) }
                    : e,
            ),
        })),
    );
}

export function setDetails(id: string, title: string, artist: string): void {
    write(
        SONGS,
        songs().map((s) => (s.id === id ? { ...s, title, artist } : s)),
    );
}

/** a mashup's name and the songs it's made of; none left, a plain song again */
export function setMashup(id: string, title: string, made: string[] | undefined): void {
    write(
        SONGS,
        songs().map((s) => (s.id === id ? { ...s, title, mashup: made } : s)),
    );
}

export function setArrangement(id: string, order: string[] | null): void {
    write(
        SONGS,
        songs().map((s) => (s.id === id ? { ...s, arrangement: order } : s)),
    );
}

export function setEdits(id: string, edits: Edit[]): void {
    write(
        SONGS,
        songs().map((s) => (s.id === id ? { ...s, edits } : s)),
    );
}

export function remove(id: string): void {
    write(
        SONGS,
        songs().filter((s) => s.id !== id),
    );
    writeSets(
        sets().map((s) => ({
            ...s,
            entries: s.entries.filter((e) => e.song !== id),
        })),
    );
}

/** a song in a set, in the key it's played there */
export interface Entry {
    song: string;
    /** semitones from the sheet, as heard: the song's own when it was added */
    shift: number;
    /** its own order here, borrowed sections and key changes too; absent for the song's own, null as written */
    arrangement?: string[] | null;
}

export interface Setlist {
    id: string;
    name: string;
    /** in playing order; a song may come round twice */
    entries: Entry[];
    added: number;
    /** how its slideshow looks; absent for the default */
    look?: Look;
}

/** a slideshow's theme and layout */
export interface Look {
    theme: string;
    font: string;
    size: 'small' | 'medium' | 'large';
    align: 'left' | 'centre' | 'right';
    /** where the title and credits sit */
    credits: 'bottom-left' | 'bottom-centre' | 'bottom-right' | 'hidden';
}

export const LOOK: Look = { theme: 'charts', font: 'geist', size: 'medium', align: 'centre', credits: 'bottom-centre' };

/** a kept look, filled out; credits once kept at the top go to the foot on the same side */
export function lookOf(kept: Partial<Look> | undefined): Look {
    const look = { ...LOOK, ...kept };
    const credits = String(look.credits).replace(/^top-/, 'bottom-') as Look['credits'];
    return { ...look, credits };
}

export function setLook(id: string, look: Look): void {
    change(id, (s) => ({ ...s, look }));
}

const SETS = 'cg-sets';
// before sets there were collections: song ids in the order they were added
const COLLECTIONS = 'cg-collections';

export function sets(): Setlist[] {
    const kept = read<Setlist[] | null>(SETS, null);
    if (kept) return kept;
    const old = read<{ id: string; name: string; songs: string[]; added: number }[]>(
        COLLECTIONS,
        [],
    );
    const made = old.map((c) => ({
        id: c.id,
        name: c.name,
        added: c.added,
        entries: c.songs.map((id) => entry(id)),
    }));
    writeSets(made);
    return made;
}

function writeSets(list: Setlist[]): void {
    write(SETS, list);
}

/** a song as it joins a set: in its own key */
const entry = (id: string): Entry => ({ song: id, shift: song(id)?.shift ?? 0 });

const change = (id: string, f: (s: Setlist) => Setlist): void =>
    writeSets(sets().map((s) => (s.id === id ? f(s) : s)));

export function addSet(name: string): Setlist {
    const made: Setlist = {
        id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        name,
        entries: [],
        added: Date.now(),
    };
    writeSets([made, ...sets()]);
    return made;
}

export function renameSet(id: string, name: string): void {
    change(id, (s) => ({ ...s, name }));
}

export function removeSet(id: string): void {
    writeSets(sets().filter((s) => s.id !== id));
}

/** on: the song joins at the end; off: its last time round leaves */
export function setInSet(id: string, songId: string, on: boolean): void {
    change(id, (s) => {
        if (on) return { ...s, entries: [...s.entries, entry(songId)] };
        const last = s.entries.map((e) => e.song).lastIndexOf(songId);
        return last < 0 ? s : { ...s, entries: s.entries.filter((_, i) => i !== last) };
    });
}

/** the whole order at once: after a drag, or one taken out */
export function setEntries(id: string, entries: Entry[]): void {
    change(id, (s) => ({ ...s, entries }));
}

/** a set's entry plays another song now, in the same key, with that song's own order */
export function setEntrySong(id: string, at: number, songId: string): void {
    change(id, (s) => ({
        ...s,
        entries: s.entries.map((e, i) =>
            i === at ? { song: songId, shift: e.shift } : e,
        ),
    }));
}

export function setEntryArrangement(
    id: string,
    at: number,
    arrangement: string[] | null,
): void {
    change(id, (s) => ({
        ...s,
        entries: s.entries.map((e, i) => (i === at ? { ...e, arrangement } : e)),
    }));
}

export function setEntryShift(id: string, at: number, shift: number): void {
    change(id, (s) => ({
        ...s,
        entries: s.entries.map((e, i) => (i === at ? { ...e, shift } : e)),
    }));
}

/** a set's entry, if it's still this song */
export function entryAt(id: string, at: number, songId: string): { set: Setlist; entry: Entry } | null {
    const set = sets().find((s) => s.id === id);
    const e = set?.entries[at];
    return set && e?.song === songId ? { set, entry: e } : null;
}

/** from a file: the same set again takes the file's order, a new one is added */
export function restoreSet(file: Setlist): void {
    const list = sets();
    if (!list.some((s) => s.id === file.id)) {
        writeSets([{ ...file, added: Date.now() }, ...list]);
        return;
    }
    change(file.id, (s) => ({ ...s, name: file.name, entries: file.entries, ...(file.look && { look: file.look }) }));
}

export function textSize(): number {
    return read<number>(SIZE, 17);
}

export function setTextSize(px: number): void {
    write(SIZE, px);
}

const CONNECTED = 'cg-shortcut';

/** a song has arrived through the Shortcut or bookmarklet on this device */
export function connected(): boolean {
    return read<boolean>(CONNECTED, false);
}

export function markConnected(): void {
    write(CONNECTED, true);
}

export function pref<T>(key: string, fallback: T): T {
    return read<T>(key, fallback);
}

export function setPref(key: string, value: unknown): void {
    write(key, value);
}
