// Routes: home, the Shortcut's load screen, a song sheet

import './style.css';
import { receive } from './bookmarklet.ts';
import {
    renderHome,
    renderLoad,
    renderReceiving,
    type HomeActions,
    type Notice,
} from './home.ts';
import { closeLibrary } from './library.ts';
import { parseSheet } from './parse.ts';
import { readGroove } from './groove.ts';
import { readShared, readSharedSet, readShort } from './share.ts';
import { toast } from './toast.ts';
import { startShow, startSongShow } from './present.ts';
import { renderRemote } from './remote.ts';
import { loadWords } from './words.ts';
import { leave, renderSong, type Place } from './song.ts';
import {
    markConnected,
    save,
    setMashup,
    setArrangement,
    setEdits,
    setFret,
    setGroove,
    setShift,
    restoreSet,
    sets,
    song,
    songs,
    type Saved,
} from './store.ts';
import { extractSong, looksLikeHtml } from './extract.ts';
import { readUltimateGuitar, type SongSource } from './ug.ts';

const app = document.querySelector<HTMLElement>('#cg-app');

const page = (html: string): Document =>
    new DOMParser().parseFromString(html, 'text/html');

/** a whole page, UG data, or plain chords over lyrics */
function fromText(text: string, pageTitle = ''): SongSource | null {
    if (!text.trim()) return null;
    if (looksLikeHtml(text)) return extractSong(page(text));
    const ug = readUltimateGuitar(text);
    if (ug) return ug;
    // "Song Chords by Artist | Site" → "Song Chords by Artist"
    const title = pageTitle.split(/\s+[|–—-]\s+/)[0]?.trim();
    return {
        title: title || 'Pasted song',
        artist: '',
        key: null,
        capo: null,
        sheet: text,
        url: null,
    };
}

/** lines with chords on them */
const chordLines = (source: SongSource): number =>
    parseSheet(source.sheet).filter(
        (l) => l.kind === 'chords' || (l.kind === 'lyric' && l.chords),
    ).length;

/** bookmarklet: UG's data is only in the served page, some sites hide theirs live */
function fromPages(
    live: string,
    served: string,
    url: string,
): SongSource | null {
    const docs = [live, served].filter(Boolean).map((html) => page(html));
    const store = docs.find((d) => d.querySelector('.js-store'));
    const ug = store && extractSong(store, url);
    if (ug) return ug;
    const found = docs
        .map((doc) => extractSong(doc, url))
        .filter((s): s is SongSource => s !== null);
    // most chords wins, live first on a tie
    return found.reduce<SongSource | null>(
        (best, s) => (!best || chordLines(s) > chordLines(best) ? s : best),
        null,
    );
}

function open(source: SongSource): void {
    const saved = save(source);
    // from the load screen, back should skip it
    if (location.hash === '#clip' || location.hash === '#receive') {
        history.replaceState(null, '', `#song=${saved.id}`);
        route();
    } else {
        location.hash = `song=${saved.id}`;
    }
}

const actions: HomeActions = {
    async pasteClipboard() {
        if (!navigator.clipboard?.readText) return 'blocked';
        let text: string;
        try {
            text = await navigator.clipboard.readText();
        } catch {
            return 'blocked';
        }
        const source = fromText(text);
        if (source) open(source);
        return source ? 'loaded' : 'empty';
    },
    showText(text) {
        const source = fromText(text);
        if (source) open(source);
        return source !== null;
    },
    sample() {
        open(SAMPLE);
    },
};

/** a song to try first: Amazing Grace, John Newton's words of 1779, long out of copyright */
const SAMPLE: SongSource = {
    title: 'Amazing Grace',
    artist: 'John Newton',
    key: 'G',
    capo: null,
    url: null,
    sheet: [
        '[Verse 1]',
        'G              G7        C        G',
        'Amazing grace, how sweet the sound',
        'G                         D',
        'That saved a wretch like me',
        'G             G7       C        G',
        'I once was lost, but now am found',
        'G          D          G',
        'Was blind, but now I see',
    ].join('\n'),
};

/** fresh: songs and sets that just arrived, brought in as an import brings them */
function showHome(notice?: string | Notice, fresh?: Set<string>): void {
    if (!app) return;
    document.title = 'Charts';
    app.dataset.view = 'home';
    renderHome(app, actions, notice, fresh);
}

function showLoad(): void {
    if (!app) return;
    document.title = 'Charts';
    app.dataset.view = 'load';
    renderLoad(app, actions);
}

function showSong(s: Saved, place?: Place): void {
    if (app) renderSong(app, s, place);
}

function route(): void {
    leave();
    closeLibrary();
    const hash = location.hash.slice(1);
    if (hash.startsWith('remote=') && app) {
        renderRemote(app, hash.slice(7));
        return;
    }
    // a short link: fetched as the long one it stands for, then opened as that
    if (hash.startsWith('k=')) {
        if (app) renderReceiving(app);
        void readShort(hash.slice(2)).then((long) => {
            if (!long) return showHome('That link has expired or is cut short.');
            history.replaceState(null, '', long);
            route();
        });
        return;
    }
    // a set link: every song in it, then the set, opened at its first song
    if (hash.startsWith('set=')) {
        void readSharedSet(hash.slice(4)).then((got) => {
            if (!got || !got.entries.length) {
                showHome('That set link is broken or cut short.');
                return;
            }
            const before = new Set([...songs().map((x) => x.id), ...sets().map((x) => x.id)]);
            const ids = got.songs.map((x) => {
                // only the song itself: the rest is checked on its way in
                const { title, artist, key, capo, sheet, url, own, ccli, credits } = x;
                const saved = save({ title, artist, key, capo, sheet, url, own, ccli, credits });
                setEdits(saved.id, x.edits);
                setArrangement(saved.id, x.arrangement);
                if (x.fret !== null) setFret(saved.id, x.fret);
                const groove = readGroove(x.groove);
                if (groove) setGroove(saved.id, groove);
                if (x.mashup) setMashup(saved.id, saved.title, x.mashup);
                return saved.id;
            });
            // the same set opened again is brought up to date, not added twice
            restoreSet({
                id: got.id,
                name: got.name,
                added: Date.now(),
                ...(got.look && { look: got.look }),
                entries: got.entries.map((e) => ({
                    song: ids[e.i]!,
                    shift: e.shift,
                    ...(e.arrangement !== undefined && {
                        arrangement: e.arrangement,
                    }),
                })),
            });
            // home, as after an import: what just arrived rises in, the set among it
            history.replaceState(null, '', '#');
            showHome(undefined, new Set([got.id, ...ids].filter((id) => !before.has(id))));
            toast(`Saved the set ${got.name}`);
            // shared from its slideshow: it opens there
            if (got.show) startShow(got.id, 0);
        });
        return;
    }
    // a share link: the song itself, compressed
    if (hash.startsWith('s=')) {
        void readShared(hash.slice(2)).then((got) => {
            if (!got) {
                showHome('That share link is broken or cut short.');
                return;
            }
            const arrangement = got.arrangement;
            const saved = save(got.source);
            if (got.mashup) setMashup(saved.id, saved.title, got.mashup);
            setShift(saved.id, got.shift);
            setFret(saved.id, got.fret);
            setEdits(saved.id, got.edits);
            setArrangement(saved.id, arrangement);
            if (got.groove) setGroove(saved.id, got.groove);
            history.replaceState(null, '', `#song=${saved.id}`);
            showSong({
                ...saved,
                ...(got.mashup && { mashup: got.mashup }),
                ...(got.groove && { groove: got.groove }),
                shift: got.shift,
                fret: got.fret,
                edits: got.edits,
                arrangement,
            });
            // shared from its slideshow: it opens there
            const now = got.show ? song(saved.id) : null;
            if (now) startSongShow(now);
        });
        return;
    }
    // from the Shortcut: page data rides in the hash, never sent to a server
    if (hash.startsWith('ug=') || hash.startsWith('text=')) {
        markConnected();
        let text = '';
        try {
            text = decodeURIComponent(hash.slice(hash.indexOf('=') + 1));
        } catch {
            showHome({ text: 'That link was cut short. Share the page again, or paste the sheet.', next: [['Paste instead', 'paste']] });
            return;
        }
        const source = fromText(text);
        if (source) {
            const saved = save(source);
            history.replaceState(null, '', `#song=${saved.id}`);
            showSong(saved);
        } else {
            showHome({ text: 'Couldn’t find a chord sheet in that page.', next: [['Paste instead', 'paste']] });
        }
        return;
    }
    if (hash === 'clip') {
        markConnected();
        showLoad();
        return;
    }
    // from the bookmarklet: the opener tab posts the page over
    if (hash === 'receive') {
        markConnected();
        if (!app) return;
        app.dataset.view = 'load';
        let off = false;
        renderReceiving(app, () => {
            off = true;
            showHome();
        });
        void receive().then((got) => {
            if (off) return;
            const source = got && fromPages(got.data, got.page, got.url);
            if (source) open(source);
            // cut off from the opener: the bookmarklet copied it too
            else showLoad();
        });
        return;
    }
    // #song=id, or #song=id&set=id&at=n from a set
    if (hash.startsWith('song=')) {
        const q = new URLSearchParams(hash);
        const found = song(q.get('song') ?? '');
        const set = q.get('set');
        if (found) {
            showSong(found, set ? { set, at: Number(q.get('at')) || 0 } : undefined);
            return;
        }
    }
    showHome();
}

/**
 * a page shared to Charts on Android, as /?share-url=…: its address, as the app sharing put it (some put it in the
 * text, after the title), fetched by the server and opened as a song. False when nothing was shared
 */
function takeShared(): boolean {
    const q = new URLSearchParams(location.search);
    if (!['share-url', 'share-text', 'share-title'].some((k) => q.has(k))) return false;
    history.replaceState(null, '', location.pathname);
    const said = [q.get('share-url'), q.get('share-text'), q.get('share-title')].join(' ');
    const url = /https?:\/\/\S+/.exec(said)?.[0];
    if (!url) {
        showHome('That share had no web address in it. Share the chord page itself.');
        return true;
    }
    markConnected();
    fetchPage(url);
    return true;
}

/** a shared page fetched by the server and opened; called off by hand, or after 20 seconds */
function fetchPage(url: string): void {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 20_000);
    if (app) {
        app.dataset.view = 'load';
        renderReceiving(app, () => stop.abort());
    }
    const visit: [string, () => void] = ['Open the page', () => void window.open(url, '_blank', 'noopener')];
    void fetch(`/api/page?url=${encodeURIComponent(url)}`, { signal: stop.signal })
        .then(async (res) => {
            if (!res.ok) throw new Error(await res.text());
            const source = fromPages('', await res.text(), res.headers.get('x-page-url') ?? url);
            if (source) open(source);
            else showHome({ text: 'Couldn’t find a chord sheet on that page.', next: [visit, ['Paste instead', 'paste']] });
        })
        .catch(() =>
            showHome({
                text: stop.signal.aborted ? 'Stopped fetching that page.' : 'Couldn’t fetch that page.',
                next: [['Try again', () => fetchPage(url)], ['Paste instead', 'paste'], visit],
            }),
        )
        .finally(() => clearTimeout(timer));
}

window.addEventListener('hashchange', route);
// the common words mend sheets split for their chords: a moment's wait for them, else the sheet again once they're in
let routed = false;
const words = loadWords().catch(() => undefined);
void words.then(() => {
    if (routed && location.hash.startsWith('#song=')) route();
});
const sharing = takeShared();
void Promise.race([words, new Promise((r) => setTimeout(r, 600))]).then(() => {
    routed = true;
    if (!sharing) route();
});
