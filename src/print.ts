// Print: letter paper, the type as big as fills it but never so small it can't be read from the piano stand. One
// page if it'll go, else as few as it takes. A section never breaks across pages, and breaks across columns only
// when that fills the page better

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

// the type's range, in px: from as big as still looks like a chord sheet down to as small as reads at arm's length
const BIGGEST = 16;
const SMALLEST = 12;
const MARGINS = IOS ? [0] : [0.5, 0.4, 0.3];
/** every way to lay out the page, each to be grown as big as it fits */
const LAYOUTS: Omit<Fit, 'px'>[] = [false, true].flatMap((split) =>
    [1, 2].flatMap((cols) => MARGINS.map((margin) => ({ cols, margin, split }))),
);
/** px a layout must win by to be worth it: sections split across columns, then narrower margins */
const cost = (f: Fit): number => (f.split ? 0.5 : 0) + (0.5 - f.margin) * 5;
// a section too long for a page even on its own: pages as they fall
const FALLBACK: Fit = { cols: 2, px: SMALLEST, margin: IOS ? 0 : 0.4, split: true };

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
        // the endings line stays with the section it's under
        if (!part || (row.classList.contains('cg-section') && !row.classList.contains('cg-endings'))) {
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
    const parts = sections(sheet);
    page.append(head);
    document.body.append(page);

    /** a page's sheet, as tall as the paper leaves it; the first shares its page with the title */
    const sheetFor = ({ margin, split }: Fit, first: boolean): HTMLElement => {
        const body = el('div', 'cg-sheet cg-print-sheet');
        body.classList.toggle('cg-print-split', split);
        const room = PAPER_H - 2 * (margin + BROWSER) * 96 - SPARE;
        // later pages carry their own top margin, inside their height
        body.style.height = `${first ? room - head.offsetHeight : room + margin * 96}px`;
        page.append(body);
        return body;
    };
    // overflow shows up as extra columns off to the right
    const fits = (body: HTMLElement): boolean => body.scrollWidth <= body.clientWidth + 1;
    /** laid out at paper size on screen, off to the side: sections onto a page till one won't go, then the next */
    const lay = (f: Fit): { pages: number; ok: boolean } => {
        page.style.setProperty('--cg-print-cols', String(f.cols));
        page.style.setProperty('--cg-size', `${f.px}px`);
        page.style.setProperty('--cg-print-margin', `${f.margin}in`);
        page.style.width = `${PAPER_W - 2 * (f.margin + BROWSER) * 96}px`;
        for (const old of page.querySelectorAll('.cg-print-sheet')) old.remove();
        let body = sheetFor(f, true);
        let ok = true;
        for (const part of parts) {
            body.append(part);
            if (fits(body)) continue;
            if (body.children.length > 1) {
                part.remove();
                body = sheetFor(f, false);
                body.append(part);
            }
            if (!fits(body)) ok = false;
        }
        return { pages: page.querySelectorAll('.cg-print-sheet').length, ok };
    };
    /** a layout on as few pages as it can take, at the biggest type that keeps it to them; null when a section
     *  won't fit a page even alone */
    const grow = (l: Omit<Fit, 'px'>): { fit: Fit; pages: number } | null => {
        const least = lay({ ...l, px: SMALLEST });
        if (!least.ok) return null;
        const holds = (px: number): boolean => {
            const at = lay({ ...l, px });
            return at.ok && at.pages <= least.pages;
        };
        if (holds(BIGGEST)) return { fit: { ...l, px: BIGGEST }, pages: least.pages };
        let lo = SMALLEST;
        let hi = BIGGEST;
        while (hi - lo > 0.25) {
            const mid = (lo + hi) / 2;
            if (holds(mid)) lo = mid;
            else hi = mid;
        }
        return { fit: { ...l, px: lo }, pages: least.pages };
    };
    // fewest pages first, then the biggest type
    let best: { fit: Fit; pages: number } | null = null;
    for (const l of LAYOUTS) {
        const g = grow(l);
        if (
            g &&
            (!best ||
                g.pages < best.pages ||
                (g.pages === best.pages && g.fit.px - cost(g.fit) > best.fit.px - cost(best.fit)))
        )
            best = g;
    }
    if (best) lay(best.fit);
    else {
        lay(FALLBACK);
        // one sheet, let run over as many pages as it needs
        const all = page.querySelectorAll<HTMLElement>('.cg-print-sheet');
        const first = all[0];
        if (first) {
            for (const other of [...all].slice(1)) {
                first.append(...other.children);
                other.remove();
            }
            first.style.height = '';
        }
    }
    page.classList.remove('cg-print-measure');
    page.style.width = '';

    // kept until the next print: iOS fires afterprint before it renders
    window.print();
}
