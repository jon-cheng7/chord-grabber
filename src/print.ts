// Print: letter paper, the type as big as fills it but never so small it can't be read from the piano stand. One
// page if it'll go, else as few as it takes. A section never breaks across pages, and breaks across columns only
// when that fills the page better. A phone makes a PDF of the pages as a computer lays them out, to share or print as
// it is; failing that, it prints them as pictures

import { popIn, popOut } from './animate.ts';
import { pdf, type Page } from './pdf.ts';
import { toast } from './toast.ts';
import type { SongSource } from './ug.ts';

// letter, in CSS px
const PAPER_W = 8.5 * 96;
const PAPER_H = 11 * 96;
// a little spare so it never spills
const SPARE = 0.2 * 96;
// iOS prints inside half-inch margins of its own, with its footer in them, whatever the page asks
const IOS =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// a phone lays a page out its own way: there each page is drawn as on a computer, then printed as a picture
const PHONE = matchMedia('(pointer: coarse)').matches;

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
const MARGINS = [0.5, 0.4, 0.3];
/** every way to lay out the page, each to be grown as big as it fits */
const LAYOUTS: Omit<Fit, 'px'>[] = [false, true].flatMap((split) =>
    [1, 2].flatMap((cols) => MARGINS.map((margin) => ({ cols, margin, split }))),
);
/** px a layout must win by to be worth it: sections split across columns, then narrower margins */
const cost = (f: Fit): number => (f.split ? 0.5 : 0) + (0.5 - f.margin) * 5;
// a section too long for a page even on its own: pages as they fall
const FALLBACK: Fit = { cols: 2, px: SMALLEST, margin: 0.4, split: true };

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

/** the page's fonts, written into it: a picture can't fetch its own */
let fonts: Promise<string> | null = null;
const fontFaces = (): Promise<string> =>
    (fonts ??= (async (): Promise<string> => {
        const href = document.querySelector<HTMLLinkElement>('link[href*="fonts.googleapis"]')?.href;
        if (!href) return '';
        const css = await (await fetch(href)).text();
        // only the latin faces: the rest would be weight for nothing
        const faces = css.split(/(?=\/\* )/).filter((f) => /^\/\* latin(-ext)? \*\//.test(f));
        const inlined = await Promise.all(
            faces.map(async (face) => {
                const url = /url\(([^)]+)\)/.exec(face)?.[1];
                if (!url) return face;
                const blob = await (await fetch(url)).blob();
                const data = await new Promise<string>((done) => {
                    const reader = new FileReader();
                    reader.onload = () => done(String(reader.result));
                    reader.readAsDataURL(blob);
                });
                return face.replace(url, data);
            }),
        );
        return inlined.join('\n');
    })().catch(() => ''));

/** the app's own styles, as text */
const styles = (): string =>
    [...document.styleSheets]
        .flatMap((sheet) => {
            try {
                return [...sheet.cssRules].map((r) => r.cssText);
            } catch {
                // another site's sheet: the fonts come in on their own
                return [];
            }
        })
        .join('\n');

/** a page drawn as a picture at a computer's size: the same lines, wraps and columns whatever prints it */
function picture(page: HTMLElement, w: number, h: number, css: string): HTMLImageElement {
    const xhtml = new XMLSerializer().serializeToString(page);
    const svg =
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
        `<foreignObject width="${w}" height="${h}"><style><![CDATA[${css.replace(/]]>/g, ']] >')}]]></style>${xhtml}</foreignObject></svg>`;
    const img = document.createElement('img');
    img.className = 'cg-print-pic';
    img.alt = '';
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    return img;
}

/** a song ready for paper: its sheet as drawn, its key, and its order's short names, read at a glance first */
export interface Printable {
    song: SongSource;
    sheet: DocumentFragment;
    key: string;
    order: string[];
}

export function printSong(p: Printable): Promise<void> {
    return printAll([p], p.song.title);
}

/** a whole set, each song on its own pages, fitted on its own; saved as a PDF, it's named after the set */
export function printSet(name: string, songs: Printable[]): Promise<void> {
    return printAll(songs, name);
}

async function printAll(songs: Printable[], title: string): Promise<void> {
    for (const old of document.querySelectorAll('.cg-print')) old.remove();
    document.querySelector('.cg-pdf')?.remove();
    if (PHONE) toast('Making the PDF…');
    for (const p of songs) await laidOut(p);
    if (PHONE) {
        const made = await asPdf().catch(() => null);
        if (made) return offer(made, title);
    }
    // a PDF takes the page's title for its name
    const was = document.title;
    document.title = title;
    addEventListener('afterprint', () => (document.title = was), { once: true });
    // kept until the next print: iOS fires afterprint before it renders
    window.print();
}

// print resolution, dots to the inch
const DPI = 300;

/** every page drawn as a phone was given it, in a PDF of letter pages; null when a song ran past its pages and has
 *  none to draw */
async function asPdf(): Promise<Blob | null> {
    const songs = [...document.querySelectorAll('.cg-print')];
    if (songs.some((s) => !s.querySelector('.cg-print-pic'))) return null;
    const canvas = document.createElement('canvas');
    canvas.width = 8.5 * DPI;
    canvas.height = 11 * DPI;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const pages: Page[] = [];
    for (const img of document.querySelectorAll<HTMLImageElement>('.cg-print-pic')) {
        await img.decode().catch(() => undefined);
        const m = Number(img.dataset.margin ?? 0.5) * DPI;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, m, m, canvas.width - 2 * m, canvas.height - 2 * m);
        // a browser that won't let a drawn page out says so here
        const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.92));
        if (!blob) return null;
        pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height });
    }
    return pdf(pages);
}

/** the PDF made: sharing needs a fresh tap, so a button for it */
function offer(made: Blob, title: string): void {
    const file = new File([made], `${title.replace(/[\\/:*?"<>|]/g, '')}.pdf`, { type: 'application/pdf' });
    const card = document.createElement('div');
    card.className = 'cg-pdf';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'PDF ready');
    const close = (): void => popOut(card, () => card.remove());
    const text = document.createElement('p');
    text.className = 'cg-pdf-text';
    text.textContent = 'PDF ready: share it, print it or save it';
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'cg-btn cg-btn-primary';
    go.textContent = 'SHARE PDF';
    go.addEventListener('click', () => {
        close();
        if (navigator.canShare?.({ files: [file] })) {
            void navigator.share({ files: [file], title }).catch(() => undefined);
            return;
        }
        // no share sheet: it downloads instead
        const a = document.createElement('a');
        a.href = URL.createObjectURL(file);
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    });
    const shut = document.createElement('button');
    shut.type = 'button';
    shut.className = 'cg-icon';
    shut.textContent = '×';
    shut.setAttribute('aria-label', 'Close');
    shut.addEventListener('click', close);
    card.append(text, go, shut);
    document.body.append(card);
    popIn(card);
}

/** one song laid out on its pages, left in the document to print */
async function laidOut({ song, sheet, key, order }: Printable): Promise<void> {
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
        const room = PAPER_H - 2 * margin * 96 - SPARE;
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
        page.style.width = `${PAPER_W - 2 * f.margin * 96}px`;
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
    /** each laid-out page as a picture in its place, the way a computer draws it */
    const pictures = async (f: Fit): Promise<void> => {
        const edge = 2 * f.margin * 96;
        const w = PAPER_W - edge;
        const h = PAPER_H - edge;
        const css = `${styles()}\n${await fontFaces()}`;
        const sheets = [...page.querySelectorAll<HTMLElement>('.cg-print-sheet')];
        const pics = sheets.map((body, i) => {
            const one = el('div', 'cg-print');
            for (const v of ['--cg-print-cols', '--cg-size', '--cg-print-margin'])
                one.style.setProperty(v, page.style.getPropertyValue(v));
            one.style.cssText += `display:block;width:${w}px;height:${h}px;padding:0;overflow:hidden;font-family:var(--cg-sans);`;
            const copy = body.cloneNode(true) as HTMLElement;
            // on its own page: no margin over it, and the height it was laid out to
            copy.style.paddingTop = '0';
            copy.style.height = `${h - SPARE - (i === 0 ? head.offsetHeight : 0)}px`;
            if (i === 0) one.append(head.cloneNode(true));
            one.append(copy);
            const img = picture(one, w, h, css);
            img.dataset.margin = String(f.margin);
            return img;
        });
        await Promise.all(pics.map((img) => img.decode().catch(() => undefined)));
        page.replaceChildren(...pics);
        // iOS keeps its own margins round the picture; elsewhere the page's are the computer's
        if (IOS) page.style.setProperty('--cg-print-margin', '0');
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
    if (best) {
        lay(best.fit);
        if (PHONE) await pictures(best.fit);
    } else {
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
}
