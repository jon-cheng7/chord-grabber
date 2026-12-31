// Arrange panel: tap sections in, drag them around, DONE builds the sheet. Sections can come from another song,
// and a key change splits the order into two keys

import { popIn, popOut } from './animate.ts';
import { keyIn, keyToken, type Section } from './arrange.ts';
import { sortable } from './sort.ts';

export interface ArrangerOptions {
    /** this song's sections, and any already borrowed */
    library: Section[];
    /** what's showing now */
    order: string[];
    /** the sheet's own order */
    original: string[];
    /** songs to borrow from, the set's first */
    songs: { id: string; title: string; key: string | null }[];
    /** a song's sections, as borrowed */
    sectionsOf: (id: string) => Section[];
    /** the key n semitones from this song's, by name */
    keyName: (n: number) => string;
    done: (order: string[]) => void;
    /** a mashup: the song it started as, then each song brought in and the ids of its sections */
    mashed?: { host: string; songs: { title: string; sections: Section[] }[] };
    /** takes a song brought in back out of the mashup */
    unmash?: (title: string) => void;
}

const MS = 180;
const EASE = 'cubic-bezier(0.2, 0, 0, 1)';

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

/** rows slide from where they were to where they are */
function flip(list: HTMLElement, move: () => void, skip?: Element): void {
    const rows = [...list.children] as HTMLElement[];
    const before = new Map(rows.map((r) => [r, r.getBoundingClientRect().top]));
    move();
    for (const r of rows) {
        if (r === skip || !r.isConnected) continue;
        const dy = (before.get(r) ?? 0) - r.getBoundingClientRect().top;
        if (dy)
            r.animate(
                [{ transform: `translateY(${dy}px)` }, { transform: 'none' }],
                { duration: MS, easing: EASE },
            );
    }
}

let open: HTMLElement[] = [];

export function closeArranger(): void {
    const nodes = open;
    open = [];
    for (const node of nodes) popOut(node, () => node.remove());
}

export function openArranger(o: ArrangerOptions): void {
    closeArranger();
    const byId = new Map(o.library.map((s) => [s.id, s]));
    const shade = el('div', 'cg-shade');
    shade.addEventListener('click', closeArranger);
    const box = el('div', 'cg-chooser cg-arranger');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Arrange the song');

    const title = el('p', 'cg-chooser-title', 'Arrange');
    const head = el('div', 'cg-chooser-head');
    head.append(title, button('×', closeArranger, 'cg-icon'));
    const strip = el('p', 'cg-arrange-strip');

    // this song's own sections, tap to add to the end; a mashup's under the song each came from
    const grid = (sections: Section[]): HTMLDivElement => {
        const g = el('div', 'cg-chips');
        for (const s of sections) {
            const c = button('', () => add(s.id, true), 'cg-chip cg-section-chip');
            c.append(
                el('span', 'cg-chip-name', s.short),
                // under its song's name, a section needs no "· Song" after it
            el('span', 'cg-chip-why', s.label.replace(/ · [^·]*$/, '')),
            );
            if (s.from) c.classList.add('cg-chip-borrow');
            g.append(c);
        }
        return g;
    };
    const own = o.library.filter((s) => !s.from);
    const chips = el('div', 'cg-arrange-sections');
    const mashed = o.mashed;
    if (!mashed?.songs.length) chips.append(grid(own));
    else {
        for (const s of mashed.songs.flatMap((m) => m.sections)) byId.set(s.id, s);
        const theirs = new Set(mashed.songs.flatMap((m) => m.sections.map((x) => x.id)));
        chips.append(
            el('p', 'cg-arrange-song', mashed.host),
            grid(own.filter((s) => !theirs.has(s.id))),
        );
        for (const m of mashed.songs) {
            const out = button(
                'REMOVE',
                () => {
                    closeArranger();
                    o.unmash?.(m.title);
                },
                'cg-btn cg-btn-small',
            );
            out.setAttribute('aria-label', `Take ${m.title} out of the mashup`);
            const head = el('div', 'cg-arrange-song-head');
            head.append(el('p', 'cg-arrange-song', m.title), out);
            chips.append(head, grid(m.sections));
        }
    }

    const list = el('ol', 'cg-arrange-list');
    const empty = el('p', 'cg-arrange-empty', 'Tap a section above to add it.');

    const order = (): string[] =>
        [...list.children]
            .filter((r) => !r.classList.contains('cg-drop-mark'))
            .map((r) => (r as HTMLElement).dataset.id ?? '');
    const sync = (): void => {
        const ids = order();
        strip.textContent = ids
            .map((id) => {
                const n = keyIn(id);
                return n === null ? byId.get(id)?.short : `→${o.keyName(n)}`;
            })
            .join('  ');
        empty.hidden = ids.length > 0;
        done.disabled = !ids.some((id) => keyIn(id) === null);
    };

    /** the row leaves, the rest close up */
    const drop = (li: HTMLLIElement): void => {
        const h = li.getBoundingClientRect().height;
        const run = li.animate(
            [
                { opacity: 1, height: `${h}px` },
                { opacity: 0, height: '0px', marginBottom: '0px' },
            ],
            { duration: MS, easing: EASE },
        );
        run.addEventListener('finish', () => {
            li.remove();
            sync();
        });
    };

    /** a key change: a divider; tap it to pick the key from here on */
    const keyRow = (n: number): HTMLLIElement => {
        const li = el('li', 'cg-arrange-row cg-arrange-key');
        li.dataset.id = keyToken(n);
        const handle = el('span', 'cg-arrange-handle', '⋮⋮');
        handle.setAttribute('aria-hidden', 'true');
        const label = el('span', 'cg-arrange-label');
        const name = el('button', 'cg-arrange-names cg-key-divider');
        name.type = 'button';
        const keys = el('div', 'cg-keys cg-key-pick');
        keys.hidden = true;
        const show = (): void => {
            const at = keyIn(li.dataset.id ?? '') ?? 0;
            label.textContent = `KEY CHANGE → ${o.keyName(at)}`;
            name.setAttribute(
                'aria-label',
                `Key change to ${o.keyName(at)}: change the key`,
            );
            // every key, lowest first; home marked
            keys.replaceChildren(
                ...Array.from({ length: 12 }, (_, k) => k - 5).map((to) => {
                    const pick = button(
                        o.keyName(to),
                        () => {
                            li.dataset.id = keyToken(to);
                            show();
                            keys.hidden = true;
                            sync();
                        },
                        'cg-key',
                    );
                    if (to === 0) pick.classList.add('cg-key-home');
                    if (to === at) pick.classList.add('cg-key-on');
                    return pick;
                }),
            );
        };
        name.append(label);
        name.addEventListener('click', () => {
            keys.hidden = !keys.hidden;
            if (!keys.hidden) popIn(keys);
        });
        const out = button('×', () => drop(li), 'cg-icon cg-arrange-drop');
        out.setAttribute('aria-label', 'Take the key change out');
        // a drag closes the picker, so every row is one slot high
        handle.addEventListener('pointerdown', () => (keys.hidden = true));
        li.append(handle, name, out, keys);
        show();
        sortable(li, handle, list, () => body, sync);
        return li;
    };

    const row = (id: string): HTMLLIElement => {
        const n = keyIn(id);
        if (n !== null) return keyRow(n);
        const s = byId.get(id);
        const li = el('li', 'cg-arrange-row');
        li.dataset.id = id;
        const handle = el('span', 'cg-arrange-handle', '⋮⋮');
        handle.setAttribute('aria-hidden', 'true');
        const names = el('span', 'cg-arrange-names');
        names.append(
            el('span', 'cg-arrange-short', s?.short ?? '?'),
            el(
                'span',
                'cg-arrange-label',
                s ? (s.from ? `${s.label} · ${s.from}` : s.label) : '',
            ),
        );
        if (s?.from) li.classList.add('cg-arrange-borrowed');
        const out = button('×', () => drop(li), 'cg-icon cg-arrange-drop');
        out.setAttribute('aria-label', `Leave out ${s?.label ?? ''}`);
        li.append(handle, names, out);
        sortable(li, handle, list, () => body, sync);
        return li;
    };

    /** a new row slides in; before: the row it goes above, else the end */
    const add = (id: string, animate: boolean, before?: Element): void => {
        const li = row(id);
        if (before) before.replaceWith(li);
        else list.append(li);
        if (animate) {
            li.animate(
                [
                    { opacity: 0, transform: 'translateY(8px)' },
                    { opacity: 1, transform: 'none' },
                ],
                { duration: MS, easing: EASE },
            );
            li.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
        sync();
    };

    // a key change goes in at the end, a whole step above the key there; drag it into place
    const change = button(
        '+ KEY CHANGE',
        () => {
            let last = 0;
            for (const id of order()) last = keyIn(id) ?? last;
            const up = last + 2;
            add(keyToken(up > 6 ? up - 12 : up), true);
        },
        'cg-btn cg-btn-small',
    );
    const mashBtn = button('MASHUP', () => openMash(), 'cg-btn cg-btn-small');
    mashBtn.title = 'Bring in sections from another song';
    const tools = el('div', 'cg-arrange-tools');
    tools.append(change, ...(o.songs.length ? [mashBtn] : []));
    // the order and its tools: in the main view, or under a mashup's sections
    const orderArea = el('div', 'cg-arrange-order');
    orderArea.append(
        el('p', 'cg-pop-label', 'ORDER · DRAG TO MOVE'),
        list,
        empty,
        tools,
    );

    // mashup: a song, then its sections, dragged into the order or tapped onto its end
    const mash = el('div', 'cg-mash');
    const side = el('div', 'cg-mash-side');
    const songsView = (): void => {
        const find = el('input', 'cg-typed-input cg-mash-find');
        find.placeholder = 'Find a song';
        find.autocomplete = 'off';
        find.spellcheck = false;
        const rows = el('div', 'cg-mash-songs');
        const fill = (): void => {
            const q = find.value.trim().toLowerCase();
            rows.replaceChildren(
                ...o.songs
                    .filter((x) => !q || x.title.toLowerCase().includes(q))
                    .map((x) => {
                        const b = button('', () => sectionsView(x), 'cg-mash-song');
                        b.append(
                            el('span', 'cg-set-song', x.title),
                            el('span', 'cg-key-sub', x.key ? `KEY ${x.key}` : ''),
                        );
                        return b;
                    }),
            );
            if (!rows.children.length)
                rows.append(el('p', 'cg-arrange-empty', 'No song by that name.'));
        };
        find.addEventListener('input', fill);
        fill();
        side.replaceChildren(el('p', 'cg-pop-label', 'PICK A SONG'), find, rows);
    };
    const sectionsView = (x: ArrangerOptions['songs'][number]): void => {
        const found = o.sectionsOf(x.id);
        for (const s of found) byId.set(s.id, s);
        const grid = el('div', 'cg-chips');
        for (const s of found) {
            const c = el('div', 'cg-chip cg-section-chip cg-mash-chip');
            c.append(
                el('span', 'cg-chip-name', s.short),
                el('span', 'cg-chip-why', s.label),
            );
            c.setAttribute('role', 'button');
            c.setAttribute('aria-label', `Add ${s.label} from ${x.title}`);
            dragIn(c, s.id);
            grid.append(c);
        }
        const back = button('‹ SONGS', songsView, 'cg-btn cg-btn-small');
        side.replaceChildren(
            back,
            el('p', 'cg-pop-label', `${x.title.toUpperCase()} · DRAG INTO THE ORDER`),
            found.length ? grid : el('p', 'cg-arrange-empty', 'No sections found in it.'),
        );
    };
    const openMash = (): void => {
        title.textContent = 'Mashup';
        box.classList.add('cg-arranger-wide');
        mash.replaceChildren(side, orderArea);
        tools.replaceChildren(change, doneMash);
        body.replaceChildren(mash);
        songsView();
        popIn(mash);
    };
    const doneMash = button('‹ BACK TO ORDER', () => closeMash(), 'cg-btn cg-btn-small');
    const closeMash = (): void => {
        title.textContent = 'Arrange';
        box.classList.remove('cg-arranger-wide');
        tools.replaceChildren(change, mashBtn);
        body.replaceChildren(...mainView());
    };

    /** a borrowed section's chip: drag it to its place in the order, or tap for the end */
    const dragIn = (chip: HTMLElement, id: string): void => {
        chip.addEventListener('pointerdown', (e) => {
            if (e.button > 0) return;
            e.preventDefault();
            chip.setPointerCapture(e.pointerId);
            const x0 = e.clientX;
            const y0 = e.clientY;
            let ghost: HTMLElement | null = null;
            const mark = el('li', 'cg-drop-mark');
            const place = (ev: PointerEvent): void => {
                if (!ghost) {
                    if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
                    ghost = chip.cloneNode(true) as HTMLElement;
                    ghost.classList.add('cg-drag-ghost');
                    document.body.append(ghost);
                }
                ghost.style.transform = `translate(${ev.clientX - ghost.offsetWidth / 2}px, ${ev.clientY - ghost.offsetHeight / 2}px)`;
                // over the order: a mark where it'll land
                const area = orderArea.getBoundingClientRect();
                const over =
                    ev.clientX >= area.left &&
                    ev.clientX <= area.right &&
                    ev.clientY >= area.top - 24 &&
                    ev.clientY <= area.bottom + 24;
                if (!over) {
                    mark.remove();
                    return;
                }
                const rows = [...list.children].filter((r) => r !== mark);
                const below = rows.find((r) => {
                    const b = r.getBoundingClientRect();
                    return ev.clientY < b.top + b.height / 2;
                });
                if (below) list.insertBefore(mark, below);
                else list.append(mark);
                // near the panel's edges, keep scrolling
                const view = body.getBoundingClientRect();
                if (ev.clientY < view.top + 48) body.scrollTop -= 8;
                else if (ev.clientY > view.bottom - 48) body.scrollTop += 8;
            };
            const end = (ev: PointerEvent): void => {
                chip.removeEventListener('pointermove', place);
                chip.removeEventListener('pointerup', end);
                chip.removeEventListener('pointercancel', end);
                const was = ghost;
                ghost?.remove();
                // a tap, not a drag: onto the end
                if (!was) {
                    if (ev.type === 'pointerup') add(id, true);
                    return;
                }
                if (mark.isConnected) add(id, true, mark);
            };
            chip.addEventListener('pointermove', place);
            chip.addEventListener('pointerup', end);
            chip.addEventListener('pointercancel', end);
        });
    };

    let body: HTMLElement;
    const mainView = (): HTMLElement[] => [
        el('p', 'cg-pop-label', 'SECTIONS · TAP TO ADD'),
        chips,
        orderArea,
    ];

    const foot = el('div', 'cg-chooser-foot');
    const reset = button('ORIGINAL', () => {
        flip(list, () => {
            list.replaceChildren();
            for (const id of o.original) add(id, false);
        });
        sync();
    });
    const done = button(
        'DONE',
        () => {
            o.done(order());
            closeArranger();
        },
        'cg-btn cg-btn-primary',
    );
    foot.append(reset, done);

    // head and buttons stay put; only the middle scrolls
    body = el('div', 'cg-chooser-list');
    body.append(...mainView());
    box.append(head, strip, body, foot);
    for (const id of o.order) add(id, false);
    sync();

    document.body.append(shade, box);
    open = [shade, box];
    popIn(shade);
    popIn(box);
}
