/* Ground-up app client harness.
 * Loads app/data.js and app/client.js in a vm (no DOM) and exercises the
 * data module, the view router state machine, and — acceptance-critical —
 * the player engine: selecting a track must set the audio element's src to
 * that track and call play(), and engine state must mirror into listeners
 * (the same state the mini-player renders from). */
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
const { PlayerEngine, ViewRouter } = coreSandbox.module.exports;

class FakeAudio {
  constructor() {
    this.src = '';
    this.currentTime = 0;
    this.duration = NaN;
    this.paused = true;
    this.playCalls = 0;
    this.loadCalls = 0;
    this.handlers = {};
  }
  addEventListener(name, fn) { (this.handlers[name] = this.handlers[name] || []).push(fn); }
  load() { this.loadCalls += 1; }
  play() { this.playCalls += 1; this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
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
    assert.match(track.audio, /^(https:\/\/|\.\.\/)/, track.id + ' audio source');
  }
  assert.equal(DATA.defaultTrackId, 'halleluyah');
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

test('media session metadata is set for the selected track', () => {
  const audio = new FakeAudio();
  const handlers = {};
  class FakeMetadata { constructor(init) { Object.assign(this, init); } }
  const mediaSession = { metadata: null, setActionHandler: (name, fn) => { handlers[name] = fn; } };
  const engine = new PlayerEngine({ tracks: DATA.tracks, audio, mediaSession, mediaMetadata: FakeMetadata });
  engine.select(6); // Halleluyah
  assert.equal(mediaSession.metadata.title, 'Halleluyah');
  assert.equal(mediaSession.metadata.artist, 'Carine Sanadina');
  assert.equal(typeof handlers.nexttrack, 'function');
  handlers.nexttrack();
  assert.equal(engine.current().id, 'hosanna');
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
