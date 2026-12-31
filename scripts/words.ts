// Common English words for mending words split for their chords, into src/word-list.ts; `pnpm words`

import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const lists = createRequire(import.meta.url)('wordlist-english') as Record<string, string[] | undefined>;
const words = new Set<string>();
// SCOWL's sizes 10 to 35 are the common words; American and British spellings both
for (const size of ['10', '20', '35'])
    for (const kind of ['english/', 'english/american/', 'english/british/'])
        for (const w of lists[kind + size] ?? []) if (/^[a-z]+$/.test(w)) words.add(w);

const out = `// Common English words, from SCOWL (sizes 10 to 35) by way of wordlist-english. Made by scripts/words.ts

export const WORDS = '${[...words].sort().join(' ')}';
`;
writeFileSync(new URL('../src/word-list.ts', import.meta.url), out);
console.log(`${words.size} words`);
