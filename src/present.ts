// The slideshow: a set's songs as lyric slides, full screen, in the set's theme and layout. Its look, a link to
// share it and a PowerPoint of it are all in its bar

import { findSections } from './arrange.ts';
import { fileFor, handFile } from './files.ts';
import { cameFrom, partsOf } from './mashup.ts';
import { parseSheet, type Line } from './parse.ts';
import { pptx } from './pptx.ts';
import { asInSet } from './printable.ts';
import { makeLink, makeSetLink, sendLink } from './share.ts';
import { TIMES, sectionsOf, songSlides, type ShowSlide } from './slides.ts';
import { lookOf, pref, setLook, setPref, sets, song, songs, type Look, type Saved, type Setlist } from './store.ts';
import { FONTS, THEMES, faint, fontOf, loadFonts, themeOf } from './themes.ts';
import { toast } from './toast.ts';
import { buildView } from './view.ts';

const LICENCE = 'cg-licence';
const SONG_LOOK = 'cg-song-look';
const IDLE_MS = 2500;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
};

const button = (text: string, onClick: () => void, className: string): HTMLButtonElement => {
    const node = el('button', className, text);
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
};

/** every slide of a set in order */
export function showOf(set: Setlist): ShowSlide[] {
    const licence = pref<string>(LICENCE, '').trim();
    const out: ShowSlide[] = [];
    set.entries.forEach((e, at) => {
        const s = song(e.song);
        if (!s) return;
        const o = asInSet(s, e, { simple: false, numbers: false });
        const lines = parseSheet(s.sheet);
        const sections = findSections(lines);
        const view = buildView(lines, sections.library.length >= 2 ? sections : null, o.order ?? sections.order, o.edits);
        const parts = sectionsOf(view);
        // a mashup names the song each part is from, not itself: its parts in runs, a run a song
        const made = s.mashup;
        const fromOf = (rows: readonly Line[]): string => {
            const head = rows.find((r) => r.kind === 'section');
            return (made && head?.kind === 'section' && cameFrom(head.label, made)) || (made?.[0] ?? s.title);
        };
        const runs: { from: string; parts: Line[][] }[] = [];
        for (const rows of parts) {
            const from = fromOf(rows);
            const last = runs[runs.length - 1];
            if (last && last.from === from) last.parts.push(rows);
            else runs.push({ from, parts: [rows] });
        }
        const credits = made ? partsOf(s, songs()) : [];
        for (const run of runs) {
            // the song it came from, for its artist and number
            const own = made ? credits.find((c) => c.key === run.from) : s;
            const artist = own?.artist ?? s.artist;
            const number = own?.ccli;
            const name = own?.title ?? run.from;
            const title = artist ? `${name} · ${artist}` : name;
            const credit = licence && number ? `CCLI Song # ${number} · CCLI Licence # ${licence}` : null;
            out.push(...songSlides(run.parts).map((ls) => ({ lines: ls, at, title, credit })));
        }
    });
    return out;
}

// format symbols: an A at each size; four lines ragged as aligned; the slide with its title line where it sits
const SIZE_A = (rem: number): string => `<span class="cg-show-a" style="font-size:${rem}rem">A</span>`;
const svg = (body: string): string =>
    `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">${body}</svg>`;
const lines = (full: number, short: number): string =>
    svg(`<path d="M${full} 6h18M${short} 10h12M${full} 14h18M${short} 18h12"/>`);
const foot = (x: number | null): string =>
    svg(
        `<rect x="2.5" y="4.5" width="19" height="15" rx="2"/>${
            x === null ? '<path d="M4 20 20 4"/>' : `<path d="M${x} 16h6" stroke-width="2.5"/>`
        }`,
    );

let closeNow: (() => void) | null = null;

/** what a slideshow plays: a set, or one song as a set of one; its look, and a link that opens it */
interface Source {
    set: Setlist;
    look: Look;
    keep: (look: Look) => void;
    link: () => Promise<string>;
}

/** the set's slideshow, from the first slide of its song at that place */
export function startShow(setId: string, at = 0): void {
    const set = sets().find((x) => x.id === setId);
    if (!set) return;
    run(
        {
            set,
            look: lookOf(set.look),
            keep: (look) => setLook(set.id, look),
            link: () => makeSetLink(sets().find((x) => x.id === setId) ?? set, song, true),
        },
        at,
    );
}

/** one song's slideshow, as it's played now; its look is the one songs on their own share */
export function startSongShow(s: Saved): void {
    // as it's kept when shared, a link that opens its slideshow
    const link = (): Promise<string> => {
        const now = song(s.id) ?? s;
        return makeLink(now, now.shift ?? 0, now.fret ?? 0, now.edits ?? [], now.arrangement ?? null, now.mashup ?? null, now.groove ?? null, true);
    };
    run(
        {
            set: { id: '', name: s.title, added: 0, entries: [{ song: s.id, shift: s.shift ?? 0 }] },
            look: lookOf(pref<Partial<Look>>(SONG_LOOK, {})),
            keep: (look) => setPref(SONG_LOOK, look),
            link,
        },
        0,
    );
}

function run(from: Source, at: number): void {
    closeNow?.();
    loadFonts();
    const set = from.set;
    let look = from.look;
    let slides = showOf(set);
    if (!slides.some((s) => s.lines.length)) {
        toast('No words to show');
        return;
    }
    let i = Math.max(0, slides.findIndex((s) => s.at === at));
    let black = false;

    const root = el('div', 'cg-show');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', `${set.name} slideshow`);
    const stage = el('div', 'cg-show-stage');
    const words = el('div', 'cg-show-words');
    words.setAttribute('aria-live', 'polite');
    const credits = el('div', 'cg-show-credits');
    const title = el('p', 'cg-show-title');
    const credit = el('p', 'cg-show-credit');
    credits.append(title, credit);
    stage.append(words, credits);

    const place = el('span', 'cg-show-place');
    const themePanel = el('div', 'cg-show-panel');
    const formatPanel = el('div', 'cg-show-panel');
    themePanel.hidden = formatPanel.hidden = true;
    const toggle = (panel: HTMLElement): void => {
        const open = panel.hidden;
        themePanel.hidden = formatPanel.hidden = true;
        panel.hidden = !open;
    };
    const share = (): void => {
        void from
            .link()
            .then((link) => sendLink(link, `${set.name} · Charts`))
            .then((how) => {
                if (how === 'copied') toast('Link copied: it opens straight into the slideshow');
                if (how === 'failed') toast('Couldn’t share');
            });
    };
    const exportShow = (): void => void handFile(fileFor(pptx(slides, look), set.name, 'pptx'));
    const bar = el('div', 'cg-show-bar');
    bar.append(
        place,
        button('THEME', () => toggle(themePanel), 'cg-show-btn'),
        button('FORMAT', () => toggle(formatPanel), 'cg-show-btn'),
        button('SHARE', share, 'cg-show-btn'),
        button('EXPORT', exportShow, 'cg-show-btn'),
        button('×', () => close(), 'cg-show-btn cg-show-x'),
    );
    bar.lastElementChild!.setAttribute('aria-label', 'Leave the slideshow');
    root.append(stage, bar, themePanel, formatPanel);

    const keep = (): void => {
        from.keep(look);
        paint();
    };

    /** a row of choices drawn as symbols, the one in use lit; each named for a screen reader */
    const choices = <T extends string>(label: string, list: [T, string, string][], now: () => T, pick: (v: T) => void): HTMLElement => {
        const group = el('div', 'cg-show-group');
        const row = el('div', 'cg-show-opts');
        const fill = (): void =>
            row.replaceChildren(
                ...list.map(([v, name, icon]) => {
                    const b = button('', () => {
                        pick(v);
                        fill();
                    }, 'cg-show-opt');
                    b.innerHTML = icon;
                    b.setAttribute('aria-label', name);
                    b.title = name;
                    b.classList.toggle('cg-on', v === now());
                    b.setAttribute('aria-pressed', String(v === now()));
                    return b;
                }),
            );
        fill();
        group.append(el('p', 'cg-pop-label', label), row);
        return group;
    };

    const fillThemes = (): void => {
        const grid = el('div', 'cg-show-themes');
        for (const t of THEMES) {
            const b = button('', () => {
                look = { ...look, theme: t.id };
                keep();
                fillThemes();
            }, 'cg-show-theme');
            b.style.background = t.bg;
            b.style.color = t.text;
            b.append(el('span', 'cg-show-theme-aa', 'Aa'), el('span', 'cg-show-theme-name', t.name));
            (b.lastElementChild as HTMLElement).style.color = t.accent;
            b.classList.toggle('cg-on', t.id === look.theme);
            b.setAttribute('aria-pressed', String(t.id === look.theme));
            grid.append(b);
        }
        themePanel.replaceChildren(el('p', 'cg-pop-label', 'THEME'), grid);
    };

    const licence = el('input', 'cg-typed-input cg-show-licence');
    licence.value = pref<string>(LICENCE, '');
    licence.placeholder = 'Your church’s licence number';
    licence.inputMode = 'numeric';
    licence.autocomplete = 'off';
    licence.setAttribute('aria-label', 'CCLI licence number');
    licence.addEventListener('change', () => {
        setPref(LICENCE, licence.value.trim());
        const was = slides[i];
        slides = showOf(set);
        i = Math.min(was ? slides.findIndex((s) => s.at === was.at) : 0, slides.length - 1);
        paint();
    });
    formatPanel.append(
        choices<string>(
            'FONT',
            FONTS.map((f): [string, string, string] => [f.id, f.name, `<span class="cg-show-font" style="font-family:${f.css.replace(/"/g, '&quot;')}">${f.name}</span>`]),
            () => look.font,
            (v) => {
                look = { ...look, font: v };
                keep();
            },
        ),
        choices<Look['size']>('TEXT SIZE', [['small', 'Small', SIZE_A(0.7)], ['medium', 'Medium', SIZE_A(0.95)], ['large', 'Large', SIZE_A(1.25)]], () => look.size, (v) => {
            look = { ...look, size: v };
            keep();
        }),
        choices<Look['align']>('ALIGNMENT', [['left', 'Left', lines(3, 3)], ['centre', 'Centre', lines(3, 6)], ['right', 'Right', lines(3, 9)]], () => look.align, (v) => {
            look = { ...look, align: v };
            keep();
        }),
        choices<Look['credits']>(
            'TITLE AND CREDITS',
            [
                ['bottom-left', 'Bottom left', foot(5)],
                ['bottom-centre', 'Bottom centre', foot(9)],
                ['bottom-right', 'Bottom right', foot(13)],
                ['hidden', 'Hidden', foot(null)],
            ],
            () => look.credits,
            (v) => {
                look = { ...look, credits: v };
                keep();
            },
        ),
        el('p', 'cg-pop-label', 'CCLI LICENCE #'),
        licence,
    );
    fillThemes();

    function paint(): void {
        const t = themeOf(look.theme);
        root.style.setProperty('--cg-show-bg', t.bg);
        root.style.setProperty('--cg-show-fg', t.text);
        root.style.setProperty('--cg-show-accent', t.accent);
        root.style.setProperty('--cg-show-faint', faint(t));
        root.style.setProperty('--cg-show-font', fontOf(look.font).css);
        root.dataset.size = look.size;
        root.dataset.align = look.align;
        root.dataset.credits = look.credits;
        root.classList.toggle('cg-show-black', black);
        const s = slides[i];
        words.replaceChildren(...(s?.lines ?? []).map((l) => el('p', TIMES.test(l) ? 'cg-show-times' : '', l)));
        credits.hidden = !s?.lines.length || look.credits === 'hidden';
        title.textContent = s?.title ?? '';
        credit.textContent = s?.credit ?? '';
        credit.hidden = !s?.credit;
        place.textContent = `${i + 1} / ${slides.length}${s ? ` · ${s.title}` : ''}`;
    }
    const go = (n: number): void => {
        black = false;
        i = Math.max(0, Math.min(slides.length - 1, n));
        paint();
    };

    // the bar shows on a move or a tap, and fades when left alone
    let idle = 0;
    const wake = (): void => {
        root.classList.remove('cg-show-idle');
        clearTimeout(idle);
        idle = window.setTimeout(() => {
            if (themePanel.hidden && formatPanel.hidden) root.classList.add('cg-show-idle');
        }, IDLE_MS);
    };
    root.addEventListener('pointermove', wake);
    root.addEventListener('click', (e) => {
        wake();
        const t = e.target as Element;
        if (t.closest('.cg-show-bar, .cg-show-panel')) return;
        if (!themePanel.hidden || !formatPanel.hidden) {
            themePanel.hidden = formatPanel.hidden = true;
            return;
        }
        // the left third goes back
        go(e.clientX < innerWidth / 3 ? i - 1 : i + 1);
    });

    // ahead of the song's own keys, which would turn its pages
    const keys = (e: KeyboardEvent): void => {
        e.stopPropagation();
        if ((e.target as Element).closest('input')) {
            if (e.key === 'Escape') (e.target as HTMLElement).blur();
            return;
        }
        if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) go(i + 1);
        else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) go(i - 1);
        else if (e.key === 'Home') go(0);
        else if (e.key === 'End') go(slides.length - 1);
        else if (e.key === 'b' || e.key === 'B' || e.key === '.') {
            black = !black;
            paint();
        } else if (e.key === 'Escape') close();
        else return;
        e.preventDefault();
    };
    addEventListener('keydown', keys, true);

    let lock: WakeLockSentinel | null = null;
    void navigator.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => undefined);
    let full = false;
    const left = (): void => {
        if (full && !document.fullscreenElement) close();
    };
    document.addEventListener('fullscreenchange', left);
    void root.requestFullscreen?.().then(() => (full = true)).catch(() => undefined);

    function close(): void {
        removeEventListener('keydown', keys, true);
        document.removeEventListener('fullscreenchange', left);
        clearTimeout(idle);
        void lock?.release().catch(() => undefined);
        if (document.fullscreenElement === root) void document.exitFullscreen().catch(() => undefined);
        document.documentElement.classList.remove('cg-show-open');
        root.remove();
        closeNow = null;
    }
    closeNow = close;

    document.documentElement.classList.add('cg-show-open');
    document.body.append(root);
    paint();
    wake();
}
