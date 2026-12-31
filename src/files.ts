// Files: songs and sets out to .json and back in

import { readGroove } from './groove.ts';
import {
    idFor,
    restore,
    restoreSet,
    sets,
    song,
    type Saved,
    type Setlist,
} from './store.ts';

const FORMAT = 'charts';
// 2: sets, in order with a key each; 1 had collections, read as sets
const VERSION = 2;

interface Bundle {
    format: typeof FORMAT;
    version: number;
    songs: Saved[];
    sets: Setlist[];
}

/** a version 1 file's collection: song ids, nothing else */
interface OldCollection {
    id: string;
    name: string;
    songs: string[];
}

const slug = (name: string): string =>
    name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'charts';

async function hand(bundle: Bundle, name: string): Promise<void> {
    const file = new File(
        [JSON.stringify(bundle, null, 2)],
        `${slug(name)}.json`,
        { type: 'application/json' },
    );
    return handFile(file);
}

/** a file named after something, its ending given */
export const fileFor = (blob: Blob, name: string, ending: string): File =>
    new File([blob], `${slug(name)}.${ending}`, { type: blob.type });

/** phones get the share sheet (Save to Files); computers a download */
export async function handFile(file: File): Promise<void> {
    const touch = matchMedia('(pointer: coarse)').matches;
    if (touch && navigator.canShare?.({ files: [file] })) {
        try {
            await navigator.share({ files: [file] });
            return;
        } catch (e) {
            // closed the sheet: that's an answer, not a failure
            if ((e as Error).name === 'AbortError') return;
        }
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** order: as it's arranged now, a set's own order too */
export function exportSong(
    id: string,
    order?: string[] | null,
): Promise<void> {
    const found = song(id);
    if (!found) return Promise.resolve();
    const s = order === undefined ? found : { ...found, arrangement: order };
    return hand(
        { format: FORMAT, version: VERSION, songs: [s], sets: [] },
        s.title,
    );
}

export function exportSet(id: string): Promise<void> {
    const set = sets().find((x) => x.id === id);
    if (!set) return Promise.resolve();
    const entries = set.entries.filter((e) => song(e.song));
    const list = [...new Set(entries.map((e) => e.song))]
        .map((x) => song(x))
        .filter((s): s is Saved => s !== null);
    return hand(
        {
            format: FORMAT,
            version: VERSION,
            songs: list,
            sets: [{ ...set, entries }],
        },
        set.name,
    );
}

const text = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** a song from a file, checked field by field */
function readSong(v: unknown): Saved | null {
    if (!v || typeof v !== 'object') return null;
    const o = v as Record<string, unknown>;
    const title = text(o.title);
    const sheet = text(o.sheet);
    if (title === null || sheet === null) return null;
    return {
        id: text(o.id) ?? '',
        added: Date.now(),
        title,
        artist: text(o.artist) ?? '',
        key: text(o.key),
        capo: typeof o.capo === 'number' ? o.capo : null,
        sheet,
        url: text(o.url),
        own: text(o.own) ?? undefined,
        ccli: text(o.ccli) ?? undefined,
        credits: o.credits && typeof o.credits === 'object' ? (o.credits as Saved['credits']) : undefined,
        shift: typeof o.shift === 'number' ? o.shift : undefined,
        fret: typeof o.fret === 'number' ? o.fret : undefined,
        groove: readGroove(o.groove),
        mashup: Array.isArray(o.mashup) ? o.mashup.map(String) : undefined,
        edits: Array.isArray(o.edits) ? (o.edits as Saved['edits']) : undefined,
        arrangement: Array.isArray(o.arrangement)
            ? (o.arrangement as string[])
            : null,
    };
}

export interface Imported {
    songs: number;
    sets: number;
    /** files that weren't ours */
    skipped: number;
}

export async function importFiles(files: Iterable<File>): Promise<Imported> {
    const got: Imported = { songs: 0, sets: 0, skipped: 0 };
    for (const file of files) {
        let data: Partial<Bundle & { collections: OldCollection[] }>;
        try {
            data = JSON.parse(await file.text()) as typeof data;
        } catch {
            got.skipped++;
            continue;
        }
        if (data.format !== FORMAT || !Array.isArray(data.songs)) {
            got.skipped++;
            continue;
        }
        const read = data.songs
            .map(readSong)
            .filter((s): s is Saved => s !== null);
        // ids are remade from the sheet; sets follow the new ones
        const ids = new Map(read.map((s) => [s.id, idFor(s)]));
        const shiftOf = new Map(read.map((s) => [s.id, s.shift ?? 0]));
        const found: { id: unknown; name: unknown; entries: unknown[] }[] = [
            ...(Array.isArray(data.sets) ? data.sets : []),
            // an old file's collections: each song in its own key
            ...(Array.isArray(data.collections) ? data.collections : []).map(
                (c) => ({
                    id: c?.id,
                    name: c?.name,
                    entries: (Array.isArray(c?.songs) ? c.songs : []).map(
                        (x) => ({ song: x, shift: shiftOf.get(x) ?? 0 }),
                    ),
                }),
            ),
        ];
        // sets first, so their songs are safe from the 60-song trim
        for (const f of found) {
            if (typeof f?.id !== 'string' || typeof f.name !== 'string')
                continue;
            const entries = (Array.isArray(f.entries) ? f.entries : []).flatMap(
                (e) => {
                    const o = (e ?? {}) as Record<string, unknown>;
                    const id = typeof o.song === 'string' ? ids.get(o.song) : undefined;
                    if (!id) return [];
                    const arrangement = Array.isArray(o.arrangement)
                        ? o.arrangement.map(String)
                        : o.arrangement === null
                          ? null
                          : undefined;
                    return [
                        {
                            song: id,
                            shift: typeof o.shift === 'number' ? o.shift : 0,
                            ...(arrangement !== undefined && { arrangement }),
                        },
                    ];
                },
            );
            restoreSet({ id: f.id, name: f.name, entries, added: Date.now() });
            got.sets++;
        }
        for (const s of read.reverse()) restore(s);
        got.songs += read.length;
    }
    return got;
}
