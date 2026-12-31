// Home: what it is, the Shortcut setup, paste, the library

import { smoothDetails } from './animate.ts';
import { parseSheet } from './parse.ts';
import { renderSheet } from './render.ts';
import { MAC, bookmarkletHref, browser, type Browser } from './bookmarklet.ts';
import { library } from './library.ts';
import { connected } from './store.ts';

export interface HomeActions {
    /** blocked: no clipboard access here, e.g. plain http */
    pasteClipboard(): Promise<'loaded' | 'empty' | 'blocked'>;
    showText(text: string): boolean;
}

/** iCloud link to the iPhone Shortcut */
export const SHORTCUT_URL =
    'https://www.icloud.com/shortcuts/d8fa793b0ee547b8b42e9c1607a9e53e';

/** Dev shortcut URL */
// export const SHORTCUT_URL =
//     'https://www.icloud.com/shortcuts/75275afaee72489b956b9ee887c6bf76';

const SAMPLE =
    'Am            F         C\nAny chord sheet, made your own';

const IOS =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    // iPadOS reports as a Mac
    (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1);
const ANDROID = /Android/.test(navigator.userAgent);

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

function hero(): HTMLElement {
    const section = el('header', 'cg-hero');
    section.append(el('p', 'cg-brand', 'CHARTS'));
    section.append(
        el('h1', 'cg-hero-title', 'Chord sheets, your way.'),
    );
    const demo = el('div', 'cg-hero-demo cg-sheet');
    demo.append(renderSheet(parseSheet(SAMPLE)));
    section.append(demo);
    return section;
}

function steps(items: [string, string][], from = 1): HTMLElement {
    const list = el('ol', 'cg-steps');
    items.forEach(([title, detail], i) => {
        const li = el('li', 'cg-step');
        li.append(el('span', 'cg-step-n', String(i + from)));
        const body = el('div', 'cg-step-body');
        body.append(el('strong', 'cg-step-title', title));
        if (detail) body.append(el('span', 'cg-step-detail', detail));
        li.append(body);
        list.append(li);
    });
    return list;
}

const HOW: [string, string][] = [
    ['Find the song in Safari', ''],
    ['Share it to Charts', 'Share button → Charts in the list.'],
    ['Tap LOAD SONG here', 'iOS asks once more: tap Paste.'],
];

function setup(): HTMLElement {
    const card = el('section', 'cg-card cg-setup');
    card.append(el('span', 'cg-badge', 'REQUIRED · ONE-TIME SETUP'));
    card.append(el('h2', 'cg-card-title', 'Add the Shortcut'));
    card.append(
        el(
            'p',
            'cg-card-text',
            'Songs reach this page through a Shortcut in Safari’s share button. Without it there’s no way in except pasting by hand.',
        ),
    );
    if (SHORTCUT_URL) {
        const add = el(
            'a',
            'cg-btn cg-btn-primary cg-btn-wide',
            'ADD SHORTCUT',
        );
        add.href = SHORTCUT_URL;
        card.append(add);
        card.append(
            el(
                'p',
                'cg-card-note',
                'Opens the Shortcuts app. Tap Add Shortcut, then come back.',
            ),
        );
    } else {
        card.append(
            el('p', 'cg-card-note', 'The Shortcut link isn’t published yet.'),
        );
    }
    card.append(el('h3', 'cg-label', 'THEN, EVERY TIME'));
    card.append(steps(HOW));
    return card;
}

function ready(): HTMLElement {
    const card = el('section', 'cg-card cg-ready');
    const head = el('div', 'cg-ready-head');
    head.append(
        el('span', 'cg-dot'),
        el('span', 'cg-label', 'SHORTCUT CONNECTED'),
    );
    card.append(head);
    card.append(steps(HOW));
    if (SHORTCUT_URL) {
        const again = el('details', 'cg-fallback');
        again.append(el('summary', 'cg-link', 'Lost the Shortcut?'));
        const add = el(
            'a',
            'cg-btn cg-btn-primary cg-btn-wide',
            'ADD SHORTCUT',
        );
        add.href = SHORTCUT_URL;
        again.append(
            el(
                'p',
                'cg-card-note',
                'Delete the old one first if it’s still there. This one has the latest version.',
            ),
            add,
        );
        card.append(again);
    }
    return card;
}

/** the code copied, for a bookmark made by hand */
function copyCode(primary = false): HTMLButtonElement {
    const copy = button('COPY CODE', () => {
        const code = bookmarkletHref();
        // the clipboard API is only on https and localhost; a selected box copies anywhere
        const old = (): boolean => {
            const box = el('textarea', '');
            box.value = code;
            box.setAttribute('readonly', '');
            box.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
            document.body.append(box);
            box.select();
            box.setSelectionRange(0, code.length);
            const done = document.execCommand('copy');
            box.remove();
            return done;
        };
        const said = (done: boolean): void => {
            copy.textContent = done ? 'COPIED' : 'COPY FAILED';
        };
        if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(code).then(() => said(true), () => said(old()));
        else said(old());
    });
    if (primary) copy.classList.add('cg-btn-primary');
    return copy;
}

/** Chrome's own install offer, kept for the INSTALL button; null until Chrome makes it, or once used */
let offer: (Event & { prompt: () => Promise<void> }) | null = null;
addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    offer = e as typeof offer;
    document.querySelector<HTMLElement>('.cg-install')?.removeAttribute('hidden');
});

const installed = (): boolean => matchMedia('(display-mode: standalone)').matches;

/** Android: Charts installed as an app is in the share menu; a shared page comes here by its address */
function android(): HTMLElement {
    const card = el('section', installed() || connected() ? 'cg-card' : 'cg-card cg-setup');
    if (installed() || connected()) {
        const head = el('div', 'cg-ready-head');
        head.append(el('span', 'cg-dot'), el('span', 'cg-label', installed() ? 'INSTALLED' : 'SHARE CONNECTED'));
        card.append(head);
    } else {
        card.append(el('span', 'cg-badge', 'REQUIRED · ONE-TIME SETUP'));
        card.append(el('h2', 'cg-card-title', 'Install Charts'));
        card.append(
            el(
                'p',
                'cg-card-text',
                'Installed, Charts is in your phone’s Share menu. Share a chord page to it and the song opens here.',
            ),
        );
        const install = button('INSTALL', () => {
            void offer?.prompt();
            offer = null;
            install.hidden = true;
        }, 'cg-btn cg-btn-primary cg-install');
        install.hidden = !offer;
        card.append(steps([['Install it', 'Tap INSTALL, or in Chrome: ⋮ → Add to Home screen → Install.']]), install);
        card.append(el('h3', 'cg-label', 'THEN, EVERY TIME'));
    }
    card.append(
        steps([
            ['Open the song’s chord page', 'In Chrome, or the Ultimate Guitar app.'],
            ['Share it to Charts', 'Share → Charts. It may be under More the first time.'],
            ['It opens here', 'The page is fetched for you, then the song loads.'],
        ]),
    );
    return card;
}

const BAR: Record<Browser, string> = {
    chrome: 'bookmarks bar',
    edge: 'favorites bar',
    firefox: 'bookmarks toolbar',
    safari: 'Favorites Bar',
    opera: 'bookmarks bar',
    other: 'bookmarks bar',
};

const KEYS = MAC ? '⌘ Shift B' : 'Ctrl Shift B';

function showBar(b: Browser): string {
    if (b === 'opera')
        return 'Show the bookmarks bar: Settings → Browser → Show bookmarks bar.';
    if (b === 'other')
        return 'Show your bookmarks bar from the browser’s View or Bookmarks menu.';
    return `Show your ${BAR[b]}: press ${KEYS}.`;
}

const BLOCKED: Partial<Record<Browser, string>> = {
    firefox:
        'If Firefox says it blocked a pop-up, click Allow in the bar at the top of the chord page.',
    safari: 'If nothing opens, go to Safari → Settings → Websites → Pop-up Windows and allow the chord site.',
};

/** the bar steps, the button to drag, and the copy fallback */
function install(b: Browser): HTMLElement[] {
    const mark = el('a', 'cg-bookmark', '♪ Charts');
    mark.href = bookmarkletHref();
    mark.draggable = true;
    mark.addEventListener('click', (e) => {
        // only useful once it's in the bookmarks bar
        e.preventDefault();
        mark.textContent = 'Drag me, don’t click me';
        window.setTimeout(() => (mark.textContent = '♪ Charts'), 1800);
    });
    return [
        steps([
            [showBar(b), ''],
            [`Drag this button onto the ${BAR[b]}:`, ''],
        ]),
        mark,
        copyFallback(),
    ];
}

function computer(): HTMLElement {
    const b = browser();
    const card = el('section', connected() ? 'cg-card' : 'cg-card cg-setup');
    if (connected()) {
        const head = el('div', 'cg-ready-head');
        head.append(
            el('span', 'cg-dot'),
            el('span', 'cg-label', 'BOOKMARK CONNECTED'),
        );
        card.append(head);
    } else {
        card.append(el('span', 'cg-badge', 'REQUIRED · ONE-TIME SETUP'));
        card.append(el('h2', 'cg-card-title', 'Add the bookmark'));
        card.append(
            el(
                'p',
                'cg-card-text',
                'Songs reach this page through a bookmark you click on the chord site. It reads the song from that page and opens it here.',
            ),
        );
        card.append(...install(b));
        card.append(el('h3', 'cg-label', 'THEN, EVERY TIME'));
    }
    card.append(
        steps([
            ['Open the song’s chord page', 'Most chord sites work.'],
            [`Click Charts in your ${BAR[b]}`, BLOCKED[b] ?? ''],
            [
                'It opens here in a new tab',
                'If it asks, click LOAD SONG and allow paste.',
            ],
        ]),
    );
    if (connected()) {
        const again = el('details', 'cg-fallback');
        again.append(el('summary', 'cg-link', 'Lost the bookmark?'));
        again.append(
            el(
                'p',
                'cg-card-note',
                'Delete the old one first if it’s still there. This one has the latest version.',
            ),
            ...install(b),
        );
        card.append(again);
    }
    return card;
}

/** can't drag: copy the code into a hand-made bookmark */
function copyFallback(): HTMLElement {
    const box = el('details', 'cg-fallback');
    box.append(el('summary', 'cg-link', 'Can’t drag it?'));
    box.append(
        steps([
            [
                MAC
                    ? 'Bookmark any page with ⌘ D'
                    : 'Bookmark any page with Ctrl D',
                '',
            ],
            ['Edit that bookmark', 'Name it Charts.'],
            ['Paste the code as its URL', ''],
        ]),
    );
    box.append(copyCode());
    return box;
}

function paste(actions: HomeActions, open: boolean): HTMLElement {
    const box = el('details', 'cg-card cg-paste');
    box.open = open;
    box.append(el('summary', 'cg-paste-summary', 'Paste a sheet by hand'));
    const area = el('textarea', 'cg-paste-area');
    area.placeholder = 'Chords over lyrics, or [ch] markup';
    area.rows = 6;
    area.spellcheck = false;
    area.autocapitalize = 'off';
    const row = el('div', 'cg-paste-actions');
    const clip = button('CLIPBOARD', () => {
        void actions.pasteClipboard().then((got) => {
            if (got !== 'loaded') area.focus();
        });
    });
    const show = button('SHOW', () => {
        if (!actions.showText(area.value)) area.focus();
    });
    show.classList.add('cg-btn-primary');
    row.append(clip, show);
    box.append(area, row);
    return box;
}

/** bookmarklet handoff in progress */
export function renderReceiving(root: HTMLElement): void {
    const card = el('section', 'cg-load');
    card.append(el('p', 'cg-brand', 'CHARTS'));
    card.append(el('h1', 'cg-load-title', 'Fetching the song…'));
    root.replaceChildren(card);
}

export function renderHome(
    root: HTMLElement,
    actions: HomeActions,
    notice?: string,
    fresh?: Set<string>,
): void {
    root.replaceChildren(hero());
    if (notice) root.append(el('p', 'cg-notice', notice));
    if (IOS) root.append(connected() ? ready() : setup());
    else root.append(ANDROID ? android() : computer());
    root.append(paste(actions, !IOS && !ANDROID));
    root.append(library(fresh));
    smoothDetails(root);
}

/** the Shortcut or bookmarklet opened us: one big tap to read the clipboard */
export function renderLoad(root: HTMLElement, actions: HomeActions): void {
    const card = el('section', 'cg-load');
    card.append(el('p', 'cg-brand', 'CHARTS'));
    card.append(el('h1', 'cg-load-title', 'Your song is ready'));
    const hint = el(
        'p',
        'cg-card-note',
        IOS
            ? 'iOS will ask once more: tap Paste.'
            : 'Your browser may ask to allow paste.',
    );
    // long-press paste works where the clipboard API doesn't
    const box = el('textarea', 'cg-paste-area cg-load-paste');
    box.placeholder = IOS ? 'Tap and hold here, then Paste' : 'Paste here';
    box.rows = 3;
    box.addEventListener('paste', (e) => {
        const text = e.clipboardData?.getData('text') ?? '';
        e.preventDefault();
        if (!actions.showText(text))
            hint.textContent =
                'Nothing usable on the clipboard. Try again from the chord page.';
    });
    const manual = (): void => {
        go.replaceWith(box);
        hint.textContent = 'This page can’t read the clipboard itself.';
        box.focus();
    };
    const go = button(
        'LOAD SONG',
        () => {
            void actions.pasteClipboard().then((got) => {
                if (got === 'blocked') manual();
                else if (got === 'empty')
                    hint.textContent =
                        'Nothing usable on the clipboard. Try again from the chord page.';
            });
        },
        'cg-btn cg-btn-primary cg-btn-big',
    );
    const home = el('a', 'cg-link', 'Back to Charts');
    home.href = '#';
    card.append(go, hint, home);
    root.replaceChildren(card);
    if (!navigator.clipboard?.readText) manual();
}
