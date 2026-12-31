/* Ground-up app client harness.
 * Loads app/data.js and app/client.js in a vm (no DOM) and exercises the
 * data module, the view router state machine, the pure helpers, and —
 * acceptance-critical — the player engine: selecting a track must set the
 * audio element's src to that track and call play(), engine `playing` must
 * be driven by audio element events only (Blocker A), and shuffle/repeat,
 * error, restore, search, video-merge and invite behavior must hold. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const appDir = join(__dirname, '..', 'app');

const loadModule = (file) => {
  const sandbox = { window: {}, module: { exports: {} }, console, URL, URLSearchParams };
  sandbox.exports = sandbox.module.exports;
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(join(appDir, file), 'utf8'), sandbox, { filename: file });
  return sandbox;
};

const dataSandbox = loadModule('data.js');
const DATA = dataSandbox.window.CARINE_APP_DATA || dataSandbox.module.exports;

const coreSandbox = loadModule('client.js');
const {
  PlayerEngine, ViewRouter, searchCatalog, mergeVideos, toggleId,
  splashMode, buildInvitePayload, submitInvite,
  chapterAccess, buildAudiobookQueue, audiobookRowState, submitUnlockCode,
  audiobookForBook, hasAudiobook, booksWithAudiobooks, freeChapterForBook,
  listenButtonLabel, audiobookSummary, audiobookBannerKey,
  shouldShowAudiobookBanner, audiobookGuideText,
  findById, checkinFor, dateKeyOf, withCheckin, checkinMonthDays,
  withVisitDay, kintsugiVeins, kintsugiLine, roadProgress, buildDovePayload,
  doveAudiobookTarget, flipDirection
} = coreSandbox.module.exports;

class FakeAudio {
  constructor() {
    this.src = '';
    this.currentTime = 0;
    this.duration = NaN;
    this.paused = true;
    this.readyState = 4;
    this.playbackRate = 1;
    this.playCalls = 0;
    this.loadCalls = 0;
    this.handlers = {};
    this.failOnPlay = false;
  }
  addEventListener(name, fn) { (this.handlers[name] = this.handlers[name] || []).push(fn); }
  removeEventListener(name, fn) {
    const list = this.handlers[name] || [];
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }
  dispatch(name) { (this.handlers[name] || []).slice().forEach((fn) => fn()); }
  load() { this.loadCalls += 1; }
  play() {
    this.playCalls += 1;
    if (this.failOnPlay) {
      this.dispatch('error');
      return Promise.reject(new Error('cannot play'));
    }
    this.paused = false;
    this.dispatch('play');
    return Promise.resolve();
  }
  pause() { this.paused = true; this.dispatch('pause'); }
}

test('data module carries the full faithful catalog', () => {
  assert.equal(DATA.books.length, 5);
  assert.equal(DATA.tracks.length, 10);
  assert.ok(DATA.chapters.length >= 8);
  assert.equal(DATA.invite.types.length, 6);
  for (const book of DATA.books) {
    assert.ok(book.title && book.description && book.cover, book.id);
    assert.ok(!('price' in book), 'no invented prices');
    if (book.comingSoon) {
      assert.ok(!book.buyUrl, book.id + ' is coming soon and sells nothing yet');
    } else {
      assert.ok(book.buyUrl.startsWith('https://'), book.id);
    }
  }
  for (const track of DATA.tracks) {
    assert.ok(track.title && track.cover, track.id);
    assert.match(track.audio, /^\.\.\//, track.id + ' audio must be a local dist path (Blocker B)');
    assert.match(track.cover, /^\.\.\//, track.id + ' cover must be a local dist path (Blocker B)');
    assert.equal(typeof track.duration, 'number', track.id + ' must carry a measured duration (F11)');
    assert.ok(track.duration > 30, track.id + ' duration is plausible');
  }
  assert.equal(DATA.defaultTrackId, 'halleluyah');
});

test('stats are countable facts and video titles are real (F26/F27)', () => {
  const labels = DATA.profile.stats.map((s) => s.label);
  assert.deepEqual(JSON.parse(JSON.stringify(labels)), ['Books', 'Songs', 'Chapters']);
  for (const video of DATA.videos.items) {
    assert.ok(!/Featured Video/.test(video.title), video.id + ' still has a placeholder title');
  }
});

test('no barred identity framing anywhere in app copy (F30a)', () => {
  const blob = JSON.stringify(DATA).toLowerCase();
  assert.ok(!blob.includes('congolese-born'), 'Congolese-born framing must be gone');
  assert.ok(!blob.includes('jacksonville-based'), 'Jacksonville-based framing must be gone');
});

test('router switches views with direction and per-view scroll memory', () => {
  const router = new ViewRouter(['home', 'books', 'listen', 'story', 'invite']);
  assert.equal(router.current, 'home');
  const step = router.go('listen', 240);
  assert.equal(step.from, 'home');
  assert.equal(step.to, 'listen');
  assert.equal(step.direction, 'right');
  assert.equal(step.restoreScroll, 0);
  assert.equal(router.scrollPositions.home, 240);
  const back = router.go('home', 55);
  assert.equal(back.direction, 'left');
  assert.equal(back.restoreScroll, 240);
  /* Active-tab tap: go() returns null, which the DOM layer turns into
   * "close the layer / scroll the view to top" (item 9). */
  assert.equal(router.go('home', 0), null);
  assert.equal(router.go('nope', 0), null);
});

test('selecting a track sets the audio src and calls play', () => {
  const audio = new FakeAudio();
  const engine = new PlayerEngine({ tracks: DATA.tracks, audio });
  const seen = [];
  engine.on((state) => seen.push(state));

  const target = DATA.tracks[3]; // Womanifesto
  assert.equal(engine.select(3), true);
  assert.equal(audio.src, target.audio);
  assert.equal(audio.playCalls, 1);
  assert.equal(engine.playing, true);

  const last = seen[seen.length - 1];
  assert.equal(last.track.id, 'womanifesto');
  assert.equal(last.playing, true);
});

test('playing state is event-driven and load errors surface (Blocker A)', async () => {
  const audio = new FakeAudio();
  const engine = new PlayerEngine({ tracks: DATA.tracks, audio });
  audio.failOnPlay = true;
  engine.select(0);
  await new Promise((resolve) => setImmediate(resolve));
  const state = engine.state();
  assert.equal(state.playing, false, 'a rejected play() must not read as playing');
  assert.equal(state.error, true, 'a failed load must surface the error state');
  assert.equal(state.loading, false);

  audio.failOnPlay = false;
  assert.equal(engine.retry(), true);
  assert.equal(engine.state().error, false);
  assert.equal(engine.state().playing, true);
});

test('mini-player mirror state follows the engine across tracks', () => {
  const audio = new FakeAudio();
  const engine = new PlayerEngine({ tracks: DATA.tracks, audio });
  const mirror = { title: '', playing: false };
  engine.on((state) => {
    mirror.title = state.track ? state.track.title : '';
    mirror.playing = state.playing;
  });

  engine.select(0);
  assert.equal(mirror.title, 'Consolation');
  assert.equal(mirror.playing, true);

  engine.toggle();
  assert.equal(mirror.playing, false);
  assert.equal(audio.paused, true);

  engine.next();
  assert.equal(mirror.title, 'La Gentillesse');
  assert.equal(audio.src, DATA.tracks[1].audio);

  engine.prev();
  assert.equal(mirror.title, 'Consolation');

  // Wrap-around at the end of the queue.
  engine.select(DATA.tracks.length - 1);
  engine.next();
  assert.equal(mirror.title, 'Consolation');
});

test('prev restarts the track after 3 seconds, steps back before (F12)', () => {
  const audio = new FakeAudio();
  const engine = new PlayerEngine({ tracks: DATA.tracks, audio });
  engine.select(2);
  audio.currentTime = 30;
  engine.prev();
  assert.equal(engine.index, 2, 'still on the same track');
  assert.equal(audio.currentTime, 0, 'restarted from the top');
  engine.prev();
  assert.equal(engine.index, 1, 'steps to the previous track when near the start');
});

test('shuffle and repeat compute the same up-next the UI shows', () => {
  const audio = new FakeAudio();
  const engine = new PlayerEngine({ tracks: DATA.tracks, audio });
  engine.select(0);

  // Sequential, repeat off: next is track 2; at the last track it is null.
  assert.equal(engine.nextUp().id, DATA.tracks[1].id);
  engine.select(DATA.tracks.length - 1);
  assert.equal(engine.nextUp(), null, 'repeat off stops at the end');
  // Repeat all wraps.
  engine.cycleRepeat();
  assert.equal(engine.repeat, 'all');
  assert.equal(engine.nextUp().id, DATA.tracks[0].id);
  // Repeat one: up next is the same track, and ending restarts it.
  engine.cycleRepeat();
  assert.equal(engine.repeat, 'one');
  assert.equal(engine.nextUp().id, DATA.tracks[DATA.tracks.length - 1].id);
  const playsBefore = audio.playCalls;
  audio.currentTime = 55;
  engine.handleEnded();
  assert.equal(engine.index, DATA.tracks.length - 1);
  assert.equal(audio.currentTime, 0);
  assert.ok(audio.playCalls > playsBefore, 'repeat-one replays on end');

  // Shuffle: next() always lands on a valid track and up-next agrees.
  engine.cycleRepeat(); // back to off
  engine.setShuffle(true);
  assert.equal(engine.shuffle, true);
  const expected = engine.nextUp();
  engine.next();
  assert.equal(engine.current().id, expected.id, 'manual next follows the shuffled order the UI previewed');
  engine.setShuffle(false);
  assert.equal(engine.nextUp().id, DATA.tracks[(engine.index + 1) % DATA.tracks.length].id);
});

test('shuffle anchors on the current track and its queue is a true permutation', () => {
  const audio = new FakeAudio();
  const engine = new PlayerEngine({ tracks: DATA.tracks, audio });
  engine.select(3);
  engine.setShuffle(true);
  assert.equal(engine.order[0], 3, 'current track anchors the shuffled order');
  assert.equal(JSON.stringify([...engine.order].sort((a, b) => a - b)), JSON.stringify(DATA.tracks.map((_, i) => i)), 'order is a permutation of every track');
  // Walking the whole queue with next() visits every track exactly once.
  const seen = [engine.index];
  for (let i = 0; i < DATA.tracks.length - 1; i++) { engine.next(); seen.push(engine.index); }
  assert.equal(JSON.stringify([...seen].sort((a, b) => a - b)), JSON.stringify(DATA.tracks.map((_, i) => i)), 'no repeats inside one shuffled pass');
});

test('shuffle reshuffles at the wrap instead of looping the same order', () => {
  const audio = new FakeAudio();
  const engine = new PlayerEngine({ tracks: DATA.tracks, audio });
  engine.select(0);
  engine.setShuffle(true);
  engine.cycleRepeat(); // repeat all, so the wrap is an advance, not a stop
  assert.equal(engine.repeat, 'all');
  // Walk to the last position of the current shuffled order.
  for (let i = 0; i < DATA.tracks.length - 1; i++) engine.next();
  const oldOrder = engine.order.slice();
  const preview = engine.nextUp();
  assert.ok(preview, 'repeat-all wrap has an up-next');
  assert.notEqual(preview.id, engine.current().id, 'wrap never replays the current track');
  engine.handleEnded();
  assert.equal(engine.current().id, preview.id, 'track end lands exactly on the previewed wrap track');
  assert.notEqual(JSON.stringify(engine.order), JSON.stringify(oldOrder), 'a fresh order took over at the wrap — the old one does not loop');
  assert.equal(JSON.stringify([...engine.order].sort((a, b) => a - b)), JSON.stringify(DATA.tracks.map((_, i) => i)), 'new order is still a full permutation');
});

test('manual next at the shuffled wrap follows the same preview as track end', () => {
  const audio = new FakeAudio();
  const engine = new PlayerEngine({ tracks: DATA.tracks, audio });
  engine.select(2);
  engine.setShuffle(true);
  for (let i = 0; i < DATA.tracks.length - 1; i++) engine.next();
  const preview = engine.nextUp(); // repeat off: preview is null for auto-advance…
  assert.equal(preview, null, 'repeat off still stops at the end for auto-advance');
  const before = engine.index;
  engine.next(); // …but a manual next wraps into a fresh shuffled order
  assert.notEqual(engine.index, before, 'manual next wraps to a different track');
  assert.equal(engine.order[0], before, 'fresh order is anchored on the track it wrapped from');
  assert.equal(engine.index, engine.order[1], 'manual next lands on the fresh order’s first queued track');
});

test('setRepeat validates modes and shuffle-off resumes sequentially from the current track', () => {
  const audio = new FakeAudio();
  const engine = new PlayerEngine({ tracks: DATA.tracks, audio });
  engine.select(4);
  assert.equal(engine.setRepeat('bogus'), 'off', 'invalid mode is ignored');
  assert.equal(engine.setRepeat('one'), 'one');
  assert.equal(engine.setRepeat('off'), 'off');
  engine.setShuffle(true);
  engine.next();
  const anchor = engine.index;
  engine.setShuffle(false);
  assert.equal(engine.order, null);
  assert.equal(engine.nextUp().id, DATA.tracks[(anchor + 1) % DATA.tracks.length].id, 'sequential order resumes from the playing track');
});

test('track end with repeat off stops instead of wrapping', () => {
  const audio = new FakeAudio();
  const engine = new PlayerEngine({ tracks: DATA.tracks, audio });
  engine.select(DATA.tracks.length - 1);
  engine.handleEnded();
  assert.equal(engine.index, DATA.tracks.length - 1);
  assert.equal(engine.state().playing, false);
});

test('media session handlers are explicit and complete (F9)', () => {
  const audio = new FakeAudio();
  const handlers = {};
  const positionStates = [];
  class FakeMetadata { constructor(init) { Object.assign(this, init); } }
  const mediaSession = {
    metadata: null,
    playbackState: 'none',
    setActionHandler: (name, fn) => { handlers[name] = fn; },
    setPositionState: (state) => { positionStates.push(state); }
  };
  const engine = new PlayerEngine({ tracks: DATA.tracks, audio, mediaSession, mediaMetadata: FakeMetadata });
  engine.select(6); // Halleluyah
  assert.equal(mediaSession.metadata.title, 'Halleluyah');
  assert.equal(mediaSession.metadata.artist, 'Carine Sanadina');
  for (const name of ['play', 'pause', 'previoustrack', 'nexttrack', 'seekto', 'seekbackward', 'seekforward']) {
    assert.equal(typeof handlers[name], 'function', 'missing media session handler: ' + name);
  }
  // Pause must pause — never toggle playback back on (F9).
  handlers.pause();
  assert.equal(audio.paused, true);
  handlers.pause();
  assert.equal(audio.paused, true, 'a second pause event must not restart playback');
  handlers.play();
  assert.equal(audio.paused, false);
  assert.equal(mediaSession.playbackState, 'playing');

  handlers.nexttrack();
  assert.equal(engine.current().id, 'hosanna');
  handlers.seekto({ seekTime: 42 });
  assert.equal(audio.currentTime, 42);
  handlers.seekbackward({});
  assert.equal(audio.currentTime, 32);
  handlers.seekforward({});
  assert.equal(audio.currentTime, 42);

  audio.duration = 268.12;
  engine._lastPositionState = 0;
  engine.updatePositionState();
  assert.equal(positionStates.length, 1);
  assert.equal(positionStates[0].duration, 268.12);
  assert.equal(positionStates[0].position, 42);
});

test('playback position restores paused where the listener left off', () => {
  const audio = new FakeAudio();
  const engine = new PlayerEngine({ tracks: DATA.tracks, audio });
  assert.equal(engine.restore(4, 87), true);
  assert.equal(engine.index, 4);
  assert.equal(audio.src, DATA.tracks[4].audio);
  assert.equal(audio.currentTime, 87);
  assert.equal(engine.state().playing, false, 'restore never autoplays');
  assert.equal(engine.restore(99, 0), false);
});

test('seek and invalid selections are safe', () => {
  const audio = new FakeAudio();
  const engine = new PlayerEngine({ tracks: DATA.tracks, audio });
  assert.equal(engine.select(99), false);
  assert.equal(engine.select(-1), false);
  engine.select(2);
  engine.seek(42);
  assert.equal(audio.currentTime, 42);
});

test('search groups results across books, tracks and chapters', () => {
  const hope = searchCatalog(DATA, 'hope');
  assert.ok(hope.books.length >= 1, 'books match on description');
  assert.ok(hope.chapters.length >= 1, 'chapters match on theme text');
  const song = searchCatalog(DATA, 'womanifesto');
  assert.equal(song.tracks.length, 1);
  assert.equal(song.tracks[0].item.id, 'womanifesto');
  assert.equal(song.tracks[0].index, 3);
  const none = searchCatalog(DATA, 'zzz-no-match');
  assert.deepEqual([none.books.length, none.tracks.length, none.chapters.length], [0, 0, 0]);
  const empty = searchCatalog(DATA, '   ');
  assert.deepEqual([empty.books.length, empty.tracks.length, empty.chapters.length], [0, 0, 0]);
});

test('video merge is by id and the API wins conflicts (F18)', () => {
  const manual = [
    { id: 'youtube-aaa', title: 'Manual A' },
    { id: 'youtube-bbb', title: 'Manual B' }
  ];
  const api = [
    { id: 'youtube-bbb', title: 'API B (fresher)' },
    { id: 'youtube-ccc', title: 'API C' }
  ];
  const merged = mergeVideos(manual, api);
  assert.equal(merged.length, 3);
  assert.equal(merged.find((v) => v.id === 'youtube-bbb').title, 'API B (fresher)');
  assert.ok(merged.find((v) => v.id === 'youtube-aaa'), 'manual-only entries survive');
  assert.deepEqual(JSON.parse(JSON.stringify(mergeVideos(manual, []))), manual, 'a failed fetch leaves the manual catalog untouched');
});

test('favorites toggle is a pure, persistable list operation', () => {
  let favs = [];
  favs = toggleId(favs, 'consolation');
  assert.deepEqual(favs, ['consolation']);
  favs = toggleId(favs, 'reason');
  assert.deepEqual(favs, ['consolation', 'reason']);
  const roundTrip = JSON.parse(JSON.stringify(favs));
  assert.deepEqual(toggleId(roundTrip, 'consolation'), ['reason']);
});

test('splash policy: full once a day, fast for returns, skip in-session', () => {
  assert.equal(splashMode({ sessionSeen: false, seenToday: false, reduced: false }), 'full');
  assert.equal(splashMode({ sessionSeen: false, seenToday: true, reduced: false }), 'fast');
  assert.equal(splashMode({ sessionSeen: true, seenToday: true, reduced: false }), 'skip');
  assert.equal(splashMode({ sessionSeen: false, seenToday: false, reduced: true }), 'skip');
});

test('invite payload carries the collected fields, trimmed', () => {
  const payload = buildInvitePayload(
    { name: '  Ada ', email: ' ada@example.com ', date: '2027-02-01', location: ' Orlando ', message: ' Women’s conference ' },
    { id: 'church-women', title: 'Church & women’s conference appearances' }
  );
  assert.deepEqual(JSON.parse(JSON.stringify(payload)), {
    type: 'Church & women’s conference appearances',
    typeId: 'church-women',
    name: 'Ada',
    email: 'ada@example.com',
    date: '2027-02-01',
    location: 'Orlando',
    message: 'Women’s conference'
  });
});

test('invite send posts the payload and failure keeps the UI honest', async () => {
  const payload = buildInvitePayload({ name: 'Ada', email: 'ada@example.com' }, { id: 'media-interviews', title: 'Media interviews' });
  let seenUrl = '';
  let seenBody = null;
  const okFetch = (url, init) => {
    seenUrl = url;
    seenBody = JSON.parse(init.body);
    return Promise.resolve({ ok: true, status: 200 });
  };
  const ok = await submitInvite(payload, okFetch, '/api/invite');
  assert.equal(ok.ok, true);
  assert.equal(seenUrl, '/api/invite');
  assert.deepEqual(seenBody, JSON.parse(JSON.stringify(payload)), 'the endpoint receives exactly the collected payload');

  const rejected = await submitInvite(payload, () => Promise.resolve({ ok: false, status: 502 }), '/api/invite');
  assert.equal(rejected.ok, false, 'a 502 surfaces as failure so the UI can offer retry + mailto');
  const offline = await submitInvite(payload, () => Promise.reject(new Error('offline')), '/api/invite');
  assert.equal(offline.ok, false);
  const noFetch = await submitInvite(payload, null, '/api/invite');
  assert.equal(noFetch.ok, false);
});

/* ---------------- The signature set ---------------- */

test('signature data is complete and mapped to the real catalog', () => {
  const sig = DATA.signature;
  assert.ok(sig, 'signature block exists');
  assert.deepEqual(JSON.parse(JSON.stringify(sig.checkin.colors.map((c) => c.id))), ['red', 'blue', 'green', 'gold']);
  for (const color of sig.checkin.colors) {
    assert.ok(findById(DATA.tracks, color.trackId), color.id + ' maps to a real track');
    assert.ok(findById(DATA.chapters, color.chapterId), color.id + ' maps to a real chapter');
  }
  assert.equal(sig.kintsugi.totalVeins, 12);
  assert.equal(sig.kintsugi.lines.length, 5);
  assert.ok(sig.releasePrompts.length >= 4, 'burn prompts exist');
  assert.match(sig.release.privacyLine, /stays on this phone/);
  assert.equal(sig.release.trackId, 'consolation');
  /* Every dove line is one of her existing lines — chapter quotes or the
   * profile quote. Nothing is put in her mouth that she has not said. */
  const herLines = new Set(DATA.chapters.map((c) => c.quote).filter(Boolean));
  herLines.add(DATA.profile.quote);
  for (const line of sig.dove.lines) {
    assert.ok(herLines.has(line), 'dove line must come from her existing content: ' + line.slice(0, 40));
  }
});

test('the dove is a real photograph everywhere — no drawn dove remains', () => {
  const clientSrc = readFileSync(join(appDir, 'client.js'), 'utf8');
  const dataSrc = readFileSync(join(appDir, 'data.js'), 'utf8');
  const indexSrc = readFileSync(join(appDir, 'index.html'), 'utf8');
  for (const [name, src] of [['client.js', clientSrc], ['data.js', dataSrc], ['index.html', indexSrc]]) {
    assert.ok(!/DOVE_PATHS|buildDoveSvg|dove-svg|'dove-line'/.test(src), name + ' carries no dove SVG builder or path data');
    assert.ok(!src.includes('🕊'), name + ' carries no dove emoji');
  }
  const dove = DATA.signature.dove;
  assert.match(dove.image, /^\.\.\/carine-dove\.webp$/, 'the dove reference is the local photo asset');
  assert.ok(dove.imageAlt && dove.imageAlt.length > 10, 'the photo carries alt text');
  assert.ok(clientSrc.includes('buildDovePhoto'), 'the app builds its doves from the photo');
});

test('check-in routing returns the mapped trio for each color', () => {
  for (const color of DATA.signature.checkin.colors) {
    const gift = checkinFor(DATA, color.id);
    assert.ok(gift, color.id);
    assert.equal(gift.color.id, color.id);
    assert.equal(gift.track.id, color.trackId);
    assert.equal(gift.chapter.id, color.chapterId);
    assert.equal(gift.line, gift.chapter.quote, 'the line to carry is the chapter’s own quote');
  }
  assert.equal(checkinFor(DATA, 'purple'), null);
  assert.equal(checkinFor(DATA, ''), null);
});

test('check-ins persist by date and the month renders as weather', () => {
  const start = {};
  const day1 = withCheckin(start, '2027-03-04', 'red');
  assert.deepEqual(start, {}, 'the stored object is never mutated in place');
  assert.equal(day1['2027-03-04'], 'red');
  const day2 = withCheckin(day1, '2027-03-04', 'gold');
  assert.equal(day2['2027-03-04'], 'gold', 'the weather can change within a day');
  const day3 = withCheckin(day2, '2027-03-09', 'blue');
  const march = checkinMonthDays(day3, 2027, 2);
  assert.equal(march.length, 31);
  assert.equal(march[3].colorId, 'gold');
  assert.equal(march[8].colorId, 'blue');
  assert.equal(march[0].colorId, null, 'a day with no check-in is quiet, not failed');
  const feb = checkinMonthDays({}, 2027, 1);
  assert.equal(feb.length, 28);
  assert.equal(dateKeyOf(new Date(2027, 2, 4)), '2027-03-04');
});

test('kintsugi veins grow with return days and never decrease', () => {
  const total = DATA.signature.kintsugi.totalVeins;
  let days = [];
  days = withVisitDay(days, '2027-03-01');
  days = withVisitDay(days, '2027-03-01');
  assert.equal(days.length, 1, 'the same day counts once');
  days = withVisitDay(days, '2027-03-03');
  assert.equal(kintsugiVeins(days.length, total), 2);
  let previous = 0;
  for (let n = 0; n <= 20; n++) {
    const veins = kintsugiVeins(n, total);
    assert.ok(veins >= previous, 'veins never decrease as days grow');
    assert.ok(veins <= total, 'veins never exceed the heart');
    previous = veins;
  }
  assert.equal(kintsugiVeins(99, total), total, 'the heart caps at full repair');
  assert.equal(kintsugiVeins(0, total), 0);
  const lines = DATA.signature.kintsugi.lines;
  assert.equal(kintsugiLine(lines, 0, total), lines[0]);
  assert.equal(kintsugiLine(lines, total, total), lines[lines.length - 1]);
  let lastIdx = 0;
  for (let v = 0; v <= total; v++) {
    const idx = lines.indexOf(kintsugiLine(lines, v, total));
    assert.ok(idx >= lastIdx, 'the line only ever moves forward');
    lastIdx = idx;
  }
});

test('road progress maps scroll fraction monotonically to sky phase', () => {
  assert.equal(roadProgress(0, 2000, 500), 0);
  assert.equal(roadProgress(1500, 2000, 500), 1);
  assert.equal(roadProgress(750, 2000, 500), 0.5);
  assert.equal(roadProgress(-40, 2000, 500), 0, 'overscroll clamps to the storm');
  assert.equal(roadProgress(9999, 2000, 500), 1, 'overscroll clamps to the sunrise');
  assert.equal(roadProgress(0, 400, 500), 1, 'a road too short to scroll rests at sunrise');
  let prev = -1;
  for (let top = 0; top <= 1500; top += 75) {
    const phase = roadProgress(top, 2000, 500);
    assert.ok(phase >= prev, 'phase is monotonic in scroll');
    prev = phase;
  }
});

test('dove payload carries the chosen line and the item deep link', () => {
  const base = 'https://carine-sanadina.vercel.app';
  const line = DATA.signature.dove.lines[2];
  const song = buildDovePayload(DATA, { line, kind: 'track', id: 'consolation', base });
  assert.equal(song.line, line);
  assert.equal(song.itemName, 'Consolation');
  assert.ok(song.text.includes(line), 'payload text carries the line');
  assert.ok(song.text.includes('Consolation'), 'payload text names the item');
  assert.equal(song.url, base + '/#/song/consolation');

  const book = buildDovePayload(DATA, { kind: 'book', id: 'if-its-red-toxic', base });
  assert.equal(book.url, base + '/#/book/if-its-red-toxic');
  assert.equal(book.line, DATA.signature.dove.lines[0], 'no line chosen falls back to the first');

  const chapter = buildDovePayload(DATA, { kind: 'chapter', id: 'red-flags-peace', base: base + '/' });
  assert.equal(chapter.url, base + '/#/chapter/red-flags-peace', 'a trailing slash on the base is normalized');

  const plain = buildDovePayload(DATA, { base });
  assert.equal(plain.url, base + '/');
  assert.equal(plain.itemName, '');
});

test('a dove carrying the audiobook links to the share page, so the share shows the cover card', () => {
  /* The app shell has no card meta, so a dove that linked into the app
   * arrived as bare text. A dove carrying the Dear Me audiobook — its
   * book page dove, or any of its chapters playing, including the free
   * Introduction — links to the dedicated share page instead, whose
   * meta tags carry the 3-D cover card. */
  const base = 'https://carine-sanadina.vercel.app';
  const shareUrl = DATA.audiobook.shareUrl;
  assert.ok(shareUrl.endsWith('/dear-me-audiobook.html'), 'the share page is the card URL');

  const bookDove = buildDovePayload(DATA, { kind: 'book', id: 'dear-me', base });
  assert.equal(bookDove.url, shareUrl, 'the Dear Me book dove links to the share page');
  assert.equal(bookDove.itemName, 'Dear Me');
  assert.ok(!bookDove.text.includes('http'), 'the dove text stays words only, no link inside it');

  const intro = buildDovePayload(DATA, { kind: 'track', id: 'dear-me-introduction', base });
  assert.equal(intro.url, shareUrl, 'a dove sent while the free Introduction plays links to the share page');
  assert.equal(intro.itemName, 'Introduction of Dear Me');
  assert.ok(intro.text.includes('Introduction of Dear Me'), 'the dove names what it carries');
  assert.ok(!intro.text.includes('http'), 'the dove text stays words only');

  const ch3 = buildDovePayload(DATA, { kind: 'track', id: 'dear-me-chapter-three', base });
  assert.equal(ch3.url, shareUrl, 'any audiobook chapter dove links to the share page');
  assert.equal(ch3.itemName, 'Chapter Three of Dear Me');

  const song = buildDovePayload(DATA, { kind: 'track', id: 'consolation', base });
  assert.equal(song.url, base + '/#/song/consolation', 'a music dove still deep-links into the app');

  const target = doveAudiobookTarget(DATA, { kind: 'track', id: 'dear-me-introduction' });
  assert.equal(target.book.id, 'dear-me');
  assert.equal(target.chapter.id, 'introduction');
  assert.equal(doveAudiobookTarget(DATA, { kind: 'track', id: 'consolation' }), null, 'a song is not an audiobook target');
  assert.equal(doveAudiobookTarget(DATA, { kind: 'book', id: 'if-its-red-toxic' }), null, 'another book is not an audiobook target');
});

/* ---------------- Book Flip (detail screens only) ---------------- */

test('book flip direction: forward, backward, and no turn', () => {
  assert.equal(flipDirection(0, 1), 'next');
  assert.equal(flipDirection(3, 7), 'next');
  assert.equal(flipDirection(2, 1), 'prev');
  assert.equal(flipDirection(5, 0), 'prev');
  assert.equal(flipDirection(4, 4), null, 'the same page does not turn');
  assert.equal(flipDirection(null, 1), null);
  assert.equal(flipDirection(0, undefined), null);
});

test('book flip lives in the detail screen only, with touch and reduced-motion paths', () => {
  const clientSrc = readFileSync(join(appDir, 'client.js'), 'utf8');
  const cssSrc = readFileSync(join(appDir, 'client.css'), 'utf8');
  assert.ok(clientSrc.includes('page-leaf'), 'the turning leaf exists');
  assert.ok(clientSrc.includes('function turnPage'), 'the page turn is implemented');
  assert.ok(clientSrc.includes("addEventListener('touchend'"), 'a touch swipe can turn the page');
  assert.ok(clientSrc.includes('flipReduced'), 'reduced motion is checked before any leaf is made');
  assert.ok(cssSrc.includes('@keyframes page-turn-next'), 'forward turn keyframes exist');
  assert.ok(cssSrc.includes('@keyframes page-turn-prev'), 'backward turn keyframes exist');
  assert.ok(cssSrc.includes('.page-leaf') && cssSrc.includes('pointer-events: none'),
    'the leaf can never trap taps or scroll');
  /* The flip is wired through openDetail nav state, which only the book
   * and chapter openers pass — Listen, Invite, Home and the tab router
   * never call openDetail, so they can never flip. */
  assert.equal((clientSrc.match(/nav: \{ kind: '(book|chapter)'/g) || []).length, 2,
    'exactly the book and chapter openers carry flip navigation');
  assert.ok(!/openDetail\([^)]*listen/i.test(clientSrc), 'no listen path opens a flipping detail');
});

test('release the red: prompts exist and typed words are never stored', () => {
  assert.ok(DATA.signature.releasePrompts.length >= 4);
  for (const prompt of DATA.signature.releasePrompts) {
    assert.ok(typeof prompt === 'string' && prompt.length > 8);
  }
  /* The privacy promise is structural, not a label: the release flow's
   * own source contains no storage call at all, so what a visitor types
   * cannot be written anywhere — it lives in the textarea and burns. */
  const source = readFileSync(join(appDir, 'client.js'), 'utf8');
  const start = source.indexOf('function openRelease');
  assert.ok(start >= 0, 'openRelease exists');
  const rest = source.slice(start + 10);
  const end = rest.indexOf('\n  function ');
  const region = rest.slice(0, end >= 0 ? end : 4000);
  assert.ok(!/store\.set|store\.setJSON|localStorage|sessionStorage/.test(region),
    'the release flow must never write the typed text to storage');
  assert.ok(region.includes('SIG.release.privacyLine'), 'the screen states the privacy line from data');
});

/* ---------------- Dear Me audiobook pre-release ---------------- */

test('Dear Me is book five, marked coming soon, with no price on the book', () => {
  const dearMe = DATA.books[DATA.books.length - 1];
  assert.equal(dearMe.id, 'dear-me');
  assert.equal(dearMe.number, '05');
  assert.equal(dearMe.comingSoon, true);
  assert.match(dearMe.cover, /^\.\.\//, 'cover is a local dist path');
  const booksStat = DATA.profile.stats.find((s) => s.label === 'Books');
  assert.equal(booksStat.value, '05', 'the profile stat counts the new book');
});

test('audiobook data is the pre-release shape Paul approved', () => {
  const ab = DATA.audiobook;
  assert.equal(ab.bookId, 'dear-me');
  assert.equal(ab.preOrderUrl, 'https://buy.stripe.com/7sYaEZ4xrehOd5ldVZ3gk05');
  assert.equal(ab.preOrderLabel, 'Pre-order the audiobook — $21');
  assert.equal(ab.priceLine, 'Introduction — free to listen. The full audiobook is $21.');
  assert.equal(ab.endpoint, '/api/audiobook-unlock');
  assert.deepEqual(JSON.parse(JSON.stringify(ab.chapters.map((c) => c.label))),
    ['Introduction', 'Chapter One', 'Chapter Two', 'Chapter Three', 'Chapter Four', 'Chapter Five', 'Conclusion']);
  assert.deepEqual(JSON.parse(JSON.stringify(ab.chapters.map((c) => c.title))),
    ['Introduction', 'The Parent I Became', 'When Correction Becomes Abuse',
      'How Parents Shape Sibling Relationships', 'Making Home a Safe Place',
      'When Children Carry Adult Responsibilities', 'Dear Me, It Can Change with Me']);
  /* Chapters only: no opening track anywhere in the list. */
  assert.ok(!ab.chapters.some((c) => /opening/i.test(c.id + ' ' + c.title + ' ' + (c.audio || ''))));
  const free = ab.chapters.filter((c) => c.free);
  assert.equal(free.length, 1, 'exactly one free chapter');
  assert.equal(free[0].id, 'introduction', 'the free chapter is the Introduction');
  const withAudio = ab.chapters.filter((c) => c.audio);
  assert.deepEqual(JSON.parse(JSON.stringify(withAudio.map((c) => c.id))), ['introduction', 'chapter-one', 'chapter-two', 'chapter-three', 'chapter-four', 'chapter-five']);
  for (const chapter of withAudio) {
    assert.match(chapter.audio, /^\.\.\//, chapter.id + ' audio is a local dist path');
    assert.ok(chapter.duration > 30, chapter.id + ' carries a measured duration');
  }
});

test('audiobook share keeps title, description and link in their own fields', () => {
  /* Paul's ruling (2026-12-30): separate the description from the
   * link within the share. The description is words only, never with
   * the link pasted inside it; the link travels in its own field. */
  const ab = DATA.audiobook;
  assert.equal(ab.shareTitle, 'Dear Me Audiobook by Carine Sanadina');
  assert.equal(ab.shareText, 'Hear the free Introduction and pre-order the full audiobook in Carine Sanadina’s app.');
  assert.equal(ab.shareUrl, 'https://carine-sanadina.vercel.app/dear-me-audiobook.html');
  assert.ok(!/https?:\/\//.test(ab.shareText), 'the share description holds no link');
  assert.ok(!/https?:\/\//.test(ab.shareTitle), 'the share title holds no link');
});

test('the audiobook share page carries a full visual card and no price', () => {
  const page = readFileSync(join(__dirname, '..', 'dear-me-audiobook.html'), 'utf8');
  const title = 'Dear Me Audiobook by Carine Sanadina';
  const desc = 'Hear the free Introduction and pre-order the full audiobook in Carine Sanadina’s app.';
  assert.ok(page.includes('<title>' + title + '</title>'), 'page title');
  assert.ok(page.includes('<meta name="description" content="' + desc + '">'), 'meta description');
  assert.ok(page.includes('<meta property="og:title" content="' + title + '">'), 'og:title');
  assert.ok(page.includes('<meta property="og:description" content="' + desc + '">'), 'og:description');
  assert.ok(page.includes('<meta property="og:image" content="https://carine-sanadina.vercel.app/Dear-Me-Cover.png">'),
    'og:image is the 3-D cover at an absolute production URL');
  assert.ok(page.includes('<meta property="og:url" content="https://carine-sanadina.vercel.app/dear-me-audiobook.html">'), 'og:url');
  assert.ok(page.includes('<meta name="twitter:card" content="summary_large_image">'), 'twitter:card');
  assert.ok(page.includes('<meta name="twitter:title" content="' + title + '">'), 'twitter:title');
  assert.ok(page.includes('<meta name="twitter:description" content="' + desc + '">'), 'twitter:description');
  assert.ok(page.includes('<meta name="twitter:image" content="https://carine-sanadina.vercel.app/Dear-Me-Cover.png">'), 'twitter:image');
  assert.ok(!desc.includes('http'), 'the card description is words only, no raw URL inside it');
  assert.ok(!page.includes('$21'), 'no price on the share page or its card');
  assert.ok(page.includes('href="https://carine-sanadina.vercel.app/#/book/dear-me"'),
    'the page button deep-links to the Dear Me book page in the app');
  assert.ok(page.includes('src="Dear-Me-Cover.png"'), 'the page shows the cover itself');
});

test('the build carries the share page into dist untouched', () => {
  const build = readFileSync(join(__dirname, '..', 'scripts', 'build.js'), 'utf8');
  assert.ok(build.includes("'dear-me-audiobook.html'"), 'build.js lists the share page for the dist copy');
});

test('composed share messages put the link on its own line, last', () => {
  /* Where the app composes a message itself (WhatsApp link, copied
   * text), the description comes first and the link follows on its
   * own line by itself, with nothing after it: never the link pasted
   * onto the end of the description line. */
  const client = readFileSync(join(appDir, 'client.js'), 'utf8');
  assert.ok(!client.includes("payload.text + ' ' + payload.url"), 'no share composition glues the link onto the text line');
  assert.ok(client.includes("payload.text + '\\n' + payload.url"), 'the WhatsApp and copy compositions use the separated layout');
  const dove = buildDovePayload(DATA, { line: 'A line', kind: 'book', id: 'dear-me', base: 'https://carine-sanadina.vercel.app' });
  assert.ok(!dove.text.includes(dove.url), 'the dove text never contains its link');
  const composed = dove.text + '\n' + dove.url;
  const lines = composed.split('\n');
  assert.equal(lines[lines.length - 1], dove.url, 'the link is the last line, alone');
});

test('chapter access: free plays, locked waits, unfinished is coming', () => {
  const intro = DATA.audiobook.chapters[0];
  const one = DATA.audiobook.chapters[1];
  const three = DATA.audiobook.chapters[3];
  const conclusion = DATA.audiobook.chapters[6];
  assert.equal(chapterAccess(intro, false), 'play', 'the Introduction is free without a code');
  assert.equal(chapterAccess(intro, true), 'play');
  assert.equal(chapterAccess(one, false), 'locked', 'a finished chapter needs the unlock');
  assert.equal(chapterAccess(one, true), 'play', 'the unlock opens finished chapters');
  assert.equal(chapterAccess(three, true), 'play', 'a finished chapter plays once unlocked');
  assert.equal(chapterAccess(three, false), 'locked');
  assert.equal(chapterAccess(conclusion, true), 'coming', 'an unlocked but unfinished chapter is still coming');
  assert.equal(chapterAccess(conclusion, false), 'locked');
  assert.equal(chapterAccess(null, true), 'coming');
});

test('the audiobook queue is the finished chapters in book order', () => {
  const queue = buildAudiobookQueue(DATA);
  assert.deepEqual(JSON.parse(JSON.stringify(queue.map((t) => t.chapterId))), ['introduction', 'chapter-one', 'chapter-two', 'chapter-three', 'chapter-four', 'chapter-five']);
  assert.equal(queue[0].title, 'Introduction');
  assert.equal(queue[1].title, 'Chapter One: The Parent I Became');
  assert.equal(queue[1].artist, 'Carine Sanadina');
  assert.equal(queue[1].cover, findById(DATA.books, 'dear-me').cover);
  /* The queue drives the shared engine like any other track list. */
  const audio = new FakeAudio();
  const engine = new PlayerEngine({ tracks: DATA.tracks, audio });
  engine.select(0);
  assert.equal(engine.current().id, 'consolation');
  engine.setQueue(queue);
  assert.equal(engine.current(), null, 'a queue swap clears the old selection');
  assert.equal(engine.select(1), true);
  assert.equal(audio.src, queue[1].audio);
  assert.equal(engine.current().id, 'dear-me-chapter-one');
  engine.setQueue(DATA.tracks);
  engine.select(0);
  assert.equal(engine.current().id, 'consolation', 'the music queue restores cleanly');
});

test('the playing chapter row shows pause, so its button never looks dead', () => {
  /* Paul, 2026-12-30: the Introduction played, but the play button in
   * the audiobook looked non-responsive. The row badge was static:
   * it said play while the chapter played, while it paused, always.
   * The badge must mirror the engine, like the music rows do. */
  const queue = buildAudiobookQueue(DATA);
  const intro = DATA.audiobook.chapters[0];
  const one = DATA.audiobook.chapters[1];
  const playing = { track: queue[0], playing: true, loading: false, error: false };
  const paused = { track: queue[0], playing: false, loading: false, error: false };
  const loading = { track: queue[0], playing: false, loading: true, error: false };
  const failed = { track: queue[0], playing: false, loading: false, error: true };
  const music = { track: DATA.tracks[0], playing: true, loading: false, error: false };
  const idle = { track: null, playing: false, loading: false, error: false };

  assert.deepEqual(JSON.parse(JSON.stringify(audiobookRowState(intro, playing))),
    { text: 'Free · ❚❚', active: true, playing: true, loading: false, error: false },
    'the free chapter shows pause, with its Free tag, while it plays');
  assert.equal(audiobookRowState(intro, paused).text, 'Free · ▶', 'paused shows play again');
  assert.equal(audiobookRowState(intro, loading).text, 'Free · …');
  assert.equal(audiobookRowState(intro, failed).text, 'Free · !');
  assert.equal(audiobookRowState(one, playing).active, false, 'a different chapter stays plain while the Introduction plays');
  assert.equal(audiobookRowState(one, { track: queue[1], playing: true, loading: false, error: false }).text, '❚❚',
    'an unlocked chapter shows pause without the Free tag');
  assert.equal(audiobookRowState(intro, music).active, false, 'a playing song never marks a chapter row');
  assert.equal(audiobookRowState(intro, idle).text, 'Free · ▶');
});

test('Now Playing stacks above the layers it opens from', () => {
  /* The other half of Paul's report: tapping a chapter opened Now
   * Playing underneath the book detail (detail 250 over nowplaying
   * 200), so its play and pause buttons could never be tapped at all.
   * Now Playing must cover the detail, search and screen layers, and
   * stay under the sheet root, because sheets open out of it. */
  const css = readFileSync(join(appDir, 'client.css'), 'utf8');
  const zOf = (selector) => {
    const rule = new RegExp('\\' + selector + '\\s*\\{[^}]*z-index:\\s*(\\d+)').exec(css);
    assert.ok(rule, selector + ' carries a z-index');
    return Number(rule[1]);
  };
  const nowPlaying = zOf('.nowplaying');
  assert.ok(nowPlaying > zOf('.detail'), 'Now Playing covers the book detail it opens from');
  assert.ok(nowPlaying > zOf('.searchlayer'), 'Now Playing covers the search layer it opens from');
  assert.ok(nowPlaying > zOf('.screenlayer'), 'Now Playing covers the screen layers it opens from');
  assert.ok(nowPlaying < zOf('.sheet-root'), 'sheets opened from Now Playing still cover it');
});

test('unlock code posts to the endpoint and failure stays honest', async () => {
  let seenUrl = '';
  let seenBody = null;
  const okFetch = (url, init) => {
    seenUrl = url;
    seenBody = JSON.parse(init.body);
    return Promise.resolve({ ok: true, status: 200 });
  };
  const ok = await submitUnlockCode('DM-1', okFetch, '/api/audiobook-unlock');
  assert.equal(ok.ok, true);
  assert.equal(seenUrl, '/api/audiobook-unlock');
  assert.deepEqual(seenBody, { code: 'DM-1' });

  const wrongFetch = () => Promise.resolve({
    ok: false, status: 401,
    json: () => Promise.resolve({ error: 'That code did not work. Check the code and try again.' })
  });
  const wrong = await submitUnlockCode('NOPE', wrongFetch, '/api/audiobook-unlock');
  assert.equal(wrong.ok, false);
  assert.equal(wrong.status, 401);
  assert.match(wrong.error, /did not work/, 'the server plain message reaches the UI');

  const offline = await submitUnlockCode('DM-1', () => Promise.reject(new Error('offline')), '/api/audiobook-unlock');
  assert.equal(offline.ok, false);
  const noFetch = await submitUnlockCode('DM-1', null, '/api/audiobook-unlock');
  assert.equal(noFetch.ok, false);
});

test('the audiobook panel lives in the book detail, nowhere else', () => {
  const clientSrc = readFileSync(join(appDir, 'client.js'), 'utf8');
  assert.ok(clientSrc.includes('buildAudiobookPanel'), 'the panel builder exists');
  assert.ok(clientSrc.includes('book.id === DATA.audiobook.bookId'), 'the panel is gated on the Dear Me book');
  assert.ok(!clientSrc.includes('00-Opening'), 'the opening file is never referenced');
  const dataSrc = readFileSync(join(appDir, 'data.js'), 'utf8');
  assert.ok(!dataSrc.includes('00-Opening'), 'the opening file is not in the data either');
});

/* ---------------- Audiobook visibility package ---------------- */

test('audiobook lookup is data-driven and only Dear Me matches today', () => {
  const dearMe = findById(DATA.books, 'dear-me');
  assert.equal(hasAudiobook(DATA, dearMe), true);
  assert.equal(audiobookForBook(DATA, dearMe), DATA.audiobook);
  for (const book of DATA.books) {
    if (book.id !== 'dear-me') assert.equal(hasAudiobook(DATA, book), false, book.id + ' has no audiobook');
  }
  assert.deepEqual(JSON.parse(JSON.stringify(booksWithAudiobooks(DATA).map((b) => b.id))), ['dear-me']);
  assert.equal(hasAudiobook(DATA, null), false);
  assert.equal(audiobookForBook(null, dearMe), null);
});

test('audiobook summary counts finished chapters and sums durations', () => {
  const dearMe = findById(DATA.books, 'dear-me');
  const summary = audiobookSummary(DATA, dearMe, false);
  assert.equal(summary.chapterCount, DATA.audiobook.chapters.filter((c) => c.audio).length);
  const expected = DATA.audiobook.chapters.reduce((s, c) => s + (c.audio ? (c.duration || 0) : 0), 0);
  assert.ok(Math.abs(summary.totalDuration - Math.round(expected * 100) / 100) < 0.01);
  assert.equal(summary.state, 'free');
  assert.equal(summary.stateLine, 'Introduction free');
  assert.equal(audiobookSummary(DATA, dearMe, true).state, 'unlocked');
  assert.equal(audiobookSummary(DATA, DATA.books[0], false), null);
  assert.equal(freeChapterForBook(DATA, dearMe).id, 'introduction');
  assert.equal(listenButtonLabel(DATA, dearMe), 'Listen: Introduction free');
});

test('search surfaces the audiobook book for audiobook and listen queries, with badge in the row builder', () => {
  for (const q of ['audiobook', 'listen', 'Dear Me']) {
    const results = searchCatalog(DATA, q);
    assert.ok(results.books.some((r) => r.item.id === 'dear-me'), q + ' surfaces Dear Me');
  }
  const other = searchCatalog(DATA, 'audiobook');
  assert.ok(other.books.every((r) => hasAudiobook(DATA, r.item)), 'only audiobook books surface for audiobook');
  const clientSrc = readFileSync(join(appDir, 'client.js'), 'utf8');
  assert.ok(clientSrc.includes("hasAudiobook(DATA, r.item) ? '🎧 Audiobook' : ''"), 'search rows carry the badge');
});

test('visibility: badge on both card types, listen button, strip, listen section, banner', () => {
  const clientSrc = readFileSync(join(appDir, 'client.js'), 'utf8');
  const cssSrc = readFileSync(join(appDir, 'client.css'), 'utf8');
  assert.ok(clientSrc.includes("audiobook-badge shelf-audiobook"), 'Home shelf badge');
  assert.ok(clientSrc.includes("audiobook-badge bc-audiobook"), 'Books grid badge');
  assert.ok(clientSrc.includes('🎧 Audiobook'), 'badge carries the headphone mark');
  assert.ok(clientSrc.includes('ab-listen-btn') && clientSrc.includes('listenButtonLabel(DATA, book)'), 'Listen button on the detail');
  assert.ok(clientSrc.includes('playAudiobookChapter(freeCh)'), 'Listen button plays through the existing audiobook path');
  assert.ok(clientSrc.includes('ab-detail-strip') && clientSrc.includes('Audiobook available. Introduction free to listen. Full book $21.'), 'detail strip wording');
  assert.ok(clientSrc.includes('Play Introduction'), 'strip Play Introduction action');
  assert.ok(clientSrc.includes('listen-audiobooks') && clientSrc.includes('audiobookSummary(DATA, book'), 'Listen Audiobooks section is data-driven');
  assert.ok(clientSrc.includes('buildAudiobookBanner') && clientSrc.includes('is now an audiobook. The Introduction is free.'), 'Home banner');
  assert.ok(cssSrc.includes('.audiobook-badge') && cssSrc.includes('.ab-detail-strip') && cssSrc.includes('.ab-banner') && cssSrc.includes('.listen-ab-card'), 'styles for the package');
  /* No price on cover cards: badge code adds no dollar amount. */
  assert.ok(!/shelf-audiobook[^)]*\$/.test(clientSrc) && !/bc-audiobook[^)]*\$/.test(clientSrc), 'no price on cards');
});

test('banner shows once per book and stays dismissed', () => {
  const dearMe = findById(DATA.books, 'dear-me');
  const key = audiobookBannerKey(DATA, dearMe);
  assert.equal(key, 'carine-app-audiobook-banner-dear-me');
  assert.equal(shouldShowAudiobookBanner(DATA, dearMe, null), true);
  assert.equal(shouldShowAudiobookBanner(DATA, dearMe, '1'), false, 'dismissed stays dismissed');
  assert.equal(shouldShowAudiobookBanner(DATA, DATA.books[0], null), false, 'books without an audiobook never announce');
  const clientSrc = readFileSync(join(appDir, 'client.js'), 'utf8');
  assert.ok(clientSrc.includes('store.set(key, \'1\')'), 'dismissal persists in the local store');
});

test('guide names the audiobook book and says the Introduction is free', () => {
  const text = audiobookGuideText(DATA);
  assert.ok(text.includes('Dear Me'), 'guide text names Dear Me');
  assert.ok(text.includes('Introduction is free'), 'guide text says the Introduction is free');
  const clientSrc = readFileSync(join(appDir, 'client.js'), 'utf8');
  assert.ok(clientSrc.includes("has(['audiobook'"), 'guide answers audiobook questions');
  assert.ok(clientSrc.includes('audiobookGuideText(DATA)'), 'guide uses the data-driven text');
  assert.ok(clientSrc.includes('answer.bookId'), 'guide offers the button that opens the book');
});
