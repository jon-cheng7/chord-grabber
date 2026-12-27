// Auto-scroll: the song glides up at its tempo. Every line of words or chords is taken as one progression of four
// bars, however many chords it has, and reaches its place a third of the way down on its bar; headings and gaps
// pass in the glide between. A finger, a wheel or a fling takes the page over; once it's let go and still, the
// glide carries on from there

import type { Meter } from './groove.ts';

// a line, as a progression
const BARS = 4;
// the line being played sits this far down the screen
const AT = 1 / 3;
// a page still this long after a hand let it go is the hand done
const SETTLE_MS = 250;

/** beats counted in a bar of each time, the way its tempo's counted */
const BEATS: Record<Meter, number> = { '4/4': 4, '3/4': 3, '6/8': 2, '12/8': 4 };

export interface Scroller {
    stop: () => void;
    /** a new tempo, taken up where the song's got to */
    tempo: (bpm: number) => void;
}

/** from wherever the page is, the sheet's lines glide past at tempo; done: it reached the last line, or was stopped */
export function autoScroll(sheet: HTMLElement, bpm: number, meter: Meter, done: () => void): Scroller {
    const root = document.documentElement;
    // seconds a line takes at this tempo
    const per = (n: number): number => (BARS * BEATS[meter] * 60) / n;
    let each = per(bpm);
    // where the page sits with each line in its place; measured again when the page changes shape
    let marks: number[] = [];
    const measure = (): void => {
        // the window's steady height: a phone's address bar coming and going doesn't move the lines
        const tall = root.clientHeight;
        marks = [...sheet.querySelectorAll<HTMLElement>('.cg-line, .cg-tab')].map(
            (l) => l.getBoundingClientRect().top + scrollY - tall * AT,
        );
    };
    measure();
    const end = (): number => Math.max(0, marks.length - 1) * each;
    const most = (): number => Math.max(0, root.scrollHeight - root.clientHeight);
    /** where the page is t seconds in, as far as it can go */
    const place = (t: number): number => {
        const k = Math.min(Math.floor(t / each), marks.length - 1);
        const a = marks[k] ?? 0;
        const b = marks[k + 1] ?? a;
        return Math.min(most(), Math.max(0, a + (b - a) * Math.min(1, t / each - k)));
    };
    /** how far in the song is with the page here */
    const timeAt = (y: number): number => {
        for (let k = 0; k < marks.length - 1; k++) {
            const a = marks[k]!;
            const b = marks[k + 1]!;
            if (y < b) return (k + Math.max(0, (y - a) / (b - a || 1))) * each;
        }
        return end();
    };

    let t = timeAt(scrollY);
    // from the top: the first line settles in place before the glide sets off
    const first = scrollY < (marks[0] ?? 0) - 3;
    if (first) scrollTo({ top: place(0), behavior: 'smooth' });
    let want = place(t);
    let last = 0;
    let frame = 0;

    // a hand on the page: nothing glides till it's let go and the page is still
    let touching = false;
    let held = false;
    let still = 0;
    const settle = (): void => {
        clearTimeout(still);
        still = window.setTimeout(() => {
            if (touching) return;
            held = false;
            t = timeAt(scrollY);
            want = place(t);
        }, SETTLE_MS);
    };
    const hold = (): void => {
        held = true;
        settle();
    };
    // a finger on the bar at the foot (setting the tempo) isn't one on the page
    const down = (e: Event): void => {
        if ((e.target as Element | null)?.closest?.('.cg-stepbar')) return;
        touching = true;
        held = true;
    };
    const up = (): void => {
        touching = false;
        settle();
    };
    // a fling coasting on, or a wheel's smooth scroll still going: wait it out
    const moved = (): void => {
        if (held) settle();
    };
    const reshape = (): void => {
        measure();
        t = Math.min(t, end());
    };

    const tick = (now: number): void => {
        if (!held) {
            // a page that moved without a hand on it (a scrollbar, a key) sets where the song has got to
            if (last && Math.abs(scrollY - Math.round(want)) > 3) t = timeAt(scrollY);
            else if (last) t += (now - last) / 1000;
            if (t >= end()) return stop();
            want = place(t);
            scrollTo({ top: want, behavior: 'instant' });
        }
        last = now;
        frame = requestAnimationFrame(tick);
    };
    const wait = window.setTimeout(() => (frame = requestAnimationFrame(tick)), first ? 600 : 0);
    const on: [string, (e: Event) => void][] = [
        ['touchstart', down],
        ['touchend', up],
        ['touchcancel', up],
        ['wheel', hold],
        ['scroll', moved],
        ['resize', reshape],
        ['pagehide', () => stop()],
    ];
    for (const [type, f] of on) addEventListener(type, f, { passive: true });
    function stop(): void {
        clearTimeout(wait);
        clearTimeout(still);
        cancelAnimationFrame(frame);
        for (const [type, f] of on) removeEventListener(type, f);
        done();
    }
    return {
        stop,
        tempo: (n) => {
            const next = per(n);
            // the same place in the song, its time scaled to the new pace
            t *= next / each;
            each = next;
        },
    };
}
