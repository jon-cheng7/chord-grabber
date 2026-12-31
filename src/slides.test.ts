// Slide splitting checks, invented lyrics

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSheet } from './parse.ts';
import { MAX_LINE, MIN_LINE, shape, songSlides, lyric } from './slides.ts';

/** a sheet's sections, split at its headings */
const parts = (...rows: string[]) => {
    const out: ReturnType<typeof parseSheet>[] = [];
    for (const line of parseSheet(rows.join('\n'))) {
        if (line.kind === 'section' || !out.length) out.push([]);
        out[out.length - 1]!.push(line);
    }
    return out;
};
const words = (...rows: string[]) => parseSheet(rows.join('\n')).flatMap((l) => { const w = lyric(l); return w ? [w] : []; });

test('chords and notes like (x2) are left out', () => {
    assert.deepEqual(shape(words('C        G', 'Morning comes and finds us here (x2)')), ['Morning comes and finds us here']);
});

test('a section splits evenly and never crosses into the next', () => {
    const slides = songSlides(
        parts('[Verse]', 'One line of the verse here', 'Two lines of the verse here', 'Three lines of the verse',
            'Four lines of the verse here', 'Five lines of the verse here', '[Chorus]', 'Sing it out over the hills',
            'Sing it out over the sea'),
    );
    assert.deepEqual(slides.map((s) => s.length), [3, 2, 2]);
    assert.equal(slides[2]![0], 'Sing it out over the hills');
});

test('a one-line tag rides with the slide before', () => {
    const slides = songSlides(
        parts('[Chorus]', 'Sing it out over the hills', 'Sing it out over the sea', '[Ending]', 'He will never fail'),
    );
    assert.deepEqual(slides, [['Sing it out over the hills', 'Sing it out over the sea', 'He will never fail']]);
});

test('a repeat of the last line counts as a tag, whatever its name', () => {
    const slides = songSlides(
        parts('[Chorus]', 'You are faithful every day', 'You will never let me go', '[Bridge]',
            'You will never let me go', 'Never let me go'),
    );
    assert.equal(slides.length, 1);
    assert.equal(slides[0]!.length, 4);
});

test('a part with no words has no slide', () => {
    const slides = songSlides(parts('[Intro]', 'C Am F', '[Interlude]', 'C Dm F', '[Verse]', 'Morning comes and finds us here'));
    assert.deepEqual(slides, [['Morning comes and finds us here']]);
});

test('a long line breaks before a little word, never after one', () => {
    const out = shape(words('Your mercy follows me through every day and night'));
    assert.equal(out.length, 2);
    assert.ok(out.every((l) => l.length <= MAX_LINE && l.length >= MIN_LINE));
    assert.deepEqual(out, ['Your mercy follows me', 'through every day and night']);
});

test('a comma is the best place to break', () => {
    assert.deepEqual(shape(words('Holy, holy is the One who reigns forever more')), [
        'Holy, holy is the One',
        'who reigns forever more',
    ]);
});

test('no line of one word: it joins its neighbour', () => {
    assert.deepEqual(shape(words('Oh', 'I will trust in You')), ['Oh I will trust in You']);
    assert.deepEqual(shape(words('I will trust in You', 'Hallelujah')), ['I will trust in You Hallelujah']);
});

test('a part of one line sung over is that line once, with how many times', () => {
    const slides = songSlides(parts('[Tag]', 'Holy is the Lord our God', 'Holy is the Lord our God', 'Holy is the Lord our God'));
    assert.deepEqual(slides, [['Holy is the Lord our God', '(x3)']]);
});

test('a word split for its chords is whole on the slide', () => {
    const slides = songSlides(parts('[Chorus]', '[Db/F]All creation cries: [Db/F]Ho - [Bbm]ly', 'Holy fore [Db]ver', '[Bridge]', 'Holy forever, love me - always'));
    assert.deepEqual(slides.flat(), ['All creation cries: Holy', 'Holy forever', 'Holy forever, love me - always']);
});
