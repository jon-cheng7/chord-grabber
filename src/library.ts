// Library on home: sets, saved songs, files in and out

import { collapse, popIn, popOut, rise, sheetIn, sheetOut } from './animate.ts';
import { exportSet, exportSong, importFiles } from './files.ts';
import { shiftKey } from './music/theory.ts';
import { parseSheet } from './parse.ts';
import { openPop, popover } from './pop.ts';
import { printSet } from './print.ts';
import { asInSet, printable } from './printable.ts';
import { writtenKey } from './reharm.ts';
import { makeSetLink, sendLink } from './share.ts';
import { sortable } from './sort.ts';
import {
    addSet,
    remove,
    removeSet,
    renameSet,
    restore,
    restoreSet,
    setEntries,
    setInSet,
    sets,
    pref,
    song,
    songs,
    type Saved,
    type Setlist,
} from './store.ts';
import { toast } from './toast.ts';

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

/** a shelf with a way along it on a desktop: arrows at its ends a page at a time, and the wheel turned sideways */
function scroller(shelf: HTMLElement): HTMLElement {
    const wrap = el('div', 'cg-shelf-wrap');
    const page = (dir: number): void => shelf.scrollBy({ left: dir * shelf.clientWidth * 0.8, behavior: 'smooth' });
    const back = button('‹', () => page(-1), 'cg-shelf-arrow cg-shelf-back');
    const on = button('›', () => page(1), 'cg-shelf-arrow cg-shelf-on');
    back.setAttribute('aria-label', 'Earlier sets');
    on.setAttribute('aria-label', 'More sets');
    // an arrow shows only while there's more that way
    const ends = (): void => {
        back.hidden = shelf.scrollLeft < 4;
        on.hidden = shelf.scrollLeft + shelf.clientWidth > shelf.scrollWidth - 4;
    };
    shelf.addEventListener('scroll', ends, { passive: true });
    new ResizeObserver(ends).observe(shelf);
    // the wheel goes along the shelf until it reaches an end, then the page scrolls as usual
    shelf.addEventListener(
        'wheel',
        (e) => {
            if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
            const room = e.deltaY > 0 ? shelf.scrollWidth - shelf.clientWidth - shelf.scrollLeft : shelf.scrollLeft;
            if (room < 1) return;
            e.preventDefault();
            shelf.scrollLeft += e.deltaY;
        },
        { passive: false },
    );
    wrap.append(shelf, back, on);
    requestAnimationFrame(ends);
    return wrap;
}

const plural = (n: number, word: string): string =>
    `${n} ${word}${n === 1 ? '' : 's'}`;

// keys take a parse each; null when the sheet doesn't say
const keys = new Map<string, string | null>();
const written = (s: Saved): string | null => {
    let k = keys.get(`${s.id}|${s.own}`);
    if (k === undefined) {
        k = writtenKey(s, parseSheet(s.sheet));
        keys.set(`${s.id}|${s.own}`, k);
    }
    return k;
};
const keyOf = (s: Saved, shift = 0): string => {
    const k = written(s);
    return k ? shiftKey(k, shift) : s.title.slice(0, 1).toUpperCase();
};

const setOf = (id: string): Setlist | null =>
    sets().find((c) => c.id === id) ?? null;

/** a set's songs in order, each with where it sits and its key there */
const inside = (c: Setlist): { s: Saved; at: number; shift: number }[] =>
    c.entries.flatMap((e, at) => {
        const s = song(e.song);
        return s ? [{ s, at, shift: e.shift }] : [];
    });

/** tile, title, artist: a song as a link; from a set, to that entry in its key */
function songLink(
    s: Saved,
    onOpen?: () => void,
    from?: { set: string; at: number; shift: number },
): HTMLAnchorElement {
    const link = el('a', 'cg-recent-link');
    link.href = from
        ? `#song=${s.id}&set=${from.set}&at=${from.at}`
        : `#song=${s.id}`;
    if (onOpen) link.addEventListener('click', onOpen);
    const words = el('span', 'cg-recent-words');
    // a mashup says what it's made of under its title, where a long title can't cut it off; under its own
    // name, the first song stands in for the "A / B" one
    const [first, ...rest] = s.mashup ?? [];
    const named = s.mashup && s.title !== s.mashup.join(' / ');
    words.append(
        el('span', 'cg-recent-title', named || !first ? s.title : first),
        s.mashup
            ? el(
                  'span',
                  'cg-recent-artist cg-recent-mash',
                  named ? `Mashup of ${s.mashup.join(', ')}` : `Mashup with ${rest.join(', ')}`,
              )
            : el('span', 'cg-recent-artist', s.artist || '—'),
    );
    link.append(el('span', 'cg-tile', keyOf(s, from?.shift)), words);
    return link;
}

interface Sheet {
    title: HTMLElement;
    sub: HTMLElement;
    head: HTMLElement;
    list: HTMLElement;
    foot: HTMLElement;
    close: () => void;
}

let closeOpen: (() => void) | null = null;

/** a bottom sheet; one at a time */
function sheet(title: string, sub = ''): Sheet {
    closeOpen?.();
    const shade = el('div', 'cg-shade');
    const box = el('div', 'cg-chooser cg-lib-sheet');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', title);
    const head = el('div', 'cg-chooser-head');
    const titles = el('div', 'cg-chooser-titles');
    const name = el('p', 'cg-chooser-title', title);
    const note = el('p', 'cg-chooser-now', sub);
    titles.append(name, note);
    const list = el('div', 'cg-chooser-list');
    const foot = el('div', 'cg-chooser-foot');
    const esc = (e: KeyboardEvent): void => {
        if (e.key === 'Escape') close();
    };
    const close = (): void => {
        if (closeOpen !== close) return;
        closeOpen = null;
        removeEventListener('keydown', esc);
        document.documentElement.classList.remove('cg-locked');
        popOut(shade, () => shade.remove());
        sheetOut(box, () => box.remove());
    };
    head.append(titles, button('×', close, 'cg-icon'));
    box.append(head, list, foot);
    shade.addEventListener('click', close);
    // the page behind stays put: a drag on the shade, or past the end of the list, doesn't scroll it
    shade.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
    document.documentElement.classList.add('cg-locked');
    addEventListener('keydown', esc);
    document.body.append(shade, box);
    popIn(shade);
    sheetIn(box);
    closeOpen = close;
    return { title: name, sub: note, head, list, foot, close };
}

/** leaving home: no sheet left floating over a song */
export function closeLibrary(): void {
    closeOpen?.();
}

/** a row that switches on and off with a check */
function checkRow(
    label: string,
    on: boolean,
    flip: (on: boolean) => void,
): HTMLButtonElement {
    const row = button(
        '',
        () => {
            on = !on;
            row.classList.toggle('cg-on', on);
            row.setAttribute('aria-pressed', String(on));
            flip(on);
        },
        'cg-check-row',
    );
    row.classList.toggle('cg-on', on);
    row.setAttribute('aria-pressed', String(on));
    row.append(el('span', 'cg-check-label', label), el('span', 'cg-check'));
    return row;
}

/** a name field; Enter or the button keeps it */
function nameField(
    value: string,
    keep: (name: string) => void,
): { input: HTMLInputElement; go: HTMLButtonElement } {
    const input = el('input', 'cg-typed-input');
    input.value = value;
    input.placeholder = 'Sunday morning, Youth night…';
    input.maxLength = 40;
    input.enterKeyHint = 'done';
    const go = button(
        'Save',
        () => {
            const name = input.value.trim();
            if (name) keep(name);
        },
        'cg-btn cg-btn-primary',
    );
    const sync = (): void => {
        go.disabled = !input.value.trim();
    };
    input.addEventListener('input', sync);
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !go.disabled) go.click();
    });
    sync();
    return { input, go };
}

/** fresh: songs and sets that just arrived elsewhere, to rise in as an import's do */
export function library(fresh?: Set<string>): HTMLElement {
    // sheets may have been edited since home was last up
    keys.clear();
    const section = el('section', 'cg-library');
    const picker = el('input', 'cg-file');
    picker.type = 'file';
    picker.accept = '.json,application/json';
    picker.multiple = true;
    picker.hidden = true;

    const take = (files: Iterable<File>): void => {
        const before = new Set([
            ...songs().map((s) => s.id),
            ...sets().map((c) => c.id),
        ]);
        void importFiles(files).then((got) => {
            const parts = [
                got.songs && plural(got.songs, 'song'),
                got.sets && plural(got.sets, 'set'),
            ].filter(Boolean);
            toast(
                parts.length
                    ? `Imported ${parts.join(' · ')}`
                    : got.skipped
                      ? 'Not a Charts file'
                      : 'Nothing to import',
            );
            const fresh = new Set(
                [
                    ...songs().map((s) => s.id),
                    ...sets().map((c) => c.id),
                ].filter((id) => !before.has(id)),
            );
            draw(fresh);
        });
    };
    picker.addEventListener('change', () => {
        if (picker.files?.length) take([...picker.files]);
        picker.value = '';
    });
    // computers can drop files straight on
    section.addEventListener('dragover', (e) => {
        if (!e.dataTransfer?.types.includes('Files')) return;
        e.preventDefault();
        section.classList.add('cg-dropping');
    });
    section.addEventListener('dragleave', (e) => {
        if (!section.contains(e.relatedTarget as Node | null))
            section.classList.remove('cg-dropping');
    });
    section.addEventListener('drop', (e) => {
        e.preventDefault();
        section.classList.remove('cg-dropping');
        if (e.dataTransfer?.files.length) take([...e.dataTransfer.files]);
    });

    /** fresh: ids that just arrived, to bring in with a rise */
    const draw = (fresh = new Set<string>()): void => {
        const all = songs();
        const shelved = sets();
        const head = el('div', 'cg-library-head');
        const importBtn = button(
            '',
            () => picker.click(),
            'cg-btn cg-btn-small',
        );
        importBtn.innerHTML = `${IMPORT_ICON}<span>IMPORT</span>`;
        importBtn.title = 'Songs or sets exported from Charts';
        head.append(el('h2', 'cg-label', 'LIBRARY'), importBtn);
        section.replaceChildren(head, picker);

        if (!all.length && !shelved.length) {
            section.append(
                el(
                    'p',
                    'cg-library-empty',
                    'Nothing saved yet. Load a song, or import a file you exported before.',
                ),
            );
            return;
        }

        // sets: a shelf of cards, new one first
        section.append(
            el(
                'h3',
                'cg-label cg-library-sub',
                shelved.length ? `SETS · ${shelved.length}` : 'SETS',
            ),
        );
        const shelf = el('div', 'cg-shelf');
        const make = button(
            '',
            () => newSet(),
            'cg-shelf-card cg-shelf-new',
        );
        make.append(
            el('span', 'cg-shelf-plus', '+'),
            el('span', 'cg-shelf-name', 'New set'),
        );
        shelf.append(make);
        shelved.forEach((c, i) => {
            const card = button('', () => openSet(c.id), 'cg-shelf-card');
            card.dataset.set = c.id;
            const list = inside(c);
            const tiles = el('span', 'cg-shelf-tiles');
            for (const x of list.slice(0, 3))
                tiles.append(el('span', 'cg-tile', keyOf(x.s, x.shift)));
            if (!list.length)
                tiles.append(el('span', 'cg-tile cg-tile-empty', '♪'));
            card.append(
                tiles,
                el('span', 'cg-shelf-name', c.name),
                el('span', 'cg-shelf-count', plural(list.length, 'song')),
            );
            shelf.append(card);
            if (fresh.has(c.id)) rise(card, i);
        });
        section.append(scroller(shelf));

        if (!all.length) return;
        section.append(
            el('h3', 'cg-label cg-library-sub', `SAVED · ${all.length}`),
        );
        const ul = el('ul', 'cg-recent-list');
        let n = 0;
        for (const s of all) {
            const li = el('li', 'cg-recent-item');
            li.dataset.song = s.id;
            const more = button('', () => openSong(s.id), 'cg-icon');
            more.innerHTML = MORE_ICON;
            more.setAttribute('aria-label', `${s.title}: sets, export`);
            li.append(songLink(s), more);
            ul.append(li);
            if (fresh.has(s.id)) rise(li, n++);
        }
        section.append(ul);
    };

    const newSet = (then?: (c: Setlist) => void): void => {
        const box = sheet('New set', 'The songs in the order you play them');
        const { input, go } = nameField('', (name) => {
            const c = addSet(name);
            box.close();
            draw(new Set([c.id]));
            if (then) then(c);
            else openSet(c.id, true);
        });
        go.textContent = 'Create';
        box.list.append(el('p', 'cg-pop-label', 'NAME'), input);
        box.foot.append(go);
        input.focus();
    };

    /** a song's own sheet: which sets, export, remove */
    const openSong = (id: string): void => {
        const s = song(id);
        if (!s) return;
        const box = sheet(s.title, s.artist);
        const fill = (): void => {
            box.list.replaceChildren(el('p', 'cg-pop-label', 'IN SETS'));
            sets().forEach((c, i) => {
                const row = checkRow(
                    c.name,
                    c.entries.some((e) => e.song === id),
                    (on) => {
                        setInSet(c.id, id, on);
                        draw();
                    },
                );
                box.list.append(row);
                rise(row, i);
            });
            const add = button(
                '+ New set',
                () =>
                    newSet((c) => {
                        setInSet(c.id, id, true);
                        draw();
                        openSong(id);
                    }),
                'cg-check-row cg-check-new',
            );
            box.list.append(add);
        };
        fill();
        const drop = button(
            'Remove',
            () => {
                box.close();
                // its places in every set, to put back on undo
                const kept = sets().filter((c) =>
                    c.entries.some((e) => e.song === id),
                );
                const row = section.querySelector<HTMLElement>(
                    `[data-song="${id}"]`,
                );
                const gone = (): void => {
                    remove(id);
                    draw();
                    toast(`Removed ${s.title}`, {
                        label: 'Undo',
                        run: () => {
                            restore(s);
                            for (const c of kept) restoreSet(c);
                            draw(new Set([id]));
                        },
                    });
                };
                if (row) collapse(row, gone);
                else gone();
            },
            'cg-btn cg-btn-quiet',
        );
        const out = button(
            'Export',
            () => void exportSong(id),
            'cg-btn cg-btn-primary',
        );
        box.foot.append(drop, out);
    };

    /** a set's sheet: its songs in order, or every song to pick from */
    const openSet = (id: string, adding = false): void => {
        const c = setOf(id);
        if (!c) return;
        const box = sheet(c.name);
        // the set as a link, made ahead: the share sheet only opens straight from a tap
        let link = '';
        let making = 0;
        const relink = (): void => {
            link = '';
            const now = setOf(id);
            const mine = ++making;
            if (now?.entries.length)
                void makeSetLink(now, song).then((made) => {
                    if (mine === making) link = made;
                });
        };
        const count = (): void => {
            const now = setOf(id);
            box.sub.textContent = plural(now ? inside(now).length : 0, 'song');
            relink();
        };
        const sendSet = (): void => {
            const now = setOf(id);
            if (!now?.entries.length) return toast('Add a song first');
            if (!link) return toast('One moment…');
            void sendLink(link, `${now.name} · Charts`).then((how) => {
                if (how === 'copied') toast('Set link copied');
                if (how === 'failed') toast('Couldn’t share');
            });
        };
        // every song in order, each in its key and order there, as the song's own Print would: a PDF of the set
        const printWhole = (): void => {
            const now = setOf(id);
            const look = { simple: pref('cg-simple', false), numbers: pref('cg-numbers', false) };
            const all = (now?.entries ?? []).flatMap((e) => {
                const s = song(e.song);
                return s ? [printable(s, asInSet(s, e, look))] : [];
            });
            if (!now || !all.length) return toast('Add a song first');
            void printSet(now.name, all);
        };
        // the set out of here, one way or another: a link, paper or a PDF, a file
        const sharePop = popover([
            {
                items: [
                    { label: 'Send a link', pick: sendSet },
                    { label: 'Print or save as PDF', pick: printWhole },
                    { label: 'Export a file', pick: () => void exportSet(id) },
                ],
            },
        ]);
        const share = button('', () => openPop(sharePop, share), 'cg-icon');
        share.innerHTML = SHARE_ICON;
        share.setAttribute('aria-label', 'Share, print or export the set');
        const shareWrap = el('div', 'cg-set-share');
        shareWrap.append(share, sharePop);

        // deleting asks first: the bin turns into DELETE? for a moment
        let sure = 0;
        const trash = button(
            '',
            () => {
                if (!sure) {
                    trash.className = 'cg-btn cg-btn-small cg-set-trash';
                    trash.textContent = 'Delete?';
                    sure = window.setTimeout(calm, 3000);
                    return;
                }
                calm();
                drop();
            },
            'cg-icon cg-set-trash',
        );
        const calm = (): void => {
            clearTimeout(sure);
            sure = 0;
            trash.className = 'cg-icon cg-set-trash';
            trash.innerHTML = TRASH_ICON;
        };
        trash.innerHTML = TRASH_ICON;
        trash.setAttribute('aria-label', 'Delete the set');
        box.head.insertBefore(trash, box.head.lastChild);
        box.head.insertBefore(shareWrap, box.head.lastChild);
        /** still: redrawn after a drag or a removal, without the rows rising again */
        const fill = (still = false): void => {
            const now = setOf(id);
            if (!now) return;
            count();
            box.list.classList.toggle('cg-adding', adding);
            if (adding) {
                const head = el('div', 'cg-set-adding');
                head.append(el('p', 'cg-pop-label', 'TAP TO ADD OR TAKE OUT'), button('DONE', flip, 'cg-btn cg-btn-small cg-btn-primary'));
                box.list.replaceChildren(head);
                songs().forEach((s, i) => {
                    const row = checkRow(
                        s.title,
                        now.entries.some((e) => e.song === s.id),
                        (on) => {
                            setInSet(id, s.id, on);
                            count();
                            draw();
                        },
                    );
                    box.list.append(row);
                    rise(row, i);
                });
                if (!songs().length)
                    box.list.append(
                        el(
                            'p',
                            'cg-library-empty',
                            'No saved songs to add yet.',
                        ),
                    );
                return;
            }
            const list = inside(now);
            box.list.replaceChildren();
            const ol = el('ol', 'cg-arrange-list cg-set-list');
            // after a drag: the entries in the rows' new order
            const reorder = (): void => {
                const was = setOf(id)?.entries ?? [];
                const order = [...ol.children].map((r) =>
                    Number((r as HTMLElement).dataset.at),
                );
                setEntries(
                    id,
                    order.flatMap((i) => {
                        const e = was[i];
                        return e ? [e] : [];
                    }),
                );
                draw();
                fill(true);
            };
            list.forEach((x, i) => {
                const li = el('li', 'cg-arrange-row cg-set-row');
                li.dataset.at = String(x.at);
                const handle = el('span', 'cg-arrange-handle', '⋮⋮');
                handle.setAttribute('aria-hidden', 'true');
                li.append(
                    handle,
                    el('span', 'cg-set-n', String(i + 1)),
                    songLink(x.s, box.close, {
                        set: id,
                        at: x.at,
                        shift: x.shift,
                    }),
                );
                // thrown out of the list: out of the set, with a way back
                sortable(li, handle, ol, () => box.list, reorder, () => {
                    const entries = setOf(id)?.entries ?? [];
                    setEntries(id, entries.filter((_, k) => k !== x.at));
                    draw();
                    fill(true);
                    toast(`Took ${x.s.title} out`, {
                        label: 'Undo',
                        run: () => {
                            setEntries(id, entries);
                            draw();
                            fill(true);
                        },
                    });
                });
                ol.append(li);
                if (!still) rise(li, i);
            });
            if (list.length) box.list.append(ol);
            else
                box.list.append(
                    el('p', 'cg-library-empty', 'No songs in here yet.'),
                );
            const more = button('+', flip, 'cg-set-add');
            more.setAttribute('aria-label', 'Add songs');
            box.list.append(more);
        };
        /** into choosing songs to add, or back out */
        function flip(): void {
            adding = !adding;
            fill();
        }

        // the name up top: a tap renames the set
        const rename = (): void => {
            const now = setOf(id);
            if (!now) return;
            const input = el('input', 'cg-typed-input cg-rename');
            input.value = now.name;
            input.maxLength = 40;
            input.enterKeyHint = 'done';
            const keep = (): void => {
                const name = input.value.trim();
                if (name && name !== now.name) {
                    renameSet(id, name);
                    relink();
                    draw();
                }
                box.title.textContent = name || now.name;
                input.replaceWith(box.title);
            };
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') input.blur();
            });
            input.addEventListener('blur', keep, { once: true });
            box.title.replaceWith(input);
            popIn(input);
            input.focus();
            input.select();
        };
        box.title.classList.add('cg-set-name');
        box.title.setAttribute('role', 'button');
        box.title.tabIndex = 0;
        box.title.title = 'Rename the set';
        box.title.addEventListener('click', rename);
        box.title.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') rename();
        });
        function drop(): void {
                const was = setOf(id);
                box.close();
                const card = section.querySelector<HTMLElement>(
                    `[data-set="${id}"]`,
                );
                const gone = (): void => {
                    removeSet(id);
                    draw();
                    if (!was) return;
                    toast(`Deleted ${was.name}`, {
                        label: 'Undo',
                        run: () => {
                            restoreSet(was);
                            draw(new Set([id]));
                        },
                    });
                };
                if (card) fold(card, gone);
                else gone();
        }
        fill();
    };

    draw(fresh);
    return section;
}

/** a card shrinks sideways out of the shelf */
function fold(card: HTMLElement, then: () => void): void {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const run = card.animate(
        [
            { opacity: 1, transform: 'none', width: `${card.offsetWidth}px` },
            {
                opacity: 0,
                transform: 'scale(0.9)',
                width: '0px',
                marginRight: '-0.6rem',
            },
        ],
        { duration: still ? 0 : 220, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
    );
    run.addEventListener('finish', then);
}

const SHARE_ICON =
    '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>';
const TRASH_ICON =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>';
const IMPORT_ICON =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/></svg>';
const MORE_ICON =
    '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
