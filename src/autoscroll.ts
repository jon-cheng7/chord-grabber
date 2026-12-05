// Auto-scroll: the song glides up at one steady speed, worked out from its tempo. Every line of words or chords is
// taken as one progression of four bars, however many chords it has; a hand on the page moves it, and the
// gliding carries on from there

import type { Meter } from './groove.ts';

// a line, as a progression
const BARS = 4;
// the line being played sits this far down the screen
const AT = 1 / 3;

/** beats counted in a bar of each time, the way its tempo's counted */
const BEATS: Record<Meter, number> = { '4/4': 4, '3/4': 3, '6/8': 2, '12/8': 4 };

export interface Scroller {
    stop: () => void;
}

/** the sheet's lines glide past at tempo; done: it reached the last line, or was stopped */
export function autoScroll(sheet: HTMLElement, bpm: number, meter: Meter, done: () => void): Scroller {
    const lines = [...sheet.querySelectorAll<HTMLElement>('.cg-line, .cg-tab')];
    const top = (node: HTMLElement | undefined): number => (node ? node.getBoundingClientRect().top + scrollY : 0);
    const from = top(lines[0]) - innerHeight * AT;
    const to = top(lines[lines.length - 1]) - innerHeight * AT;
    const seconds = (lines.length * BARS * BEATS[meter] * 60) / bpm;
    const speed = seconds > 0 ? Math.max(0, to - from) / seconds : 0;
    // where the glide has got to, kept finer than the page's whole pixels
    let at = Math.max(0, from);
    let last = 0;
    let frame = 0;
    scrollTo({ top: at, behavior: 'smooth' });
    const stop = (): void => {
        cancelAnimationFrame(frame);
        removeEventListener('pagehide', stop);
        done();
    };
    const tick = (now: number): void => {
        // the first frame starts the clock; a hand that moved the page sets where it carries on from
        if (last && Math.abs(scrollY - Math.round(at)) > 3) at = scrollY;
        if (last) at += (speed * (now - last)) / 1000;
        last = now;
        if (at >= to || at + innerHeight >= document.documentElement.scrollHeight) return stop();
        scrollTo({ top: at, behavior: 'instant' });
        frame = requestAnimationFrame(tick);
    };
    // the first line settles in place before the glide sets off
    const wait = window.setTimeout(() => (frame = requestAnimationFrame(tick)), 600);
    addEventListener('pagehide', stop);
    return {
        stop: () => {
            clearTimeout(wait);
            stop();
        },
    };
}
