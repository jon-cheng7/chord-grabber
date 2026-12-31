// Key detection checks, invented progressions

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rankKeys } from './engine/index.ts';
import { parseSheet } from './parse.ts';
import { sheetKey, sheetSlots } from './reharm.ts';

const sheet = (...parts: string[]) => parseSheet(parts.join('\n'));
const best = (...parts: string[]) =>
    rankKeys(sheetSlots(sheet(...parts)))[0]?.key;

test('major loop', () => {
    assert.equal(
        best('[Verse]', 'C G Am F', 'C G Am F', '[Chorus]', 'F G C'),
        'C',
    );
});

test('loop that stops on the four', () => {
    assert.equal(best('[Verse]', 'C G Am F', 'C G Am F'), 'C');
});

test('minor with a raised fifth', () => {
    assert.equal(best('[Verse]', 'Am Dm E7 Am', 'Am Dm E7 Am'), 'Am');
});

test('minor that ends at home', () => {
    assert.equal(
        best('[Verse]', 'Am F C G', 'Am F C G', '[Outro]', 'F G Am'),
        'Am',
    );
});

test('rock bVII stays in the major', () => {
    assert.equal(
        best('[Verse]', 'D C G D', 'D C G D', '[Chorus]', 'G A D'),
        'D',
    );
});

test('sus, slash and bar chords count', () => {
    assert.equal(best('| G / Dsus4 / | Em7 / C/G / |', '| G / D / | G |'), 'G');
});

test('page key wins', () => {
    assert.equal(sheetKey('Em', sheet('G C D G', 'G C D G')), 'Em');
});

test('capo: Bb with capo 3 is written in G', () => {
    const lines = sheet('G C D G', 'Em C D G');
    assert.equal(sheetKey('Bb', lines, 3), 'G');
    assert.equal(sheetKey(null, lines, 3), 'G');
});

test('capo: a page key already in the shapes stays', () => {
    const lines = sheet('G D Cmaj7', 'Cmaj7 Em7 D', 'G D C G Gsus4');
    assert.equal(sheetKey('G', lines, 4), 'G');
});

test('a page key the chords never touch gives way', () => {
    assert.equal(sheetKey('Eb', sheet('G D C G', 'C Em D G')), 'G');
});

test('a page key a fifth off gives way too', () => {
    assert.equal(sheetKey('D', sheet('G D C G', 'C Em D G')), 'G');
});

test('no chords: the page key or nothing', () => {
    assert.equal(sheetKey('E', sheet('just words here')), 'E');
    assert.equal(sheetKey(null, sheet('just words here')), null);
});

test('no seventh to tell the keys apart: phrases start at home', () => {
    assert.equal(
        best(
            '[Intro]', 'C Am F', 'C Dm F',
            '[Verse 1]', 'C', 'Am', 'F', 'C/E Dm', 'C', 'Am', 'F', 'C/E Dm',
            '[Chorus]', 'C F', 'Am F', 'C F', 'Dm F',
            '[Bridge]', 'C F', 'C F', 'Am F', 'Dm F',
        ),
        'C',
    );
});
