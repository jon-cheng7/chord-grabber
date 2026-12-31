// The phone remote: a slideshow opens a room on the go-between and shows its QR; one phone that scans it gets big
// back and next buttons, blackout, and the set's parts to jump to. Both ends reconnect on their own, until the
// show ends the room

const SERVER = 'wss://charts-remote.joncheng.ca';
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';

/** where the show is, as the phone draws it */
export interface ShowState {
    kind: 'show';
    name: string;
    at: number;
    count: number;
    black: boolean;
    /** the songs in order, a mashup's songs apart, each with its parts' first slides */
    songs: { title: string; parts: { name: string; at: number }[] }[];
}

/** what a phone asks of the show */
export type Ask = { kind: 'next' } | { kind: 'back' } | { kind: 'black' } | { kind: 'go'; at: number };

/** what the room says itself: a phone came or went, the show is over, or another phone has it */
export type Said = { kind: 'phone'; on: boolean } | { kind: 'end' } | { kind: 'taken' };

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

/** a fresh room name */
export const roomCode = (): string =>
    Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => LETTERS[n % LETTERS.length]).join('');

/** the page a phone opens for a room; in dev, the laptop's network address, as localhost on a phone is the phone */
export function remoteLink(code: string): string {
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    const host = local && __LAN__ ? `${location.protocol}//${__LAN__}${location.port ? `:${location.port}` : ''}` : location.origin;
    return `${host}${location.pathname}#remote=${code}`;
}

interface Line {
    send: (message: unknown) => void;
    close: () => void;
}

/** a socket to a room that comes back after a drop; the show's last word is sent again on return, a phone's tap never */
function line(code: string, as: 'show' | 'remote', hear: (message: unknown) => void, state: (on: boolean) => void, query = ''): Line {
    let ws: WebSocket | null = null;
    let wait = 500;
    let timer = 0;
    let done = false;
    let last: string | null = null;
    const open = (): void => {
        if (done) return;
        ws = new WebSocket(`${SERVER}/room/${code}?as=${as}${query}`);
        ws.addEventListener('open', () => {
            wait = 500;
            state(true);
            if (last && as === 'show') ws?.send(last);
        });
        ws.addEventListener('message', (e) => {
            try {
                hear(JSON.parse(String(e.data)));
            } catch {
                // not ours
            }
        });
        ws.addEventListener('close', () => {
            state(false);
            if (done) return;
            timer = window.setTimeout(open, wait);
            wait = Math.min(wait * 2, 8000);
        });
    };
    // a phone wakes with its socket long gone
    const back = (): void => {
        if (document.visibilityState === 'visible' && ws?.readyState !== WebSocket.OPEN && ws?.readyState !== WebSocket.CONNECTING) {
            clearTimeout(timer);
            open();
        }
    };
    document.addEventListener('visibilitychange', back);
    open();
    return {
        send: (message) => {
            last = JSON.stringify(message);
            if (ws?.readyState === WebSocket.OPEN) ws.send(last);
        },
        close: () => {
            done = true;
            clearTimeout(timer);
            document.removeEventListener('visibilitychange', back);
            ws?.close();
        },
    };
}

/** the slideshow's end: what the phone asks, and what the room says, comes to hear */
export function hostRemote(code: string, hear: (word: Ask | Said) => void): Line {
    return line(code, 'show', (m) => hear(m as Ask | Said), () => undefined);
}

/** this phone's name to the room, kept, so it gets its place back after sleep */
function phoneId(): string {
    let id = localStorage.getItem('cg-phone');
    if (!id) {
        id = roomCode() + roomCode();
        localStorage.setItem('cg-phone', id);
    }
    return id;
}

/** the phone's page for a room */
export function renderRemote(app: HTMLElement, code: string): void {
    app.dataset.view = 'remote';
    const root = el('div', 'cg-remote');
    const head = el('div', 'cg-remote-head');
    const name = el('p', 'cg-remote-name', 'Connecting…');
    const place = el('p', 'cg-remote-place');
    head.append(name, place);
    const list = el('div', 'cg-remote-parts');
    let state: ShowState | null = null;
    const ask = (a: Ask): void => {
        navigator.vibrate?.(10);
        link.send(a);
    };
    // a press shows at once, before the show answers
    root.addEventListener('pointerdown', (e) => {
        const b = (e.target as Element).closest('button');
        if (!b) return;
        b.classList.remove('cg-remote-hit');
        void b.offsetWidth;
        b.classList.add('cg-remote-hit');
    });
    const black = button(
        'Blackout',
        () => {
            if (state) {
                state = { ...state, black: !state.black };
                draw();
            }
            ask({ kind: 'black' });
        },
        'cg-remote-black',
    );
    const pads = el('div', 'cg-remote-pads');
    pads.append(button('‹', () => ask({ kind: 'back' }), 'cg-remote-pad'), button('›', () => ask({ kind: 'next' }), 'cg-remote-pad cg-remote-next'));
    pads.firstElementChild!.setAttribute('aria-label', 'Back');
    pads.lastElementChild!.setAttribute('aria-label', 'Next');
    root.append(head, list, black, pads);
    app.replaceChildren(root);

    const draw = (): void => {
        if (!state) return;
        const s = state;
        name.textContent = s.name;
        place.textContent = `${s.at + 1} / ${s.count}`;
        black.classList.toggle('cg-on', s.black);
        black.setAttribute('aria-pressed', String(s.black));
        // the part playing: the last whose first slide is at or before this one
        const all = s.songs.flatMap((song) => song.parts);
        const now = all.filter((p) => p.at <= s.at).pop();
        list.replaceChildren(
            ...s.songs.map((song) => {
                const group = el('div', 'cg-remote-song');
                group.append(el('p', 'cg-remote-title', song.title));
                const row = el('div', 'cg-remote-row');
                row.append(
                    ...song.parts.map((p) => {
                        const b = button(
                            p.name,
                            () => {
                                state = { ...s, at: p.at, black: false };
                                draw();
                                ask({ kind: 'go', at: p.at });
                            },
                            'cg-remote-part',
                        );
                        if (p === now) b.classList.add('cg-on');
                        return b;
                    }),
                );
                group.append(row);
                return group;
            }),
        );
    };
    /** the page once there's nothing to drive: why, and the way back to Charts */
    const over = (why: string): void => {
        link.close();
        const end = el('div', 'cg-remote cg-remote-over');
        const home = el('a', 'cg-btn cg-btn-primary', 'Open Charts');
        home.href = `${location.origin}${location.pathname}`;
        end.append(el('p', 'cg-remote-why', why), home);
        app.replaceChildren(end);
    };
    const link = line(
        code,
        'remote',
        (m) => {
            const kind = (m as ShowState | Said).kind;
            if (kind === 'end') return over('The slideshow has ended.');
            if (kind === 'taken') return over('Another phone is already the remote.');
            if (kind !== 'show') return;
            state = m as ShowState;
            draw();
        },
        (on) => {
            if (!on) name.textContent = 'Reconnecting…';
            else if (state) draw();
            else name.textContent = 'Waiting for the slideshow…';
        },
        `&id=${phoneId()}`,
    );
    // leaving the page hangs up
    const leave = (): void => {
        if (location.hash.startsWith('#remote=')) return;
        link.close();
        removeEventListener('hashchange', leave);
    };
    addEventListener('hashchange', leave);
}
