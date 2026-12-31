// Share links: the whole song, or a whole set, squeezed into the link's hash. Nothing passes through a server

import type { Edit } from './edits.ts';
import { readGroove, type Groove } from './groove.ts';
import { lookOf, type Look, type Saved, type Setlist } from './store.ts';
import type { SongSource } from './ug.ts';

export interface Shared {
    source: SongSource;
    shift: number;
    /** the capo the sender played with */
    fret: number;
    edits: Edit[];
    arrangement: string[] | null;
    /** a mashup's songs, host first */
    mashup: string[] | null;
    /** the pattern, time and tempo it was played in */
    groove: Groove | null;
    /** opens straight into its slideshow */
    show: boolean;
}

const sourceOf = (o: Partial<SongSource>, fallback: string): SongSource => ({
    title: String(o.title ?? fallback),
    artist: String(o.artist ?? ''),
    key: typeof o.key === 'string' ? o.key : null,
    capo: typeof o.capo === 'number' ? o.capo : null,
    sheet: String(o.sheet ?? ''),
    url: typeof o.url === 'string' ? o.url : null,
    ...(typeof o.own === 'string' && { own: o.own }),
    ...(typeof o.ccli === 'string' && { ccli: o.ccli }),
    ...(o.credits && typeof o.credits === 'object' && { credits: o.credits }),
});

async function squeeze(text: string): Promise<string> {
    const stream = new Blob([text])
        .stream()
        .pipeThrough(new CompressionStream('deflate-raw'));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function unsqueeze(data: string): Promise<string> {
    const bin = atob(data.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const stream = new Blob([bytes])
        .stream()
        .pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).text();
}

/** a link's data kept on the server under a short code, when it answers in time; else the long link as ever */
async function shorten(kind: 's' | 'set', data: string): Promise<string> {
    const base = `${location.origin}${location.pathname}`;
    try {
        const res = await fetch('/api/share', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ kind, data }),
            signal: AbortSignal.timeout(3000),
        });
        const got = res.ok ? ((await res.json()) as { code?: unknown }) : null;
        if (typeof got?.code === 'string') return `${base}#k=${got.code}`;
    } catch {
        // offline, or no server here: the long link still works
    }
    return `${base}#${kind}=${data}`;
}

/** a short link's code back to the long link's hash, #s=… or #set=…; null when it's expired or unknown */
export async function readShort(code: string): Promise<string | null> {
    try {
        const res = await fetch(`/api/share?k=${encodeURIComponent(code)}`, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) return null;
        const got = (await res.json()) as { kind?: unknown; data?: unknown };
        if ((got.kind !== 's' && got.kind !== 'set') || typeof got.data !== 'string') return null;
        return `#${got.kind}=${got.data}`;
    } catch {
        return null;
    }
}

/** built ahead of time: the share sheet only opens straight from a tap */
export async function makeLink(
    song: SongSource,
    shift: number,
    fret: number,
    edits: readonly Edit[],
    arrangement: readonly string[] | null,
    mashup: readonly string[] | null = null,
    groove: Groove | null = null,
    show = false,
): Promise<string> {
    const { title, artist, key, capo, sheet, url, own, ccli, credits } = song;
    const data = await squeeze(
        JSON.stringify({
            title,
            artist,
            key,
            capo,
            sheet,
            url,
            ...(own && { own }),
            ...(ccli && { ccli }),
            ...(credits && { credits }),
            shift,
            fret,
            edits,
            arrangement,
            ...(mashup && { mashup }),
            ...(groove && { groove }),
            ...(show && { show }),
        }),
    );
    return shorten('s', data);
}

/** a song as a set link carries it: the sheet and everything done to it */
export type SetSong = SongSource & {
    edits: Edit[];
    arrangement: string[] | null;
    fret: number | null;
    groove: unknown;
    mashup: string[] | null;
};

export interface SharedSet {
    id: string;
    name: string;
    songs: SetSong[];
    /** in order: which song, its key there, its own order there */
    entries: { i: number; shift: number; arrangement?: string[] | null }[];
    /** its slideshow's look */
    look?: Look;
    /** opens straight into its slideshow */
    show: boolean;
}

/** the whole set: each song once, however many times it comes round */
export async function makeSetLink(
    set: Setlist,
    find: (id: string) => Saved | null,
    show = false,
): Promise<string> {
    const ids = [...new Set(set.entries.map((e) => e.song))].filter((id) => find(id));
    const songs = ids.map((id): SetSong => {
        const s = find(id)!;
        return {
            title: s.title,
            artist: s.artist,
            key: s.key,
            capo: s.capo,
            sheet: s.sheet,
            url: s.url,
            ...(s.own && { own: s.own }),
            ...(s.ccli && { ccli: s.ccli }),
            ...(s.credits && { credits: s.credits }),
            edits: s.edits ?? [],
            arrangement: s.arrangement ?? null,
            fret: s.fret ?? null,
            groove: s.groove ?? null,
            mashup: s.mashup ?? null,
        };
    });
    const data = await squeeze(
        JSON.stringify({
            id: set.id,
            name: set.name,
            ...(set.look && { look: set.look }),
            ...(show && { show }),
            songs,
            entries: set.entries.flatMap((e) => {
                const i = ids.indexOf(e.song);
                if (i < 0) return [];
                return [
                    {
                        i,
                        shift: e.shift,
                        ...(e.arrangement !== undefined && {
                            arrangement: e.arrangement,
                        }),
                    },
                ];
            }),
        }),
    );
    return shorten('set', data);
}

export async function readSharedSet(data: string): Promise<SharedSet | null> {
    try {
        const o = JSON.parse(await unsqueeze(data)) as Record<string, unknown>;
        if (typeof o.name !== 'string' || !Array.isArray(o.songs)) return null;
        const songs = o.songs.flatMap((v): SetSong[] => {
            const x = (v ?? {}) as Record<string, unknown>;
            if (typeof x.sheet !== 'string') return [];
            return [
                {
                    ...sourceOf(x as Partial<SongSource>, 'Shared song'),
                    edits: Array.isArray(x.edits) ? (x.edits as Edit[]) : [],
                    arrangement: Array.isArray(x.arrangement)
                        ? x.arrangement.map(String)
                        : null,
                    fret: typeof x.fret === 'number' ? x.fret : null,
                    groove: x.groove ?? null,
                    mashup: Array.isArray(x.mashup) ? x.mashup.map(String) : null,
                },
            ];
        });
        const entries = (Array.isArray(o.entries) ? o.entries : []).flatMap(
            (v): SharedSet['entries'] => {
                const e = (v ?? {}) as Record<string, unknown>;
                if (typeof e.i !== 'number' || !songs[e.i]) return [];
                return [
                    {
                        i: e.i,
                        shift: typeof e.shift === 'number' ? e.shift : 0,
                        ...(Array.isArray(e.arrangement)
                            ? { arrangement: e.arrangement.map(String) }
                            : e.arrangement === null
                              ? { arrangement: null }
                              : {}),
                    },
                ];
            },
        );
        return {
            id: typeof o.id === 'string' ? o.id : `${Date.now().toString(36)}`,
            name: o.name,
            songs,
            entries,
            ...(o.look && typeof o.look === 'object' ? { look: lookOf(o.look as Partial<Look>) } : {}),
            show: o.show === true,
        };
    } catch {
        return null;
    }
}

/** old-style copy: works on plain http where the clipboard API doesn't */
function copyByHand(text: string): boolean {
    const box = document.createElement('textarea');
    box.value = text;
    box.setAttribute('readonly', '');
    box.style.position = 'fixed';
    box.style.opacity = '0';
    document.body.append(box);
    box.select();
    box.setSelectionRange(0, text.length);
    let ok = false;
    try {
        ok = document.execCommand('copy');
    } catch {
        ok = false;
    }
    box.remove();
    return ok;
}

export async function sendLink(
    link: string,
    title: string,
): Promise<'shared' | 'copied' | 'failed'> {
    if (navigator.share) {
        try {
            await navigator.share({ title, url: link });
            return 'shared';
        } catch (e) {
            // closing the share sheet isn't a failure
            if (e instanceof DOMException && e.name === 'AbortError')
                return 'shared';
        }
    }
    if (copyByHand(link)) return 'copied';
    try {
        await navigator.clipboard.writeText(link);
        return 'copied';
    } catch {
        return 'failed';
    }
}

export async function readShared(data: string): Promise<Shared | null> {
    try {
        const o = JSON.parse(await unsqueeze(data)) as Partial<
            SongSource & {
                shift: number;
                fret: number;
                edits: Edit[];
                arrangement: string[] | null;
                mashup: unknown[];
                groove: unknown;
                show: unknown;
            }
        >;
        if (typeof o.sheet !== 'string') return null;
        return {
            source: sourceOf(o, 'Shared song'),
            groove: readGroove(o.groove) ?? null,
            mashup: Array.isArray(o.mashup) ? o.mashup.map(String) : null,
            shift: typeof o.shift === 'number' ? o.shift : 0,
            fret: typeof o.fret === 'number' ? o.fret : 0,
            show: o.show === true,
            edits: Array.isArray(o.edits) ? o.edits : [],
            arrangement: Array.isArray(o.arrangement)
                ? o.arrangement.map(String)
                : null,
        };
    } catch {
        return null;
    }
}
