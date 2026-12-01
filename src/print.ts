// Print: one sheet of letter paper, the type as big as fills it. Shrinks the type and the margins only so far that
// it still reads; past that, more pages at a size that does. A section never breaks across pages, and on one page it
// breaks across columns only when that's what makes it fit

import type { SongSource } from './ug.ts';

// letter, in CSS px
const PAPER_W = 8.5 * 96;
const PAPER_H = 11 * 96;
// a little spare so it never spills
const SPARE = 0.2 * 96;
// iOS prints inside half-inch margins of its own, with its footer in them, whatever the page asks: there the sheet
// is measured to the space left, with no margin of its own
const IOS =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const BROWSER = IOS ? 0.5 : 0;

interface Fit {
    cols: number;
    px: number;
    /** each side, in inches */
    margin: number;
    /** sections may break across columns */
    split: boolean;
}

// the type's range on one page, in px: from as big as still looks like a chord sheet down to as small as still reads
const BIGGEST = 16;
const SMALLEST = 10;
const MARGINS = IOS ? [0] : [0.5, 0.4, 0.3];
/** every way to lay out the page, each to be grown as big as it fits */
const LAYOUTS: Omit<Fit, 'px'>[] = [false, true].flatMap((split) =>
    [1, 2].flatMap((cols) => MARGINS.map((margin) => ({ cols, margin, split }))),
);
/** px a layout must win by to be worth it: sections split across columns, then narrower margins */
const cost = (f: Fit): number => (f.split ? 1 : 0) + (0.5 - f.margin) * 5;
// 10px is as small as it goes: past that, more pages at a size that reads, each section whole on one
const FALLBACK: Fit = { cols: 2, px: 12, margin: IOS ? 0 : 0.4, split: false };

function el(tag: string, className: string, text?: string): HTMLElement {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

/** the sheet's rows grouped by section: each heading and everything under it, up to the next */
function sections(sheet: DocumentFragment): HTMLElement[] {
    const parts: HTMLElement[] = [];
    let part: HTMLElement | null = null;
    for (const row of [...sheet.children]) {
        if (!part || row.classList.contains('cg-section')) {
            part = el('div', 'cg-print-part');
            parts.push(part);
        }
        part.append(row);
    }
    return parts;
}

/** order: the arrangement's short names, to read at a glance before the sheet */
export function printSong(song: SongSource, sheet: DocumentFragment, key: string, order: string[]): void {
    document.querySelector('.cg-print')?.remove();
    const page = el('div', 'cg-print cg-print-measure');
    const head = el('header', 'cg-print-head');
    head.append(el('h1', 'cg-print-title', song.title));
    const sub = [song.artist, key].filter(Boolean).join(' · ');
    if (sub) head.append(el('p', 'cg-print-sub', sub));
    if (order.length) {
        const line = el('p', 'cg-print-order');
        line.append(el('span', 'cg-print-order-label', 'ORDER'), ...order.map((t) => el('span', 'cg-print-order-tag', t)));
        head.append(line);
    }
    const body = el('div', 'cg-sheet cg-print-sheet');
    body.append(...sections(sheet));
    page.append(head, body);
    document.body.append(page);

    // lay it out at paper size on screen, off to the side
    const set = ({ cols, px, margin, split }: Fit, fixed: boolean): void => {
        page.style.setProperty('--cg-print-cols', String(cols));
        page.style.setProperty('--cg-size', `${px}px`);
        page.style.setProperty('--cg-print-margin', `${margin}in`);
        const edge = 2 * (margin + BROWSER) * 96;
        page.style.width = `${PAPER_W - edge}px`;
        body.classList.toggle('cg-print-split', split);
        body.style.height = fixed ? `${PAPER_H - edge - SPARE - head.offsetHeight}px` : '';
    };
    // overflow shows up as extra columns off to the right
    const fits = (): boolean => body.scrollWidth <= body.clientWidth + 1;
    const fitsAt = (f: Fit): boolean => {
        set(f, true);
        return fits();
    };
    /** a layout at the biggest type it fits, to a quarter px; null when not even the smallest does */
    const grow = (l: Omit<Fit, 'px'>): Fit | null => {
        if (!fitsAt({ ...l, px: SMALLEST })) return null;
        if (fitsAt({ ...l, px: BIGGEST })) return { ...l, px: BIGGEST };
        let lo = SMALLEST;
        let hi = BIGGEST;
        while (hi - lo > 0.25) {
            const mid = (lo + hi) / 2;
            if (fitsAt({ ...l, px: mid })) lo = mid;
            else hi = mid;
        }
        return { ...l, px: lo };
    };
    let fit: Fit | null = null;
    for (const l of LAYOUTS) {
        const f = grow(l);
        if (f && (!fit || f.px - cost(f) > fit.px - cost(fit))) fit = f;
    }
    if (fit) set(fit, true);
    if (!fit) set(FALLBACK, false);
    page.classList.remove('cg-print-measure');
    page.style.width = '';

    // kept until the next print: iOS fires afterprint before it renders
    window.print();
}
