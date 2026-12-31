// Song view: the sheet, key, and the song menu

import { popIn, popOut, sideIn, sideOut, slideClosed, slideOpen } from './animate.ts';
import {
    SOUNDS,
    playChords,
    resetVoicing,
    setSound,
    type Sound,
} from './audio.ts';
import { borrowedSong, findSections, keyIn, sameSections } from './arrange.ts';
import { borrowable, cameFrom, creditsOf, mashArtist, mashTitle, mashUp, partsOf } from './mashup.ts';
import { closeEditor, openEditor, sheetText } from './editor.ts';
import { editMode } from './edit-mode.ts';
import { removeSection, type Change } from './sheet-edit.ts';
import { closeArranger, openArranger } from './arranger.ts';
import { startShow, startSongShow } from './present.ts';
import { closeChooser, openChooser, type ChoiceGroup } from './chooser.ts';
import { carry, chordAt, lineMap, spots, type Edit } from './edits.ts';
import type { OptionGroup } from './engine/index.ts';
import { exportSong } from './files.ts';
import {
    keyDistance,
    numberChord,
    shiftKey,
    simplifyChord,
    transposeChord,
    usesFlats,
} from './music/theory.ts';
import { parseSheet, type Line } from './parse.ts';
import { autoScroll, type Scroller } from './autoscroll.ts';
import { openPop, popover } from './pop.ts';
import { printSong } from './print.ts';
import { printable } from './printable.ts';
import type { MelodyPanel, StylePanel } from './lab/site.ts';
import { fingers } from './fingers.ts';
import {
    BPM_MAX,
    BPM_MIN,
    GROOVE,
    METERS,
    PATTERNS,
    end,
    hold,
    setGroove,
    sample,
    stopGroove,
    tapTempo,
    type Groove,
    type Meter,
    type Pattern,
} from './groove.ts';
import { toast } from './toast.ts';
import {
    passingGaps,
    say,
    sheetHarmony,
    writtenKey,
    type Gap,
    type SheetHarmony,
} from './reharm.ts';
import { renderSheet } from './render.ts';
import {
    buildView,
    compact,
    type Compact,
    type Keys,
    type Step,
    type View as SheetView,
} from './view.ts';
import { makeLink, sendLink } from './share.ts';
import {
    pref,
    setArrangement,
    remove as forget,
    renameSections,
    save,
    setEntryArrangement,
    setEntrySong,
    setDetails,
    setMashup,
    songs,
    entryAt,
    setEdits,
    setEntryShift,
    setFret,
    setOwn,
    setCcli,
    setCredits,
    setGroove as keepGroove,
    updateSheet,
    setPref,
    setShift,
    setTextSize,
    textSize,
    song,
    type Saved,
} from './store.ts';
import { numberLines, simplifyLines, transposeLines } from './transpose.ts';

// dev only: sing along with playback to collect melody takes
const lab = import.meta.env.DEV ? () => import('./lab/site.ts') : null;

const MIN_SIZE = 12;
const MAX_SIZE = 30;

type View = 'scroll' | 'pages';

function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className: string,
    text?: string,
): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function button(
    text: string,
    onClick: () => void,
    className = 'cg-btn',
): HTMLButtonElement {
    const node = el('button', className, text);
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
}

interface Snap {
    why: string;
    sheet: string;
    shift: number;
    capo: number;
    edits: Edit[];
    order: string[] | null;
    at: number;
    /** a mashup's songs then, with its name */
    mashup: string[] | undefined;
    title: string;
}

let kept: { id: string; past: Snap[]; future: Snap[] } | null = null;
/** the song being edited on the sheet: kept while it's drawn again after each change */
let editing: string | null = null;

function history(id: string): { past: Snap[]; future: Snap[] } {
    if (kept?.id !== id) kept = { id, past: [], future: [] };
    return kept;
}

// screen stays on while a song is open
let lock: WakeLockSentinel | null = null;
let wanted = false;

async function wake(): Promise<void> {
    if (!wanted || lock || !('wakeLock' in navigator)) return;
    try {
        lock = await navigator.wakeLock.request('screen');
        lock.addEventListener('release', () => (lock = null));
    } catch {
        // low battery or not allowed: the screen just sleeps
    }
}

document.addEventListener('visibilitychange', () => {
    // the lock drops whenever the tab is hidden
    if (document.visibilityState === 'visible') void wake();
});

let leaveSong: (() => void) | null = null;

/** call before showing anything else */
export function leave(): void {
    wanted = false;
    void lock?.release();
    lock = null;
    leaveSong?.();
    leaveSong = null;
    for (const run of leaving) run.cancel();
    leaving = [];
    document.querySelector('.cg-print')?.remove();
}

/** where a song was opened from: a set, and which of its entries */
export interface Place {
    set: string;
    at: number;
}

// set mode: which way the last song change went, so the next song slides in from that side
let arriving = 0;
/** Sound and rhythm left open: it stays open from song to song */
let soundsOpen = false;
// the old song fading out, held faded until whatever comes next replaces it
let leaving: Animation[] = [];
const EASE = 'cubic-bezier(0.2, 0, 0, 1)';
const still = (): boolean =>
    matchMedia('(prefers-reduced-motion: reduce)').matches;

export function renderSong(app: HTMLElement, s: Saved, place?: Place): void {
    leave();
    wanted = true;
    void wake();
    document.title = `${s.title} · Charts`;
    app.replaceChildren();
    app.dataset.view = 'song';
    app.style.setProperty('--cg-size', `${textSize()}px`);

    const lines = parseSheet(s.sheet);
    // the key as written, never as heard with a capo
    const written = writtenKey(s, lines);
    // opened from a set: the key is that entry's own, the rest the song's
    const inSet = place ? entryAt(place.set, place.at, s.id) : null;
    // shift is the key as heard, the capo what it adds to the shapes drawn
    let shift = inSet ? inSet.entry.shift : (s.shift ?? 0);
    let capo = s.fret ?? 0;
    const keepShift = (to: number): void =>
        inSet && place
            ? setEntryShift(place.set, place.at, to)
            : setShift(s.id, to);
    // a sheet written for a capo opens on it, sounding where the page says
    if (s.fret === undefined && s.capo) {
        capo = s.capo;
        shift += capo;
        setFret(s.id, capo);
        setShift(s.id, (s.shift ?? 0) + capo);
        if (inSet) keepShift(shift);
    }
    let simple = pref<boolean>('cg-simple', false);
    let numbers = pref<boolean>('cg-numbers', false);
    let view = pref<View>('cg-view', 'scroll');
    let reharm = pref<boolean>('cg-reharm', false);
    let instrument = pref<Sound>('cg-sound', 'keys');
    if (!(instrument in SOUNDS)) instrument = 'keys';
    setSound(instrument);
    let edits: Edit[] = s.edits ?? [];
    // undo and redo outlive a redraw of this song, not a visit to another
    const hist = history(s.id);
    // edits are kept in the written key, so transposing moves them too
    const writtenFlats = written ? usesFlats(written, 0) : false;
    /** semitones from the sheet to what's drawn: the key, less the capo */
    const look = (): number => shift - capo;
    const flatsNow = (): boolean =>
        written ? usesFlats(written, look()) : false;
    const show = (name: string): string =>
        transposeChord(name, look(), flatsNow());
    const store = (name: string): string =>
        transposeChord(name, -look(), writtenFlats);
    /** a drawn chord back up by the capo, to play */
    const sound = (name: string): string =>
        transposeChord(name, capo, flatsNow());

    // arrangement: the sheet's sections in your order, null for as written
    const sections = findSections(lines);
    const arrangeable = sections.library.length >= 2;
    // from a set, the entry's own order once it has one: a mashup is made for that set
    let order: string[] | null =
        inSet && inSet.entry.arrangement !== undefined
            ? inSet.entry.arrangement
            : (s.arrangement ?? null);
    const keepOrder = (next: string[] | null): void =>
        inSet && place
            ? setEntryArrangement(place.set, place.at, next)
            : setArrangement(s.id, next);
    const heading = el('h1', 'cg-title', s.title);
    /** a key change's key by name, n semitones from the song's, and its spelling */
    const keyed: Keys | undefined = written
        ? {
              name: (n) => shiftKey(written, shift + n),
              flats: (n) => usesFlats(written, n),
          }
        : undefined;
    /** arranged and reharmed; repeats written out so each can be reharmed */
    const current = (): SheetView =>
        buildView(
            lines,
            arrangeable ? sections : null,
            order ?? sections.order,
            edits,
            keyed,
        );
    // what each chord is doing: worked out only when reharm asks, once per redraw
    let harmony: SheetHarmony | null = null;
    const reading = (): SheetHarmony =>
        (harmony ??= sheetHarmony(
            current(),
            arrangeable ? sections : null,
            written,
            writtenFlats,
            edits,
        ));
    // reharm shows the chords as they are, to edit them
    const simpleNow = (): boolean => simple && !reharm;
    const numbersNow = (): boolean => numbers && !reharm && written !== null;
    /** lift: each row's key change, so it's spelt and numbered in its own key */
    const display = (
        ls: readonly Line[],
        lift: readonly number[] = [],
    ): readonly Line[] =>
        ls.map((line, r) => {
            const n = lift[r] ?? 0;
            const flats = written ? usesFlats(written, look() + n) : false;
            const moved = transposeLines([line], look(), flats);
            const plain = simpleNow() ? simplifyLines(moved) : moved;
            const out =
                numbersNow() && written
                    ? numberLines(plain, shiftKey(written, look() + n))
                    : plain;
            return out[0] ?? line;
        });
    /** a chord name as drawn now */
    const drawn = (name: string): string =>
        simpleNow() ? simplifyChord(show(name)) : show(name);
    /** how a chord is written on screen now: a name or a number */
    const label = (name: string): string =>
        numbersNow() && written
            ? numberChord(drawn(name), shiftKey(written, look()))
            : drawn(name);
    const shown = (): readonly Line[] => {
        const v = current();
        return display(v.lines, v.lift);
    };
    /** a chord's place as drawn: row:piece */
    const shownAt = (target: Element): string | null =>
        target.closest('.cg-chord')?.closest<HTMLElement>('[data-at]')?.dataset
            .at ?? null;
    const parseAt = (at: string | undefined): [number, number] => {
        const [row = 0, piece = 0] = (at ?? '').split(':').map(Number);
        return [row, piece];
    };

    const keyLabel = (): string => {
        // the key as it is now; only a sheet with no key shows how far it's moved
        const sign = shift > 0 ? '+' : '−';
        const offset = shift ? ` ${sign}${Math.abs(shift)}` : '';
        const sounds = written
            ? `KEY ${shiftKey(written, shift)}`
            : `KEY${offset || ' —'}`;
        return capo ? `${sounds} · CAPO ${capo}` : sounds;
    };

    // top bar: back, titles, share, menu
    const bar = el('header', 'cg-bar');
    const back = el('a', 'cg-icon', '←');
    back.href = '#';
    back.setAttribute('aria-label', 'Back');
    const titles = el('div', 'cg-titles');
    // what's changed how it reads, at a glance, on the artist's line so the bar keeps its height; a tap undoes it
    const modes = el('div', 'cg-modes');
    const byline = el('div', 'cg-byline');
    byline.append(el('p', 'cg-artist', s.artist), modes);
    titles.append(heading, byline);
    const showModes = (): void => {
        const chip = (text: string, off: () => void): HTMLButtonElement => {
            const b = button(`${text} ×`, () => {
                off();
                draw();
                showModes();
            }, 'cg-mode');
            // not a tap on the titles, which rename in edit mode
            b.addEventListener('click', (e) => e.stopPropagation());
            b.setAttribute('aria-label', `${text}: tap to turn off`);
            return b;
        };
        modes.replaceChildren(
            ...(simple ? [chip('Simplified', () => { simple = false; setPref('cg-simple', false); })] : []),
            ...(numbers ? [chip('Numerals', () => { numbers = false; setPref('cg-numbers', false); })] : []),
        );
        modes.hidden = !modes.childElementCount;
    };
    const renameHere = (): void => {
        if (editing === s.id && !stepping) edit?.details();
    };
    titles.addEventListener('click', renameHere);
    titles.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') renameHere();
    });
    if (inSet)
        titles.append(
            el(
                'p',
                'cg-set-place',
                `${inSet.set.name} · ${place!.at + 1} of ${inSet.set.entries.length}`,
            ),
        );
    showModes();
    // play runs the way last chosen: the chords stepped through, the words as slides, or the sheet scrolling at
    // tempo; the arrow beside it chooses. While anything's going it stops it
    type How = 'step' | 'show' | 'scroll';
    let how = pref<How>('cg-play', 'step');
    const HOW: Record<How, string> = { step: 'Play along', show: 'Slideshow', scroll: 'Auto-scroll' };
    const runHow = (next: How): void => {
        how = next;
        setPref('cg-play', how);
        syncPlay();
        if (how === 'step') startStep();
        else if (how === 'show') inSet && place ? startShow(place.set, place.at) : startSongShow(song(s.id) ?? s);
        else startScroll();
    };
    const playBtn = button('', () => (scrolling ? scrolling.stop() : stepping ? stopStep() : runHow(how)), 'cg-icon cg-play-main');
    const playMore = button('', () => openPop(playPop, playMore), 'cg-icon cg-play-more');
    playMore.innerHTML = CARET_ICON;
    playMore.setAttribute('aria-label', 'Choose how to play');
    const playGroup = el('div', 'cg-play-group');
    playGroup.append(playBtn, playMore);
    const shareBtn = button('', () => openPop(sharePop, shareBtn), 'cg-icon');
    shareBtn.innerHTML = SHARE_ICON;
    shareBtn.setAttribute('aria-label', 'Share or print');
    const menuBtn = button('', () => openPop(menuPop, menuBtn), 'cg-icon');
    menuBtn.innerHTML = MENU_ICON;
    menuBtn.setAttribute('aria-label', 'Song options');

    const playPop = popover([
        {
            items: [
                { label: HOW.step, on: () => how === 'step', pick: () => runHow('step') },
                // the words as slides: from a set, from this song on through the rest
                { label: HOW.show, on: () => how === 'show', pick: () => runHow('show') },
                { label: HOW.scroll, on: () => how === 'scroll', pick: () => runHow('scroll') },
            ],
        },
    ]);
    const sharePop = popover([
        {
            items: [
                {
                    label: 'Share link',
                    pick: () => {
                        if (!link) {
                            toast('One moment…');
                            return;
                        }
                        void sendLink(link, `${s.title} · Charts`).then(
                            (how) => {
                                if (how === 'copied') toast('Link copied');
                                if (how === 'failed') toast('Couldn’t share');
                            },
                        );
                    },
                },
                {
                    label: 'Export file',
                    pick: () => void exportSong(s.id, order),
                },
                {
                    label: 'Print',
                    pick: () =>
                        // in order, each section written once; a repeat says "To Chorus"
                        printSong(printable(s, { shift, capo, order, edits, simple: simpleNow(), numbers: numbersNow() })),
                },
            ],
        },
    ]);
    // how the sheet reads, apart from what you do with it
    const viewPop = popover([
        {
            label: 'CHORDS',
            items: [
                {
                    label: 'Simplify chords',
                    on: () => simple,
                    pick: () => {
                        simple = !simple;
                        setPref('cg-simple', simple);
                        draw();
                        showModes();
                    },
                },
                {
                    label: 'Numerals',
                    on: () => numbers,
                    pick: () => {
                        numbers = !numbers;
                        setPref('cg-numbers', numbers);
                        if (numbers && !written) toast('No key to count from');
                        draw();
                        showModes();
                    },
                },
            ],
        },
        {
            label: 'LAYOUT',
            items: [
                {
                    label: 'Scroll view',
                    on: () => view === 'scroll',
                    pick: () => setView('scroll'),
                },
                {
                    label: 'Page view',
                    on: () => view === 'pages',
                    pick: () => setView('pages'),
                },
            ],
        },
    ]);
    const viewBtn = button('Aa', () => openPop(viewPop, viewBtn), 'cg-icon cg-view-btn');
    viewBtn.setAttribute('aria-label', 'How it reads');
    viewBtn.title = 'How it reads';
    const menuPop = popover([
        {
            label: 'CHORDS',
            items: [
                {
                    label: 'Capo',
                    on: () => capo > 0,
                    pick: () => {
                        fillCapos();
                        only(capos);
                        slideOpen(capos);
                        settle();
                    },
                },
                {
                    label: 'Chord shapes',
                    pick: () => shapes.openPanel(),
                },
            ],
        },
        {
            label: 'PLAYBACK',
            items: [
                {
                    label: 'Sound and rhythm',
                    on: () => !sounds.hidden,
                    pick: () => {
                        // on a wide screen it's on the left, beside the rest: open and shut on its own
                        if (wide.matches) {
                            if (sounds.hidden) openSounds();
                            else closeSounds();
                            return;
                        }
                        only(sounds);
                        openSounds();
                        settle();
                    },
                },
            ],
        },
        {
            label: 'SONG',
            items: [
                {
                    label: 'Edit song',
                    pick: () => startEdit(),
                },
            ],
        },
    ]);
    // auto-scroll: the sheet gliding up at the song's tempo, one of Play's three
    let scrolling: Scroller | null = null;
    /** Play's face: stop while anything's going, play otherwise */
    const syncPlay = (): void => {
        const going = stepping || scrolling !== null;
        playBtn.innerHTML = going ? STOP_ICON : PLAY_ICON;
        playBtn.setAttribute(
            'aria-label',
            going ? (scrolling ? 'Stop scrolling' : 'Stop playing') : HOW[how],
        );
        playBtn.title = going ? '' : HOW[how];
        playMore.hidden = going;
    };
    // while it scrolls, a bar at the foot sets its tempo: typed, or tapped out on the beat
    const scrollBar = el('div', 'cg-stepbar cg-scrollbar');
    const bpmField = el('input', 'cg-typed-input cg-scroll-bpm');
    bpmField.type = 'number';
    bpmField.inputMode = 'numeric';
    bpmField.min = String(BPM_MIN);
    bpmField.max = String(BPM_MAX);
    bpmField.setAttribute('aria-label', 'Tempo in beats a minute');
    /** the scroll's tempo, kept as the song's own, the one Sound and rhythm plays at */
    const setTempo = (n: number): void => {
        if (!Number.isFinite(n) || n <= 0) return;
        const bpm = Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(n)));
        if (bpm !== beat.bpm) keepBeat({ ...beat, bpm }, false);
        scrolling?.tempo(bpm);
        bpmField.value = String(bpm);
    };
    bpmField.addEventListener('change', () => setTempo(Number(bpmField.value)));
    bpmField.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') bpmField.blur();
    });
    // tapped on the beat: the last few taps' pace, once there are two close enough together
    let taps: number[] = [];
    const tapBtn = button(
        'Tap',
        () => {
            const now = performance.now();
            taps = [...taps.filter((x) => now - x < 2500), now].slice(-5);
            if (taps.length < 2) return;
            const gaps = taps.slice(1).map((x, i) => x - taps[i]!);
            setTempo(60000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length));
        },
        'cg-btn cg-btn-small cg-scroll-tap',
    );
    scrollBar.append(el('span', 'cg-scroll-unit', 'TEMPO'), bpmField, el('span', 'cg-scroll-unit', 'BPM'), tapBtn);
    const startScroll = (): void => {
        if (view === 'pages') return toast('Auto-scroll runs in scroll view');
        if (stepping) stopStep();
        scrolling = autoScroll(sheet, beat.bpm, beat.meter, () => {
            scrolling = null;
            syncPlay();
            popOut(scrollBar, () => scrollBar.remove());
        });
        bpmField.value = String(beat.bpm);
        taps = [];
        document.body.append(scrollBar);
        popIn(scrollBar);
        syncPlay();
    };
    bar.append(back, titles, playGroup, viewBtn, shareBtn, menuBtn, playPop, viewPop, sharePop, menuPop);
    const setView = (next: View): void => {
        view = next;
        setPref('cg-view', view);
        layout();
    };

    // key row: transpose, then text size
    const keyText = el('span', 'cg-key');
    // reharm sits right under the key, on or off at a glance
    const tools = el('div', 'cg-tools');
    const reharmBtn = button(
        '',
        () => {
            reharm = !reharm;
            setPref('cg-reharm', reharm);
            if (reharm && stepping) stopStep();
            if (!reharm) closeChooser();
            draw();
        },
        'cg-reharm-btn',
    );
    reharmBtn.innerHTML = `${SPARK_ICON}<span>Reharm</span>`;
    const hint = el('p', 'cg-tools-hint');
    const clear = button(
        'Clear',
        () => {
            saveEdits([], 'Cleared reharm');
            toastUndo('Reharm cleared');
        },
        'cg-tools-clear',
    );
    const undoBtn = button('', () => undo(), 'cg-icon cg-history');
    undoBtn.innerHTML = UNDO_ICON;
    undoBtn.setAttribute('aria-label', 'Undo');
    const redoBtn = button('', () => redo(), 'cg-icon cg-history');
    redoBtn.innerHTML = REDO_ICON;
    redoBtn.setAttribute('aria-label', 'Redo');
    const historyBox = el('div', 'cg-history-box');
    historyBox.append(undoBtn, redoBtn);
    tools.append(reharmBtn, hint, clear, historyBox);
    const syncHistory = (): void => {
        undoBtn.disabled = !hist.past.length;
        redoBtn.disabled = !hist.future.length;
        undoBtn.title = hist.past.length
            ? `Undo ${hist.past[hist.past.length - 1]!.why.toLowerCase()}`
            : 'Nothing to undo';
        redoBtn.title = hist.future.length
            ? `Redo ${hist.future[hist.future.length - 1]!.why.toLowerCase()}`
            : 'Nothing to redo';
        // out of the way until there's something to undo
        historyBox.hidden = !hist.past.length && !hist.future.length;
    };

    // the arrangement, always in view; tap to change it
    const orderBar = button('', () => openOrder(), 'cg-order');
    orderBar.setAttribute('aria-label', 'Arrange the song');
    orderBar.hidden = !arrangeable;
    /** short names in order; * marks a time round that's been reharmed */
    const orderTags = (): string[] => {
        const library = sections.library;
        return current().blocks.map((b) => {
            if (keyIn(b.id) !== null) return `→${b.key || b.lift}`;
            const short = library.find((x) => x.id === b.id)?.short ?? '?';
            return b.reharmed ? `${short}*` : short;
        });
    };
    const syncOrder = (playing = -1): void => {
        orderBar.replaceChildren(
            el('span', 'cg-order-label', order ? 'ARRANGED' : 'ORDER'),
            ...orderTags().map((short, i) => {
                const tag = el('span', 'cg-order-tag', short);
                if (i === playing) tag.classList.add('cg-on');
                return tag;
            }),
            el('span', 'cg-order-edit', 'Edit'),
        );
    };
    const openOrder = (): void =>
        openArranger({
            library: sections.library,
            order: order ?? sections.order,
            original: sections.order,
            // the set's songs first, then the rest saved
            songs: [
                ...new Set([
                    ...(inSet?.set.entries.map((e) => e.song) ?? []),
                    ...songs().map((x) => x.id),
                ]),
            ]
                .filter((id) => id !== s.id)
                .flatMap((id) => {
                    const other = song(id);
                    // a mashup is a song of its own: never borrowed into another
                    if (!other || other.mashup) return [];
                    const k = writtenKey(other, parseSheet(other.sheet));
                    return [{ id, title: other.title, key: k }];
                }),
            sectionsOf: (id) => {
                const other = song(id);
                return other ? borrowable(other) : [];
            },
            keyName: (n) =>
                written ? shiftKey(written, shift + n) : `${n > 0 ? '+' : ''}${n}`,
            mashed: s.mashup && {
                host: s.mashup[0] ?? s.title,
                songs: s.mashup.slice(1).map((title) => {
                    const copies = sections.library.filter((x) => cameFrom(x.label, s.mashup!) === title);
                    // every part of the song it came from, in its order: the copy where there is one
                    const other = songs().find((x) => x.title === title && !x.mashup);
                    const all = other
                        ? borrowable(other).map(
                              (b) =>
                                  copies.find((c) => c.label === `${b.label} · ${title}`.slice(0, 40).trim()) ?? b,
                          )
                        : [];
                    return { title, sections: [...all, ...copies.filter((c) => !all.includes(c))] };
                }),
            },
            unmash,
            done: (next) => {
                if (next.some((t) => borrowedSong(t))) {
                    makeMashup(next);
                    return;
                }
                const same = next.join() === sections.order.join();
                if ((same ? null : next)?.join() === order?.join()) return;
                record('Arrangement');
                order = same ? null : next;
                keepOrder(order);
                if (stepping) stopStep();
                draw();
                relink();
                toastUndo(same ? 'Back to the original order' : 'Arranged');
            },
        });
    // reharm, history and the order stay pinned under the bar
    const dock = el('div', 'cg-dock');
    dock.append(tools, orderBar);
    let stuck = false;
    /** pinned, the dock folds to one row; its margin keeps the sheet still */
    const pin = (): void => {
        const now = key.getBoundingClientRect().bottom < bar.offsetHeight;
        if (now === stuck) return;
        stuck = now;
        const tall = dock.getBoundingClientRect().height;
        // room first: a page any shorter, even while measuring, snaps a scroll near its end back up
        if (stuck) dock.style.marginBottom = `${tall}px`;
        dock.classList.toggle('cg-stuck', stuck);
        dock.style.marginBottom = stuck
            ? `${tall - dock.getBoundingClientRect().height}px`
            : '';
    };
    const syncTools = (): void => {
        reharmBtn.classList.toggle('cg-on', reharm);
        reharmBtn.setAttribute('aria-pressed', String(reharm));
        hint.textContent = reharm
            ? 'Tap a chord to change it · + adds a passing chord'
            : edits.length
              ? `${edits.length} change${edits.length > 1 ? 's' : ''}`
              : '';
        clear.hidden = !edits.length;
    };
    const key = el('div', 'cg-transpose');
    const middle = button(
        '',
        () => {
            if (!written) return;
            fixing = false;
            if (picker.hidden) fillPicker(true);
            only(picker);
            if (picker.hidden) slideOpen(picker);
            else slideClosed(picker);
            settle();
        },
        'cg-key-btn',
    );
    middle.append(keyText);
    middle.setAttribute('aria-label', 'Pick a key');
    const setSize = (px: number): void => {
        const next = Math.min(MAX_SIZE, Math.max(MIN_SIZE, px));
        app.style.setProperty('--cg-size', `${next}px`);
        setTextSize(next);
        layout();
    };
    const sizes = el('div', 'cg-sizes');
    sizes.append(
        button('A−', () => setSize(textSize() - 1), 'cg-icon cg-icon-small'),
        button('A+', () => setSize(textSize() + 1), 'cg-icon'),
    );
    key.append(
        button('♭', () => move(-1), 'cg-icon'),
        middle,
        button('♯', () => move(1), 'cg-icon'),
        sizes,
    );

    // every key, chromatic from C, original marked
    const picker = el('div', 'cg-keys');
    picker.hidden = true;
    // the guess from the chords can be wrong: say which key it's really in
    let fixing = false;
    /** the key as it reads now, said to be another: every chord stays put */
    const fixKey = (name: string | null): void => {
        setOwn(s.id, name && shiftKey(name, -shift));
        const fresh = song(s.id);
        if (fresh) renderSong(app, fresh, place);
        toast(name ? `Key set to ${name}` : 'Key guessed from the chords');
    };
    const fillPicker = (force = false): void => {
        if (!written || (picker.hidden && !force)) return;
        const minorKey = /m$/.test(shiftKey(written, 0));
        const now = shiftKey(written, shift);
        const wide = (text: string, pick: () => void): HTMLButtonElement =>
            button(text, pick, 'cg-key cg-key-wide');
        if (fixing) {
            picker.replaceChildren(
                ...['C', 'Cm'].flatMap((home) =>
                    Array.from({ length: 12 }, (_, i) => {
                        const name = shiftKey(home, i);
                        const pick = button(name, () => fixKey(name), 'cg-key');
                        if (name === now) pick.classList.add('cg-key-on');
                        return pick;
                    }),
                ),
                ...(s.own ? [wide('Guess from the chords', () => fixKey(null))] : []),
            );
            return;
        }
        picker.replaceChildren(
            ...Array.from({ length: 12 }, (_, i) => {
                const name = shiftKey(minorKey ? 'Cm' : 'C', i);
                const to = keyDistance(written, name);
                const pick = button(
                    name,
                    () => {
                        move(to - shift);
                        slideClosed(picker);
                        settle();
                    },
                    'cg-key',
                );
                if (to === 0) pick.classList.add('cg-key-home');
                if ((to - shift) % 12 === 0) pick.classList.add('cg-key-on');
                return pick;
            }),
            wide(`Not in ${now}?`, () => {
                fixing = true;
                fillPicker();
            }),
        );
    };

    // capo: same shapes, higher sound; each fret shows the key it sounds in
    const capos = el('div', 'cg-keys cg-capos');
    capos.hidden = true;
    const fillCapos = (): void =>
        capos.replaceChildren(
            ...Array.from({ length: 8 }, (_, fret) => {
                const pick = button(
                    fret ? String(fret) : 'None',
                    () => {
                        record('Capo');
                        const next = shift + fret - capo;
                        shift = Math.abs(next) >= 12 ? next % 12 : next;
                        capo = fret;
                        setFret(s.id, capo);
                        keepShift(shift);
                        relink();
                        slideClosed(capos);
                        draw();
                        settle();
                    },
                    'cg-key',
                );
                if (written)
                    pick.append(
                        el(
                            'span',
                            'cg-key-sub',
                            shiftKey(written, look() + fret),
                        ),
                    );
                if (fret === capo) pick.classList.add('cg-key-on');
                return pick;
            }),
        );

    // groove: the pattern each held chord loops, its time signature and tempo
    let beat: Groove = s.groove ?? GROOVE;
    setGroove(beat);
    const keepBeat = (next: Groove, replay: boolean): void => {
        beat = next;
        setGroove(beat);
        keepGroove(s.id, beat);
        relink();
        fillSounds();
        if (replay && stepping) go(cursor);
        // not playing: a bar of it over the song's own key chord
        else if (replay && written) sample(sound(show(written)));
    };
    const nudge = (by: number): void =>
        keepBeat(
            {
                ...beat,
                bpm: Math.min(BPM_MAX, Math.max(BPM_MIN, beat.bpm + by)),
            },
            false,
        );

    // sound: the instrument, then how playing loops each chord in it
    const sounds = el('div', 'cg-sound-panel');
    sounds.hidden = true;
    /** a row of tiles: label, then its mood or detail under it */
    const tiles = <T extends string>(
        cls: string,
        ids: T[],
        name: (id: T) => string,
        sub: ((id: T) => string) | null,
        on: (id: T) => boolean,
        pick: (id: T) => void,
    ): HTMLElement => {
        const grid = el('div', `cg-keys ${cls}`);
        for (const id of ids) {
            const tile = button(name(id), () => pick(id), 'cg-key');
            if (sub) tile.append(el('span', 'cg-key-sub', sub(id)));
            if (on(id)) tile.classList.add('cg-key-on');
            grid.append(tile);
        }
        return grid;
    };
    const fillSounds = (): void => {
        const bpm = el('span', 'cg-tempo-bpm');
        bpm.append(
            el('b', 'cg-tempo-n', String(beat.bpm)),
            el('span', 'cg-key-sub', 'BPM'),
        );
        const tap = button(
            'Tap',
            () => {
                const next = tapTempo();
                if (next) keepBeat({ ...beat, bpm: next }, false);
                tap.classList.remove('cg-tap-hit');
                void tap.offsetWidth;
                tap.classList.add('cg-tap-hit');
            },
            'cg-key cg-tap',
        );
        tap.title = 'Tap on the beat to set the tempo';
        const tempo = el('div', 'cg-tempo');
        tempo.append(
            button('−', () => nudge(-1), 'cg-key cg-tempo-step'),
            bpm,
            button('+', () => nudge(1), 'cg-key cg-tempo-step'),
            tap,
        );
        // closed from the panel itself, not by going back to the menu
        const head = el('div', 'cg-panel-head');
        const close = button('×', () => closeSounds(), 'cg-icon');
        close.setAttribute('aria-label', 'Close sound and rhythm');
        head.append(el('p', 'cg-panel-label', 'SOUND'), close);
        sounds.replaceChildren(
            head,
            tiles(
                'cg-sounds',
                Object.keys(SOUNDS) as Sound[],
                (id) => SOUNDS[id].label,
                (id) => SOUNDS[id].mood,
                (id) => id === instrument,
                (id) => {
                    instrument = id;
                    setSound(id);
                    setPref('cg-sound', id);
                    fillSounds();
                    if (stepping) go(cursor);
                    else if (written) playChords([sound(show(written))]);
                },
            ),
            el('p', 'cg-panel-label', 'PATTERN · WHILE PLAYING'),
            tiles(
                'cg-patterns',
                Object.keys(PATTERNS) as Pattern[],
                (id) => PATTERNS[id].label,
                (id) => PATTERNS[id].about,
                (id) => id === beat.pattern,
                (pattern) => keepBeat({ ...beat, pattern }, true),
            ),
            el('p', 'cg-panel-label', 'TIME'),
            tiles(
                'cg-meters',
                Object.keys(METERS) as Meter[],
                (id) => id,
                null,
                (id) => id === beat.meter,
                (meter) => keepBeat({ ...beat, meter }, true),
            ),
            el('p', 'cg-panel-label', 'TEMPO'),
            tempo,
        );
    };
    /** one panel under the key at a time; on a wide screen Sound and rhythm is on the left, apart from them */
    const only = (keep: HTMLElement): void => {
        for (const p of [picker, capos, sounds])
            if (p !== keep && !p.hidden && !(p === sounds && wide.matches))
                if (p === sounds) closeSounds();
                else slideClosed(p);
    };
    const openSounds = (): void => {
        soundsOpen = true;
        fillSounds();
        if (!sounds.hidden) return;
        if (wide.matches) sideIn(sounds);
        else slideOpen(sounds);
    };
    const closeSounds = (): void => {
        soundsOpen = false;
        if (wide.matches) sideOut(sounds);
        else slideClosed(sounds);
    };
    // wide enough for a column on the left: Sound and rhythm opens there
    const wide = matchMedia('(min-width: 70rem)');
    const rail = (): void => {
        sounds.classList.toggle('cg-rail', wide.matches);
    };
    wide.addEventListener('change', rail);

    // sheet, scrolled or in pages
    const sheet = el('article', 'cg-sheet');
    const pager = el('div', 'cg-pager');
    const count = el('span', 'cg-pager-count');
    const prev = button('‹', () => turn(-1), 'cg-icon cg-page-arrow');
    const next = button('›', () => turn(1), 'cg-icon cg-page-arrow');
    prev.setAttribute('aria-label', 'Previous page');
    next.setAttribute('aria-label', 'Next page');
    pager.append(prev, count, next);
    let pageIndex = 0;
    const pageCount = (): number =>
        Math.max(1, Math.round(sheet.scrollWidth / step()));
    const step = (): number =>
        sheet.clientWidth +
        parseFloat(getComputedStyle(sheet).columnGap || '0');
    const goTo = (n: number, smooth = true): void => {
        pageIndex = Math.min(pageCount() - 1, Math.max(0, n));
        sheet.scrollTo({
            left: pageIndex * step(),
            behavior: smooth ? 'smooth' : 'instant',
        });
        count.textContent = `${pageIndex + 1} / ${pageCount()}`;
        prev.disabled = pageIndex === 0 && !around(-1);
        next.disabled = pageIndex === pageCount() - 1 && !around(1);
    };

    // set mode: the songs either side, a swipe, an arrow key or the cards under the sheet away
    const around = (by: number): { s: Saved; at: number; key: string | null } | null => {
        if (!inSet || !place) return null;
        const at = place.at + by;
        const e = inSet.set.entries[at];
        const other = e ? song(e.song) : null;
        if (!e || !other) return null;
        const k = writtenKey(other, parseSheet(other.sheet));
        return { s: other, at, key: k ? shiftKey(k, e.shift) : null };
    };
    const goSong = (by: number): void => {
        const to = around(by);
        if (!to || !place) return;
        const go = (): void => {
            arriving = by;
            location.hash = `song=${to.s.id}&set=${place.set}&at=${to.at}`;
        };
        if (still()) return go();
        // all but the column on the left, which stays put for the next song
        leaving = [...app.children]
            .filter((part) => part !== sounds || !wide.matches)
            .map((part) =>
                part.animate(
                    [
                        { opacity: 1, transform: 'none' },
                        { opacity: 0, transform: `translateX(${-by * 32}px)` },
                    ],
                    { duration: 140, easing: EASE, fill: 'forwards' },
                ),
            );
        const first = leaving[0];
        if (first) first.addEventListener('finish', go);
        else go();
    };
    /** pages first, then the song beyond them */
    const turn = (by: number): void => {
        const to = pageIndex + by;
        if (view === 'pages' && to >= 0 && to < pageCount()) goTo(to);
        else goSong(by);
    };
    const setNav = el('nav', 'cg-set-nav');
    setNav.setAttribute('aria-label', 'Songs in this set');
    if (inSet) {
        const side = (by: number): HTMLElement => {
            const to = around(by);
            const word = by < 0 ? '‹ PREVIOUS' : 'NEXT ›';
            if (!to)
                return el(
                    'p',
                    `cg-set-side cg-set-end`,
                    by < 0 ? 'START OF SET' : 'END OF SET',
                );
            const card = button('', () => goSong(by), 'cg-set-side');
            card.append(
                el('span', 'cg-panel-label', word),
                el('span', 'cg-set-song', to.s.title),
                el('span', 'cg-key-sub', to.key ? `KEY ${to.key}` : to.s.artist),
            );
            return card;
        };
        const hint = el('p', 'cg-set-hint');
        hint.append(
            el('span', 'cg-set-touch', 'Swipe sideways for the next song'),
            el('span', 'cg-set-keys', '← → change song'),
        );
        setNav.append(side(-1), side(1), hint);
    } else setNav.hidden = true;
    const layout = (): void => {
        const paged = view === 'pages';
        sheet.classList.toggle('cg-paged', paged);
        pager.hidden = !paged;
        setNav.hidden = !inSet || paged;
        if (!paged) {
            sheet.style.height = '';
            return;
        }
        window.scrollTo(0, 0);
        const top = sheet.getBoundingClientRect().top;
        const below =
            pager.offsetHeight + 16 + (stepping ? stepBar.offsetHeight : 0);
        sheet.style.height = `${Math.max(200, innerHeight - top - below)}px`;
        goTo(pageIndex, false);
    };
    let startX = 0;
    let startY = 0;
    sheet.addEventListener(
        'touchstart',
        (e) => {
            startX = e.touches[0]?.clientX ?? 0;
            startY = e.touches[0]?.clientY ?? 0;
        },
        { passive: true },
    );
    sheet.addEventListener('touchend', (e) => {
        // editing: a sideways drag is a slip, never a change of song
        if (editing === s.id) return;
        const t = e.changedTouches[0];
        if (!t) return;
        const dx = t.clientX - startX;
        const dy = t.clientY - startY;
        const by = dx < 0 ? 1 : -1;
        if (view === 'pages') {
            if (Math.abs(dx) <= 40 || Math.abs(dx) <= Math.abs(dy)) return;
            // playing never leaves the song by a swipe
            if (stepping) goTo(pageIndex + by);
            else turn(by);
            return;
        }
        // scrolled: a clearly sideways swipe changes song
        if (!stepping && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5)
            goSong(by);
    });
    // guitar shapes: hold or rest on a chord, or the panel from the menu
    const shapes = fingers({
        sheet,
        nameAt: (chord) => {
            const [row, piece] = parseAt(
                chord.closest<HTMLElement>('[data-at]')?.dataset.at,
            );
            const lines = packed ? packed.lines : current().lines;
            const name = chordAt(lines, row, piece);
            return name ? drawn(name) : null;
        },
        chords: () => [
            ...new Set(spots(current().lines).map((x) => drawn(x.chord))),
        ],
        hear: (name) => playChords([sound(name)]),
    });
    sheet.addEventListener('click', (e) => {
        // the tap that ends a hold only showed the shape
        if (shapes.swallow()) return;
        if (stepping) {
            tapStep(e.target as Element);
            return;
        }
        if (editing === s.id) {
            edit?.tap(e);
            return;
        }
        if ((e.target as Element).closest('.cg-keychange')) {
            openOrder();
            return;
        }
        if (reharm && tapReharm(e.target as Element)) return;
        // tapping a chord plays from there
        const at = shownAt(e.target as Element);
        // while it scrolls, a tapped chord doesn't start the other one
        if (!reharm && at && !scrolling) {
            startStep(at);
            return;
        }
        if (view !== 'pages') return;
        // edge taps turn the page too
        const x = e.clientX / innerWidth;
        if (x > 0.75) turn(1);
        else if (x < 0.25) turn(-1);
    });
    const keys = (e: KeyboardEvent): void => {
        // a text field keeps its own keys: backspace, space, undo
        if ((e.target as Element | null)?.closest('input, textarea')) return;
        const mod = e.metaKey || e.ctrlKey;
        if (mod && e.key.toLowerCase() === 'z') {
            e.preventDefault();
            if (e.shiftKey) redo();
            else undo();
            return;
        }
        if (mod && e.key.toLowerCase() === 'y') {
            e.preventDefault();
            redo();
            return;
        }
        if (editing === s.id && !stepping) return;
        if (stepping) {
            // pedals send these too
            if ([' ', 'ArrowRight', 'PageDown', 'Enter'].includes(e.key)) {
                e.preventDefault();
                go(cursor + 1);
            } else if (['ArrowLeft', 'PageUp', 'Backspace'].includes(e.key)) {
                e.preventDefault();
                go(cursor - 1);
            } else if (e.key === 'Escape') stopStep();
            return;
        }
        if (view !== 'pages') {
            // scrolled: the arrows change song, page keys still scroll
            if (e.key === 'ArrowRight') goSong(1);
            if (e.key === 'ArrowLeft') goSong(-1);
            return;
        }
        if (e.key === 'ArrowRight' || e.key === 'PageDown') turn(1);
        if (e.key === 'ArrowLeft' || e.key === 'PageUp') turn(-1);
    };
    const resize = (): void => layout();
    // pages refit once a panel has finished moving
    const settle = (): void => {
        if (view === 'pages') window.setTimeout(layout, 260);
    };
    addEventListener('keydown', keys);
    addEventListener('resize', resize);
    addEventListener('scroll', pin, { passive: true });
    leaveSong = () => {
        scrolling?.stop();
        wide.removeEventListener('change', rail);
        edit?.remove();
        edit = null;
        shapes.remove();
        closeArranger();
        closeEditor();
        stopGroove();
        melody?.remove();
        melody = null;
        styles?.remove();
        styles = null;
        app.classList.remove('cg-has-stepbar');
        stepBar.remove();
        closeChooser();
        removeEventListener('keydown', keys);
        removeEventListener('resize', resize);
        removeEventListener('scroll', pin);
    };

    // playing draws each different section once and jumps back for repeats
    let packed: Compact | null = null;
    let edit: ReturnType<typeof editMode> | null = null;
    const draw = (): void => {
        harmony = null;
        // key, capo or simplify may have changed what each shape is
        shapes.refresh();
        packed = stepping ? compact(current()) : null;
        // editing: the sheet as written, in the key it's played in, chords by their real names
        const editNow = editing === s.id && !stepping;
        sheet.replaceChildren(
            renderSheet(
                packed
                    ? display(packed.lines, packed.lift)
                    : editNow
                      ? transposeLines(lines, look(), flatsNow())
                      : shown(),
            ),
        );
        sheet.classList.toggle('cg-reharm', reharm && !editNow);
        sheet.classList.toggle('cg-editing', editNow);
        // editing: only the sheet and its panel answer; the rest dims and takes no taps or keys
        for (const part of [back, playBtn, playMore, viewBtn, modes, shareBtn, menuBtn, key, dock, picker, capos, sounds, pager, setNav]) {
            part.inert = editNow;
            part.classList.toggle('cg-inert', editNow);
        }
        // the title and artist stay in reach: a tap renames the song
        titles.classList.toggle('cg-titles-edit', editNow);
        if (editNow) {
            titles.setAttribute('role', 'button');
            titles.tabIndex = 0;
        } else {
            titles.removeAttribute('role');
            titles.removeAttribute('tabindex');
        }
        if (editNow) {
            // drawn again with the panel already up (an undo): back to its start, the history as it now is
            edit?.idle();
            edit ??= editMode({
                sheet,
                lines,
                show,
                store,
                chords: () => [...new Set(spots(lines).map((x) => show(x.chord)))],
                reharmed: (row, piece) => {
                    const over = edits.filter((e) => e.line === row && e.piece === piece);
                    return over.length
                        ? [...new Set(over.map((e) => (e.chord ? show(e.chord) : 'none')))].join(' / ')
                        : null;
                },
                save: saveLines,
                undo: () => undo(),
                redo: () => redo(),
                history: () => ({ undo: hist.past.length > 0, redo: hist.future.length > 0 }),
                titles,
                title: s.title,
                artist: s.artist,
                ccli: s.ccli ?? '',
                ...(s.mashup && { parts: partsOf(s, songs()) }),
                rename: (title, artist, ccli, parts) => {
                    setDetails(s.id, title, artist);
                    setCcli(s.id, ccli);
                    if (parts) setCredits(s.id, creditsOf(parts));
                    const fresh = song(s.id);
                    if (fresh) renderSong(app, fresh, place);
                    toast('Saved');
                },
                asText: () => editSheet(),
                done: () => {
                    editing = null;
                    draw();
                },
            });
            edit.decorate();
        } else {
            edit?.remove();
            edit = null;
        }
        syncTools();
        syncHistory();
        syncOrder(stepping ? (steps()[cursor]?.block ?? -1) : -1);
        if (reharm && !stepping && !editNow) decorate();
        if (stepping) mark();
        keyText.textContent = keyLabel();
        fillPicker();
        if (!capos.hidden) fillCapos();
        if (view === 'pages') layout();
    };
    // reharm: tappable chords, edits marked, passing-chord gaps
    const saveEdits = (next: Edit[], why = 'Reharm'): void => {
        record(why);
        edits = next;
        setEdits(s.id, edits);
        draw();
        relink();
    };
    /** edits with one more chord set at row:piece, for this time round */
    const withAt = (
        list: Edit[],
        v: SheetView,
        at: { row: number; piece: number; chord: string | null },
    ): Edit[] => {
        const { row, piece, chord } = at;
        const line = v.origin[row] ?? -1;
        if (line < 0) return list;
        const occ = v.occ[row] ?? 0;
        const original = chordAt(v.raw, row, piece);
        // under a key change, kept as if there weren't one
        const n = v.lift[row] ?? 0;
        const kept = chord && n ? transposeChord(chord, -n, writtenFlats) : chord;
        const here = (e: Edit): boolean => e.line === line && e.piece === piece;
        const rest = list.filter((e) => !(here(e) && e.occ === occ));
        const everyTime = rest.some((e) => here(e) && e.occ === undefined);
        // back to the sheet's own chord: no edit needed
        if (chord === original && !everyTime) return rest;
        return [
            ...rest,
            original === null
                ? { line, piece, chord: kept, occ, added: true }
                : { line, piece, chord: kept, occ },
        ];
    };
    const setAt = (row: number, piece: number, chord: string | null) =>
        saveEdits(withAt(edits, current(), { row, piece, chord }));
    /** a pick and the chords that follow it: one change, one undo */
    const setMany = (
        changes: { row: number; piece: number; chord: string }[],
    ): void => {
        const v = current();
        saveEdits(
            changes.reduce((list, c) => withAt(list, v, c), edits),
            'Reharm move',
        );
    };
    const neighbours = (
        row: number,
        piece: number,
    ): [string | null, string | null] => {
        const all = spots(current().lines);
        const earlier = (x: { line: number; piece: number }): boolean =>
            x.line < row || (x.line === row && x.piece < piece);
        const before = all.filter(earlier).pop();
        const after = all.find(
            (x) => !earlier(x) && (x.line !== row || x.piece !== piece),
        );
        return [before?.chord ?? null, after?.chord ?? null];
    };
    /** an option on its own */
    const hear = (c: string): void => playChords([sound(c)]);
    /** the engine's options as the reader sees them */
    const showGroups = (groups: OptionGroup[]): ChoiceGroup[] =>
        groups.map((g) => ({
            label: g.label,
            options: g.options.map((o) => ({
                chord: show(o.chord),
                why: say(o.why, show),
            })),
        }));
    let gaps: Gap[] = [];
    const slotAt = (row: number, piece: number): Element | null => {
        const node = sheet.querySelector(`[data-at="${row}:${piece}"]`);
        if (!node) return null;
        // a lyric word's chord slot, or the spot itself in a chord line
        return node.classList.contains('cg-chord') ||
            node.classList.contains('cg-filler')
            ? node
            : node.querySelector('.cg-chord');
    };
    const decorate = (): void => {
        const v = current();
        // compare against the sheet as written: changed, added, removed
        const was = new Map(
            spots(v.raw).map((x) => [`${x.line}:${x.piece}`, x.chord]),
        );
        const now = new Map(
            spots(v.lines).map((x) => [`${x.line}:${x.piece}`, x.chord]),
        );
        for (const [at, chord] of now) {
            const before = was.get(at);
            if (before === chord) continue;
            const [row, piece] = parseAt(at);
            slotAt(row, piece)?.classList.add(
                before ? 'cg-chord-edited' : 'cg-chord-added',
            );
        }
        for (const [at, chord] of was) {
            if (now.has(at)) continue;
            const [row, piece] = parseAt(at);
            const slot = slotAt(row, piece);
            if (!slot || slot.textContent) continue;
            const ghost = el('button', 'cg-ghost', show(chord));
            ghost.type = 'button';
            ghost.dataset.at = at;
            ghost.setAttribute('aria-label', `Bring back ${show(chord)}`);
            slot.append(ghost);
        }
        gaps = passingGaps(v.lines, reading());
        for (const g of gaps) {
            const slot = slotAt(g.line, g.piece);
            if (!slot || slot.textContent) continue;
            const plus = el('button', 'cg-gap', '+');
            plus.type = 'button';
            plus.dataset.gap = `${g.line}:${g.piece}`;
            plus.setAttribute('aria-label', `Passing chord into ${show(g.to)}`);
            slot.append(plus);
        }
    };
    const tapReharm = (target: Element): boolean => {
        const v = current();
        // a removed chord, shown faintly: tap to bring it back
        const ghost = target.closest<HTMLElement>('.cg-ghost');
        if (ghost) {
            const [row, piece] = parseAt(ghost.dataset.at);
            const original = chordAt(v.raw, row, piece);
            if (original) {
                setAt(row, piece, original);
                hear(show(original));
            }
            return true;
        }
        const plus = target.closest<HTMLElement>('.cg-gap');
        if (plus) {
            const [row, piece] = parseAt(plus.dataset.gap);
            const g = gaps.find((x) => x.line === row && x.piece === piece);
            if (!g) return true;
            openChooser({
                title: `Passing chord: ${show(g.from)} → ${show(g.to)}`,
                current: null,
                groups: showGroups([{ label: 'TRY', options: g.options }]),
                hear,
                choose: (c) => setAt(row, piece, store(c)),
            });
            return true;
        }
        const node = target
            .closest('.cg-chord, .cg-words, .cg-plain')
            ?.closest<HTMLElement>('[data-at]');
        if (!node) return false;
        const [row, piece] = parseAt(node.dataset.at);
        const now = chordAt(v.lines, row, piece);
        if (!now) {
            // a bare word: your own chord only, no suggestions
            const word = node.textContent?.trim();
            if (!word) return false;
            openChooser({
                title: `Add a chord on “${word}”`,
                current: null,
                groups: [],
                hear,
                choose: (c) => setAt(row, piece, store(c)),
            });
            return true;
        }
        const original = chordAt(v.raw, row, piece);
        const h = reading();
        const id = h.id(row, piece);
        const here = h.engine.read(id);
        // an added chord stays a passing chord: only passing options
        const [before, after] = neighbours(row, piece);
        const pass =
            original === null && before && after
                ? h.engine.between(before, after, id)
                : null;
        const source = original ?? now;
        const homeKey = written && shiftKey(written, 0);
        openChooser({
            title: pass
                ? `Passing chord: ${show(before!)} → ${show(after!)}`
                : `Replace ${show(now)}`,
            current: show(now),
            reading: here?.numeral
                ? here.key === homeKey
                    ? here.numeral
                    : `${here.numeral} in ${show(here.key)}`
                : undefined,
            groups: showGroups(
                pass
                    ? [{ label: 'TRY', options: pass.options }]
                    : h.engine.suggest(id, source),
            ),
            hear,
            compare: () => hear(show(now)),
            choose: (c) => setAt(row, piece, store(c)),
            follow: (c) => {
                const chord = store(c);
                if (pass || !h.engine.reaches(id, source, chord)) return [];
                return h.engine.followUps(id, chord).map((w) => ({
                    label: w.name,
                    why: say(w.why, show),
                    chords: w.window.map(show).join(' → '),
                    hear: () => playChords(w.window.map((x) => sound(show(x)))),
                    apply: () =>
                        setMany([
                            { row, piece, chord },
                            ...w.changes.flatMap((x) => {
                                const at = h.place(x.id);
                                return at ? [{ ...at, chord: x.chord }] : [];
                            }),
                        ]),
                }));
            },
            revert:
                original && original !== now
                    ? () => setAt(row, piece, original)
                    : undefined,
            remove: () => setAt(row, piece, null),
        });
        return true;
    };

    // step mode: one chord at a time, tap or pedal for the next
    let stepping = false;
    syncPlay();
    let cursor = 0;
    // a melody take: the pop-out arms it, play records, pause ends it; tapped: the step last marked
    let melody: MelodyPanel | null = null;
    let tapped = -1;
    // style A/B: two whole-song reharms, a passage of each heard, you pick
    let styles: StylePanel | null = null;
    void lab?.().then((m) => {
        if (!app.contains(sheet)) return;
        melody = m.melodyPanel(() => ({
            song: s.title,
            key: written ? shiftKey(written, shift) : undefined,
        }));
        styles = m.stylePanel({
            title: s.title,
            song: () => reading().song,
            show,
            hear: (chords) =>
                playChords(
                    chords.map((c) => sound(show(c))),
                    1.6,
                ),
            apply: (changes) => {
                const h = reading();
                setMany(
                    changes.flatMap((c) => {
                        const at = h.place(c.id);
                        return at ? [{ ...at, chord: c.chord }] : [];
                    }),
                );
            },
        });
    });
    const stepBar = el('div', 'cg-stepbar');
    stepBar.hidden = true;
    const nowName = el('span', 'cg-step-now');
    const nextName = el('span', 'cg-step-next');
    const names = el('div', 'cg-step-names');
    names.append(nowName, nextName);
    stepBar.append(
        button('◀', () => go(cursor - 1), 'cg-icon'),
        names,
        button('▶', () => go(cursor + 1), 'cg-icon'),
        button('■', () => stopStep(), 'cg-icon'),
    );

    const steps = (): Step[] => packed?.steps ?? [];
    const nodeAt = (row: number, piece: number): Element | null => {
        const node = sheet.querySelector(`[data-at="${row}:${piece}"]`);
        return node?.classList.contains('cg-chord')
            ? node
            : (node?.querySelector('.cg-chord') ?? null);
    };
    const mark = (): void => {
        sheet.querySelector('.cg-now')?.classList.remove('cg-now');
        const at = steps()[cursor];
        if (at) nodeAt(at.row, at.piece)?.classList.add('cg-now');
    };
    const follow = (node: Element): void => {
        if (view === 'pages') {
            const left =
                node.getBoundingClientRect().left -
                sheet.getBoundingClientRect().left +
                sheet.scrollLeft;
            const page = Math.floor(left / step());
            if (page !== pageIndex) goTo(page);
            return;
        }
        const r = node.getBoundingClientRect();
        if (r.top < innerHeight * 0.25 || r.bottom > innerHeight * 0.7)
            node.scrollIntoView({ block: 'center', behavior: 'smooth' });
    };
    const go = (i: number): void => {
        const list = steps();
        if (!list.length) return;
        // on past the last chord: the ending, when a pattern's playing
        const last = list[list.length - 1];
        if (i >= list.length && cursor === list.length - 1 && last) {
            if (end(sound(drawn(last.chord)))) nextName.textContent = 'ending';
            return;
        }
        cursor = Math.min(list.length - 1, Math.max(0, i));
        const at = list[cursor]!;
        hold(sound(drawn(at.chord)));
        if (cursor !== tapped) {
            melody?.tap(sound(drawn(at.chord)));
            tapped = cursor;
        }
        mark();
        syncOrder(at.block);
        nowName.textContent = label(at.chord);
        const after = list[cursor + 1];
        nextName.textContent = after ? `then ${label(after.chord)}` : 'end';
        const node = nodeAt(at.row, at.piece);
        if (node) follow(node);
    };
    /** at: a chord's row:piece in the full sheet, else the first on screen */
    const startStep = (at?: string): void => {
        scrolling?.stop();
        // playing ends editing
        if (editing === s.id) editing = null;
        if (melody?.armed()) {
            const m = melody;
            void m.begin().then((ok) => {
                if (ok) startStep(at);
            });
            return;
        }
        tapped = -1;
        const from =
            at ??
            [...sheet.querySelectorAll<HTMLElement>('[data-at]')].find((n) => {
                const r = n.getBoundingClientRect();
                return (
                    n.querySelector('.cg-chord')?.textContent?.trim() &&
                    r.top > 0 &&
                    r.left >= 0 &&
                    r.right <= innerWidth
                );
            })?.dataset.at;
        stepping = true;
        closeChooser();
        resetVoicing();
        syncPlay();
        sheet.classList.add('cg-stepping');
        popIn(stepBar);
        app.classList.add('cg-has-stepbar');
        draw();
        const [row, piece] = parseAt(from);
        const first = from
            ? steps().findIndex((x) => x.src === row && x.piece === piece)
            : 0;
        go(Math.max(0, first));
    };
    const stopStep = (): void => {
        const at = steps()[cursor];
        stepping = false;
        stopGroove();
        melody?.end();
        syncPlay();
        sheet.classList.remove('cg-stepping');
        draw();
        // back in the full sheet, at the copy that was playing
        if (at) {
            const node = sheet.querySelector(
                `[data-at="${at.src}:${at.piece}"]`,
            );
            if (node) follow(node);
        }
        popOut(stepBar, () => {
            app.classList.remove('cg-has-stepbar');
            if (view === 'pages') layout();
        });
    };
    /** a chord jumps there (its next time round), anywhere else is next */
    const tapStep = (target: Element): void => {
        const at = shownAt(target);
        if (at) {
            const [row, piece] = parseAt(at);
            const list = steps();
            const hits = list
                .map((x, i) => (x.row === row && x.piece === piece ? i : -1))
                .filter((i) => i >= 0);
            const i = hits.find((x) => x > cursor) ?? hits[0];
            if (i !== undefined) {
                go(i);
                return;
            }
        }
        go(cursor + 1);
    };

    const snap = (why: string): Snap => ({
        why,
        sheet: s.sheet,
        shift,
        capo,
        edits,
        order,
        at: Date.now(),
        mashup: s.mashup,
        title: s.title,
    });
    /** before a change: remember how it was */
    function record(why: string, merge = false): void {
        const last = hist.past[hist.past.length - 1];
        if (merge && last?.why === why && Date.now() - last.at < 2000) {
            last.at = Date.now();
            return;
        }
        hist.past.push(snap(why));
        if (hist.past.length > 60) hist.past.shift();
        hist.future = [];
    }
    const restore = (to: Snap): void => {
        if (to.sheet !== s.sheet) {
            if (to.mashup?.join() !== s.mashup?.join())
                setMashup(s.id, to.title, to.mashup);
            const updated = updateSheet(s.id, to.sheet, to.edits, to.order);
            keepShift(to.shift);
            setFret(s.id, to.capo);
            if (updated)
                renderSong(
                    app,
                    { ...updated, shift: to.shift, fret: to.capo },
                    place,
                );
            return;
        }
        shift = to.shift;
        capo = to.capo;
        setFret(s.id, capo);
        edits = to.edits;
        order = to.order;
        keepShift(shift);
        setEdits(s.id, edits);
        keepOrder(order);
        if (stepping) stopStep();
        closeChooser();
        draw();
        relink();
    };
    function undo(): void {
        const to = hist.past.pop();
        if (!to) return;
        hist.future.push(snap(to.why));
        restore(to);
        toast(`Undid ${to.why.toLowerCase()}`);
    }
    function redo(): void {
        const to = hist.future.pop();
        if (!to) return;
        hist.past.push(snap(to.why));
        restore(to);
        toast(`Redid ${to.why.toLowerCase()}`);
    }
    /** a change worth a second chance: the message carries an undo */
    const toastUndo = (text: string): void =>
        toast(text, { label: 'Undo', run: undo });

    /** edit mode: the sheet edited where it's drawn */
    const startEdit = (): void => {
        scrolling?.stop();
        if (stepping) stopStep();
        closeChooser();
        editing = s.id;
        draw();
    };
    /** a change from edit mode, saved as the text editor saves: reharm follows its words wherever they moved,
     *  and orders follow their sections */
    function saveLines(c: Change, why: string): void {
        record(why);
        const kept = carry(edits, lines, c.lines, c.from);
        const before = new Set(findSections(lines).library.map((x) => x.id));
        const moved = new Map<string, string>();
        const after = findSections(c.lines);
        for (const x of after.library) {
            const was = String(c.from[Number(x.id)] ?? -1);
            if (before.has(was)) moved.set(was, x.id);
        }
        // a heading added in edit plays there in every order too, new section or one again, till it's taken out:
        // placed by the sections around it in the sheet, each the same time round as there
        const heads = after.heads ?? [];
        const isNew = (k: number): boolean => {
            const row = heads[k] ?? -1;
            return row >= 0 && c.from[row] === -1 && c.lines[row]?.kind === 'section';
        };
        const round = (k: number): { id: string; n: number } => {
            const id = after.order[k]!;
            return { id, n: after.order.slice(0, k).filter((t, j) => t === id && !isNew(j)).length };
        };
        const kin = (k: number, by: -1 | 1): { id: string; n: number } | null => {
            for (let j = k + by; j >= 0 && j < after.order.length; j += by) if (!isNew(j)) return round(j);
            return null;
        };
        const added = after.order.flatMap((id, k) => (isNew(k) ? [{ id, prev: kin(k, -1), next: kin(k, 1) }] : []));
        updateSheet(s.id, sheetText(c.lines), kept, song(s.id)?.arrangement ?? null);
        renameSections(s.id, moved, added);
        const fresh = song(s.id);
        const y = scrollY;
        if (fresh) renderSong(app, fresh, place);
        scrollTo({ top: y, behavior: 'instant' });
    }

    const editSheet = (): void => {
        if (stepping) stopStep();
        closeChooser();
        const text = sheetText(lines);
        openEditor({
            song: { title: s.title, artist: s.artist, text },
            save: (next) => {
                if (next.title !== s.title || next.artist !== s.artist)
                    setDetails(s.id, next.title, next.artist);
                const sheet = next.text !== text;
                if (sheet) {
                    const after = parseSheet(next.text);
                    // reharm follows its words; orders follow their sections by name
                    record('Lyrics');
                    updateSheet(
                        s.id,
                        next.text,
                        carry(edits, lines, after, lineMap(lines, after)),
                        song(s.id)?.arrangement ?? null,
                    );
                    renameSections(s.id, sameSections(lines, after));
                }
                const fresh = song(s.id);
                if (fresh) renderSong(app, fresh, place);
                if (sheet) toastUndo('Song saved');
                else toast('Song saved');
            },
        });
    };

    /** a song brought into the mashup taken out again: its sections leave the sheet and every order */
    const unmash = (title: string): void => {
        const made = s.mashup ?? [];
        let c: Change = { lines: [...lines], from: lines.map((_, i) => i) };
        for (;;) {
            const row = c.lines.findIndex((l) => l.kind === 'section' && cameFrom(l.label, made) === title);
            if (row < 0) break;
            const was = c.from;
            const next = removeSection(c.lines, row);
            c = { lines: next.lines, from: next.from.map((f) => (f < 0 ? -1 : (was[f] ?? -1))) };
        }
        const parts = made.filter((t) => t !== title);
        // its name and artist made again from the songs left
        const left = partsOf({ ...s, mashup: parts }, songs());
        setMashup(s.id, mashTitle(left), parts.length > 1 ? parts : undefined);
        setDetails(s.id, mashTitle(left), mashArtist(left));
        setCredits(s.id, creditsOf(left));
        saveLines(c, 'Unmash');
        toastUndo(`Took out ${title}`);
    };

    /** an order borrowing from another song makes a mashup, a song of its own; in a set its entry plays the
     *  mashup from then on. A mashup already gains the sections itself */
    const makeMashup = (next: string[]): void => {
        const made = mashUp(s, lines, written, next, song);
        if (!made) return;
        const was = s.mashup ?? [s.title];
        const parts = [...was, ...made.from.filter((t) => !was.includes(t))];
        // each song's title, artist and number filled from its own song, the mashup's name and artist made of them
        const credits = partsOf({ ...s, mashup: parts }, songs());
        const title = mashTitle(credits);
        const artist = mashArtist(credits);
        // reharm stays on this song's lines
        const fresh = parseSheet(made.sheet);
        const kept = carry(edits, lines, fresh, made.rows);
        if (s.mashup) {
            record('Mashup');
            updateSheet(
                s.id,
                made.sheet,
                kept,
                inSet ? (song(s.id)?.arrangement ?? null) : made.order,
            );
            if (inSet) keepOrder(made.order);
            setMashup(s.id, title, parts);
            setDetails(s.id, title, artist);
            setCredits(s.id, creditsOf(credits));
            const now = song(s.id);
            if (now) renderSong(app, now, place);
            toastUndo(`Added ${made.from.join(', ')}`);
            return;
        }
        const copy = save({
            title,
            artist,
            key: s.key,
            capo: s.capo,
            sheet: made.sheet,
            url: s.url,
            ccli: s.ccli,
            credits: creditsOf(credits),
        });
        setMashup(copy.id, title, parts);
        setShift(copy.id, shift);
        setFret(copy.id, capo);
        setEdits(copy.id, kept);
        setArrangement(copy.id, made.order);
        keepGroove(copy.id, beat);
        const entry = inSet?.entry ?? null;
        const where = place ? `&set=${place.set}&at=${place.at}` : '';
        if (place && entry) setEntrySong(place.set, place.at, copy.id);
        location.hash = `song=${copy.id}${where}`;
        toast(`Made ${title}`, {
            label: 'Undo',
            run: () => {
                // the set plays this song again, as it was; the mashup's gone
                if (place && entry) {
                    setEntrySong(place.set, place.at, s.id);
                    if (entry.arrangement !== undefined)
                        setEntryArrangement(place.set, place.at, entry.arrangement);
                }
                forget(copy.id);
                location.hash = `song=${s.id}${where}`;
            },
        });
    };

    let link = '';
    const relink = (): void => {
        link = '';
        const at = shift;
        void makeLink(s, at, capo, edits, order, s.mashup ?? null, beat).then((made) => {
            if (at === shift) link = made;
        });
    };
    const move = (by: number): void => {
        // a run of key taps undoes as one
        record('Key', true);
        const next = shift + by;
        // a full octave round is the original
        shift = Math.abs(next) >= 12 ? 0 : next;
        keepShift(shift);
        draw();
        relink();
    };

    app.append(
        bar,
        key,
        dock,
        picker,
        capos,
        sounds,
        sheet,
        pager,
        setNav,
        stepBar,
    );
    rail();
    // left open on the song before: already there, no opening again
    if (soundsOpen) {
        fillSounds();
        sounds.hidden = false;
    }
    // from the song before or after in the set: slide in from that side, all but the column on the left, which stays
    if (arriving && !still())
        for (const part of app.children)
            if (part !== sounds || !wide.matches)
                part.animate(
                    [
                        { opacity: 0, transform: `translateX(${arriving * 32}px)` },
                        { opacity: 1, transform: 'none' },
                    ],
                    { duration: 220, easing: EASE },
                );
    arriving = 0;
    draw();
    relink();
    layout();
    if (view === 'scroll') window.scrollTo(0, 0);
}

const SPARK_ICON =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/></svg>';
const UNDO_ICON =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>';
const REDO_ICON =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></svg>';
const CARET_ICON =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
const PLAY_ICON =
    '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
const STOP_ICON =
    '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';
const SHARE_ICON =
    '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>';
const MENU_ICON =
    '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';

