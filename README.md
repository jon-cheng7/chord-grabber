# Charts

Chord sheets re-rendered for a phone: chords over lyrics that wrap without losing their place. Built to sit in the Code lab on joncheng.ca.

Songs come in these ways, all ending up on this site:

- **iPhone Shortcut** (the main way in): share a chord page to the Shortcut. It fetches the page on the phone, copies it and opens this site on a Load song screen. Nothing passes through a server.
- **Bookmarklet** (computers): drag the button on the home page to the bookmarks bar, then click it on a chord page. It takes the page as it stands plus a fresh copy from the server, opens this site in a new tab and passes them over with `postMessage`. If the page cuts the new tab off from its opener, the song is also on the clipboard and the tab shows Load song.
- **Android Share**: installed from Chrome (Install on the home page, or ⋮ → Add to Home screen), Charts is in Android's Share menu (the manifest's `share_target`). Android shares only the page's address, so `api/page.ts`, a Vercel function, fetches the page (only for Charts' own pages, only public https pages) and it opens as a song. Unlike the iPhone way, the page passes through the server.
- **Paste** a chord sheet by hand (plain chords-over-lyrics, or Ultimate Guitar `[ch]` markup).
- **Paste** a whole page's HTML works too.
- **Saved**: every song opened is kept on the device (localStorage), newest first.

## Home

The way in (the Shortcut, the bookmark or Android's Share) is always first, under the header. The desktop and iPhone cards have **Watch the guide** near the top, opening a short recording of the way in set up and used (`public/tutorials/`), fetched only when played. Someone with nothing saved yet also gets **Try a sample song** (Amazing Grace, long out of copyright). **Settings** at the foot holds the church's CCLI licence number. A message at the top says what to do next with buttons: try again, paste instead, open the page. Fetching a shared page says it's still trying after 5 seconds, with Cancel, and gives up after 20.

Buttons say what they do in sentence case (Save, Copy code); small section labels stay in capitals. Small buttons are tappable 44px high, more than they look.

## Editing

**Edit song** in the menu edits the sheet where it's drawn, in the key it's played in (`src/edit-mode.ts`, the edits themselves in `src/sheet-edit.ts`):

- Tap a chord to rename it, move it a letter or a word either way, or delete it. Typed or picked from the song's own chords.
- Tap a letter to put a new chord on it: two on one word, or one in the gap between words, is fine.
- The tray in the panel adds: drag **+ LINE** or **+ SECTION** into the song and the lines glide apart where it'll go, the song scrolling on near the top or the panel; let go and that room opens with its form. Or tap one, then a + between any two lines (or at the end). A line takes words, or nothing for a line of chords, which then takes one chord after another till CANCEL; a line of chords on a section's start or end is that time round's tag. A section put mid-section takes the lines below with it. The tray is the only way to add a line or a section.
- ⋯ at the end of a line edits its words (its chords stay on the words they were on) or deletes it. On a line of chords, + CHORD or a tap on its empty end adds chords one after another, till CANCEL.
- Tap a heading to rename it or delete the section. A heading added joins every saved arrangement where it sits in the sheet, beside the same time round of the sections around it, and stays till it's taken out; an empty heading named like a section already there (Chorus) plays that one again, but Verse 2 is never Verse 1. Sections are one when they have the same name and the same words and chords: two of the same name with different words stay two, both shown by that name, and differently named sections are never joined, however alike.

Each change saves at once, with undo. Reharm follows the words it's on through any edit, as the text or on the sheet, and goes only with them or when the chord under it is changed, the newer change winning; in edit mode a blue dot marks each chord reharm plays over, and its form says what it's reharmed to. Arrangements follow their sections, renamed or not. The forms sit in a panel at the foot of the screen, above a phone's keyboard; nothing scrolls sideways. While editing, the rest of the screen dims and takes no taps; the panel has its own UNDO and REDO. The title and artist up top stay in reach: tap them to rename the song. **EDIT AS TEXT** opens the title, the artist and the whole sheet as plain chords over lyrics, for a computer or pasting a sheet in. A line whose chords can't line up in columns (two on one syllable, one between words) is written with its chords in the words, `A[C]ma[G]zing`, and reads back exactly.

## Sets

A set is songs in the order you play them. Drag a row by its handle to move it; it floats over the page as it goes, so nothing crops it. To take a song out, throw it: on a computer drag it well out of the list, to either side or past either end; on a phone a red bin pops up at the foot of the screen to drop it on. Once it's far enough it turns red and wiggles, and let go there it's out of the set, with UNDO. Each song in a set has its own key: it starts in the song's key when added, and changing the key while it's open from the set changes only that set's. Capo, arrangement, reharm and groove stay with the song. A song in a set is never trimmed from the saved list. A song opened from a set moves to the one before or after it: swipe sideways on a phone, the ← → keys on a computer, or the PREVIOUS and NEXT cards under the sheet. In pages, turning past the last page goes on to the next song. Playing never leaves the song by a swipe. A set's sheet: tap its name to rename it; the green + under the songs adds more (DONE when you've picked); the bin turns into a DELETE? button, and a second tap deletes the set, with UNDO after. The share icon beside it opens its ways out: **Send a link**, **Print or save as PDF**, **Export a file**. The link holds every song in it, each in its key there, with its reharm, arrangement, capo, groove and mashups; opening it saves the songs and the set and lands on the home page, the new set and songs rising in as an import's do. Opening the same set's link again brings it up to date. Long sets make long links, which a few chat apps may cut short. Print does every song in it, in order, each from the top of a new page and fitted on its own just as its own Print would, in its key, capo and order there; save it as a PDF and it's named after the set. Sets export and import as files; collections from before sets open as sets, in the order their songs were added.

## Slideshow

Play (▶ in the bar) runs the way last chosen; the ▾ beside it chooses: **Play along** steps through the chords, **Slideshow** shows the words as slides, **Auto-scroll** scrolls the sheet at tempo. While either runs, ▶ stops it. **Aa** beside it holds how the sheet reads (simplified chords, numerals, scroll or page view), apart from the ⋯ menu's actions (capo, chord shapes, sound and rhythm, edit). Simplified and numerals, when on, show as chips under the title; a tap on one turns it off. **Slideshow** is its words as slides, full screen (`src/present.ts`). Opened from a set, it's the set's words, from this song on through the rest of the set; on its own, just the song, in a look songs on their own share. Each song plays in its order there, a slide for each time a part comes round; the chords, headings and notes like (x2) are left out, a part that's one line sung over shows it once with a small (x3) under it in the accent colour, and a part with no words has no slide, the words before staying up. **B** blanks the screen when it's wanted.

How a part splits (`src/slides.ts`): a line runs to 36 characters at most and 12 at least. A shorter lyric line joins its neighbour in the same part ("Oh I will trust in You"); a longer one breaks where it reads best: after a comma, before a little word (and, the, to, who…) or a word with a chord on it, never after a little word, the halves near even. A part goes over as few slides as hold it at four lines each, evenly (five lines are 3 + 2, never 4 + 1). Slides never cross into the next part, except a tag: a part of one line, or one that only repeats the end of the part before, whatever it's called, joins the slide before when there's room.

Tap the right of the screen, space or → for the next slide; the left third or ← goes back, and ‹ › at the sides show while the bar does. A presentation clicker works, sending the same keys. **B** blacks the screen out, Esc leaves; the first slideshow says so, once, at the foot. Focus moves into the slideshow and Tab stays among its buttons, then goes back where it was. The bar along the top, its buttons symbols named on hover, fades when left alone and comes back on a move or a tap:

- **Theme** (◐): Charts (the app's lime on near black), Midnight, Forest, Plum, Slate or Paper (light, for bright rooms). Each is a background, the words, and an accent for the title; the credit is the words' colour faded toward the background only as far as it still reads at 4.5 to 1 (`src/themes.ts`).
- **Format** (Aa): the font (Geist, the app's own, Montserrat, Nunito, Oswald, Lora or Arial, each shown in itself; all but Arial from Google Fonts, fetched when a slideshow first opens), text size (small, medium, large), alignment (left, centre, right), and where the title and credits sit (bottom left, centre or right, or hidden), each drawn as a symbol.
- **Share** sends the set's link, or the song's, which opens straight into its slideshow, in its look.
- **Export** makes a PowerPoint of the whole set, named after it, in its look (`src/pptx.ts`, written by hand in a plain zip from `src/zip.ts`, no library; in the font chosen: Google Slides has every one, PowerPoint without the font installed puts in one it has, so pick Arial for a file going to PowerPoint). Uploaded to Google Drive, it opens in Google Slides.

The look last chosen, in any slideshow, is where every new one starts: a song on its own, or a set never given one. A set keeps the look chosen in its slideshow, which travels in its link. Every slide's foot has the song's title and artist (a mashup's, the song that part came from, so it changes with the song, with that song's CCLI number); under it, smaller and fainter, "CCLI Song # · CCLI Licence #", only once the church's licence number is set (Settings, at the foot of the home page) and only for a song with its number. A song's CCLI number goes beside its title and artist, where they're renamed in edit mode; a mashup's form has each of its songs, its own title, artist and CCLI number, filled from the song it came from when it's brought in and kept with the mashup; **Find** opens a SongSelect search for it, the only place to look it up. It travels in links and files.

### Phone remote

The phone symbol in the slideshow's bar shows a QR code. Scan it with a phone and the phone becomes the remote: a big next button, back, **Blackout**, and the set's songs with their parts, one per row, to jump to, the one playing lit. One phone at a time, on any network: another that scans is told the remote's taken. Once a phone is in, the phone symbol shows a dot and its panel says so, with **Disconnect**; leaving the slideshow disconnects too. Either way the room shuts, and the phone says the slideshow has ended, with a link back to Charts. Taps go through a small Cloudflare Worker (`remote/`), a room per slideshow, which keeps the show's last word so a phone joining late knows where things are; both ends reconnect on their own, the phone keeping its place through sleep. Deploy it with `pnpm remote` (Wrangler, once logged in); it lives at charts-remote.joncheng.ca.

### Split words

A word split for its chords is made whole as a song is read, on the sheet and the slides: "w orship" with a chord on the o reads "worship", the chord where it was. Two pieces join only when together they're a word and at least one of them isn't, so "a gain" and "for ever" stay apart. The words are SCOWL's common English words (sizes 10 to 35, `src/word-list.ts`, made by `pnpm words` from wordlist-english), fetched apart from the app, with worship words they lack listed by hand in `src/words.ts` and the song's own words. On slides, "Ho - ly" reads "Holy" too.

## Printing

**Share** in the share menu sends a short link, `#k=` and eight letters, standing for one holding the song, in its key, with its capo, reharm, arrangement, mashup and groove (pattern, time and tempo); opening it saves the song as it was sent. The long link is kept on the server for 90 days under its code (`api/share.ts`); sharing the same thing again gives the same code and another 90 days, and once opened the song lives on the device, so an expired code only loses a link nobody opened. Offline, on `pnpm dev`, or with the server down, Share hands out the long link instead, which works as ever. **Print** in the share menu puts the arrangement under the title, as the order bar shows it (V1 PC C …), then lays the song out in that order, each section written once; when one comes round again it says "To Chorus" (or "To Chorus ×2" for two in a row) instead of writing it out again, and one played again straight after itself says "Repeat ×2". A reharmed copy is written out again under its own name. A section that goes somewhere different each time it's played gets its endings under it, "1st → Verse 2 · 2nd → Bridge · 3rd → G D Em C → Outro": back-to-back plays count as one time, a tag on the way out is written there instead of at its repeat, and the song simply ending isn't counted as a way out. The type stays between 12px, readable from a piano stand at arm's length, and 16px. It goes on as few sheets of letter paper as it can, then as big as fills them: it tries one column and two, margins from half an inch down to 0.3, and sections whole or carried on into the next column, and takes whichever gives the fewest pages, then the largest type. A song too long for one page at 12px goes over two or more, each page the same size type, sections moving whole to the next page. A section never breaks across a page; it continues into the next column only when that fills the page better. On a phone, each page is laid out just as on a computer, at letter size, drawn at 300 dpi and written into a PDF (`src/pdf.ts`, by hand, no library); a SHARE PDF button then opens the share sheet, to print it as it is, save it or send it, the same size as a computer prints and never cut off. A phone that won't let a drawn page out prints the pages as pictures instead (SVG, fonts written in), fitted inside room any phone's page has, a touch smaller than on a computer (`src/print.ts`).

## Run it

```bash
pnpm install
pnpm dev        # also on your network, for testing from the phone
pnpm test       # Node's built-in test runner, needs Node 22.18 or newer
pnpm build      # type-checks, then builds to dist/
```

Short share links need Upstash Redis connected to the Vercel project (Storage → Upstash for Redis); Vercel puts its URL and token in the project's environment, where `api/share.ts` reads them. Without it, links are long.

## How it's laid out

```
src/main.ts      routes: home, load screen, song; hash imports
src/home.ts      home: Shortcut or bookmark setup and how-to, paste, saved songs
src/bookmarklet.ts  the desktop bookmarklet and the tab handoff
src/extract.ts   any chord page's HTML → the song, without the page around it
src/ug.ts        Ultimate Guitar page data → title, artist, key, capo, sheet
src/parse.ts     sheet text → sections, chord lines, lyric lines with chords placed
src/chord.ts     chord symbol recognition
src/render.ts    parsed lines → DOM
src/store.ts     saved songs, sets and settings, on the device
src/library.ts   home's library: sets, saved songs, files in and out
src/sort.ts      drag a list's rows into a new order
src/mashup.ts    a mashup: a song of its own, made from this one and another's sections
src/edit-mode.ts edit mode: the sheet edited where it's drawn, its forms in a panel
src/sheet-edit.ts the edits edit mode makes: chords, words, lines, sections
src/audio.ts     the chord sounds, voice-led from chord to chord
src/present.ts   the slideshow: full screen, its look, share and PowerPoint
src/slides.ts    lyric slides from a song as played: lines fitted, parts split
src/themes.ts    the slideshow's themes
src/pptx.ts      a slideshow as a PowerPoint, by hand
src/zip.ts       a plain zip, for the PowerPoint
src/remote.ts    the phone remote: the slideshow's room and the phone's page
src/qr.ts        a QR code as an SVG, by hand
src/words.ts     words split for their chords made whole, with src/word-list.ts; `pnpm words` remakes the list
src/groove.ts    playing's patterns: each chord looped in tempo until the next tap
scripts/icons.ts the app's icon (a chord box, C major's fingers in green) for the tab, bookmarks and home screens, with the manifest, into public/; `pnpm icons`
api/page.ts      a chord page fetched for Android's Share, which sends only its address
api/share.ts     short share links: a Vercel function keeping each share 90 days in Upstash Redis
remote/worker.ts the remote's go-between: a Cloudflare Worker, a room per slideshow; `pnpm remote` deploys it
```

## Finding the song in a page

Every way in hands over a whole page, and `extract.ts` picks the song out on this site:

1. Ultimate Guitar keeps the song as data in the page (`.js-store`), so that's read directly.
2. Nav, footers, comments, forms, hidden elements and the like are dropped.
3. **Styled chords**: leaves whose text is one chord, grouped by tag and class. The biggest group is the song's chords; the deepest element holding most of them is the song. It's rewritten as `[ch]` markup, one line per `<br>` or per short block holding chords.
4. **Plain chords over lyrics**: `<pre>` blocks and anything with line breaks, scored by chords on chord lines. Needs a few lyric lines too, so a chord legend loses.
5. **Lyrics only**: no chords anywhere, so the biggest run of paragraphs or line breaks.

Then: blank-between-every-line spacing is folded, bare section names (Verse 1, Chorus…) become sections, key comes from a `data-key` or "Key:" on the page, and capo only when the sheet is written in the capo shapes. Title and artist come from `og:title`, minus the site name and "Chords".

The key is guessed from the chords, the page only settling major or its relative minor. A song using only chords both keys share (C, Dm, Am and F fit C and F alike) can come out wrong: tap the key, then **NOT IN F?**, and pick the key it's really in. Nothing moves; only its name, the numbers and the reharm's sense of home change. It's kept with the song, in links and files, and **GUESS FROM THE CHORDS** there goes back.

`fixtures/` holds saved pages from a few sites; `src/extract.test.ts` checks each one.

## How the sheet wraps

Each lyric line is cut at chord columns, then into words. A chord and the start of its word are one unbreakable unit, and the line wraps between units. On a narrow screen a long line breaks onto the next row with its chords still over the right syllables. A chord a column or two left of its word is moved onto the word.

## Arranging and mashups

EDIT on the order bar opens the arranger: tap a section to add it, drag rows to move them.

A line of chords on the start or end of a section with words is a **tag**: played that time round only, never in the order, and no part of what the section is, so a chorus with a tag on its last time is still the one Chorus. Each time round in any order takes the tags the sheet gives that same time round (the third Chorus, the third Chorus's tags); a bare `[Chorus]`, a "Repeat Chorus" line, or a time round past the ones written out plays the chorus as first written, tags and all. A section of nothing but chords is an instrumental, a section of its own. Play steps through a round's tag on that round only; the compact view draws each different tag once under its section; print writes a repeat's tag around its "To Chorus", unless it's the one already written out there.

- **Mashup**: MASHUP opens its own tab: find a saved song (the set's first), then drag its sections into the order, where a line shows where they'll land, or tap one onto the end. On a phone the order sits under the sections; on a wide screen, beside them. Tempo and pattern stay this song's.
- **Key change**: + KEY CHANGE adds a divider; drag it into place and tap it to pick the key. Everything under it moves to that key, until the next one. It shows across the sheet as a divider, and tapping that opens the arranger.
- DONE on an order that borrows makes the **mashup, a song of its own**: neither the host nor the import. Its sheet is the host's with the borrowed sections written in under headings like `[Bridge · Oceans]`, moved into the host's key, their reharm as plain chords. A host with no headings gets `[Part 1]`, `[Part 2]` and so on over its own. From then on it edits, reharms, arranges and shares like any other song, and the songs it came from don't change. Its name is made of its songs' titles, "Way Maker / Oceans", and its artist of theirs; change a song's title in its form and the name follows. Lists show the first title with "Mashup with Oceans" under it. In a set, the entry plays the mashup from then on; UNDO puts the original back. A mashup is never offered to borrow from; borrowing into one adds the sections to it. In a mashup's arranger the sections sit under the song each came from, the one it started as first, each song brought in with all its parts, those not in yet dashed and a tap away; **REMOVE** beside a song brought in takes its sections out of the sheet and every order, with UNDO, and its title out of the name. A key change that was only for those sections goes with them. With none left it's a plain song again.
- Editing a sheet keeps its orders: sections are matched up again by name, and only one that's gone drops out.
- Repeats still play from one copy: a chorus that comes back in a new key is drawn once more, as "Chorus · in A".

Opened from a set, the order is kept on that set's entry, so a mashup is made for its set. Elsewhere it's the song's own. Orders are tokens: a section's id, or `key:n` for a key change n semitones from the song's key. In the arranger a borrowed section is `song/section` until DONE writes it into the mashup (`src/mashup.ts`).

## Playing along

**Auto-scroll**, one of Play's three, scrolls the page instead of stepping through the chords by tap; Play stops it, and while it runs a tapped chord doesn't start stepping. It goes at the song's tempo and time, the ones Sound and rhythm keeps; while it scrolls, a bar at the foot sets the tempo as it goes, typed in or tapped out on the beat with TAP, and the page picks up the new pace from where it is. Every line of words or chords is taken as a four-bar progression, however many chords it has, and reaches its place a third of the way down on its bar; headings and gaps pass in the glide between lines, so it never falls behind them. It starts from wherever the page is (from the top, the first line settles first); a finger on the screen, a fling or a mouse wheel takes the page over, and once it's let go and still the glide carries on from there. It measures the lines again when the window or phone turns, and near the end it runs on to the last line rather than stalling where the page can't scroll further. It stops at the last line, and when editing starts; a tapped chord doesn't start stepping while it's the mode. Scroll view only (`src/autoscroll.ts`).

Sounds are synthesised in the page, no files: keys, piano, pad, organ, guitar (a Karplus–Strong string through an acoustic's body), marimba (a bar's note with its overtones two octaves and more above) and bells.

Play steps through the chords one at a time: tap, a key or a pedal moves on. **Sound and rhythm** picks the instrument and how each chord sounds until the next. On a phone or a narrow window the menu opens it under the key, closed by its own ×; on a wide screen (70rem and up) the menu opens and shuts it in a column on the left, the song beside it, only as tall as it needs and centred on the screen, sliding in from the left. Left open, it stays open from song to song, and in a set it holds still while the next song slides in; edit mode's panel and reharm's choices open over it there, the same way, rather than at the foot of the screen:

- **Hold** rings it, as before.
- **Up**, **Down**, **Up and down**, **Pad pulse**, **Fingerpick**, **Drive** (the chord stabbed on 3 + 3 + 2) and **Piano ballad** loop a pattern in tempo. Each tap starts the bar again, so the pattern lands where you tap.

On a pattern, the last chord loops like any other; tap next once more for a one-bar ending on the nearest beat: half a bar on IV with its ninth and half on home with a suspended fourth, or, taking turns with it, ♭VI then ♭VII; slowing a little, then home with its ninth rolled up from the root and left to ring. Picking a pattern or a time signature, when not playing, plays a bar of it on the song's key chord. Time signature (4/4, 3/4, 6/8, 12/8) and tempo sit under it. **TAP** on the beat a few times sets the tempo; in 6/8 and 12/8 a beat is a dotted quarter. All three are kept per song.

Patterns are plain text in `src/groove.ts`, one token per step (16ths in 4/4 and 3/4, 8ths in 6/8 and 12/8): `B` bass root, `F` its fifth, `O` its octave, `1`–`9` the chord's notes upwards, `C` the whole chord, `P` the chord on a pad, `.` a rest.
