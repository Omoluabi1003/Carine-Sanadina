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
  splashMode, buildInvitePayload, submitInvite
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
  assert.equal(DATA.books.length, 4);
  assert.equal(DATA.tracks.length, 10);
  assert.ok(DATA.chapters.length >= 8);
  assert.equal(DATA.invite.types.length, 6);
  for (const book of DATA.books) {
    assert.ok(book.title && book.description && book.cover && book.buyUrl.startsWith('https://'), book.id);
    assert.ok(!('price' in book), 'no invented prices');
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
