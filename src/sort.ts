// Drag to reorder: a row follows the finger by its handle, the others slide a slot to make room. Nothing
// moves in the DOM until the drop. Where a list allows it, a row can also be thrown out: a copy of it floats over
// everything, free of the panel's edges; dragged far out (or, on a phone, onto the red bin that pops up at the
// foot of the screen) it wiggles, and let go there it's gone

const MS = 180;
const EASE = 'cubic-bezier(0.2, 0, 0, 1)';

const BIN_ICON =
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg>';

/** done: after the drop, with the rows in their new order. out: the row was thrown out of the list and has gone */
export function sortable(
    li: HTMLElement,
    handle: HTMLElement,
    list: HTMLElement,
    scroller: () => HTMLElement,
    done: () => void,
    out?: () => void,
): void {
    handle.addEventListener('pointerdown', (e) => {
        if (e.button > 0) return;
        e.preventDefault();
        const rows = [...list.children] as HTMLElement[];
        const from = rows.indexOf(li);
        if (from < 0) return;
        handle.setPointerCapture(e.pointerId);
        const tops = rows.map((r) => r.offsetTop);
        const slot =
            rows.length > 1
                ? (tops[1] ?? 0) - (tops[0] ?? 0)
                : li.offsetHeight;
        const startY = e.clientY;
        const startX = e.clientX;
        const startScroll = scroller().scrollTop;
        let to = from;
        let lastY = e.clientY;
        let lastX = e.clientX;
        li.classList.add('cg-dragging');
        list.classList.add('cg-sorting');

        // a list rows can be thrown out of: the row's copy in hand, fixed over the page so no edge crops it, inside a
        // list like its own so it's drawn the same; the row stays behind, unseen, holding its slot
        let ghost: HTMLElement | null = null;
        let held: HTMLElement | null = null;
        let bin: HTMLElement | null = null;
        const touch = e.pointerType === 'touch';
        const was = li.getBoundingClientRect();
        if (out) {
            ghost = document.createElement(list.tagName);
            ghost.className = `${list.className} cg-drag-ghost`;
            ghost.style.cssText = `left:${was.left}px;top:${was.top}px;width:${was.width}px`;
            held = li.cloneNode(true) as HTMLElement;
            held.style.transform = '';
            ghost.append(held);
            list.parentElement?.append(ghost);
            li.style.opacity = '0';
            // on a phone there's no room to throw it aside: a bin pops up at the foot to drop it on
            if (touch) {
                bin = document.createElement('div');
                bin.className = 'cg-drop-bin';
                // a low, wide bell rising out of the bottom edge, the bin in its crown
                bin.innerHTML = `<svg class="cg-bin-shape" viewBox="0 0 200 60" preserveAspectRatio="none" aria-hidden="true"><path d="M0 60C58 60 62 0 100 0S142 60 200 60Z"/></svg><span class="cg-bin-icon">${BIN_ICON}</span>`;
                document.body.append(bin);
            }
        }
        /** where it's let go of it's gone: on the bin on a phone, well out of the list elsewhere */
        const isAway = (): boolean => {
            if (!out) return false;
            if (bin) {
                // the bell's middle, where it stands up, not its long low tails
                const b = bin.getBoundingClientRect();
                const side = b.width * 0.22;
                return lastX > b.left + side && lastX < b.right - side && lastY > b.top - 24;
            }
            const box = list.getBoundingClientRect();
            return Math.abs(lastX - startX) > was.width * 0.35 || lastY < box.top - slot || lastY > box.bottom + slot;
        };
        let away = false;

        const place = (): void => {
            const dy = lastY - startY + scroller().scrollTop - startScroll;
            const min = -from * slot;
            const max = (rows.length - 1 - from) * slot;
            const y = Math.min(max, Math.max(min, dy));
            away = isAway();
            if (ghost) ghost.style.transform = `translate(${lastX - startX}px, ${lastY - startY}px)`;
            held?.classList.toggle('cg-drag-away', away);
            bin?.classList.toggle('cg-on', away);
            li.style.transform = `translateY(${y}px)`;
            to = away ? from : Math.round(from + y / slot);
            rows.forEach((r, i) => {
                if (r === li) return;
                let shift = 0;
                if (from < to && i > from && i <= to) shift = -slot;
                if (from > to && i < from && i >= to) shift = slot;
                r.style.transform = shift ? `translateY(${shift}px)` : '';
            });
        };
        // near the panel's edges, keep scrolling while held
        let timer = 0;
        const edge = (): void => {
            const area = scroller().getBoundingClientRect();
            const speed =
                lastY < area.top + 48
                    ? -6
                    : lastY > area.bottom - 48 && !away
                      ? 6
                      : 0;
            if (speed) {
                scroller().scrollTop += speed;
                place();
            }
            timer = requestAnimationFrame(edge);
        };
        timer = requestAnimationFrame(edge);

        const move = (ev: PointerEvent): void => {
            lastY = ev.clientY;
            lastX = ev.clientX;
            place();
        };
        /** the copy and the bin put away, the row seen again */
        const tidy = (): void => {
            ghost?.remove();
            if (bin) {
                const b = bin;
                b.classList.add('cg-off');
                setTimeout(() => b.remove(), 240);
            }
            li.style.opacity = '';
        };
        const end = (): void => {
            cancelAnimationFrame(timer);
            handle.removeEventListener('pointermove', move);
            handle.removeEventListener('pointerup', end);
            handle.removeEventListener('pointercancel', end);
            if (away && out && ghost) {
                // let go there: it shrinks away and the list closes up after it
                const run = ghost.animate(
                    [
                        { transform: ghost.style.transform, opacity: 1 },
                        { transform: `${ghost.style.transform} scale(0.6)`, opacity: 0 },
                    ],
                    { duration: MS, easing: EASE, fill: 'forwards' },
                );
                const gone = (): void => {
                    tidy();
                    li.style.opacity = '0';
                    list.classList.remove('cg-sorting');
                    for (const r of rows) r.style.transform = '';
                    out();
                };
                run.addEventListener('finish', gone);
                run.addEventListener('cancel', gone);
                return;
            }
            const settle = (): void => {
                // reorder for real, then drop the offsets without a jump
                tidy();
                list.classList.remove('cg-sorting');
                for (const r of rows) r.style.transform = '';
                const target = rows[to];
                if (to !== from && target)
                    if (to > from) target.after(li);
                    else target.before(li);
                li.classList.remove('cg-dragging');
                done();
            };
            const y = (to - from) * slot;
            const run = li.animate(
                [
                    { transform: li.style.transform || 'none' },
                    { transform: `translateY(${y}px)` },
                ],
                { duration: MS, easing: EASE },
            );
            li.style.transform = `translateY(${y}px)`;
            // the copy in hand glides down into the row's new place
            if (ghost) {
                // its slot, moved by the drop and by however far the panel scrolled meanwhile
                const at = `translate(0px, ${y - (scroller().scrollTop - startScroll)}px)`;
                ghost.animate([{ transform: ghost.style.transform }, { transform: at }], {
                    duration: MS,
                    easing: EASE,
                    fill: 'forwards',
                });
            }
            run.addEventListener('finish', settle);
            run.addEventListener('cancel', settle);
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', end);
        handle.addEventListener('pointercancel', end);
    });
}
