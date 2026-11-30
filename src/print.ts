// Print: everything it can do to fit one sheet of letter paper, shrinking the type and the margins only so far that it
// still reads; past that, more pages at a size that does. A section never breaks across pages, and on one page it
// breaks across columns only when that's what makes it fit

import type { SongSource } from './ug.ts';

// letter, in CSS px
const PAPER_W = 8.5 * 96;
const PAPER_H = 11 * 96;
// a little spare so it never spills
const SPARE = 0.2 * 96;

interface Fit {
    cols: number;
    px: number;
    /** each side, in inches */
    margin: number;
    /** sections may break across columns */
    split: boolean;
}

// biggest type first; at each size one column, then two, narrower margins, and only then sections split across columns
const SIZES = [15, 14, 13, 12, 11, 10];
const MARGINS = [0.5, 0.4, 0.3];
const TRIES: Fit[] = SIZES.flatMap((px) =>
    [false, true].flatMap((split) =>
        [1, 2].flatMap((cols) => MARGINS.map((margin) => ({ cols, px, margin, split }))),
    ),
);
// 10px is as small as it goes: past that, more pages at a size that reads, each section whole on one
const FALLBACK: Fit = { cols: 2, px: 12, margin: 0.4, split: false };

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

export function printSong(song: SongSource, sheet: DocumentFragment, key: string): void {
    document.querySelector('.cg-print')?.remove();
    const page = el('div', 'cg-print cg-print-measure');
    const head = el('header', 'cg-print-head');
    head.append(el('h1', 'cg-print-title', song.title));
    const sub = [song.artist, key].filter(Boolean).join(' · ');
    if (sub) head.append(el('p', 'cg-print-sub', sub));
    const body = el('div', 'cg-sheet cg-print-sheet');
    body.append(...sections(sheet));
    page.append(head, body);
    document.body.append(page);

    // lay it out at paper size on screen, off to the side
    const set = ({ cols, px, margin, split }: Fit, fixed: boolean): void => {
        page.style.setProperty('--cg-print-cols', String(cols));
        page.style.setProperty('--cg-size', `${px}px`);
        page.style.setProperty('--cg-print-margin', `${margin}in`);
        page.style.width = `${PAPER_W - 2 * margin * 96}px`;
        body.classList.toggle('cg-print-split', split);
        body.style.height = fixed ? `${PAPER_H - 2 * margin * 96 - SPARE - head.offsetHeight}px` : '';
    };
    // overflow shows up as extra columns off to the right
    const fits = (): boolean => body.scrollWidth <= body.clientWidth + 1;
    const fit = TRIES.find((t) => {
        set(t, true);
        return fits();
    });
    if (!fit) set(FALLBACK, false);
    page.classList.remove('cg-print-measure');
    page.style.width = '';

    // kept until the next print: iOS fires afterprint before it renders
    window.print();
}
