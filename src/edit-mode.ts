// Edit mode: the sheet edited where it's drawn. Tap a chord to change, move or drop it, a letter to put a chord
// there, a heading for its section, ⋯ at a line's end for the line. New lines and sections come from the tray: pick
// one into the song, or tap it then a + between lines for where it goes. Forms sit in a panel at the foot of the screen, above the keyboard.
// Each change saves at once, with undo, and the song is drawn again

import { isChord } from './music/chord.ts';
import type { Line } from './parse.ts';
import { mashArtist, mashTitle, type Part } from './mashup.ts';
import {
    addChord,
    chordPiece,
    insertChords,
    insertSection,
    insertWords,
    moveChord,
    pieceAt,
    pieceCol,
    removeLine,
    removeSection,
    renameSection,
    setChord,
    setWords,
    wordsOf,
    type Change,
} from './sheet-edit.ts';

export interface EditHooks {
    sheet: HTMLElement;
    /** the sheet as written */
    lines: readonly Line[];
    /** a written chord as drawn now, and back */
    show: (name: string) => string;
    store: (name: string) => string;
    /** the song's chords as drawn now, for quick picks */
    chords: () => string[];
    /** what reharm plays over a piece instead, as drawn now; null when it's as written */
    reharmed: (row: number, piece: number) => string | null;
    save: (change: Change, why: string) => void;
    /** the song's undo and redo, with the rest of the screen out of reach */
    undo: () => void;
    redo: () => void;
    history: () => { undo: boolean; redo: boolean };
    /** the title and artist up top, which open their own form while editing */
    titles: HTMLElement;
    title: string;
    artist: string;
    /** its CCLI song number, for the slides' credit */
    ccli: string;
    /** a mashup's songs, the one it started as first, each with its own artist and number */
    parts?: Part[];
    rename: (title: string, artist: string, ccli: string, parts?: Part[]) => void;
    asText: () => void;
    done: () => void;
}

/** names a new section is most often given */
const EASE = 'cubic-bezier(0.2, 0, 0, 1)';

const NAMES = ['Verse', 'Pre-Chorus', 'Chorus', 'Bridge', 'Tag', 'Intro', 'Instrumental', 'Interlude', 'Outro'];

/** after a move the song is drawn again: the chord to open once more, by its line and where it now sits */
let reopen: { row: number; col: number } | null = null;
/** chords going onto a line of chords one after another: the next goes on after the one just added */
let adding: { row: number; after: number } | null = null;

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

function button(text: string, onClick: () => void, className = 'cg-btn cg-btn-small'): HTMLButtonElement {
    const node = el('button', className, text);
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
}

/** where in its text a tap fell, by the letter under the finger */
function offsetAt(target: Element, x: number, y: number): number {
    const text = target.textContent ?? '';
    const doc = document as Document & {
        caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    };
    const pos = doc.caretPositionFromPoint?.(x, y);
    if (pos && target.contains(pos.offsetNode)) return Math.min(pos.offset, text.length);
    const range = document.caretRangeFromPoint?.(x, y);
    if (range && target.contains(range.startContainer)) return Math.min(range.startOffset, text.length);
    return 0;
}

/** "row:piece" from a drawn piece */
const placeOf = (node: Element | null): [number, number] | null => {
    const at = node?.closest<HTMLElement>('[data-at]')?.dataset.at;
    if (!at) return null;
    const [row, k] = at.split(':').map(Number);
    return row === undefined || k === undefined ? null : [row, k];
};

export function editMode(o: EditHooks): {
    tap: (e: MouseEvent) => void;
    decorate: () => void;
    idle: () => void;
    details: () => void;
    remove: () => void;
} {
    const { lines } = o;
    const panel = el('div', 'cg-edit-panel');
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'Edit the song');
    document.body.append(panel);

    // keep the panel above the keyboard where the browser lets the page sit behind it
    const vv = window.visualViewport;
    const wide = matchMedia('(min-width: 70rem)');
    /** what's being edited, kept in sight: between the top of the screen and the panel, the keyboard up or not */
    const reveal = (): void => {
        const on = o.sheet.querySelector('.cg-edit-on');
        if (!on) return;
        const r = on.getBoundingClientRect();
        const top = (vv?.offsetTop ?? 0) + 12;
        const bottom = wide.matches
            ? (vv ? vv.offsetTop + vv.height : innerHeight) - 12
            : panel.getBoundingClientRect().top - 12;
        const by = r.bottom > bottom ? Math.min(r.bottom - bottom, r.top - top) : r.top < top ? r.top - top : 0;
        if (by) scrollBy({ top: by, behavior: 'instant' });
    };
    let frame = 0;
    const soon = (): void => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(reveal);
    };
    const lift = (): void => {
        if (!vv) return;
        const under = innerHeight - vv.height - vv.offsetTop;
        // only a keyboard moves it; otherwise it sits where the styles put it
        panel.style.bottom = under > 1 ? `${under}px` : '';
        soon();
    };
    vv?.addEventListener('resize', lift);
    vv?.addEventListener('scroll', lift);

    const save = (c: Change, why: string): void => o.save(c, why);
    const show = (...parts: (HTMLElement | null)[]): void => {
        panel.replaceChildren(...parts.filter((p): p is HTMLElement => p !== null));
        // straight to typing, unless a field's only there in case; the browser mustn't pan to it, the sheet
        // is kept in sight instead
        panel
            .querySelector<HTMLInputElement | HTMLTextAreaElement>('input:not([data-later]), textarea')
            ?.focus({ preventScroll: true });
        soon();
    };
    const label = (text: string): HTMLElement => el('p', 'cg-panel-label', text);
    const row = (...items: HTMLElement[]): HTMLElement => {
        const r = el('div', 'cg-edit-row');
        r.append(...items);
        return r;
    };
    const cancel = (): HTMLButtonElement => button('CANCEL', idle, 'cg-btn cg-btn-small cg-btn-quiet');
    /** what the panel is about, lit on the sheet: a word, a line or a heading; nothing when idle */
    const mark = (selector: string | null): void => {
        for (const on of o.sheet.querySelectorAll('.cg-edit-on')) on.classList.remove('cg-edit-on');
        o.titles.classList.remove('cg-edit-on');
        if (selector) o.sheet.querySelector(selector)?.classList.add('cg-edit-on');
    };
    const markPiece = (r: number, k: number): void => mark(`[data-at="${r}:${k}"]`);
    const markRow = (r: number): void => mark(`[data-row="${r}"]`);

    /** the + bars between lines, gone */
    const clearGaps = (): void => {
        for (const g of o.sheet.querySelectorAll('.cg-edit-gap')) g.remove();
    };

    function idle(): void {
        mark(null);
        clearGaps();
        const can = o.history();
        const undoBtn = button('UNDO', o.undo);
        const redoBtn = button('REDO', o.redo);
        undoBtn.disabled = !can.undo;
        redoBtn.disabled = !can.redo;
        const hint = el(
            'p',
            'cg-edit-hint',
            lines.length
                ? 'Drag a line or a section into the song. Tap a chord to change it, a letter to add one, a heading for its section, ⋯ for a line, the title to rename the song'
                : 'Nothing here yet: start with a line or a section',
        );
        const tray = el('div', 'cg-edit-tray');
        tray.append(
            module('+ LINE', 'line'),
            module('+ SECTION', 'section'),
        );
        show(
            row(label('EDITING'), undoBtn, redoBtn, button('EDIT AS TEXT', o.asText)),
            tray,
            hint,
            button('DONE', o.done, 'cg-btn cg-btn-primary cg-edit-done'),
        );
    }

    /** a tray module: dragged into the song, the lines part where it'll go; tapped, the + bars show instead */
    function module(text: string, kind: 'line' | 'section'): HTMLButtonElement {
        // a drag ends in a click too: that one isn't a tap
        let dragged = false;
        const node = button(text, () => (dragged ? undefined : place(kind)), 'cg-edit-module');
        node.addEventListener('pointerdown', (e) => {
            if (e.button !== 0) return;
            dragged = false;
            node.setPointerCapture(e.pointerId);
            const x0 = e.clientX;
            const y0 = e.clientY;
            let x = x0;
            let y = y0;
            let ghost: HTMLElement | null = null;
            let slot: HTMLElement | null = null;
            let frame = 0;
            const move = (ev: PointerEvent): void => {
                x = ev.clientX;
                y = ev.clientY;
                if (!ghost) {
                    if (Math.hypot(x - x0, y - y0) < 6) return;
                    dragged = true;
                    mark(null);
                    clearGaps();
                    ghost = el('div', 'cg-edit-ghost', text);
                    document.body.append(ghost);
                    slot = el('div', 'cg-edit-gap cg-edit-gap-open');
                    frame = requestAnimationFrame(edge);
                }
                ghost.style.transform = `translate(${x}px, ${y}px)`;
                aim();
            };
            /** the slot to where the finger is: before the first line whose middle is below it, the rest gliding */
            const aim = (): void => {
                if (!slot) return;
                const box = panel.getBoundingClientRect();
                if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) {
                    slot.remove();
                    return;
                }
                const rows = [...o.sheet.querySelectorAll<HTMLElement>(':scope > [data-row]')];
                const next = rows.find((r) => {
                    const b = r.getBoundingClientRect();
                    return y < b.top + b.height / 2;
                });
                const at = next ? Number(next.dataset.row) : lines.length;
                if (slot.isConnected && slot.dataset.at === String(at)) return;
                const parts = [...o.sheet.children].filter((c): c is HTMLElement => c !== slot && c instanceof HTMLElement);
                const was = new Map(parts.map((c) => [c, c.getBoundingClientRect().top]));
                const fresh = !slot.isConnected;
                if (next) next.before(slot);
                else o.sheet.append(slot);
                slot.dataset.at = String(at);
                for (const c of parts) {
                    const by = (was.get(c) ?? 0) - c.getBoundingClientRect().top;
                    if (by) c.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: 160, easing: EASE });
                }
                // the lines glide to make its room: it only fades in, or they'd be pushed twice
                if (fresh) slot.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: EASE });
            };
            /** near the top, or the panel, the song scrolls on by itself */
            const edge = (): void => {
                const top = (vv?.offsetTop ?? 0) + 60;
                const bottom = (wide.matches ? (vv ? vv.offsetTop + vv.height : innerHeight) : panel.getBoundingClientRect().top) - 60;
                const by = y < top ? -Math.min(16, (top - y) / 3) : y > bottom ? Math.min(16, (y - bottom) / 3) : 0;
                if (by) {
                    scrollBy({ top: by, behavior: 'instant' });
                    aim();
                }
                frame = requestAnimationFrame(edge);
            };
            const end = (drop: boolean): void => {
                node.removeEventListener('pointermove', move);
                node.removeEventListener('pointerup', up);
                node.removeEventListener('pointercancel', cancel);
                cancelAnimationFrame(frame);
                ghost?.remove();
                if (!ghost) return;
                if (drop && slot?.isConnected) pick(slot, Number(slot.dataset.at), kind);
                else idle();
            };
            const up = (): void => end(true);
            const cancel = (): void => end(false);
            node.addEventListener('pointermove', move);
            node.addEventListener('pointerup', up);
            node.addEventListener('pointercancel', cancel);
        });
        return node;
    }

    /** a line or a section from the tray: a + between every two lines, and at the end, for where it goes */
    function place(kind: 'line' | 'section'): void {
        mark(null);
        clearGaps();
        const gap = (at: number): HTMLButtonElement => {
            const node = button('+', () => pick(node, at, kind), 'cg-edit-gap');
            node.setAttribute('aria-label', kind === 'line' ? 'Put the line here' : 'Start the section here');
            return node;
        };
        for (const node of o.sheet.querySelectorAll<HTMLElement>(':scope > [data-row]')) node.before(gap(Number(node.dataset.row)));
        o.sheet.append(gap(lines.length));
        show(label(kind === 'line' ? 'NEW LINE · tap + where it goes' : 'NEW SECTION · tap + where it starts'), row(cancel()));
    }

    /** the + picked: the rest go, this one opens as the gap it'll fill, and its form comes up */
    function pick(gap: HTMLElement, at: number, kind: 'line' | 'section'): void {
        for (const g of o.sheet.querySelectorAll('.cg-edit-gap')) if (g !== gap) g.remove();
        gap.textContent = '';
        gap.classList.add('cg-edit-gap-open', 'cg-edit-on');
        if (kind === 'section') return sectionForm(at);
        lineForm(at);
    }

    /** a new line before row at: words, or left empty for a line of chords, which then takes one chord after another */
    function lineForm(at: number): void {
        const area = el('textarea', 'cg-edit-words');
        area.rows = 2;
        area.placeholder = 'Words, or nothing for a line of chords';
        area.setAttribute('aria-label', 'Words');
        const commit = (): void => {
            const words = area.value.trim();
            if (words) return save(insertWords(lines, at, words), 'Add line');
            chordForm({
                title: 'FIRST CHORD · a line of chords',
                value: '',
                commit: (n) => {
                    const c = insertChords(lines, at, n);
                    const made = c.lines.findIndex((l, i) => c.from[i] === -1 && l.kind === 'chords');
                    if (made >= 0) adding = { row: made, after: 0 };
                    save(c, 'Add chords');
                },
            });
        };
        area.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                commit();
            }
        });
        show(label('NEW LINE'), area, row(button('SAVE', commit, 'cg-btn cg-btn-small cg-btn-primary'), cancel()));
    }

    /** the song's title, artist and CCLI number; a mashup's for each of its songs, its name made of theirs */
    function details(): void {
        // set below, once the fields are made
        let commit = (): void => undefined;
        const field = (value: string, name: string): HTMLInputElement => {
            const input = el('input', 'cg-edit-input');
            input.value = value;
            input.placeholder = name;
            input.setAttribute('aria-label', name);
            input.enterKeyHint = 'done';
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') commit();
                if (e.key === 'Escape') idle();
            });
            return input;
        };
        mark(null);
        o.titles.classList.add('cg-edit-on');
        /** a song's title, artist and number, and a SongSelect search for the number, the only open way to look it up */
        const song = (p: { title: string; artist: string; ccli?: string }) => {
            const title = field(p.title, 'Title');
            const artist = field(p.artist, 'Artist');
            const ccli = field(p.ccli ?? '', 'CCLI song #');
            ccli.inputMode = 'numeric';
            const find = el('a', 'cg-btn cg-btn-small', 'FIND');
            find.target = '_blank';
            find.rel = 'noopener';
            const aim = (): void => {
                find.href = `https://songselect.ccli.com/search/results?search=${encodeURIComponent(`${title.value} ${artist.value}`.trim())}`;
            };
            aim();
            title.addEventListener('input', aim);
            artist.addEventListener('input', aim);
            return { title, artist, ccli, rows: [row(title), row(artist), row(ccli, find)] };
        };
        const parts = o.parts?.length ? o.parts : null;
        if (parts) {
            const each = parts.map((p) => ({ key: p.key, ...song(p) }));
            const read = (): Part[] =>
                each.map((e) => ({
                    key: e.key,
                    title: e.title.value.trim() || e.key,
                    artist: e.artist.value.trim(),
                    ccli: e.ccli.value.trim() || undefined,
                }));
            // the mashup's name, as its songs' titles make it
            const name = el('p', 'cg-edit-mashname', mashTitle(parts));
            for (const e of each) e.title.addEventListener('input', () => (name.textContent = mashTitle(read())));
            commit = (): void => {
                const next = read();
                if (JSON.stringify(next) === JSON.stringify(parts.map((p) => ({ ...p, ccli: p.ccli || undefined })))) return idle();
                o.rename(mashTitle(next), mashArtist(next), next[0]?.ccli ?? '', next);
            };
            show(
                label('MASHUP'),
                name,
                ...each.flatMap((e, i) => [label(`SONG ${i + 1}`), ...e.rows]),
                row(button('SAVE', commit, 'cg-btn cg-btn-small cg-btn-primary'), cancel()),
            );
            return;
        }
        const one = song({ title: o.title, artist: o.artist, ccli: o.ccli });
        commit = (): void => {
            const t = one.title.value.trim();
            if (!t) return one.title.focus();
            const a = one.artist.value.trim();
            const n = one.ccli.value.trim();
            if (t === o.title && a === o.artist && n === o.ccli) return idle();
            o.rename(t, a, n);
        };
        show(label('TITLE AND ARTIST'), ...one.rows, row(button('SAVE', commit, 'cg-btn cg-btn-small cg-btn-primary'), cancel()));
    }

    /** a chord name to type or pick; commit gets it in the written key */
    function chordForm(f: {
        title: string;
        value: string;
        commit: (stored: string) => void;
        remove?: () => void;
        moves?: HTMLElement | null;
    }): void {
        const input = el('input', 'cg-edit-input');
        input.value = f.value;
        input.placeholder = 'G, Am7, D/F#';
        input.autocapitalize = 'off';
        input.autocomplete = 'off';
        input.spellcheck = false;
        input.enterKeyHint = 'done';
        input.setAttribute('autocorrect', 'off');
        input.setAttribute('aria-label', 'Chord');
        const commit = (name = input.value.trim()): void => {
            if (!name) return f.remove ? f.remove() : idle();
            if (!isChord(name)) {
                input.classList.add('cg-edit-bad');
                input.setAttribute('aria-invalid', 'true');
                return;
            }
            f.commit(o.store(name));
        };
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') idle();
        });
        input.addEventListener('input', () => {
            input.classList.remove('cg-edit-bad');
            input.removeAttribute('aria-invalid');
        });
        const picks = el('div', 'cg-edit-picks');
        for (const name of o.chords()) picks.append(button(name, () => commit(name), 'cg-btn cg-btn-small cg-edit-pick'));
        show(
            label(f.title),
            row(input, button('SAVE', () => commit(), 'cg-btn cg-btn-small cg-btn-primary')),
            o.chords().length ? picks : null,
            f.moves ?? null,
            row(...(f.remove ? [button('DELETE', f.remove)] : []), cancel()),
        );
    }

    /** a chord already on the sheet: renamed, moved or dropped */
    function chordAt(r: number, k: number): void {
        const line = lines[r];
        const name = pieceAt(line, k)?.chord;
        if (!line || !name) return idle();
        markPiece(r, k);
        const move = (by: -1 | 1, word: boolean) => (): void => {
            const m = moveChord(lines, r, k, by, word);
            reopen = { row: r, col: m.col };
            save(m, 'Move chord');
        };
        const moves =
            line.kind === 'chords'
                ? row(label('MOVE'), button('‹', move(-1, false)), button('›', move(1, false)))
                : row(
                      label('MOVE'),
                      button('« WORD', move(-1, true)),
                      button('‹', move(-1, false)),
                      button('›', move(1, false)),
                      button('WORD »', move(1, true)),
                  );
        const over = o.reharmed(r, k);
        chordForm({
            title: over ? `CHORD · REHARMED TO ${over}` : 'CHORD',
            value: o.show(name),
            commit: (n) => save(setChord(lines, r, k, n), 'Change chord'),
            remove: () => save(setChord(lines, r, k, null), 'Remove chord'),
            moves,
        });
    }

    /** a line's words, typed in a box that wraps */
    function wordsForm(r: number): void {
        const area = el('textarea', 'cg-edit-words');
        area.value = wordsOf(lines[r]);
        area.rows = 3;
        area.setAttribute('aria-label', 'Words');
        const commit = (): void => {
            const words = area.value.trim();
            // words cleared: its chords stay as a line of their own; no chords, the line goes
            save(setWords(lines, r, words), 'Change words');
        };
        area.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                commit();
            }
        });
        show(
            label('WORDS · chords stay on their words'),
            area,
            row(button('SAVE', commit, 'cg-btn cg-btn-small cg-btn-primary'), cancel()),
        );
    }

    /** a new section starting before row at: named by hand or from the usual ones */
    function sectionForm(at: number): void {
        const input = el('input', 'cg-edit-input');
        input.placeholder = 'Section name';
        input.setAttribute('aria-label', 'Section name');
        input.enterKeyHint = 'done';
        const commit = (name = input.value.trim()): void => {
            if (name) save(insertSection(lines, at, name), 'Add section');
        };
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') commit();
        });
        const picks = el('div', 'cg-edit-picks');
        for (const name of NAMES) picks.append(button(name, () => commit(name), 'cg-btn cg-btn-small cg-edit-pick'));
        show(label('NEW SECTION'), row(input, button('ADD', () => commit(), 'cg-btn cg-btn-small cg-btn-primary')), picks, row(cancel()));
    }

    /** a chord onto a line of chords after its kth, then the next after that, till cancelled */
    function addOn(r: number, k: number): void {
        markRow(r);
        chordForm({
            title: 'NEXT CHORD',
            value: '',
            commit: (n) => {
                adding = { row: r, after: k + 1 };
                save(addChord(lines, r, k, n), 'Add chord');
            },
        });
    }

    /** what a line can do: its words or chords, or go. New lines come from the tray */
    function lineMenu(r: number): void {
        const line = lines[r];
        if (!line) return idle();
        markRow(r);
        const first =
            line.kind === 'lyric'
                ? button('EDIT WORDS', () => wordsForm(r))
                : button('+ CHORD', () =>
                      line.kind === 'chords'
                          ? addOn(r, line.items.length - 1)
                          : chordForm({
                                title: 'NEW CHORD',
                                value: '',
                                commit: (n) => save(addChord(lines, r, 0, n), 'Add chord'),
                            }),
                  );
        show(label('LINE'), row(first, button('DELETE LINE', () => save(removeLine(lines, r), 'Delete line')), cancel()));
    }

    /** a heading: renamed, or taken away with all under it. New lines and sections come from the tray */
    function sectionMenu(r: number): void {
        const line = lines[r];
        if (line?.kind !== 'section') return idle();
        markRow(r);
        const input = el('input', 'cg-edit-input');
        input.value = line.label;
        // renaming is the rarer thing: no keyboard until asked
        input.dataset.later = '';
        input.setAttribute('aria-label', 'Section name');
        input.enterKeyHint = 'done';
        const rename = (): void => {
            const name = input.value.trim();
            if (name && name !== line.label) save(renameSection(lines, r, name), 'Rename section');
            else idle();
        };
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') rename();
        });
        show(
            label('SECTION'),
            row(input, button('RENAME', rename, 'cg-btn cg-btn-small cg-btn-primary')),
            row(button('DELETE SECTION', () => save(removeSection(lines, r), 'Delete section')), cancel()),
        );
    }

    function tap(e: MouseEvent): void {
        const target = e.target as Element;
        // the ⋯ and the + bars answer their own taps
        if (target.closest('.cg-edit-more, .cg-edit-gap')) return;
        const heading = target.closest<HTMLElement>('.cg-section[data-row]');
        if (heading) return sectionMenu(Number(heading.dataset.row));
        const chord = target.closest('.cg-chord');
        const place = placeOf(target);
        if (chord?.textContent && place) return chordAt(place[0], place[1]);
        const words = target.closest('.cg-words, .cg-plain');
        if (words && place) {
            const [r, k] = place;
            const line = lines[r];
            const at = offsetAt(words, e.clientX, e.clientY);
            if (at === 0 && pieceAt(line, k)?.chord) return chordAt(r, k);
            const col = line ? pieceCol(line, k) + at : 0;
            markPiece(r, k);
            return chordForm({ title: 'NEW CHORD', value: '', commit: (n) => save(addChord(lines, r, col, n), 'Add chord') });
        }
        // the empty end of a line of chords: one more on it
        const chordLine = target.closest<HTMLElement>('.cg-line-chords[data-row]');
        if (chordLine) {
            const r = Number(chordLine.dataset.row);
            const line = lines[r];
            if (line?.kind === 'chords') return addOn(r, line.items.length - 1);
        }
        idle();
    }

    /** ⋯ at the end of every line, and a mark on each chord reharm plays over */
    function decorate(): void {
        for (const node of o.sheet.querySelectorAll<HTMLElement>('[data-at]')) {
            const [r, k] = (node.dataset.at ?? '').split(':').map(Number);
            const over = o.reharmed(r ?? -1, k ?? -1);
            if (!over) continue;
            const chord = node.classList.contains('cg-chord') ? node : (node.querySelector<HTMLElement>('.cg-chord') ?? node);
            chord.classList.add('cg-edit-reharmed');
            chord.title = `Reharmed to ${over}`;
        }
        for (const box of o.sheet.querySelectorAll<HTMLElement>('.cg-line[data-row]')) {
            const r = Number(box.dataset.row);
            const more = button('⋯', () => lineMenu(r), 'cg-edit-more');
            more.setAttribute('aria-label', 'This line');
            box.append(more);
        }
    }

    // a chord that just moved opens again where it landed, for the next nudge
    const back = reopen;
    reopen = null;
    const line = back ? lines[back.row] : undefined;
    const k = back && line ? (line.kind === 'chords' ? back.col : chordPiece(line, back.col)) : -1;
    // a chord just added to a line of chords: the form stays up for the next
    const more = adding;
    adding = null;
    if (back && k >= 0) chordAt(back.row, k);
    else if (more && lines[more.row]?.kind === 'chords') addOn(more.row, more.after);
    else idle();

    return {
        tap,
        decorate,
        idle,
        details,
        remove: () => {
            vv?.removeEventListener('resize', lift);
            vv?.removeEventListener('scroll', lift);
            cancelAnimationFrame(frame);
            panel.remove();
        },
    };
}
