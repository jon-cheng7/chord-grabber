// Drag to reorder: a row follows the finger by its handle, the others slide a slot to make room. Nothing
// moves in the DOM until the drop

const MS = 180;
const EASE = 'cubic-bezier(0.2, 0, 0, 1)';

/** done: after the drop, with the rows in their new order */
export function sortable(
    li: HTMLElement,
    handle: HTMLElement,
    list: HTMLElement,
    scroller: () => HTMLElement,
    done: () => void,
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
        const startScroll = scroller().scrollTop;
        let to = from;
        let lastY = e.clientY;
        li.classList.add('cg-dragging');
        list.classList.add('cg-sorting');

        const place = (): void => {
            const dy = lastY - startY + scroller().scrollTop - startScroll;
            const min = -from * slot;
            const max = (rows.length - 1 - from) * slot;
            const y = Math.min(max, Math.max(min, dy));
            li.style.transform = `translateY(${y}px)`;
            to = Math.round(from + y / slot);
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
                    : lastY > area.bottom - 48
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
            place();
        };
        const end = (): void => {
            cancelAnimationFrame(timer);
            handle.removeEventListener('pointermove', move);
            handle.removeEventListener('pointerup', end);
            handle.removeEventListener('pointercancel', end);
            const settle = (): void => {
                // reorder for real, then drop the offsets without a jump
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
            run.addEventListener('finish', settle);
            run.addEventListener('cancel', settle);
        };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', end);
        handle.addEventListener('pointercancel', end);
    });
}
