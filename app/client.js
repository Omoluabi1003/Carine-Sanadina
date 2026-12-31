/* Carine Sanadina — ground-up app client.
 * A data-driven single-page application. It owns its router and its audio
 * engine outright: track rows call the engine directly, the mini-player and
 * Now Playing are mirrors of the engine's state. Nothing here reaches into
 * the classic website's DOM or players.
 *
 * Behavior sprint notes (audit-driven):
 * - The engine's `playing` flag is driven ONLY by audio element events
 *   (Blocker A): play() rejections and load errors surface as a visible
 *   error state with retry, never a silent frozen 0:00.
 * - Media Session uses explicit play/pause handlers (never toggle),
 *   seekto/seekbackward/seekforward, playbackState and position state (F9).
 * - prev() follows the 3-second restart convention; progress mirrors are
 *   throttled separately from state mirrors (F12). */
(function () {
  'use strict';

  /* ---------------- Core: player engine (DOM-free, testable) ---------------- */

  function PlayerEngine(options) {
    this.tracks = options.tracks || [];
    this.audio = options.audio;
    this.mediaSession = options.mediaSession || null;
    this.mediaMetadata = options.mediaMetadata || null;
    this.index = -1;
    this.playing = false;
    this.loading = false;
    this.error = false;
    this.shuffle = false;
    this.repeat = 'off'; /* 'off' | 'all' | 'one' */
    this.order = null;   /* shuffled play order (array of track indices) */
    this._plannedOrder = null; /* fresh order planned for the wrap past the end of `order` */
    this.listeners = { state: [], progress: [] };
    this._lastPositionState = 0;
    var self = this;
    if (this.audio && this.audio.addEventListener) {
      this.audio.addEventListener('play', function () { self.playing = true; self.error = false; self.emit(); self.syncMediaSessionState(); });
      this.audio.addEventListener('pause', function () { self.playing = false; self.emit(); self.syncMediaSessionState(); });
      this.audio.addEventListener('playing', function () { self.loading = false; self.emit(); });
      this.audio.addEventListener('waiting', function () { self.loading = true; self.emit(); });
      this.audio.addEventListener('canplay', function () { self.loading = false; self.emit(); });
      this.audio.addEventListener('error', function () {
        self.loading = false; self.playing = false; self.error = true;
        self.emit(); self.syncMediaSessionState();
      });
      this.audio.addEventListener('ended', function () { self.handleEnded(); });
      this.audio.addEventListener('timeupdate', function () { self.emitProgress(); self.updatePositionState(); });
      this.audio.addEventListener('loadedmetadata', function () { self.emit(); self.updatePositionState(); });
    }
    if (this.mediaSession && this.mediaSession.setActionHandler) {
      try {
        this.mediaSession.setActionHandler('play', function () { self.playAudio(); });
        this.mediaSession.setActionHandler('pause', function () { self.pauseAudio(); });
        this.mediaSession.setActionHandler('previoustrack', function () { self.prev(); });
        this.mediaSession.setActionHandler('nexttrack', function () { self.next(); });
        this.mediaSession.setActionHandler('seekto', function (details) {
          if (details && typeof details.seekTime === 'number') self.seek(details.seekTime);
        });
        this.mediaSession.setActionHandler('seekbackward', function (details) {
          var off = (details && details.seekOffset) || 10;
          self.seek(Math.max(0, (self.audio ? self.audio.currentTime || 0 : 0) - off));
        });
        this.mediaSession.setActionHandler('seekforward', function (details) {
          var off = (details && details.seekOffset) || 10;
          self.seek((self.audio ? self.audio.currentTime || 0 : 0) + off);
        });
      } catch (e) { /* Media Session is progressive enhancement. */ }
    }
  }
  PlayerEngine.prototype.on = function (fn) { this.listeners.state.push(fn); };
  PlayerEngine.prototype.onProgress = function (fn) { this.listeners.progress.push(fn); };
  PlayerEngine.prototype.emit = function () {
    var state = this.state();
    this.listeners.state.forEach(function (fn) { fn(state); });
  };
  PlayerEngine.prototype.emitProgress = function () {
    var state = this.state();
    this.listeners.progress.forEach(function (fn) { fn(state); });
  };
  PlayerEngine.prototype.current = function () {
    return this.index >= 0 ? this.tracks[this.index] : null;
  };
  PlayerEngine.prototype.state = function () {
    var track = this.current();
    return {
      index: this.index,
      track: track,
      playing: this.playing,
      loading: this.loading,
      error: this.error,
      shuffle: this.shuffle,
      repeat: this.repeat,
      upNext: this.nextUp(),
      currentTime: this.audio ? (this.audio.currentTime || 0) : 0,
      duration: this.audio && isFinite(this.audio.duration) ? this.audio.duration : (track ? track.duration : null)
    };
  };
  PlayerEngine.prototype.buildOrder = function () {
    var order = this.tracks.map(function (_, i) { return i; });
    for (var i = order.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = order[i]; order[i] = order[j]; order[j] = tmp;
    }
    /* Anchor the order on the track that is playing, like a real player:
     * it stays current and everything after it is the shuffled queue. */
    if (this.index >= 0) {
      var at = order.indexOf(this.index);
      if (at > 0) { order.splice(at, 1); order.unshift(this.index); }
    }
    this.order = order;
    this._plannedOrder = null;
  };
  /* The fresh shuffled order that takes over when the current order runs
   * out, planned ahead so Up Next can preview the wrap honestly. Anchored
   * on the current track, so the first track after the wrap is a genuinely
   * different, random one — never the old order simply looping. */
  PlayerEngine.prototype.planOrder = function () {
    if (this._plannedOrder) return this._plannedOrder;
    var rest = [];
    for (var i = 0; i < this.tracks.length; i++) if (i !== this.index) rest.push(i);
    for (var k = rest.length - 1; k > 0; k--) {
      var j = Math.floor(Math.random() * (k + 1));
      var tmp = rest[k]; rest[k] = rest[j]; rest[j] = tmp;
    }
    this._plannedOrder = [this.index].concat(rest);
    return this._plannedOrder;
  };
  PlayerEngine.prototype.orderPosition = function (index) {
    if (!this.shuffle) return index;
    if (!this.order) this.buildOrder();
    var pos = this.order.indexOf(index);
    return pos === -1 ? 0 : pos;
  };
  PlayerEngine.prototype.indexInOrder = function (position) {
    var n = this.tracks.length;
    if (!n) return -1;
    var pos = ((position % n) + n) % n;
    return this.shuffle ? this.order[pos] : pos;
  };
  PlayerEngine.prototype.stepIndex = function (from, dir) {
    return this.indexInOrder(this.orderPosition(from) + dir);
  };
  /* What automatic advance (track end) would play next; null = stop. */
  PlayerEngine.prototype.peekNext = function () {
    if (this.index < 0 || !this.tracks.length) return null;
    if (this.repeat === 'one') return this.index;
    var pos = this.orderPosition(this.index);
    if (pos < this.tracks.length - 1) return this.indexInOrder(pos + 1);
    if (this.repeat === 'off') return null;
    if (this.shuffle) return this.tracks.length < 2 ? this.index : this.planOrder()[1];
    return this.indexInOrder(0);
  };
  /* The track a forward step actually lands on. Agrees with peekNext()
   * wherever peekNext() is non-null; stepping past the end of a shuffled
   * order consumes the planned fresh order instead of looping the old one. */
  PlayerEngine.prototype.advanceIndex = function () {
    var n = this.tracks.length;
    if (!n) return -1;
    if (this.index < 0) return 0;
    if (n < 2) return this.index;
    var pos = this.orderPosition(this.index);
    if (pos < n - 1) return this.indexInOrder(pos + 1);
    if (this.shuffle) {
      var plan = this.planOrder();
      this.order = plan;
      this._plannedOrder = null;
      return plan[1];
    }
    return this.indexInOrder(0);
  };
  PlayerEngine.prototype.nextUp = function () {
    var next = this.peekNext();
    return next == null ? null : this.tracks[next];
  };
  PlayerEngine.prototype.setShuffle = function (on) {
    this.shuffle = !!on;
    if (this.shuffle) this.buildOrder(); else { this.order = null; this._plannedOrder = null; }
    this.emit();
  };
  PlayerEngine.prototype.setRepeat = function (mode) {
    if (mode !== 'off' && mode !== 'all' && mode !== 'one') return this.repeat;
    this.repeat = mode;
    this.emit();
    return this.repeat;
  };
  PlayerEngine.prototype.cycleRepeat = function () {
    this.repeat = this.repeat === 'off' ? 'all' : (this.repeat === 'all' ? 'one' : 'off');
    this.emit();
    return this.repeat;
  };
  PlayerEngine.prototype.playAudio = function () {
    if (this.index < 0) return this.select(0);
    if (!this.audio) return false;
    this.loading = true;
    var self = this;
    var attempt = null;
    try { attempt = this.audio.play(); } catch (e) { this.loading = false; this.emit(); return false; }
    if (attempt && typeof attempt.catch === 'function') {
      attempt.catch(function () { self.loading = false; self.emit(); });
    }
    this.emit();
    return true;
  };
  PlayerEngine.prototype.pauseAudio = function () {
    if (this.audio) this.audio.pause();
    return true;
  };
  PlayerEngine.prototype.select = function (index, opts) {
    opts = opts || {};
    if (index < 0 || index >= this.tracks.length) return false;
    var track = this.tracks[index];
    var sameTrack = index === this.index && this.audio && this.audio.src;
    this.index = index;
    this._plannedOrder = null; /* a planned wrap belongs to the old position */
    this.error = false;
    if (!sameTrack) {
      this.loading = true;
      this.audio.src = track.audio;
      if (typeof this.audio.load === 'function') this.audio.load();
    }
    this.updateMediaSession(track);
    if (opts.autoplay !== false) this.playAudio(); else this.emit();
    return true;
  };
  /* Swap the queue the engine plays from (the music catalog, or the
   * Dear Me audiobook chapters). The current selection is cleared so no
   * index can point into the wrong list; callers select right after. */
  PlayerEngine.prototype.setQueue = function (tracks) {
    this.tracks = tracks || [];
    this.index = -1;
    this.order = null;
    this._plannedOrder = null;
    this.error = false;
    this.loading = false;
    this.emit();
    return this.tracks.length;
  };
  PlayerEngine.prototype.restore = function (index, position) {
    if (index < 0 || index >= this.tracks.length) return false;
    var track = this.tracks[index];
    this.index = index;
    this.error = false;
    this.audio.src = track.audio;
    if (typeof this.audio.load === 'function') this.audio.load();
    this.updateMediaSession(track);
    var self = this;
    var seekIt = function () {
      if (isFinite(position) && position > 0) { try { self.audio.currentTime = position; } catch (e) {} }
      self.emit();
    };
    if (this.audio.readyState >= 1 || !this.audio.addEventListener) seekIt();
    else {
      var once = function () {
        seekIt();
        if (self.audio.removeEventListener) self.audio.removeEventListener('loadedmetadata', once);
      };
      this.audio.addEventListener('loadedmetadata', once);
    }
    this.emit();
    return true;
  };
  PlayerEngine.prototype.retry = function () {
    if (this.index < 0) return false;
    var track = this.tracks[this.index];
    this.error = false;
    this.loading = true;
    this.audio.src = track.audio;
    if (typeof this.audio.load === 'function') this.audio.load();
    this.playAudio();
    this.emit();
    return true;
  };
  PlayerEngine.prototype.toggle = function () {
    if (this.index < 0) return this.select(0);
    return this.playing ? this.pauseAudio() : this.playAudio();
  };
  PlayerEngine.prototype.next = function () {
    if (!this.tracks.length) return false;
    if (this.index < 0) return this.select(0);
    return this.select(this.advanceIndex());
  };
  PlayerEngine.prototype.prev = function () {
    if (!this.tracks.length) return false;
    if (this.index < 0) return this.select(0);
    if (this.audio && (this.audio.currentTime || 0) > 3) { this.seek(0); return true; }
    return this.select(this.stepIndex(this.index, -1));
  };
  PlayerEngine.prototype.handleEnded = function () {
    if (this.repeat === 'one' && this.index >= 0) {
      this.seek(0);
      this.playAudio();
      return;
    }
    var next = this.peekNext();
    if (next == null) {
      this.playing = false;
      this.emit();
      this.syncMediaSessionState();
      return;
    }
    this.select(this.advanceIndex());
  };
  PlayerEngine.prototype.seek = function (seconds) {
    if (this.audio) { try { this.audio.currentTime = seconds; } catch (e) {} }
    this.emit();
  };
  PlayerEngine.prototype.updateMediaSession = function (track) {
    if (!this.mediaSession || !this.mediaMetadata || !track) return;
    try {
      this.mediaSession.metadata = new this.mediaMetadata({
        title: track.title,
        artist: track.artist,
        album: 'Carine Sanadina',
        artwork: [{ src: new URL(track.cover, 'https://carine-sanadina.vercel.app/').href, sizes: '512x512' }]
      });
    } catch (e) { /* Media Session is progressive enhancement. */ }
    this.syncMediaSessionState();
  };
  PlayerEngine.prototype.syncMediaSessionState = function () {
    if (!this.mediaSession) return;
    try {
      this.mediaSession.playbackState = this.playing ? 'playing' : (this.index < 0 ? 'none' : 'paused');
    } catch (e) {}
  };
  PlayerEngine.prototype.updatePositionState = function () {
    if (!this.mediaSession || typeof this.mediaSession.setPositionState !== 'function') return;
    var now = Date.now();
    if (now - this._lastPositionState < 2000) return;
    var duration = this.audio ? this.audio.duration : NaN;
    if (!isFinite(duration) || duration <= 0) return;
    this._lastPositionState = now;
    try {
      this.mediaSession.setPositionState({
        duration: duration,
        playbackRate: this.audio.playbackRate || 1,
        position: Math.min(Math.max(0, this.audio.currentTime || 0), duration)
      });
    } catch (e) {}
  };

  /* ---------------- Core: view router (DOM-free state, testable) ---------------- */

  function ViewRouter(names) {
    this.names = names.slice();
    this.current = names[0];
    this.scrollPositions = {};
  }
  ViewRouter.prototype.go = function (name, currentScrollTop) {
    if (this.names.indexOf(name) === -1 || name === this.current) return null;
    if (typeof currentScrollTop === 'number') this.scrollPositions[this.current] = currentScrollTop;
    var from = this.current;
    var direction = this.names.indexOf(name) > this.names.indexOf(from) ? 'right' : 'left';
    this.current = name;
    return { from: from, to: name, direction: direction, restoreScroll: this.scrollPositions[name] || 0 };
  };
  ViewRouter.prototype.saveScroll = function (name, value) { this.scrollPositions[name] = value; };

  /* ---------------- Core: pure helpers (testable) ---------------- */

  function searchCatalog(data, query) {
    var q = String(query == null ? '' : query).trim().toLowerCase();
    var out = { books: [], tracks: [], chapters: [] };
    if (!q) return out;
    var hit = function () {
      for (var i = 0; i < arguments.length; i++) {
        if (arguments[i] && String(arguments[i]).toLowerCase().indexOf(q) !== -1) return true;
      }
      return false;
    };
    (data.books || []).forEach(function (book, i) {
      var viaAudiobook = hasAudiobook(data, book) && (q === 'audiobook' || q === 'listen' || hit('audiobook', 'listen to the audiobook'));
      if (viaAudiobook || hit(book.title, book.shortTitle, book.description)) out.books.push({ index: i, item: book });
    });
    (data.tracks || []).forEach(function (track, i) {
      if (hit(track.title, track.artist, track.genre, track.mood, track.description)) out.tracks.push({ index: i, item: track });
    });
    (data.chapters || []).forEach(function (chapter, i) {
      if (hit(chapter.title, chapter.kicker, chapter.quote, (chapter.paragraphs || []).join(' '))) out.chapters.push({ index: i, item: chapter });
    });
    return out;
  }

  /* Merge a live video catalog into the manual one, by video id.
   * API entries win conflicts; manual-only entries survive (F18). */
  function mergeVideos(manual, apiItems) {
    var byId = {};
    var order = [];
    (manual || []).forEach(function (v) { byId[v.id] = v; order.push(v.id); });
    (apiItems || []).forEach(function (v) {
      if (!byId[v.id]) order.push(v.id);
      byId[v.id] = v;
    });
    return order.map(function (id) { return byId[id]; });
  }

  function toggleId(list, id) {
    var copy = (list || []).slice();
    var i = copy.indexOf(id);
    if (i === -1) copy.push(id); else copy.splice(i, 1);
    return copy;
  }

  /* Splash policy (F2/F22 + returning-user fast path):
   * 'skip' — already seen this session, or reduced motion.
   * 'fast' — full film already shown today: poster fade only.
   * 'full' — play the film. */
  function splashMode(opts) {
    opts = opts || {};
    if (opts.sessionSeen || opts.reduced) return 'skip';
    if (opts.seenToday) return 'fast';
    return 'full';
  }

  function buildInvitePayload(fields, type) {
    fields = fields || {};
    var clean = function (v) { return String(v == null ? '' : v).trim(); };
    return {
      type: type ? clean(type.title) : '',
      typeId: type ? clean(type.id) : '',
      name: clean(fields.name),
      email: clean(fields.email),
      date: clean(fields.date),
      location: clean(fields.location),
      message: clean(fields.message)
    };
  }

  /* POST the invitation. Never throws: resolves { ok } so the UI can keep
   * the visitor's typed details and offer the mailto fallback on failure. */
  function submitInvite(payload, fetchFn, endpoint) {
    if (typeof fetchFn !== 'function') return Promise.resolve({ ok: false, error: 'unavailable' });
    var attempt;
    try {
      attempt = fetchFn(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } catch (e) {
      return Promise.resolve({ ok: false, error: 'network' });
    }
    return Promise.resolve(attempt).then(function (response) {
      if (response && response.ok) return { ok: true };
      return { ok: false, error: 'rejected', status: response ? response.status : 0 };
    }, function () {
      return { ok: false, error: 'network' };
    });
  }

  /* ---------------- Core: Dear Me audiobook (DOM-free, testable) ----------------
   * Pre-release rules, kept pure so the tests can pin them: the
   * Introduction is free for everyone; a chapter with no audio yet is
   * still being made; every other chapter needs the buyer's unlock. */

  function chapterAccess(chapter, unlocked) {
    if (!chapter) return 'coming';
    if (chapter.free) return chapter.audio ? 'play' : 'coming';
    if (!unlocked) return 'locked';
    return chapter.audio ? 'play' : 'coming';
  }

  /* The playable chapters as player tracks, in book order. The cover is
   * the book's own cover, and the artist line is hers. */
  function buildAudiobookQueue(data) {
    var book = data ? findById(data.books, data.audiobook ? data.audiobook.bookId : '') : null;
    var chapters = (data && data.audiobook && data.audiobook.chapters) || [];
    return chapters.filter(function (chapter) { return !!chapter.audio; }).map(function (chapter) {
      return {
        id: 'dear-me-' + chapter.id,
        chapterId: chapter.id,
        title: chapter.label === chapter.title ? chapter.title : chapter.label + ': ' + chapter.title,
        artist: 'Carine Sanadina',
        cover: book ? book.cover : '',
        audio: chapter.audio,
        duration: chapter.duration || null,
        description: 'Dear Me audiobook',
        about: 'From the Dear Me audiobook.',
        credits: 'Written by Carine Sanadina.'
      };
    });
  }

  /* Data-driven audiobook lookup: a book has an audiobook when its id
   * matches the audiobook entry in the data. A future book with its own
   * audiobook entry gets the same badges, strip, Listen section and
   * Guide treatment with no new client code. */
  function audiobookForBook(data, book) {
    if (!data || !data.audiobook || !book) return null;
    return book.id === data.audiobook.bookId ? data.audiobook : null;
  }
  function hasAudiobook(data, book) { return !!audiobookForBook(data, book); }
  function booksWithAudiobooks(data) {
    return ((data && data.books) || []).filter(function (book) { return hasAudiobook(data, book); });
  }
  function freeChapterForBook(data, book) {
    var ab = audiobookForBook(data, book);
    if (!ab) return null;
    var free = null;
    (ab.chapters || []).forEach(function (c) { if (c.free && c.audio && !free) free = c; });
    return free;
  }
  function listenButtonLabel(data, book) {
    var free = freeChapterForBook(data, book);
    return free ? 'Listen: ' + free.label + ' free' : 'Listen to the audiobook';
  }
  function audiobookSummary(data, book, unlocked) {
    var ab = audiobookForBook(data, book);
    if (!ab) return null;
    var finished = (ab.chapters || []).filter(function (c) { return !!c.audio; });
    var total = finished.reduce(function (sum, c) { return sum + (Number(c.duration) || 0); }, 0);
    var free = freeChapterForBook(data, book);
    return {
      book: book, audiobook: ab, chapterCount: finished.length,
      totalDuration: Math.round(total * 100) / 100,
      freeChapter: free,
      state: unlocked ? 'unlocked' : (free ? 'free' : 'locked'),
      stateLine: unlocked ? 'Unlocked' : (free ? 'Introduction free' : 'Locked')
    };
  }
  function audiobookBannerKey(data, book) {
    var ab = audiobookForBook(data, book);
    return ab ? 'carine-app-audiobook-banner-' + ab.bookId : '';
  }
  function shouldShowAudiobookBanner(data, book, dismissedValue) {
    return hasAudiobook(data, book) && dismissedValue !== '1';
  }
  function audiobookGuideText(data) {
    var books = booksWithAudiobooks(data);
    if (!books.length) return '';
    var names = books.map(function (b) { return b.shortTitle || b.title; }).join(', ');
    var free = freeChapterForBook(data, books[0]);
    return names + ' is available as an audiobook in this app.' + (free ? ' The ' + free.label + ' is free to listen.' : '') + ' The other chapters unlock with a personal code after pre-order.';
  }

  /* What a chapter row's state badge should say for a given engine
   * state. The chapter that is loaded shows pause while it plays and
   * play while it is paused, so its button can never look dead; every
   * other chapter (and any music track) leaves the plain play badge.
   * Mirrors what the music rows do in renderPlayerMirrors. */
  function audiobookRowState(chapter, state) {
    var prefix = chapter && chapter.free ? 'Free · ' : '';
    var track = state && state.track;
    var active = !!(chapter && track && track.chapterId === chapter.id);
    if (!active) return { text: prefix + '▶', active: false, playing: false, loading: false, error: false };
    if (state.error) return { text: prefix + '!', active: true, playing: false, loading: false, error: true };
    if (state.loading) return { text: prefix + '…', active: true, playing: false, loading: true, error: false };
    return { text: prefix + (state.playing ? '❚❚' : '▶'), active: true, playing: !!state.playing, loading: false, error: false };
  }

  /* POST an unlock code. Never throws: resolves { ok } so the UI can show
   * the server's plain message on failure, the same shape as submitInvite. */
  function submitUnlockCode(code, fetchFn, endpoint) {
    if (typeof fetchFn !== 'function') return Promise.resolve({ ok: false, error: 'unavailable' });
    var attempt;
    try {
      attempt = fetchFn(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: String(code == null ? '' : code) })
      });
    } catch (e) {
      return Promise.resolve({ ok: false, error: 'network' });
    }
    return Promise.resolve(attempt).then(function (response) {
      if (response && response.ok) return { ok: true };
      var status = response ? response.status : 0;
      if (response && typeof response.json === 'function') {
        return Promise.resolve(response.json()).then(function (body) {
          return { ok: false, error: (body && body.error) || 'rejected', status: status };
        }, function () {
          return { ok: false, error: 'rejected', status: status };
        });
      }
      return { ok: false, error: 'rejected', status: status };
    }, function () {
      return { ok: false, error: 'network' };
    });
  }

  /* ---------------- Core: signature-set logic (DOM-free, testable) ----------------
   * The features that could only be Carine's: the Is It Red? check-in,
   * the Road to Sunshine, Release the Red, the Kintsugi Heart and
   * Send a Dove. All state is local to the device; nothing here scores,
   * streaks or shames — a missed day is just weather. */

  function findById(list, id) {
    var found = null;
    (list || []).forEach(function (item) { if (item && item.id === id) found = item; });
    return found;
  }

  /* The check-in routes a color to its curated trio from the catalog:
   * one song, one chapter, and that chapter's own line to carry. */
  function checkinFor(data, colorId) {
    var sig = data && data.signature && data.signature.checkin;
    if (!sig) return null;
    var color = findById(sig.colors, colorId);
    if (!color) return null;
    var track = findById(data.tracks, color.trackId);
    var chapter = findById(data.chapters, color.chapterId);
    if (!track || !chapter) return null;
    return {
      color: color,
      track: track,
      chapter: chapter,
      line: chapter.quote || data.profile.quote
    };
  }

  function dateKeyOf(date) {
    var m = String(date.getMonth() + 1).padStart(2, '0');
    var d = String(date.getDate()).padStart(2, '0');
    return date.getFullYear() + '-' + m + '-' + d;
  }

  /* Check-ins persist by date key. Returns a new object; the input is
   * never mutated, and a null color clears the day. */
  function withCheckin(checkins, dateKey, colorId) {
    var next = {};
    Object.keys(checkins || {}).forEach(function (k) { next[k] = checkins[k]; });
    if (colorId) next[dateKey] = colorId; else delete next[dateKey];
    return next;
  }

  /* The month as weather: one entry per day of the month, each carrying
   * the color named that day (or null — a quiet day, not a lost day). */
  function checkinMonthDays(checkins, year, monthIndex) {
    var daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    var out = [];
    for (var day = 1; day <= daysInMonth; day++) {
      var key = year + '-' + String(monthIndex + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0');
      out.push({ day: day, dateKey: key, colorId: (checkins && checkins[key]) || null });
    }
    return out;
  }

  function withVisitDay(days, key) {
    var list = (days || []).slice();
    if (list.indexOf(key) === -1) { list.push(key); list.sort(); }
    return list;
  }

  /* One new gold vein per return day, capped at the heart's veins.
   * The count can only ever grow: repair is never taken back. */
  function kintsugiVeins(visitDayCount, totalVeins) {
    var n = Math.max(0, Math.floor(Number(visitDayCount) || 0));
    var total = Math.max(0, Math.floor(Number(totalVeins) || 0));
    return Math.min(n, total);
  }

  function kintsugiLine(lines, veins, totalVeins) {
    if (!lines || !lines.length) return '';
    if (!totalVeins || veins <= 0) return lines[0];
    if (veins >= totalVeins) return lines[lines.length - 1];
    var idx = Math.round((veins / totalVeins) * (lines.length - 1));
    return lines[Math.min(lines.length - 1, Math.max(1, idx))];
  }

  /* Scroll fraction along the Road, clamped and monotonic: 0 at the
   * storm, 1 at the sunrise. A road too short to scroll shows sunrise. */
  function roadProgress(scrollTop, scrollHeight, clientHeight) {
    var max = (scrollHeight || 0) - (clientHeight || 0);
    if (max <= 0) return 1;
    var f = (scrollTop || 0) / max;
    return f < 0 ? 0 : (f > 1 ? 1 : f);
  }

  /* Book Flip: which way a page turn goes between two items in the same
   * sequence (chapters, or books). Forward is a page turning over to the
   * left ('next'), backward is a page coming back from the left ('prev').
   * Same item, or a jump across sequences, is no turn at all (null). */
  function flipDirection(fromIndex, toIndex) {
    if (typeof fromIndex !== 'number' || typeof toIndex !== 'number') return null;
    if (toIndex > fromIndex) return 'next';
    if (toIndex < fromIndex) return 'prev';
    return null;
  }

  /* When a dove carries the audiobook — the audiobook's book, or one of
   * its chapters playing in the player (queue tracks are not music
   * tracks, so the plain lookups miss them) — resolve it to the book and
   * the chapter, or return null. A dove carrying the audiobook must link
   * to the audiobook share page, the one page whose meta tags carry the
   * book's cover card; the app shell it would otherwise link to has no
   * card meta at all, so those shares arrived as bare text. */
  function doveAudiobookTarget(data, selection) {
    var ab = data && data.audiobook;
    if (!ab || !selection) return null;
    if (selection.kind === 'book' && selection.id === ab.bookId) {
      return { book: findById(data.books, ab.bookId), chapter: null };
    }
    if (selection.kind === 'track') {
      var queue = buildAudiobookQueue(data);
      for (var i = 0; i < queue.length; i++) {
        if (queue[i].id === selection.id) {
          var chapter = null;
          (ab.chapters || []).forEach(function (c) { if (c.id === queue[i].chapterId) chapter = c; });
          return { book: findById(data.books, ab.bookId), chapter: chapter };
        }
      }
    }
    return null;
  }

  /* A dove to send: one of her lines, optionally carrying a book, song
   * or chapter, with a deep link back into the app at that item. A dove
   * carrying the audiobook links to the audiobook share page instead,
   * so the shared link shows the book's visual card. The description
   * stays words only and the link stays in its own field. */
  function buildDovePayload(data, selection) {
    selection = selection || {};
    var dove = (data && data.signature && data.signature.dove) || {};
    var lines = dove.lines || [];
    var line = selection.line || lines[0] || '';
    var base = String(selection.base || '').replace(/#.*$/, '').replace(/\/+$/, '');
    var item = null;
    var frag = '';
    if (selection.kind === 'book') { item = findById(data.books, selection.id); if (item) frag = '#/book/' + item.id; }
    else if (selection.kind === 'track') { item = findById(data.tracks, selection.id); if (item) frag = '#/song/' + item.id; }
    else if (selection.kind === 'chapter') { item = findById(data.chapters, selection.id); if (item) frag = '#/chapter/' + item.id; }
    var itemName = item ? (item.shortTitle || item.title) : '';
    var url = base + '/' + frag;
    var abTarget = doveAudiobookTarget(data, selection);
    if (abTarget) {
      var abBookName = abTarget.book ? (abTarget.book.shortTitle || abTarget.book.title) : '';
      itemName = abTarget.chapter ? (abTarget.chapter.label + ' of ' + abBookName) : abBookName;
      if (data.audiobook.shareUrl) url = data.audiobook.shareUrl;
    }
    var text = '“' + line + '”\n— ' + (itemName ? 'from ' + itemName + ', by ' : '') + 'Carine Sanadina\nOpen her app:';
    return {
      title: dove.shareTitle || 'A dove from Carine Sanadina',
      text: text,
      url: url,
      line: line,
      itemName: itemName
    };
  }

  var api = {
    PlayerEngine: PlayerEngine,
    ViewRouter: ViewRouter,
    searchCatalog: searchCatalog,
    mergeVideos: mergeVideos,
    toggleId: toggleId,
    splashMode: splashMode,
    buildInvitePayload: buildInvitePayload,
    submitInvite: submitInvite,
    chapterAccess: chapterAccess,
    buildAudiobookQueue: buildAudiobookQueue,
    audiobookForBook: audiobookForBook,
    hasAudiobook: hasAudiobook,
    booksWithAudiobooks: booksWithAudiobooks,
    freeChapterForBook: freeChapterForBook,
    listenButtonLabel: listenButtonLabel,
    audiobookSummary: audiobookSummary,
    audiobookBannerKey: audiobookBannerKey,
    shouldShowAudiobookBanner: shouldShowAudiobookBanner,
    audiobookGuideText: audiobookGuideText,
    audiobookRowState: audiobookRowState,
    submitUnlockCode: submitUnlockCode,
    findById: findById,
    checkinFor: checkinFor,
    dateKeyOf: dateKeyOf,
    withCheckin: withCheckin,
    checkinMonthDays: checkinMonthDays,
    withVisitDay: withVisitDay,
    kintsugiVeins: kintsugiVeins,
    kintsugiLine: kintsugiLine,
    roadProgress: roadProgress,
    buildDovePayload: buildDovePayload,
    doveAudiobookTarget: doveAudiobookTarget,
    flipDirection: flipDirection
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  window.CarineAppCore = api;

  var DATA = window.CARINE_APP_DATA;
  if (!DATA) return;

  /* ---------------- Helpers ---------------- */

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var el = function (tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  var fmt = function (seconds) {
    if (!isFinite(seconds) || seconds == null || seconds < 0) return '0:00';
    var m = Math.floor(seconds / 60);
    var s = Math.floor(seconds % 60).toString().padStart(2, '0');
    return m + ':' + s;
  };
  var store = {
    get: function (k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} },
    getJSON: function (k, fallback) {
      try { var raw = window.localStorage.getItem(k); return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; }
    },
    setJSON: function (k, v) { try { window.localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  var vibrate = function () { try { if (navigator.vibrate) navigator.vibrate(10); } catch (e) {} };

  /* ---------------- Layer + history manager (F4) ----------------
   * Sheets, the detail screen, Now Playing and Search are layers above the
   * tab views. Opening a layer (or switching tabs) pushes a history state;
   * the Back button closes the topmost layer before it can leave the app. */

  var layerStack = [];
  var suppressPop = false;

  function openLayer(name, closeFn) {
    layerStack.push({ name: name, close: closeFn });
    try { window.history.pushState({ carineLayer: name }, ''); } catch (e) {}
  }
  function closeLayer(name) {
    var idx = -1;
    for (var i = layerStack.length - 1; i >= 0; i--) {
      if (layerStack[i].name === name) { idx = i; break; }
    }
    if (idx === -1) return false;
    var wasTop = idx === layerStack.length - 1;
    var entry = layerStack.splice(idx, 1)[0];
    entry.close();
    if (wasTop) {
      suppressPop = true;
      try { window.history.back(); } catch (e) { suppressPop = false; }
    }
    return true;
  }
  function closeTopLayer() {
    if (!layerStack.length) return false;
    return closeLayer(layerStack[layerStack.length - 1].name);
  }
  window.addEventListener('popstate', function () {
    if (suppressPop) { suppressPop = false; return; }
    if (layerStack.length) {
      var top = layerStack.pop();
      top.close();
      return;
    }
    if (router.current !== 'home') go('home', true);
  });

  /* ---------------- Splash (film, tap-for-sound, returning fast path) ---------------- */

  var splashFinished = false;
  var splashWaiters = [];
  function splashDone() {
    if (splashFinished) return;
    splashFinished = true;
    splashWaiters.splice(0).forEach(function (fn) { fn(); });
  }
  function onSplashDone(fn) {
    if (splashFinished) fn(); else splashWaiters.push(fn);
  }

  (function initSplash() {
    var overlay = $('[data-splash]');
    var video = $('[data-splash-video]');
    if (!overlay || !video) { splashDone(); return; }
    var sessionSeen = false;
    try { sessionSeen = window.sessionStorage.getItem(DATA.splash.sessionKey) === 'true'; } catch (e) {}
    var today = new Date().toDateString();
    var mode = splashMode({
      sessionSeen: sessionSeen,
      seenToday: store.get(DATA.splash.dayKey) === today,
      reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches
    });
    var markSession = function () {
      try { window.sessionStorage.setItem(DATA.splash.sessionKey, 'true'); } catch (e) {}
    };
    if (mode === 'skip') { overlay.remove(); splashDone(); return; }
    if (mode === 'fast') {
      /* Returning visitor, film already shown today: poster fade only. */
      var poster = el('img', 'film-splash-poster');
      poster.src = DATA.splash.poster;
      poster.alt = '';
      video.remove();
      overlay.appendChild(poster);
      markSession();
      window.setTimeout(function () {
        overlay.classList.add('is-hiding');
        window.setTimeout(function () { overlay.remove(); splashDone(); }, 480);
      }, 420);
      return;
    }

    var cue = el('div', 'film-splash-cue');
    cue.setAttribute('aria-hidden', 'true');
    cue.textContent = 'Tap for sound';
    overlay.appendChild(cue);

    var finished = false, soundOn = false, hardStop = null;
    function arm() { window.clearTimeout(hardStop); hardStop = window.setTimeout(finish, DATA.splash.hardStopMs); }
    function finish() {
      if (finished) return;
      finished = true;
      markSession();
      store.set(DATA.splash.dayKey, today);
      window.clearTimeout(hardStop);
      try { video.pause(); } catch (e) {}
      overlay.classList.add('is-hiding');
      window.setTimeout(function () { overlay.remove(); splashDone(); }, 480);
    }
    overlay.addEventListener('click', function () {
      if (finished) return;
      if (soundOn) { finish(); return; }
      video.muted = false;
      try { video.currentTime = 0; } catch (e) {}
      var attempt = null;
      try { attempt = video.play(); } catch (e) {}
      if (attempt && attempt.catch) {
        attempt.then(function () { soundOn = true; cue.classList.remove('is-visible'); arm(); },
          function () { video.muted = true; video.play().catch(function () {}); cue.classList.add('is-visible'); });
      } else { soundOn = true; cue.classList.remove('is-visible'); arm(); }
    });
    video.addEventListener('playing', function () { if (!video.muted) { soundOn = true; cue.classList.remove('is-visible'); } });
    video.addEventListener('ended', finish);
    video.addEventListener('error', finish);
    video.muted = true;
    var start = null;
    try { start = video.play(); } catch (e) {}
    if (start && start.catch) start.catch(function () {});
    window.setTimeout(function () { if (!finished && !soundOn) cue.classList.add('is-visible'); }, 600);
    arm();
  })();

  /* ---------------- Sheet system (quick actions only) ---------------- */

  var sheetRoot = $('[data-sheet-root]');
  var sheet = $('[data-sheet]');
  var sheetBody = $('[data-sheet-body]');
  var sheetCleanup = null;

  function hideSheet() {
    if (sheetRoot.hidden) return;
    sheetRoot.hidden = true;
    document.body.style.overflow = '';
    if (sheetCleanup) { var fn = sheetCleanup; sheetCleanup = null; fn(); }
    sheetBody.replaceChildren();
  }
  function openSheet(contentNode, opts) {
    opts = opts || {};
    for (var i = layerStack.length - 1; i >= 0; i--) {
      if (layerStack[i].name === 'sheet') layerStack.splice(i, 1);
    }
    hideSheet();
    sheetBody.replaceChildren(contentNode);
    sheet.classList.toggle('is-full', !!opts.full);
    sheetRoot.hidden = false;
    document.body.style.overflow = 'hidden';
    if (opts.onClose) sheetCleanup = opts.onClose;
    openLayer('sheet', hideSheet);
  }
  function closeSheet() { if (!closeLayer('sheet')) hideSheet(); }
  $('[data-sheet-close]').addEventListener('click', function () { closeSheet(); });
  $('[data-sheet-backdrop]').addEventListener('click', function () { closeSheet(); });
  $('[data-sheet-expand]').addEventListener('click', function () { sheet.classList.toggle('is-full'); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && layerStack.length) { try { window.history.back(); } catch (err) { closeTopLayer(); } }
  });
  (function sheetDrag() {
    var grab = $('[data-sheet-grab]');
    var startY = 0, dy = 0, dragging = false;
    grab.addEventListener('pointerdown', function (e) { dragging = true; startY = e.clientY; dy = 0; grab.setPointerCapture(e.pointerId); });
    grab.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      dy = Math.max(0, e.clientY - startY);
      sheet.style.transform = 'translateY(' + dy + 'px)';
    });
    grab.addEventListener('pointerup', function () {
      dragging = false;
      sheet.style.transform = '';
      if (dy > 90) closeSheet();
      dy = 0;
    });
  })();

  /* ---------------- Detail screen (books + chapters live here) ---------------- */

  var detailEl = $('[data-detail]');
  var detailBody = $('[data-detail-body]');
  var detailShare = null;

  /* ---------------- Book Flip (detail screens only) ----------------
   * The detail screen is where her books and chapters live, so it is the
   * one place a page turn belongs: opening a book or chapter turns in
   * like a page, and moving to the next or previous chapter/book flips
   * the current page over to reveal the next one already behind it —
   * the effect Paul picked from the reel. Listen, Invite, Home and tab
   * navigation never come through here, so they never flip.
   * A flip is a clone of the outgoing page on a turning leaf; the real
   * content underneath is swapped first, so the app is never blocked
   * waiting on the animation, and a horizontal swipe (touch) or the
   * Previous / Next page buttons drive it. Reduced motion: no leaf,
   * the page simply changes, exactly as before. */
  var detailNav = null;      /* { kind: 'chapter' | 'book', index } */
  var flipLeaf = null;
  var flipTimer = 0;

  function flipReduced() {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
    catch (e) { return false; }
  }
  function clearFlipLeaf() {
    if (flipTimer) { window.clearTimeout(flipTimer); flipTimer = 0; }
    if (flipLeaf && flipLeaf.parentNode) flipLeaf.parentNode.removeChild(flipLeaf);
    flipLeaf = null;
  }
  function turnPage(direction) {
    /* Snapshot the outgoing page onto a leaf that turns over the new
     * page beneath it. Purely visual: pointer-events are off and the
     * leaf removes itself, so it can never trap scroll or taps. */
    clearFlipLeaf();
    if (flipReduced() || !detailBody.children.length) return;
    var leaf = document.createElement('div');
    leaf.className = 'page-leaf is-' + direction;
    leaf.setAttribute('aria-hidden', 'true');
    var inner = document.createElement('div');
    inner.className = 'page-leaf-inner';
    for (var i = 0; i < detailBody.children.length; i++) {
      inner.appendChild(detailBody.children[i].cloneNode(true));
    }
    inner.style.transform = 'translateY(' + (-detailBody.scrollTop) + 'px)';
    leaf.appendChild(inner);
    leaf.style.top = detailBody.offsetTop + 'px';
    detailEl.appendChild(leaf);
    flipLeaf = leaf;
    var done = function () { if (flipLeaf === leaf) clearFlipLeaf(); };
    leaf.addEventListener('animationend', done);
    flipTimer = window.setTimeout(done, 700);
  }
  function flipStep(dir) {
    if (!detailNav || flipLeaf) return;
    var items = detailNav.kind === 'chapter' ? DATA.chapters : DATA.books;
    var target = items[detailNav.index + dir];
    if (!target) return;
    if (detailNav.kind === 'chapter') openChapterDetail(target);
    else openBookDetail(target);
  }

  /* Touch swipe: a clearly horizontal swipe turns the page. Vertical
   * reading scroll is untouched — nothing is preventDefaulted, and a
   * swipe only counts when it travels mostly sideways. */
  (function detailSwipe() {
    var sx = 0, sy = 0, tracking = false;
    detailBody.addEventListener('touchstart', function (e) {
      if (!detailNav || !e.touches || e.touches.length !== 1) { tracking = false; return; }
      sx = e.touches[0].clientX; sy = e.touches[0].clientY; tracking = true;
    }, { passive: true });
    detailBody.addEventListener('touchend', function (e) {
      if (!tracking || !detailNav) return;
      tracking = false;
      var t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      var dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
      flipStep(dx < 0 ? 1 : -1);
    }, { passive: true });
  })();

  function hideDetail() {
    if (detailEl.hidden) return;
    clearFlipLeaf();
    detailNav = null;
    detailEl.hidden = true;
    document.body.style.overflow = '';
    detailBody.replaceChildren();
    detailShare = null;
  }
  function openDetail(contentNode, shareData, opts) {
    opts = opts || {};
    for (var i = layerStack.length - 1; i >= 0; i--) {
      if (layerStack[i].name === 'sheet' || layerStack[i].name === 'detail') layerStack.splice(i, 1);
    }
    hideSheet();
    var wasOpen = !detailEl.hidden && detailBody.children.length > 0;
    var flip = null;
    if (opts.nav) {
      if (wasOpen && detailNav && detailNav.kind === opts.nav.kind) {
        flip = flipDirection(detailNav.index, opts.nav.index);
      } else if (!wasOpen) {
        flip = 'in';
      }
      detailNav = opts.nav;
    }
    if (flip === 'next' || flip === 'prev') turnPage(flip);
    else clearFlipLeaf();
    if (flip === 'in' && !flipReduced()) contentNode.classList.add('page-in');
    detailBody.replaceChildren(contentNode);
    detailBody.scrollTop = 0;
    detailShare = shareData || null;
    $('[data-detail-share]').style.visibility = (window.navigator && window.navigator.share) ? 'visible' : 'hidden';
    detailEl.hidden = false;
    document.body.style.overflow = 'hidden';
    openLayer('detail', hideDetail);
  }
  function closeDetail() { if (!closeLayer('detail')) hideDetail(); }
  $('[data-detail-back]').addEventListener('click', function () { closeDetail(); });
  $('[data-detail-share]').addEventListener('click', function () {
    if (!detailShare || !window.navigator.share) return;
    try {
      window.navigator.share({
        title: detailShare.title,
        text: detailShare.text || '',
        url: detailShare.url || window.location.href
      }).catch(function () {});
    } catch (e) {}
  });

  /* ---------------- Search layer ---------------- */

  var searchEl = $('[data-search]');
  var searchInput = $('[data-search-input]');
  var searchResults = $('[data-search-results]');

  function hideSearch() {
    if (searchEl.hidden) return;
    searchEl.hidden = true;
    document.body.style.overflow = '';
  }
  function closeSearch() { if (!closeLayer('search')) hideSearch(); }
  function openSearch() {
    hideSearch();
    searchEl.hidden = false;
    document.body.style.overflow = 'hidden';
    searchInput.value = '';
    renderSearch('');
    openLayer('search', hideSearch);
    window.setTimeout(function () { try { searchInput.focus(); } catch (e) {} }, 60);
  }
  $('[data-search-open]').addEventListener('click', openSearch);
  $('[data-search-close]').addEventListener('click', closeSearch);
  searchInput.addEventListener('input', function () { renderSearch(searchInput.value); });

  function searchRow(label, sub, onOpen, badgeText) {
    var row = el('button', 'search-row pressable');
    row.type = 'button';
    var main = el('span', 'sr-main');
    main.append(el('span', 'sr-title', label), el('span', 'sr-sub', sub || ''));
    row.appendChild(main);
    if (badgeText) row.appendChild(el('span', 'audiobook-badge sr-badge', badgeText));
    row.addEventListener('click', onOpen);
    return row;
  }
  function renderSearch(query) {
    searchResults.replaceChildren();
    if (!String(query || '').trim()) {
      searchResults.appendChild(el('p', 'search-hint', 'Try a book title, a song, or a chapter theme — for example “hope”, “Womanifesto”, or “red flags”.'));
      return;
    }
    var results = searchCatalog(DATA, query);
    var total = results.books.length + results.tracks.length + results.chapters.length;
    if (!total) {
      searchResults.appendChild(el('p', 'search-hint', 'Nothing matches “' + query + '” yet. Try another word.'));
      return;
    }
    if (results.books.length) {
      searchResults.appendChild(el('p', 'search-group', 'Books'));
      results.books.forEach(function (r) {
        searchResults.appendChild(searchRow(r.item.shortTitle, 'Book ' + r.item.number, function () {
          closeSearch(); openBookDetail(r.item);
        }, hasAudiobook(DATA, r.item) ? '🎧 Audiobook' : ''));
      });
    }
    if (results.tracks.length) {
      searchResults.appendChild(el('p', 'search-group', 'Songs'));
      results.tracks.forEach(function (r) {
        searchResults.appendChild(searchRow(r.item.title, r.item.artist, function () {
          closeSearch();
          go('listen');
          engine.select(r.index);
          openNowPlaying();
        }));
      });
    }
    if (results.chapters.length) {
      searchResults.appendChild(el('p', 'search-group', 'Story'));
      results.chapters.forEach(function (r) {
        searchResults.appendChild(searchRow(r.item.title, r.item.kicker, function () {
          closeSearch(); openChapterDetail(r.item);
        }));
      });
    }
  }

  /* ---------------- Full-screen layer (signature screens) ----------------
   * The check-in and Release the Red live on a dedicated screen, like the
   * detail screens for books and chapters — not in a bottom sheet. */

  var screenEl = $('[data-screen]');
  var screenBody = $('[data-screen-body]');
  var screenTitleEl = $('[data-screen-title]');

  function hideScreen() {
    if (screenEl.hidden) return;
    screenEl.hidden = true;
    document.body.style.overflow = '';
    screenBody.replaceChildren();
  }
  function openScreen(title, contentNode) {
    for (var i = layerStack.length - 1; i >= 0; i--) {
      if (layerStack[i].name === 'screen' || layerStack[i].name === 'sheet' || layerStack[i].name === 'detail') {
        layerStack.splice(i, 1);
      }
    }
    hideSheet();
    hideDetail();
    hideScreen();
    screenTitleEl.textContent = title || '';
    screenBody.replaceChildren(contentNode);
    screenBody.scrollTop = 0;
    screenEl.hidden = false;
    document.body.style.overflow = 'hidden';
    openLayer('screen', hideScreen);
  }
  function closeScreen() { if (!closeLayer('screen')) hideScreen(); }
  $('[data-screen-back]').addEventListener('click', function () { closeScreen(); });

  /* ---------------- Personal library (local, no accounts) ---------------- */

  var FAV_KEY = 'carine-app-fav-tracks';
  var BOOKMARK_KEY = 'carine-app-bookmarks';
  var RECENT_KEY = 'carine-app-recent';
  var PLAYBACK_KEY = 'carine-app-playback';

  function favTracks() { return store.getJSON(FAV_KEY, []); }
  function isFav(id) { return favTracks().indexOf(id) !== -1; }
  function toggleFav(id) {
    var next = toggleId(favTracks(), id);
    store.setJSON(FAV_KEY, next);
    refreshLibraryUI();
  }
  function bookmarks() { return store.getJSON(BOOKMARK_KEY, []); }
  function isBookmarked(id) { return bookmarks().indexOf(id) !== -1; }
  function toggleBookmark(id) {
    var next = toggleId(bookmarks(), id);
    store.setJSON(BOOKMARK_KEY, next);
    refreshLibraryUI();
  }
  function recentIds() { return store.getJSON(RECENT_KEY, []); }
  function noteRecent(id) {
    var list = recentIds().filter(function (x) { return x !== id; });
    list.unshift(id);
    store.setJSON(RECENT_KEY, list.slice(0, 8));
  }

  /* ---------------- Player wiring ---------------- */

  var audio = $('[data-audio]');
  var engine = new PlayerEngine({
    tracks: DATA.tracks,
    audio: audio,
    mediaSession: ('mediaSession' in navigator) ? navigator.mediaSession : null,
    mediaMetadata: (typeof window.MediaMetadata !== 'undefined') ? window.MediaMetadata : null
  });
  window.CarineAppPlayer = engine;

  var appRoot = $('[data-app-root]');
  var mini = $('[data-miniplayer]');
  var miniArt = $('[data-mini-art]');
  var miniTitle = $('[data-mini-title]');
  var miniSub = $('[data-mini-sub]');
  var miniToggle = $('[data-mini-toggle]');
  var np = $('[data-nowplaying]');
  var npArt = $('[data-np-art]');
  var npTitle = $('[data-np-title]');
  var npArtist = $('[data-np-artist]');
  var npAbout = $('[data-np-about]');
  var npCredits = $('[data-np-credits]');
  var npToggle = $('[data-np-toggle]');
  var npSeek = $('[data-np-seek]');
  var npCurrent = $('[data-np-current]');
  var npDuration = $('[data-np-duration]');
  var npError = $('[data-np-error]');
  var npShuffle = $('[data-np-shuffle]');
  var npRepeat = $('[data-np-repeat]');
  var npUpNext = $('[data-np-upnext]');
  var npShuffleBadge = $('[data-np-shuffle-badge]');
  var npRepeatBadge = $('[data-np-repeat-badge]');
  var miniShuffle = $('[data-mini-shuffle]');
  var miniRepeat = $('[data-mini-repeat]');
  var miniShuffleBadge = $('[data-mini-shuffle-badge]');
  var miniRepeatBadge = $('[data-mini-repeat-badge]');
  var seeking = false;

  /* Shuffle/repeat state must be impossible to miss: the old controls were
   * emoji glyphs, which CSS colour cannot tint, so Off and Repeat-All
   * looked identical and a tap appeared to do nothing. Now the icons are
   * stroke SVGs (they take the gold active colour) and each active mode
   * carries a text badge — "On" for shuffle, "All"/"1" for repeat. The
   * full player and the mini player are driven from this one function, so
   * the two surfaces can never disagree. */
  function renderModeControls(state) {
    var shuffleOn = !!state.shuffle;
    var repeatMode = state.repeat;
    [npShuffle, miniShuffle].forEach(function (btn) {
      if (!btn) return;
      btn.classList.toggle('is-on', shuffleOn);
      btn.setAttribute('aria-pressed', shuffleOn ? 'true' : 'false');
      btn.setAttribute('aria-label', shuffleOn ? 'Shuffle on' : 'Shuffle off');
    });
    [npShuffleBadge, miniShuffleBadge].forEach(function (badge) {
      if (badge) badge.hidden = !shuffleOn;
    });
    [npRepeat, miniRepeat].forEach(function (btn) {
      if (!btn) return;
      btn.classList.toggle('is-on', repeatMode !== 'off');
      btn.setAttribute('aria-pressed', repeatMode !== 'off' ? 'true' : 'false');
      btn.setAttribute('aria-label', 'Repeat ' + repeatMode);
    });
    [npRepeatBadge, miniRepeatBadge].forEach(function (badge) {
      if (!badge) return;
      badge.hidden = repeatMode === 'off';
      badge.textContent = repeatMode === 'all' ? 'All' : (repeatMode === 'one' ? '1' : '');
    });
  }

  /* Keep the audiobook chapter rows honest about playback: the row
   * for the loaded chapter shows the pause badge while it plays (and
   * the row lights up), exactly like the music rows below. Without
   * this the chapter button kept its play badge forever and looked
   * non-responsive while the audio played. */
  function syncAudiobookRows(state, root) {
    if (!DATA.audiobook) return;
    $$('.ab-row', root).forEach(function (row) {
      var chapterId = row.dataset.chapterId;
      if (!chapterId) return;
      var chapter = findById(DATA.audiobook.chapters, chapterId);
      if (!chapter) return;
      var rs = audiobookRowState(chapter, state);
      var badge = row.querySelector('.ab-state');
      if (badge) {
        badge.textContent = rs.text;
        badge.classList.toggle('is-loading', rs.loading);
      }
      row.classList.toggle('is-active', rs.active);
      row.classList.toggle('is-error', rs.error);
      row.setAttribute('aria-label', (rs.active && (rs.playing || rs.loading) ? 'Pause ' : 'Play ') + chapter.label + (chapter.free ? ', free' : ''));
    });
  }

  function renderPlayerMirrors(state) {
    syncAudiobookRows(state);
    var track = state.track;
    if (!track) { mini.hidden = true; appRoot.classList.remove('has-mini'); return; }
    mini.hidden = false;
    appRoot.classList.add('has-mini');
    miniArt.src = track.cover;
    miniTitle.textContent = track.title;
    miniSub.textContent = state.error ? 'Couldn’t load — tap to retry'
      : state.loading ? 'Loading…'
      : state.playing ? 'Now playing' : 'Paused';
    miniToggle.textContent = state.playing ? '❚❚' : '▶';
    miniToggle.setAttribute('aria-label', state.playing ? 'Pause' : 'Play');
    mini.classList.toggle('is-error', !!state.error);
    npArt.src = track.cover;
    npTitle.textContent = track.title;
    npArtist.textContent = track.artist;
    npAbout.textContent = track.about || track.description || '';
    npCredits.textContent = track.credits || '';
    npToggle.textContent = state.playing ? '❚❚' : '▶';
    npToggle.setAttribute('aria-label', state.playing ? 'Pause' : 'Play');
    npError.hidden = !state.error;
    renderModeControls(state);
    npUpNext.textContent = state.error ? ''
      : state.repeat === 'one' ? 'Up next: ' + track.title + ' (repeat)'
      : state.upNext ? 'Up next: ' + state.upNext.title
      : 'End of the playlist';
    if (!seeking) {
      var dur = state.duration || 0;
      npSeek.max = dur || 100;
      npSeek.value = state.currentTime || 0;
    }
    npCurrent.textContent = fmt(state.currentTime);
    npDuration.textContent = fmt(state.duration);
    $$('.track-row').forEach(function (row) {
      var t = DATA.tracks[Number(row.dataset.index)];
      var active = t && track && t.id === track.id;
      row.classList.toggle('is-active', !!active);
      row.classList.toggle('is-error', !!active && !!state.error);
      var badge = row.querySelector('.tr-state');
      if (badge) {
        badge.textContent = !active ? '▶'
          : state.error ? '!'
          : state.loading ? ''
          : state.playing ? '❚❚' : '▶';
        badge.classList.toggle('is-loading', !!active && !!state.loading && !state.error);
      }
      var sub = row.querySelector('.tr-sub');
      if (sub && active && state.error) sub.textContent = 'Couldn’t load — tap to retry';
      else if (sub && active) sub.textContent = row.dataset.sub || sub.textContent;
    });
    renderContinueRow(state);
  }

  /* Progress-only mirror: seek bar + clocks, at most ~1/sec (F12). */
  var lastProgressPaint = 0;
  function renderProgress(state) {
    var now = Date.now();
    if (now - lastProgressPaint < 900) return;
    lastProgressPaint = now;
    if (!state.track) return;
    if (!seeking) {
      var dur = state.duration || 0;
      npSeek.max = dur || 100;
      npSeek.value = state.currentTime || 0;
    }
    npCurrent.textContent = fmt(state.currentTime);
    npDuration.textContent = fmt(state.duration);
  }

  var lastRecentId = null;
  var lastSaveAt = 0;
  function persistPlayback(state, force) {
    if (!state.track) return;
    /* Only music positions are restored on the next visit; an audiobook
     * chapter index would point at the wrong song in the music queue. */
    if (!DATA.tracks.some(function (t) { return t.id === state.track.id; })) return;
    var now = Date.now();
    if (!force && now - lastSaveAt < 4000) return;
    lastSaveAt = now;
    store.setJSON(PLAYBACK_KEY, { i: state.index, t: Math.floor(state.currentTime || 0), s: state.shuffle ? 1 : 0, r: state.repeat });
  }
  engine.on(function (state) {
    renderPlayerMirrors(state);
    persistPlayback(state, true);
    if (state.track && state.track.id !== lastRecentId) {
      lastRecentId = state.track.id;
      noteRecent(state.track.id);
      refreshLibraryUI();
    }
    maybeOfferInstall(state);
  });
  engine.onProgress(function (state) {
    renderProgress(state);
    persistPlayback(state, false);
  });

  miniToggle.addEventListener('click', function (e) {
    e.stopPropagation();
    vibrate();
    if (engine.state().error) { engine.retry(); return; }
    engine.toggle();
  });
  $('[data-mini-expand]').addEventListener('click', openNowPlaying);
  mini.addEventListener('click', function (e) { if (e.target === mini) openNowPlaying(); });
  npToggle.addEventListener('click', function () {
    vibrate();
    if (engine.state().error) { engine.retry(); return; }
    engine.toggle();
  });
  $('[data-np-next]').addEventListener('click', function () { engine.next(); });
  $('[data-np-prev]').addEventListener('click', function () { engine.prev(); });
  npShuffle.addEventListener('click', function () { vibrate(); engine.setShuffle(!engine.shuffle); });
  npRepeat.addEventListener('click', function () { vibrate(); engine.cycleRepeat(); });
  miniShuffle.addEventListener('click', function (e) { e.stopPropagation(); vibrate(); engine.setShuffle(!engine.shuffle); });
  miniRepeat.addEventListener('click', function (e) { e.stopPropagation(); vibrate(); engine.cycleRepeat(); });
  $('[data-np-retry]').addEventListener('click', function () { engine.retry(); });
  $('[data-np-dove]').addEventListener('click', function () {
    var track = engine.current();
    if (track) openDove({ kind: 'track', id: track.id });
  });
  $('[data-np-skip]').addEventListener('click', function () { engine.next(); });
  $('[data-nowplaying-close]').addEventListener('click', function () { closeNowPlaying(); });
  npSeek.addEventListener('input', function () { seeking = true; npCurrent.textContent = fmt(Number(npSeek.value)); });
  npSeek.addEventListener('change', function () { seeking = false; engine.seek(Number(npSeek.value)); });

  function hideNowPlaying() { np.hidden = true; }
  function openNowPlaying() {
    if (!engine.current() || !np.hidden) return;
    np.hidden = false;
    openLayer('nowplaying', hideNowPlaying);
  }
  function closeNowPlaying() { if (!closeLayer('nowplaying')) hideNowPlaying(); }
  (function npDrag() {
    var grab = $('[data-nowplaying-grab]');
    var card = $('[data-nowplaying-card]');
    var startY = 0, dy = 0, dragging = false;
    grab.addEventListener('pointerdown', function (e) { dragging = true; startY = e.clientY; dy = 0; grab.setPointerCapture(e.pointerId); });
    grab.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      dy = Math.max(0, e.clientY - startY);
      card.style.transform = 'translateY(' + dy + 'px)';
    });
    grab.addEventListener('pointerup', function () {
      dragging = false;
      card.style.transform = '';
      if (dy > 90) closeNowPlaying();
      dy = 0;
    });
  })();

  /* ---------------- Router ---------------- */

  var VIEW_NAMES = ['home', 'books', 'listen', 'story', 'invite'];
  var router = new ViewRouter(VIEW_NAMES);
  var viewEls = {};
  VIEW_NAMES.forEach(function (name) { viewEls[name] = $('[data-view="' + name + '"]'); });
  var dockTabs = $$('[data-tab]');
  var indicator = $('[data-dock-indicator]');
  var rendered = {};

  function moveIndicator(name) {
    var tab = dockTabs[VIEW_NAMES.indexOf(name)];
    if (!tab || !indicator) return;
    indicator.style.width = tab.offsetWidth * 0.52 + 'px';
    indicator.style.transform = 'translateX(' + (tab.offsetLeft + tab.offsetWidth * 0.24) + 'px)';
  }

  function ensureRendered(name) {
    if (rendered[name]) return;
    rendered[name] = true;
    if (name === 'home') renderHome();
    else if (name === 'books') renderBooks();
    else if (name === 'listen') renderListen();
    else if (name === 'story') renderStory();
    else if (name === 'invite') renderInvite();
  }

  function go(name, fromHistory) {
    var currentEl = viewEls[router.current];
    var result = router.go(name, currentEl ? currentEl.scrollTop : 0);
    if (!result) {
      /* Active-tab tap: close any layer, else return the view to its top. */
      if (layerStack.length) { closeTopLayer(); return; }
      if (currentEl) currentEl.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    vibrate();
    ensureRendered(name);
    var fromEl = viewEls[result.from];
    var toEl = viewEls[result.to];
    fromEl.classList.add('is-leaving');
    window.setTimeout(function () { fromEl.hidden = true; fromEl.classList.remove('is-leaving'); }, 200);
    toEl.hidden = false;
    toEl.classList.add(result.direction === 'right' ? 'is-entering-right' : 'is-entering-left');
    toEl.scrollTop = result.restoreScroll;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { toEl.classList.remove('is-entering-right', 'is-entering-left'); });
    });
    dockTabs.forEach(function (tab) {
      var active = tab.dataset.tab === name;
      tab.classList.toggle('is-active', active);
      if (active) tab.setAttribute('aria-current', 'page'); else tab.removeAttribute('aria-current');
    });
    moveIndicator(name);
    if (name === 'story') {
      requestAnimationFrame(function () { layoutRoad(); updateRoadPhase(); });
    }
    if (!fromHistory) {
      try { window.history.pushState({ carineView: name }, ''); } catch (e) {}
    }
  }
  dockTabs.forEach(function (tab) {
    tab.addEventListener('click', function () { go(tab.dataset.tab); });
  });
  window.addEventListener('resize', function () { moveIndicator(router.current); layoutRoad(); });

  /* ---------------- Shared builders ---------------- */

  function trackRow(track, index) {
    var row = el('div', 'track-row pressable');
    row.dataset.index = index;
    row.setAttribute('role', 'button');
    row.setAttribute('tabindex', '0');
    row.setAttribute('aria-label', 'Play ' + track.title);
    var img = el('img'); img.src = track.cover; img.alt = ''; img.loading = 'lazy';
    var main = el('span', 'tr-main');
    var title = el('span', 'tr-title', track.title);
    var subText = [track.genre || track.mood, track.language].filter(Boolean).join(' · ') || track.description || '';
    var sub = el('span', 'tr-sub', subText);
    row.dataset.sub = subText;
    main.append(title, sub);
    var dur = el('span', 'tr-dur', track.duration ? fmt(track.duration) : '');
    var fav = el('button', 'tr-fav' + (isFav(track.id) ? ' is-fav' : ''), isFav(track.id) ? '♥' : '♡');
    fav.type = 'button';
    fav.dataset.favFor = track.id;
    fav.setAttribute('aria-label', (isFav(track.id) ? 'Remove ' : 'Save ') + track.title + ' as a favorite');
    fav.setAttribute('aria-pressed', isFav(track.id) ? 'true' : 'false');
    fav.addEventListener('click', function (e) { e.stopPropagation(); vibrate(); toggleFav(track.id); });
    var state = el('span', 'tr-state', '▶');
    row.append(img, main, dur, fav, state);
    function activate() {
      vibrate();
      if (engine.tracks !== DATA.tracks) engine.setQueue(DATA.tracks);
      var st = engine.state();
      if (st.track && st.track.id === track.id) {
        if (st.error) { engine.retry(); return; }
        engine.toggle();
        openNowPlaying();
        return;
      }
      engine.select(index);           /* the app owns playback: sets src + play() */
      openNowPlaying();
    }
    row.addEventListener('click', activate);
    row.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); }
    });
    return row;
  }

  var continueHost = null;
  function renderContinueRow(state) {
    if (!continueHost) return;
    continueHost.replaceChildren();
    if (!state.track || state.playing || !(state.currentTime > 2)) return;
    var row = el('button', 'continue-row pressable');
    row.type = 'button';
    var img = el('img'); img.src = state.track.cover; img.alt = '';
    var copy = el('span');
    var kick = el('span', 'cr-kicker', 'Continue listening');
    var title = el('span', 'cr-title', state.track.title);
    copy.append(kick, title);
    var play = el('span', 'cr-play', '▶');
    row.append(img, copy, play);
    row.addEventListener('click', function () { engine.toggle(); go('listen'); });
    continueHost.appendChild(row);
  }

  var libraryHost = null;
  function refreshLibraryUI() {
    /* Favorite hearts everywhere reflect the store. */
    $$('.tr-fav').forEach(function (btn) {
      var on = isFav(btn.dataset.favFor);
      btn.classList.toggle('is-fav', on);
      btn.textContent = on ? '♥' : '♡';
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $$('.ch-bookmark').forEach(function (btn) {
      var on = isBookmarked(btn.dataset.bookmarkFor);
      btn.classList.toggle('is-fav', on);
      btn.textContent = on ? '★' : '☆';
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    renderLibrary();
  }

  function renderLibrary() {
    if (!libraryHost) return;
    libraryHost.replaceChildren();
    var favs = favTracks()
      .map(function (id) { return DATA.tracks.findIndex(function (t) { return t.id === id; }); })
      .filter(function (i) { return i >= 0; });
    var recents = recentIds()
      .map(function (id) { return DATA.tracks.findIndex(function (t) { return t.id === id; }); })
      .filter(function (i) { return i >= 0; })
      .slice(0, 4);
    var marks = bookmarks()
      .map(function (id) { return DATA.chapters.find(function (c) { return c.id === id; }); })
      .filter(Boolean);
    if (!favs.length && !recents.length && !marks.length) return;

    var head = el('div', 'section-label');
    head.appendChild(el('h3', '', 'Your Library'));
    libraryHost.appendChild(head);

    if (favs.length) {
      libraryHost.appendChild(el('p', 'lib-label', 'Favorite songs'));
      favs.forEach(function (i) { libraryHost.appendChild(trackRow(DATA.tracks[i], i)); });
    }
    if (recents.length) {
      libraryHost.appendChild(el('p', 'lib-label', 'Recently played'));
      recents.forEach(function (i) { libraryHost.appendChild(trackRow(DATA.tracks[i], i)); });
    }
    if (marks.length) {
      libraryHost.appendChild(el('p', 'lib-label', 'Bookmarked chapters'));
      marks.forEach(function (chapter) {
        var row = el('button', 'chapter-row pressable');
        row.type = 'button';
        var main = el('span', 'ch-main');
        main.append(el('span', 'ch-kicker', chapter.kicker), el('span', 'ch-title', chapter.title));
        row.append(main, el('span', 'ch-meta', chapter.readTime));
        row.addEventListener('click', function () { openChapterDetail(chapter); });
        libraryHost.appendChild(row);
      });
    }
  }

  /* ---------------- Home ---------------- */

  function renderHome() {
    var v = viewEls.home;
    var frag = document.createDocumentFragment();

    var hero = el('div', 'hero-card');
    /* The portrait is a tall poster (wordmark above, Carine seated
     * below), and the phone hero shows it exactly as designed. On
     * tablet and desktop the media frame instead carries a hero
     * composed for the wide frame (CSS shows it, phones never see
     * it): her whole seated portrait on the right, the poster's
     * wordmark and its Confidence / Elegance / Purpose lines rebuilt
     * on the left, both lifted from the poster itself. An earlier
     * wide fix floated the whole poster, shrunk, over a blurred copy
     * of itself; Paul's verdict (2026-12-31) was that it looked very
     * unprofessional and did not fit the concept on desktop. */
    var heroMedia = el('div', 'hero-media');
    var heroBackdrop = el('div', 'hero-backdrop');
    heroBackdrop.style.backgroundImage = 'url("' + DATA.profile.portrait + '")';
    heroBackdrop.setAttribute('aria-hidden', 'true');
    var heroImg = el('img', 'hero-poster'); heroImg.src = DATA.profile.portrait; heroImg.alt = DATA.profile.portraitAlt;
    var heroWide = el('div', 'hero-wide');
    var heroText = el('div', 'hero-wide-text');
    var heroWordmark = el('img', 'hero-wordmark');
    heroWordmark.alt = '';
    heroWordmark.setAttribute('aria-hidden', 'true');
    var heroMotto = el('div', 'hero-motto');
    DATA.profile.mottoLines.forEach(function (line) {
      heroMotto.appendChild(el('span', 'hero-motto-line', line));
    });
    heroText.append(heroWordmark, heroMotto);
    var heroPortraitWide = el('img', 'hero-portrait-wide');
    heroPortraitWide.alt = DATA.profile.portraitAlt;
    heroWide.append(heroText, heroPortraitWide);
    /* The wide elements are decorative weight on a phone, where the
     * composition never renders: arm their sources only on a wide
     * viewport (or in a test environment with no viewport at all). */
    var armWideHero = function () {
      if (!heroWordmark.src) heroWordmark.src = DATA.profile.wordmarkWide;
      if (!heroPortraitWide.src) heroPortraitWide.src = DATA.profile.portraitWide;
    };
    if (typeof window !== 'undefined' && window.matchMedia) {
      var wideMq = window.matchMedia('(min-width: 768px)');
      if (wideMq.matches) armWideHero();
      if (wideMq.addEventListener) wideMq.addEventListener('change', armWideHero);
    } else {
      armWideHero();
    }
    heroMedia.append(heroBackdrop, heroImg, heroWide);
    var cap = el('div', 'hero-caption', DATA.profile.caption);
    hero.append(heroMedia, cap);
    frag.appendChild(hero);

    /* Name + role appear once, as text — the old build duplicated the
     * portrait and name in a second profile head right below (F28). */
    var head = el('div', 'home-head');
    head.append(el('h1', 'profile-name', DATA.profile.name), el('p', 'profile-role', DATA.profile.role));
    frag.appendChild(head);
    frag.appendChild(el('h2', 'hero-heading', DATA.profile.heading));
    booksWithAudiobooks(DATA).forEach(function (book) {
      var banner = buildAudiobookBanner(book);
      if (banner) frag.appendChild(banner);
    });

    var stats = el('div', 'stat-row');
    DATA.profile.stats.forEach(function (s) {
      var box = el('div', 'stat');
      var strong = el('strong', '', s.value);
      var small = el('small', '', s.label);
      box.append(strong, small);
      stats.appendChild(box);
    });
    frag.appendChild(stats);

    /* The signature set lives on Home: the check-in, the Kintsugi Heart,
     * and the doors into Release the Red and Send a Dove. */
    var sigHead = el('div', 'section-label');
    sigHead.appendChild(el('h3', '', 'Only here'));
    frag.appendChild(sigHead);
    checkinHost = el('div');
    frag.appendChild(checkinHost);
    kintsugiHost = el('div');
    frag.appendChild(kintsugiHost);
    var sigRows = el('div', 'disc-rows');
    [['release', 'Release', SIG.release.title, SIG.release.intro], ['dove', 'Send', SIG.dove.title, SIG.dove.intro]].forEach(function (d) {
      var row = el('button', 'disc-row pressable');
      row.type = 'button';
      row.append(el('span', 'disc-kicker', d[1]), el('span', 'disc-label', d[2]), el('span', 'disc-arrow', '›'));
      row.setAttribute('aria-label', d[2] + ' — ' + d[3]);
      row.addEventListener('click', function () {
        if (d[0] === 'release') openRelease(); else openDove(null);
      });
      sigRows.appendChild(row);
    });
    frag.appendChild(sigRows);

    continueHost = el('div');
    frag.appendChild(continueHost);
    renderContinueRow(engine.state());

    var tiles = el('div', 'tiles');
    [['books', '▤', 'Books', 'Five books, one testimony'], ['listen', '♪', 'Listen', 'Ten tracks'], ['story', '♥', 'Story', 'Chapters & reflections'], ['invite', '✉', 'Invite', 'Speaking & media']].forEach(function (t) {
      var tile = el('button', 'tile pressable');
      tile.type = 'button';
      var ico = el('span', 'tile-ico', t[1]);
      var lab = el('span', 'tile-label', t[2]);
      var sub = el('span', 'tile-sub', t[3]);
      tile.append(ico, lab, sub);
      tile.addEventListener('click', function () { go(t[0]); });
      tiles.appendChild(tile);
    });
    frag.appendChild(tiles);

    libraryHost = el('div');
    frag.appendChild(libraryHost);

    var shelfHead = el('div', 'section-label');
    shelfHead.appendChild(el('h3', '', 'Books'));
    var allBooks = el('button', '', 'See all'); allBooks.type = 'button';
    allBooks.addEventListener('click', function () { go('books'); });
    shelfHead.appendChild(allBooks);
    frag.appendChild(shelfHead);

    var shelf = el('div', 'shelf');
    var swipeSuppressUntil = 0;
    var swipeStartX = null;
    shelf.addEventListener('pointerdown', function (e) { swipeStartX = e.clientX; });
    shelf.addEventListener('pointerup', function (e) {
      if (swipeStartX != null && Math.abs(e.clientX - swipeStartX) > 8) {
        swipeSuppressUntil = Date.now() + 120;
      }
      swipeStartX = null;
    });
    DATA.books.forEach(function (book) {
      var card = el('button', 'shelf-book pressable');
      card.type = 'button';
      var img = el('img'); img.src = book.cover; img.alt = book.shortTitle + ' cover'; img.loading = 'lazy';
      if (book.coverClass) img.classList.add(book.coverClass);
      var label = el('span', '', book.shortTitle);
      card.append(img, label);
      if (hasAudiobook(DATA, book)) card.appendChild(el('span', 'audiobook-badge shelf-audiobook', '🎧 Audiobook'));
      if (book.comingSoon) card.appendChild(el('span', 'shelf-soon', 'Coming Soon'));
      card.addEventListener('click', function () {
        if (Date.now() < swipeSuppressUntil) return;   /* it was a swipe, not a tap */
        openBookDetail(book);
      });
      shelf.appendChild(card);
    });
    frag.appendChild(shelf);
    if ('IntersectionObserver' in window) {
      var shelfObs = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { en.target.classList.toggle('is-center', en.intersectionRatio > 0.85); });
      }, { root: shelf, threshold: [0.85, 1] });
      $$('.shelf-book', shelf).forEach(function (c) { shelfObs.observe(c); });
    }

    var musicHead = el('div', 'section-label');
    musicHead.appendChild(el('h3', '', 'Music'));
    var allMusic = el('button', '', 'See all'); allMusic.type = 'button';
    allMusic.addEventListener('click', function () { go('listen'); });
    musicHead.appendChild(allMusic);
    frag.appendChild(musicHead);
    DATA.tracks.slice(0, 4).forEach(function (track, i) { frag.appendChild(trackRow(track, i)); });

    /* Discovery now leads somewhere: three real paths (F28). */
    var discHead = el('div', 'section-label');
    discHead.appendChild(el('h3', '', DATA.profile.discoveryTitle));
    frag.appendChild(discHead);
    frag.appendChild(el('p', 'screen-sub', DATA.profile.discoveryIntro));
    var disc = el('div', 'disc-rows');
    [['story', 'Read', 'Chapters and healing reflections'], ['listen', 'Listen', 'Songs of faith, tenderness and praise'], ['invite', 'Connect', 'Invite Carine to speak or collaborate']].forEach(function (d) {
      var row = el('button', 'disc-row pressable');
      row.type = 'button';
      row.append(el('span', 'disc-kicker', d[1]), el('span', 'disc-label', d[2]), el('span', 'disc-arrow', '›'));
      row.addEventListener('click', function () { go(d[0]); });
      disc.appendChild(row);
    });
    frag.appendChild(disc);

    var quote = el('div', 'quote-card');
    quote.appendChild(el('blockquote', '', '“' + DATA.profile.quote + '”'));
    frag.appendChild(quote);

    v.replaceChildren(frag);
    renderLibrary();
    renderContinueRow(engine.state());
    refreshSignatureUI();
  }

  /* ---------------- Dear Me audiobook panel (in the book detail) ----------------
   * The Introduction plays free. Every other finished chapter needs the
   * buyer's personal code, checked on the server by /api/audiobook-unlock;
   * a good code is remembered on this device only. Chapters still being
   * made are listed but cannot play yet, and the panel says so plainly. */

  function buildAudiobookBanner(book) {
    var key = audiobookBannerKey(DATA, book);
    if (!key || !shouldShowAudiobookBanner(DATA, book, store.get(key))) return null;
    var banner = el('div', 'ab-banner');
    banner.setAttribute('role', 'button');
    banner.setAttribute('tabindex', '0');
    var text = el('span', 'ab-banner-text', (book.shortTitle || book.title) + ' is now an audiobook. The Introduction is free.');
    var dismiss = el('button', 'ab-banner-dismiss', 'Dismiss');
    dismiss.type = 'button';
    dismiss.setAttribute('aria-label', 'Dismiss audiobook announcement');
    dismiss.addEventListener('click', function (e) {
      e.stopPropagation();
      store.set(key, '1');
      if (banner.parentNode) banner.parentNode.removeChild(banner);
    });
    banner.append(text, dismiss);
    var open = function () { openBookDetail(book); };
    banner.addEventListener('click', open);
    banner.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    return banner;
  }

  function buildAudiobookStrip(book) {
    var ab = audiobookForBook(DATA, book);
    if (!ab) return null;
    var strip = el('div', 'ab-detail-strip');
    strip.appendChild(el('p', 'ab-strip-line', 'Audiobook available. Introduction free to listen. Full book $21.'));
    var free = freeChapterForBook(DATA, book);
    if (free) {
      var play = el('button', 'btn ab-strip-play', 'Play Introduction');
      play.type = 'button';
      play.addEventListener('click', function () { playAudiobookChapter(free); });
      strip.appendChild(play);
    }
    var order = el('a', 'btn ab-strip-order', ab.preOrderLabel || 'Pre-order the audiobook');
    order.href = ab.preOrderUrl; order.target = '_blank'; order.rel = 'noopener noreferrer';
    strip.appendChild(order);
    return strip;
  }

  function audiobookUnlocked() {
    return store.get(DATA.audiobook.unlockKey) === '1';
  }

  function playAudiobookChapter(chapter) {
    var queue = buildAudiobookQueue(DATA);
    var pos = -1;
    queue.forEach(function (track, i) { if (track.chapterId === chapter.id) pos = i; });
    if (pos === -1) return;
    vibrate();
    var st = engine.state();
    if (st.track && st.track.id === queue[pos].id) {
      if (st.error) { engine.retry(); return; }
      engine.toggle();
      openNowPlaying();
      return;
    }
    engine.setQueue(queue);
    engine.select(pos);
    openNowPlaying();
  }

  function audiobookChapterRow(chapter, unlocked) {
    var access = chapterAccess(chapter, unlocked);
    var row = el('div', 'ab-row');
    var main = el('span', 'ab-main');
    main.append(el('span', 'ab-label', chapter.label), el('span', 'ab-title', chapter.title));
    row.appendChild(main);
    if (chapter.duration) row.appendChild(el('span', 'ab-dur', fmt(chapter.duration)));
    if (access === 'play') {
      row.classList.add('pressable');
      row.dataset.chapterId = chapter.id;
      row.setAttribute('role', 'button');
      row.setAttribute('tabindex', '0');
      row.setAttribute('aria-label', 'Play ' + chapter.label + (chapter.free ? ', free' : ''));
      row.appendChild(el('span', 'ab-state', chapter.free ? 'Free · ▶' : '▶'));
      var activate = function () { playAudiobookChapter(chapter); };
      row.addEventListener('click', activate);
      row.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); }
      });
    } else {
      row.appendChild(el('span', 'ab-state ab-locked',
        access === 'locked' ? 'Locked · ' + DATA.audiobook.lockedNote : DATA.audiobook.lockedNote));
    }
    return row;
  }

  function buildAudiobookPanel(book) {
    var ab = DATA.audiobook;
    var panel = el('section', 'audiobook-panel');
    function render() {
      panel.replaceChildren();
      var unlocked = audiobookUnlocked();
      panel.appendChild(el('h3', 'ab-heading', ab.heading));
      panel.appendChild(el('p', 'ab-line', ab.statusLine));
      panel.appendChild(el('p', 'ab-line ab-price', ab.priceLine));
      if (unlocked) panel.appendChild(el('p', 'ab-line ab-unlocked', ab.unlockedLine));
      var list = el('div', 'ab-list');
      ab.chapters.forEach(function (chapter) { list.appendChild(audiobookChapterRow(chapter, unlocked)); });
      panel.appendChild(list);
      /* Scoped to the panel: at build time the rows are not in the
       * document yet, so a document-wide query would miss them and a
       * chapter already playing would show a dead play badge. */
      syncAudiobookRows(engine.state(), panel);
      if (unlocked) return;

      var buy = el('a', 'btn btn-primary btn-block ab-buy', ab.preOrderLabel);
      buy.href = ab.preOrderUrl; buy.target = '_blank'; buy.rel = 'noopener noreferrer';
      panel.appendChild(buy);

      var status = el('p', 'ab-status', '');
      var input = el('input', 'ab-code-input');
      input.type = 'text';
      input.placeholder = ab.codePlaceholder;
      input.setAttribute('aria-label', ab.codeLabel);
      input.setAttribute('autocomplete', 'off');
      var unlockBtn = el('button', 'btn ab-unlock-btn', ab.unlockLabel);
      unlockBtn.type = 'button';
      var submit = function () {
        var code = input.value.trim();
        if (!code) { status.textContent = ab.wrongCode; return; }
        unlockBtn.disabled = true;
        unlockBtn.textContent = ab.unlockingLabel;
        status.textContent = '';
        submitUnlockCode(code, typeof window.fetch === 'function' ? window.fetch.bind(window) : null, ab.endpoint)
          .then(function (result) {
            unlockBtn.disabled = false;
            unlockBtn.textContent = ab.unlockLabel;
            if (result.ok) {
              store.set(ab.unlockKey, '1');
              render();
              return;
            }
            var message = ab.wrongCode;
            if (!result.status) message = ab.checkError;
            else if (result.status !== 401 && result.error && result.error !== 'rejected') message = result.error;
            status.textContent = message;
          });
      };
      unlockBtn.addEventListener('click', submit);
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); submit(); }
      });
      var codeLabel = el('label', 'ab-code-label', ab.codeLabel);
      codeLabel.appendChild(input);
      var form = el('div', 'ab-code');
      form.append(codeLabel, unlockBtn);
      panel.append(form, status);
    }
    render();
    return panel;
  }

  /* ---------------- Books: floating cards + full detail screen ---------------- */

  function openBookDetail(book) {
    var wrap = el('div', 'detail-content');
    var meta = el('p', 'sheet-meta', 'Book ' + book.number + (book.isbn ? ' · ISBN ' + book.isbn : ''));
    var img = el('img', 'detail-cover'); img.src = book.cover; img.alt = book.shortTitle + ' cover';
    if (book.coverClass) img.classList.add(book.coverClass);
    var title = el('h2', '', book.title);
    var desc = el('p', '', book.description);
    wrap.append(meta, img, title);
    if (hasAudiobook(DATA, book)) {
      var strip = buildAudiobookStrip(book);
      if (strip) wrap.appendChild(strip);
      var freeCh = freeChapterForBook(DATA, book);
      var listenBtn = el('button', 'btn btn-primary btn-block ab-listen-btn', listenButtonLabel(DATA, book));
      listenBtn.type = 'button';
      if (freeCh) listenBtn.addEventListener('click', function () { playAudiobookChapter(freeCh); });
      wrap.appendChild(listenBtn);
    }
    wrap.appendChild(desc);
    if (book.comingSoon) {
      wrap.appendChild(el('p', 'coming-soon-badge', 'Coming Soon'));
      wrap.appendChild(el('p', 'coming-soon-line', 'This book is not available in the app yet.'));
    } else {
      var buy = el('a', 'btn btn-primary btn-block', book.buyLabel);
      buy.href = book.buyUrl; buy.target = '_blank'; buy.rel = 'noopener noreferrer';
      wrap.appendChild(buy);
    }
    if (hasAudiobook(DATA, book)) {
      wrap.appendChild(buildAudiobookPanel(book));
    }
    var doveBtn = el('button', 'btn btn-block', SIG.dove.title);
    doveBtn.type = 'button';
    var doveChip = buildDovePhoto('dove-chip');
    doveChip.alt = '';
    doveBtn.prepend(doveChip);
    doveBtn.addEventListener('click', function () { openDove({ kind: 'book', id: book.id }); });
    wrap.appendChild(doveBtn);
    wrap.appendChild(pageNavRow('book', DATA.books.indexOf(book), DATA.books.length));
    /* The Dear Me page shares the audiobook share page, so the shared
     * link lands on a page whose meta tags show the cover card. The
     * title, description and link stay in their own share fields. */
    var shareData = { title: book.title, text: book.description };
    if (DATA.audiobook && book.id === DATA.audiobook.bookId && DATA.audiobook.shareUrl) {
      shareData = {
        title: DATA.audiobook.shareTitle,
        text: DATA.audiobook.shareText,
        url: DATA.audiobook.shareUrl
      };
    }
    openDetail(wrap, shareData,
      { nav: { kind: 'book', index: DATA.books.indexOf(book) } });
  }

  /* Previous / next page controls for the detail screen, with the swipe
   * hint spelled out — the flip is discoverable without guessing. */
  function pageNavRow(kind, index, total) {
    var row = el('div', 'page-nav');
    var label = kind === 'chapter' ? 'chapter' : 'book';
    var prev = el('button', 'btn page-nav-btn', '‹ Previous ' + label);
    prev.type = 'button';
    prev.disabled = index <= 0;
    prev.addEventListener('click', function () { flipStep(-1); });
    var hint = el('span', 'page-hint', 'Swipe to turn the page');
    var next = el('button', 'btn page-nav-btn', 'Next ' + label + ' ›');
    next.type = 'button';
    next.disabled = index >= total - 1;
    next.addEventListener('click', function () { flipStep(1); });
    row.append(prev, hint, next);
    return row;
  }

  function renderBooks() {
    var v = viewEls.books;
    var frag = document.createDocumentFragment();
    var head = el('div', 'screen-head');
    head.append(el('p', 'eyebrow', 'Books'), el('h2', 'screen-title', 'Books that turn testimony into light.'),
      el('p', 'screen-sub', 'Elegant, intimate, and brave reflections for readers seeking language for survival, recovery, faith, and renewed self-worth.'));
    frag.appendChild(head);
    var grid = el('div', 'book-grid');
    DATA.books.forEach(function (book) {
      var card = el('button', 'book-card pressable');
      card.type = 'button';
      var num = el('span', 'bc-num', 'Book ' + book.number);
      var img = el('img'); img.src = book.cover; img.alt = book.shortTitle + ' cover'; img.loading = 'lazy';
      if (book.coverClass) img.classList.add(book.coverClass);
      var title = el('h3', 'bc-title', book.title);
      var desc = el('p', 'bc-desc', book.description);
      card.append(num, img, title, desc);
      if (hasAudiobook(DATA, book)) card.appendChild(el('span', 'audiobook-badge bc-audiobook', '🎧 Audiobook'));
      if (book.comingSoon) card.appendChild(el('span', 'bc-soon', 'Coming Soon'));
      card.addEventListener('click', function () { vibrate(); openBookDetail(book); });
      grid.appendChild(card);
    });
    frag.appendChild(grid);
    v.replaceChildren(frag);
    if ('IntersectionObserver' in window) {
      var obs = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('is-in'); obs.unobserve(en.target); } });
      }, { root: v, threshold: 0.12 });
      $$('.book-card', grid).forEach(function (c) { obs.observe(c); });
    } else {
      $$('.book-card', grid).forEach(function (c) { c.classList.add('is-in'); });
    }
  }

  /* ---------------- Listen ---------------- */

  function renderListen() {
    var v = viewEls.listen;
    var frag = document.createDocumentFragment();
    var head = el('div', 'screen-head');
    head.append(el('p', 'eyebrow', 'Music Showcase'), el('h2', 'screen-title', 'Music by Carine Sanadina'),
      el('p', 'screen-sub', DATA.musicIntro));
    frag.appendChild(head);

    var abBooks = booksWithAudiobooks(DATA);
    if (abBooks.length) {
      var abSection = el('section', 'listen-audiobooks');
      abSection.appendChild(el('h3', '', 'Audiobooks'));
      abBooks.forEach(function (book) {
        var summary = audiobookSummary(DATA, book, audiobookUnlocked());
        var entry = el('button', 'listen-ab-card pressable');
        entry.type = 'button';
        var cover = el('img'); cover.src = book.cover; cover.alt = book.shortTitle + ' cover'; cover.loading = 'lazy';
        if (book.coverClass) cover.classList.add(book.coverClass);
        var copy = el('span', 'listen-ab-copy');
        copy.append(
          el('span', 'listen-ab-title', book.shortTitle),
          el('span', 'listen-ab-meta', summary.chapterCount + ' chapters · ' + fmt(summary.totalDuration)),
          el('span', 'listen-ab-state', summary.stateLine)
        );
        entry.append(cover, copy);
        entry.addEventListener('click', function () { openBookDetail(book); });
        abSection.appendChild(entry);
      });
      frag.appendChild(abSection);
    }

    var seg = el('div', 'segmented');
    var songsBtn = el('button', 'is-active', 'Songs'); songsBtn.type = 'button';
    songsBtn.setAttribute('aria-pressed', 'true');
    var videosBtn = el('button', '', 'Videos'); videosBtn.type = 'button';
    videosBtn.setAttribute('aria-pressed', 'false');
    seg.append(songsBtn, videosBtn);
    frag.appendChild(seg);

    var songsPanel = el('div');
    DATA.tracks.forEach(function (track, i) { songsPanel.appendChild(trackRow(track, i)); });
    songsPanel.appendChild(el('p', 'disclaimer', DATA.musicDisclaimer));
    frag.appendChild(songsPanel);

    var videosPanel = el('div');
    videosPanel.hidden = true;
    videosPanel.appendChild(el('p', 'screen-sub', DATA.videos.subtitle));
    var videoList = el('div');
    videosPanel.appendChild(videoList);
    var videoStatus = el('div');
    videosPanel.appendChild(videoStatus);
    var channel = el('a', 'channel-link', DATA.videos.channelLabel);
    channel.href = DATA.videos.channelUrl; channel.target = '_blank'; channel.rel = 'noopener noreferrer';
    videosPanel.appendChild(channel);
    frag.appendChild(videosPanel);

    function renderVideos(items) {
      videoList.replaceChildren();
      if (!items.length) {
        videoList.appendChild(el('p', 'search-hint', 'No videos are available right now.'));
        return;
      }
      items.forEach(function (video) {
        var card = el('button', 'video-card pressable');
        card.type = 'button';
        var img = el('img'); img.src = video.thumbnail; img.alt = ''; img.loading = 'lazy';
        var copy = el('span');
        copy.append(el('span', 'vc-title', video.title), el('span', 'vc-sub', video.description || ''));
        card.append(img, copy);
        card.addEventListener('click', function () { openVideoSheet(video); });
        videoList.appendChild(card);
      });
    }
    function videoErrorState(message) {
      videoStatus.replaceChildren();
      var box = el('div', 'video-status');
      box.appendChild(el('p', '', message));
      var retry = el('button', 'btn', 'Retry');
      retry.type = 'button';
      retry.addEventListener('click', function () { videoStatus.replaceChildren(); loadVideos(); });
      box.appendChild(retry);
      videoStatus.appendChild(box);
    }
    function loadVideos() {
      if (!window.fetch) return;
      window.fetch(DATA.videos.endpoint).then(function (r) { return r.ok ? r.json() : null; }).then(function (payload) {
        if (payload && Array.isArray(payload.videos) && payload.videos.length) {
          var apiItems = payload.videos.map(function (item) {
            return {
              id: 'youtube-' + item.youtubeVideoId,
              title: item.title,
              youtubeVideoId: item.youtubeVideoId,
              thumbnail: item.thumbnail || ('https://img.youtube.com/vi/' + item.youtubeVideoId + '/hqdefault.jpg'),
              description: item.description || ''
            };
          });
          renderVideos(mergeVideos(DATA.videos.items, apiItems));
        }
      }).catch(function () {
        /* Manual catalog stays on screen; offer a refresh, never a blank (item 13). */
        videoErrorState('Couldn’t refresh the video list — you’re seeing the saved catalog.');
      });
    }
    renderVideos(DATA.videos.items);
    loadVideos();

    function setPanel(which) {
      var songs = which === 'songs';
      songsBtn.classList.toggle('is-active', songs);
      videosBtn.classList.toggle('is-active', !songs);
      songsBtn.setAttribute('aria-pressed', songs ? 'true' : 'false');
      videosBtn.setAttribute('aria-pressed', songs ? 'false' : 'true');
      songsPanel.hidden = !songs;
      videosPanel.hidden = songs;
    }
    songsBtn.addEventListener('click', function () { setPanel('songs'); });
    videosBtn.addEventListener('click', function () { setPanel('videos'); });

    v.replaceChildren(frag);
  }

  function openVideoSheet(video) {
    var wrap = el('div');
    wrap.appendChild(el('p', 'eyebrow', 'YouTube'));
    wrap.appendChild(el('h2', '', video.title));
    var frame = document.createElement('iframe');
    frame.src = 'https://www.youtube.com/embed/' + video.youtubeVideoId + '?rel=0&modestbranding=1&playsinline=1';
    frame.title = 'Carine Sanadina — YouTube video player';
    frame.setAttribute('allow', 'accelerometer; autoplay; encrypted-media; picture-in-picture');
    frame.setAttribute('allowfullscreen', '');
    frame.style.width = '100%';
    frame.style.aspectRatio = '16/9';
    frame.style.border = '0';
    frame.style.borderRadius = '14px';
    wrap.appendChild(frame);
    if (video.description) wrap.appendChild(el('p', '', video.description));
    var channel = el('a', 'btn btn-block', DATA.videos.channelLabel);
    channel.href = DATA.videos.channelUrl; channel.target = '_blank'; channel.rel = 'noopener noreferrer';
    wrap.appendChild(channel);
    openSheet(wrap, { onClose: function () { frame.src = ''; } });
  }

  /* ---------------- Story: chapter rows + full reader screen ---------------- */

  function openChapterDetail(chapter) {
    store.set('carine-app-last-chapter', chapter.id);
    var wrap = el('div', 'detail-content');
    wrap.appendChild(el('p', 'eyebrow', chapter.kicker));
    wrap.appendChild(el('h2', '', chapter.title));
    if (chapter.cover) {
      var img = el('img', 'reader-cover'); img.src = chapter.cover; img.alt = '';
      wrap.appendChild(img);
    }
    var body = el('div', 'reader-body');
    chapter.paragraphs.forEach(function (p) { body.appendChild(el('p', '', p)); });
    wrap.appendChild(body);
    if (chapter.quote) wrap.appendChild(el('div', 'reader-quote', '“' + chapter.quote + '”'));
    if (chapter.prompt) {
      var prompt = el('div', 'reader-prompt');
      var strong = el('strong', '', 'Reflect');
      prompt.append(strong, document.createTextNode(chapter.prompt));
      wrap.appendChild(prompt);
    }
    var mark = el('button', 'btn btn-block' + (isBookmarked(chapter.id) ? ' btn-primary' : ''),
      isBookmarked(chapter.id) ? '★ Bookmarked' : '☆ Bookmark this chapter');
    mark.type = 'button';
    mark.addEventListener('click', function () {
      toggleBookmark(chapter.id);
      var on = isBookmarked(chapter.id);
      mark.textContent = on ? '★ Bookmarked' : '☆ Bookmark this chapter';
      mark.classList.toggle('btn-primary', on);
    });
    wrap.appendChild(mark);
    var doveBtn = el('button', 'btn btn-block', SIG.dove.title);
    doveBtn.type = 'button';
    var doveChip = buildDovePhoto('dove-chip');
    doveChip.alt = '';
    doveBtn.prepend(doveChip);
    doveBtn.addEventListener('click', function () { openDove({ kind: 'chapter', id: chapter.id }); });
    wrap.appendChild(doveBtn);
    var idx = DATA.chapters.indexOf(chapter);
    var nextChapter = DATA.chapters[idx + 1];
    if (nextChapter) {
      var nextBtn = el('button', 'btn btn-block', 'Continue to ' + nextChapter.kicker.split('·')[0].trim());
      nextBtn.type = 'button';
      nextBtn.addEventListener('click', function () { openChapterDetail(nextChapter); });
      wrap.appendChild(nextBtn);
    }
    wrap.appendChild(pageNavRow('chapter', idx, DATA.chapters.length));
    openDetail(wrap, { title: chapter.title, text: chapter.kicker },
      { nav: { kind: 'chapter', index: idx } });
    markContinueChip();
  }

  function markContinueChip() {
    var last = store.get('carine-app-last-chapter');
    $$('.chapter-row').forEach(function (row) {
      var existing = row.querySelector('.chip-continue');
      if (existing) existing.remove();
      if (last && row.dataset.chapter === last) row.appendChild(el('span', 'chip-continue', 'Continue'));
    });
  }

  /* ---- The Road to Sunshine: Story is a journey, not a list ----
   * One continuous sky hangs behind the chapters: storm-grey at the top,
   * full gold sunrise at the bottom. Scrolling walks the road — a gold
   * path draws itself down through the chapters as milestones, and the
   * sun travels its arc as the sky clears. Reduced motion: the sunrise
   * is simply there, and the path is fully drawn. */

  var ROAD_SKIES = [
    ['#22242a', '#2e2a30', '#3a2f33'],
    ['#38303e', '#57404a', '#6e4a3f'],
    ['#6e4a3f', '#a06a44', '#c98d4e'],
    ['#7d5230', '#d8a24e', '#f0cd7e']
  ];
  function mixChannel(a, b, f) { return Math.round(a + (b - a) * f); }
  function hexRgb(hex) {
    return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
  }
  function skyGradient(phase) {
    var scaled = Math.min(0.9999, Math.max(0, phase)) * (ROAD_SKIES.length - 1);
    var idx = Math.floor(scaled);
    var f = scaled - idx;
    var top = ROAD_SKIES[idx], bottom = ROAD_SKIES[idx + 1];
    var stops = top.map(function (hex, i) {
      var a = hexRgb(hex), b = hexRgb(bottom[i]);
      return 'rgb(' + mixChannel(a[0], b[0], f) + ',' + mixChannel(a[1], b[1], f) + ',' + mixChannel(a[2], b[2], f) + ')';
    });
    return 'linear-gradient(180deg, ' + stops[0] + ' 0%, ' + stops[1] + ' 55%, ' + stops[2] + ' 100%)';
  }

  var roadParts = null;
  function layoutRoad() {
    if (!roadParts) return;
    var wrap = roadParts.wrap;
    var stopsEl = roadParts.stops;
    var height = wrap.offsetHeight;
    if (!height) return;
    var svgRect = roadParts.svg.getBoundingClientRect();
    var lineX = stopsEl.getBoundingClientRect().left - svgRect.left + 1;
    var svgH = Math.max(1, Math.round(svgRect.height));
    var d = 'M ' + lineX + ' 0';
    var y = 0;
    var dir = 1;
    while (y < svgH) {
      var step = Math.min(150, svgH - y);
      d += ' C ' + (lineX + 9 * dir) + ' ' + (y + step * 0.35) + ', ' + (lineX - 9 * dir) + ' ' + (y + step * 0.7) + ', ' + lineX + ' ' + (y + step);
      y += step;
      dir = -dir;
    }
    roadParts.path.setAttribute('d', d);
    roadParts.path.setAttribute('vector-effect', 'non-scaling-stroke');
    roadParts.svg.setAttribute('viewBox', '0 0 ' + Math.max(1, Math.round(svgRect.width)) + ' ' + svgH);
    try {
      var len = roadParts.path.getTotalLength();
      roadParts.path.style.strokeDasharray = String(len);
      roadParts.len = len;
    } catch (e) { roadParts.len = 0; }
    updateRoadPhase();
  }
  function updateRoadPhase() {
    if (!roadParts) return;
    var v = viewEls.story;
    var phase = REDUCED ? 1 : roadProgress(v.scrollTop, v.scrollHeight, v.clientHeight);
    roadParts.sky.style.background = skyGradient(phase);
    var sun = roadParts.sun;
    sun.style.left = (12 + phase * 58) + '%';
    sun.style.bottom = (8 + Math.sin(phase * Math.PI) * 46) + '%';
    sun.style.opacity = String(0.35 + phase * 0.65);
    if (roadParts.len) {
      roadParts.path.style.strokeDashoffset = REDUCED ? '0' : String(roadParts.len * (1 - phase));
    }
  }

  function renderStory() {
    var v = viewEls.story;
    var frag = document.createDocumentFragment();

    var wrap = el('div', 'road-wrap');
    var sky = el('div', 'road-sky');
    var sun = el('div', 'road-sun');
    sky.appendChild(sun);
    wrap.appendChild(sky);

    var content = el('div', 'road-content');
    var head = el('div', 'screen-head');
    head.append(el('p', 'eyebrow', SIG.road.kicker), el('h2', 'screen-title', SIG.road.title),
      el('p', 'screen-sub', SIG.road.intro));
    content.appendChild(head);

    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'road-svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('preserveAspectRatio', 'none');
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('class', 'road-path');
    svg.appendChild(path);
    content.appendChild(svg);

    var stops = el('div', 'road-stops');
    DATA.chapters.forEach(function (chapter) {
      var stop = el('div', 'road-stop');
      stop.appendChild(el('span', 'road-node'));
      var row = el('div', 'chapter-row pressable');
      row.dataset.chapter = chapter.id;
      row.setAttribute('role', 'button');
      row.setAttribute('tabindex', '0');
      if (chapter.cover) {
        var img = el('img'); img.src = chapter.cover; img.alt = ''; img.loading = 'lazy';
        row.appendChild(img);
      }
      var main = el('span', 'ch-main');
      main.append(el('span', 'ch-kicker', chapter.kicker), el('span', 'ch-title', chapter.title));
      row.appendChild(main);
      row.appendChild(el('span', 'ch-meta', chapter.readTime));
      var mark = el('button', 'ch-bookmark' + (isBookmarked(chapter.id) ? ' is-fav' : ''), isBookmarked(chapter.id) ? '★' : '☆');
      mark.type = 'button';
      mark.dataset.bookmarkFor = chapter.id;
      mark.setAttribute('aria-label', 'Bookmark this chapter');
      mark.setAttribute('aria-pressed', isBookmarked(chapter.id) ? 'true' : 'false');
      mark.addEventListener('click', function (e) { e.stopPropagation(); vibrate(); toggleBookmark(chapter.id); });
      row.appendChild(mark);
      function open() { vibrate(); openChapterDetail(chapter); }
      row.addEventListener('click', open);
      row.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
      });
      stop.appendChild(row);
      stops.appendChild(stop);
    });
    content.appendChild(stops);
    wrap.appendChild(content);
    frag.appendChild(wrap);
    v.replaceChildren(frag);
    markContinueChip();

    roadParts = { wrap: wrap, sky: sky, sun: sun, svg: svg, path: path, stops: stops, len: 0 };
    var ticking = false;
    v.addEventListener('scroll', function () {
      if (REDUCED || ticking) return;
      ticking = true;
      requestAnimationFrame(function () { ticking = false; updateRoadPhase(); });
    }, { passive: true });
  }

  /* ---------------- Invite (guided steps + real submission) ---------------- */

  function renderInvite() {
    var v = viewEls.invite;
    var invite = DATA.invite;
    var frag = document.createDocumentFragment();
    var head = el('div', 'screen-head');
    head.append(el('p', 'eyebrow', 'Begin the conversation'), el('h2', 'screen-title', invite.heading),
      el('p', 'screen-sub', invite.body));
    frag.appendChild(head);

    var stepsBar = el('div', 'steps-bar');
    var stepBtns = ['Type', 'Details', 'Send'].map(function (label, i) {
      var b = el('button', i === 0 ? 'is-active' : '', (i + 1) + ' · ' + label);
      b.type = 'button';
      if (i === 0) b.setAttribute('aria-current', 'step');
      b.addEventListener('click', function () { showStep(i); });
      stepsBar.appendChild(b);
      return b;
    });
    frag.appendChild(stepsBar);

    var selectedType = null;
    var panels = [];

    /* Step 1 — type */
    var p1 = el('div');
    invite.types.forEach(function (type) {
      var card = el('button', 'type-card pressable');
      card.type = 'button';
      card.append(el('h3', '', type.title), el('p', '', type.body));
      card.addEventListener('click', function () {
        selectedType = type;
        $$('.type-card', p1).forEach(function (c) { c.classList.remove('is-selected'); });
        card.classList.add('is-selected');
        vibrate();
        window.setTimeout(function () { showStep(1); }, 160);
      });
      p1.appendChild(card);
    });
    panels.push(p1);
    frag.appendChild(p1);

    /* Step 2 — details */
    var p2 = el('div');
    p2.hidden = true;
    var fields = {};
    [['name', 'Your name', 'text'], ['email', 'Email address', 'email'], ['date', 'Preferred date', 'date'], ['location', 'Location', 'text']].forEach(function (f) {
      var wrap = el('div', 'field');
      var label = el('label', '', f[1]);
      var input = document.createElement('input');
      input.type = f[2]; input.autocomplete = f[0] === 'email' ? 'email' : 'off';
      label.htmlFor = 'invite-' + f[0]; input.id = 'invite-' + f[0];
      wrap.append(label, input);
      fields[f[0]] = input;
      p2.appendChild(wrap);
    });
    var msgWrap = el('div', 'field');
    var msgLabel = el('label', '', 'About your gathering');
    var msg = document.createElement('textarea');
    msg.rows = 4; msg.id = 'invite-message'; msgLabel.htmlFor = 'invite-message';
    msgWrap.append(msgLabel, msg);
    fields.message = msg;
    p2.appendChild(msgWrap);
    var nav2 = el('div', 'step-nav');
    var back2 = el('button', 'btn', 'Back'); back2.type = 'button';
    back2.addEventListener('click', function () { showStep(0); });
    var next2 = el('button', 'btn btn-primary', 'Review'); next2.type = 'button';
    next2.addEventListener('click', function () { buildReview(); showStep(2); });
    nav2.append(back2, next2);
    p2.appendChild(nav2);
    panels.push(p2);
    frag.appendChild(p2);

    /* Step 3 — review & send (real POST to /api/invite) */
    var p3 = el('div');
    p3.hidden = true;
    var review = el('div');
    p3.appendChild(review);
    var sendBtn = el('button', 'btn btn-primary btn-block', invite.sendLabel);
    sendBtn.type = 'button';
    var sendStatus = el('p', 'invite-status', '');
    sendStatus.setAttribute('role', 'status');
    var mailtoLink = el('a', 'btn btn-block', invite.mailtoLabel);
    mailtoLink.hidden = true;
    var sentBox = el('div', 'send-success');
    sentBox.hidden = true;
    sentBox.append(el('h3', '', invite.sentLabel), el('p', '', invite.sentBody));
    sendBtn.addEventListener('click', function () {
      var payload = buildInvitePayload({
        name: fields.name.value, email: fields.email.value, date: fields.date.value,
        location: fields.location.value, message: fields.message.value
      }, selectedType);
      if (!payload.type) { sendStatus.textContent = 'Choose an invitation type first (step 1).'; showStep(0); return; }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(payload.email)) {
        sendStatus.textContent = 'Please add a valid email address (step 2) so Carine’s team can reply.';
        showStep(1);
        return;
      }
      sendBtn.disabled = true;
      sendBtn.textContent = invite.sendingLabel;
      sendStatus.textContent = '';
      submitInvite(payload, window.fetch ? window.fetch.bind(window) : null, invite.endpoint).then(function (result) {
        sendBtn.disabled = false;
        sendBtn.textContent = invite.sendLabel;
        if (result.ok) {
          sentBox.hidden = false;
          sendBtn.hidden = true;
          mailtoLink.hidden = true;
          sendStatus.textContent = '';
        } else {
          /* Failure keeps every typed detail; mailto carries the same fields. */
          sendStatus.textContent = invite.sendError;
          var body = [
            'Invitation type: ' + payload.type,
            'Name: ' + (payload.name || '—'),
            'Email: ' + payload.email,
            'Preferred date: ' + (payload.date || '—'),
            'Location: ' + (payload.location || '—'),
            '',
            payload.message || ''
          ].join('\n');
          mailtoLink.href = 'mailto:' + invite.developer.email
            + '?subject=' + encodeURIComponent(invite.mailtoSubject + ' — ' + payload.type)
            + '&body=' + encodeURIComponent(body);
          mailtoLink.hidden = false;
        }
      });
    });
    p3.append(sendBtn, sendStatus, mailtoLink, sentBox);
    var nav3 = el('div', 'step-nav');
    var back3 = el('button', 'btn', 'Back'); back3.type = 'button';
    back3.addEventListener('click', function () { showStep(1); });
    nav3.appendChild(back3);
    p3.appendChild(nav3);
    p3.appendChild(el('p', 'lib-label', 'Prefer to talk?'));
    invite.actions.forEach(function (action) {
      var a = el('a', 'btn btn-block' + (action.primary ? ' btn-primary' : ''), action.label);
      a.href = action.href;
      p3.appendChild(a);
    });
    var disc = el('p', 'disclaimer', invite.disclaimer);
    p3.appendChild(disc);
    panels.push(p3);
    frag.appendChild(p3);

    function buildReview() {
      var card = el('dl', 'review-card');
      [['Invitation type', selectedType ? selectedType.title : 'Not chosen yet'],
       ['Name', fields.name.value || '—'],
       ['Email', fields.email.value || '—'],
       ['Preferred date', fields.date.value || '—'],
       ['Location', fields.location.value || '—'],
       ['About your gathering', fields.message.value || '—']].forEach(function (pair) {
        card.append(el('dt', '', pair[0]), el('dd', '', pair[1]));
      });
      review.replaceChildren(card);
      sentBox.hidden = true;
      sendBtn.hidden = false;
      mailtoLink.hidden = true;
      sendStatus.textContent = '';
    }

    function showStep(i) {
      panels.forEach(function (p, idx) { p.hidden = idx !== i; });
      stepBtns.forEach(function (b, idx) {
        b.classList.toggle('is-active', idx === i);
        b.classList.toggle('is-done', idx < i);
        if (idx === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
      });
      v.scrollTop = 0;
    }

    /* Stay in the Circle — the site's real subscribe endpoint */
    var circle = el('div', 'circle-card');
    circle.append(el('h3', '', invite.circle.heading), el('p', '', invite.circle.body));
    var form = document.createElement('form');
    form.className = 'circle-form';
    var email = document.createElement('input');
    email.type = 'email'; email.required = true; email.placeholder = 'you@example.com';
    email.setAttribute('aria-label', invite.circle.emailLabel);
    var submit = el('button', 'btn btn-primary', invite.circle.submitLabel);
    submit.type = 'submit';
    form.append(email, submit);
    var status = el('p', 'circle-status', '');
    status.setAttribute('role', 'status');
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      if (!email.checkValidity()) { status.textContent = invite.circle.invalid; return; }
      submit.disabled = true;
      status.textContent = invite.circle.joining;
      window.fetch(invite.circle.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.value.trim() })
      }).then(function (r) {
        if (!r.ok) throw new Error('subscribe failed');
        form.reset();
        status.textContent = invite.circle.success;
      }).catch(function () {
        status.textContent = invite.circle.failure;
      }).then(function () { submit.disabled = false; });
    });
    circle.append(form, el('p', '', invite.circle.notice), status);
    frag.appendChild(circle);

    var dev = el('div', 'circle-card');
    dev.append(el('h3', '', invite.developer.label), el('p', '', invite.developer.text));
    var devMail = el('a', 'btn btn-block', invite.developer.email);
    devMail.href = invite.developer.emailHref;
    var devTel = el('a', 'btn btn-block', invite.developer.phoneLabel);
    devTel.href = invite.developer.phoneHref;
    dev.append(devMail, devTel);
    frag.appendChild(dev);

    v.replaceChildren(frag);
  }

  /* ---------------- Signature set: hers alone ----------------
   * Is It Red? · The Road to Sunshine · Release the Red · The Kintsugi
   * Heart · Send a Dove. All state below is local to this device. */

  var SIG = DATA.signature;
  var CHECKIN_KEY = 'carine-app-checkins';
  var VISITS_KEY = 'carine-app-visit-days';
  var VEINS_SEEN_KEY = 'carine-app-veins-seen';
  var REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function checkins() { return store.getJSON(CHECKIN_KEY, {}); }
  function visitDays() { return store.getJSON(VISITS_KEY, []); }
  function noteVisitToday() {
    var days = withVisitDay(visitDays(), dateKeyOf(new Date()));
    store.setJSON(VISITS_KEY, days);
    return days;
  }
  function todaysCheckin() { return checkins()[dateKeyOf(new Date())] || null; }

  var checkinHost = null;
  var kintsugiHost = null;

  function colorDot(colorId, cls) {
    var dot = el('span', 'color-dot dot-' + colorId + (cls ? ' ' + cls : ''));
    dot.setAttribute('aria-hidden', 'true');
    return dot;
  }

  function renderCheckinCard() {
    if (!checkinHost) return;
    checkinHost.replaceChildren();
    var card = el('button', 'checkin-card pressable');
    card.type = 'button';
    card.setAttribute('aria-label', SIG.checkin.title);
    var todayId = todaysCheckin();
    var gift = todayId ? checkinFor(DATA, todayId) : null;
    if (gift) {
      var top = el('span', 'checkin-top');
      top.append(colorDot(gift.color.id), el('span', 'checkin-today', 'Today your heart is ' + gift.color.name));
      card.append(top, el('span', 'checkin-line', '“' + gift.line + '”'));
    } else {
      card.appendChild(el('span', 'checkin-q', SIG.checkin.title));
      var dots = el('span', 'checkin-dots');
      SIG.checkin.colors.forEach(function (c) { dots.appendChild(colorDot(c.id, 'dot-big')); });
      card.appendChild(dots);
    }
    card.addEventListener('click', function () { vibrate(); openCheckin(); });
    checkinHost.appendChild(card);
  }

  /* The Kintsugi Heart: one gold vein per return day, drawn into a
   * cracked heart. It only ever gains gold — repair is never taken back. */
  var KINTSUGI_VEINS = [
    'M50 22 L45 33 L51 42', 'M45 33 L35 36 L29 30', 'M51 42 L61 47 L58 58',
    'M35 36 L33 48 L25 52', 'M61 47 L73 44 L80 51', 'M33 48 L39 59 L34 69',
    'M58 58 L51 66 L53 76', 'M39 59 L50 63', 'M25 52 L18 60 L23 71',
    'M80 51 L86 59 L81 69', 'M51 66 L45 78 L50 84', 'M34 69 L44 74'
  ];
  var KINTSUGI_HEART = 'M50 86 C22 66 10 50 10 32 C10 18 20 8 33 8 C42 8 48 14 50 22 C52 14 58 8 67 8 C80 8 90 18 90 32 C90 50 78 66 50 86 Z';

  function renderKintsugi() {
    if (!kintsugiHost) return;
    kintsugiHost.replaceChildren();
    var total = SIG.kintsugi.totalVeins;
    var veins = kintsugiVeins(visitDays().length, total);
    var seen = Number(store.get(VEINS_SEEN_KEY) || 0);

    var card = el('button', 'kintsugi-card pressable');
    card.type = 'button';
    card.setAttribute('aria-label', SIG.kintsugi.title + ': ' + kintsugiLine(SIG.kintsugi.lines, veins, total));

    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 100 92');
    svg.setAttribute('class', 'kintsugi-svg');
    svg.setAttribute('aria-hidden', 'true');
    var heart = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    heart.setAttribute('d', KINTSUGI_HEART);
    heart.setAttribute('class', 'kintsugi-heart');
    svg.appendChild(heart);
    var veinEls = [];
    KINTSUGI_VEINS.slice(0, total).forEach(function (d, i) {
      var vein = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      vein.setAttribute('d', d);
      vein.setAttribute('class', 'kintsugi-vein' + (i < veins ? ' is-on' : ''));
      svg.appendChild(vein);
      veinEls.push(vein);
    });
    var copy = el('span', 'kintsugi-copy');
    copy.append(el('span', 'kintsugi-title', SIG.kintsugi.title),
      el('span', 'kintsugi-line', kintsugiLine(SIG.kintsugi.lines, veins, total)));
    card.append(svg, copy);
    card.addEventListener('click', function () {
      var wrap = el('div');
      wrap.append(el('p', 'eyebrow', SIG.kintsugi.title), el('h2', '', 'Repaired with gold'),
        el('p', '', SIG.kintsugi.note),
        el('p', 'reader-quote', '“' + kintsugiLine(SIG.kintsugi.lines, veins, total) + '”'));
      openSheet(wrap);
    });
    kintsugiHost.appendChild(card);

    /* Newly earned veins draw themselves in, once. */
    if (veins > seen) {
      veinEls.forEach(function (vein, i) {
        if (i < seen || i >= veins) return;
        try {
          var len = vein.getTotalLength();
          vein.style.strokeDasharray = String(len);
          vein.style.strokeDashoffset = String(len);
          requestAnimationFrame(function () {
            requestAnimationFrame(function () {
              vein.style.transition = 'stroke-dashoffset 1400ms ease';
              vein.style.strokeDashoffset = '0';
            });
          });
        } catch (e) {}
      });
      store.set(VEINS_SEEN_KEY, String(veins));
    }
  }

  function refreshSignatureUI() {
    renderCheckinCard();
    renderKintsugi();
  }

  /* ---- Is It Red? — the daily color check-in ---- */

  function openCheckin() {
    var wrap = el('div', 'checkin-screen');
    wrap.append(el('p', 'eyebrow', 'Is It Red?'), el('h2', '', SIG.checkin.title),
      el('p', 'screen-sub', SIG.checkin.intro));

    var result = el('div');
    var monthHost = el('div');

    function showGift(colorId, scroll) {
      var gift = checkinFor(DATA, colorId);
      if (!gift) return;
      store.setJSON(CHECKIN_KEY, withCheckin(checkins(), dateKeyOf(new Date()), colorId));
      refreshSignatureUI();
      result.replaceChildren();
      var box = el('div', 'checkin-gift');
      var top = el('div', 'checkin-top');
      top.append(colorDot(gift.color.id), el('span', 'checkin-today', gift.color.name + ' — ' + gift.color.meaning));
      box.appendChild(top);
      box.appendChild(el('p', 'checkin-line checkin-gift-line', '“' + gift.line + '”'));

      var songBtn = el('button', 'gift-row pressable');
      songBtn.type = 'button';
      var sImg = el('img'); sImg.src = gift.track.cover; sImg.alt = '';
      var sMain = el('span', 'gift-main');
      sMain.append(el('span', 'gift-kicker', 'Listen'), el('span', 'gift-title', gift.track.title));
      songBtn.append(sImg, sMain, el('span', 'gift-arrow', '▶'));
      songBtn.addEventListener('click', function () {
        var idx = DATA.tracks.indexOf(gift.track);
        closeScreen();
        go('listen');
        engine.select(idx);
        openNowPlaying();
      });
      box.appendChild(songBtn);

      var chapBtn = el('button', 'gift-row pressable');
      chapBtn.type = 'button';
      var cMain = el('span', 'gift-main');
      cMain.append(el('span', 'gift-kicker', 'Read'), el('span', 'gift-title', gift.chapter.title));
      chapBtn.append(cMain, el('span', 'gift-arrow', '›'));
      chapBtn.addEventListener('click', function () {
        closeScreen();
        openChapterDetail(gift.chapter);
      });
      box.appendChild(chapBtn);

      if (gift.color.id === 'red') {
        var releaseBtn = el('button', 'btn btn-block release-entry', SIG.release.title);
        releaseBtn.type = 'button';
        releaseBtn.addEventListener('click', function () { openRelease(); });
        box.appendChild(releaseBtn);
      }
      result.appendChild(box);
      if (scroll) result.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'nearest' });
    }

    var grid = el('div', 'color-grid');
    SIG.checkin.colors.forEach(function (color) {
      var b = el('button', 'color-choice pressable');
      b.type = 'button';
      b.append(colorDot(color.id, 'dot-big'), el('span', 'color-name', color.name), el('span', 'color-meaning', color.meaning));
      b.setAttribute('aria-pressed', todaysCheckin() === color.id ? 'true' : 'false');
      b.addEventListener('click', function () {
        vibrate();
        $$('.color-choice', grid).forEach(function (x) { x.setAttribute('aria-pressed', 'false'); });
        b.setAttribute('aria-pressed', 'true');
        showGift(color.id, true);
      });
      grid.appendChild(b);
    });
    wrap.appendChild(grid);
    wrap.appendChild(result);

    var monthBtn = el('button', 'btn btn-block', SIG.checkin.monthTitle);
    monthBtn.type = 'button';
    monthBtn.addEventListener('click', function () {
      if (monthHost.childNodes.length) { monthHost.replaceChildren(); return; }
      monthHost.replaceChildren(renderMonthWeather());
    });
    wrap.appendChild(monthBtn);
    wrap.appendChild(monthHost);

    var today = todaysCheckin();
    openScreen('Is It Red?', wrap);
    if (today) showGift(today, false);
  }

  function renderMonthWeather() {
    var now = new Date();
    var wrap = el('div', 'month-wrap');
    wrap.appendChild(el('h3', 'month-title', now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })));
    var grid = el('div', 'month-grid');
    var todayKey = dateKeyOf(now);
    checkinMonthDays(checkins(), now.getFullYear(), now.getMonth()).forEach(function (entry) {
      var cell = el('span', 'month-day' + (entry.colorId ? ' day-' + entry.colorId : '') + (entry.dateKey === todayKey ? ' is-today' : ''), String(entry.day));
      grid.appendChild(cell);
    });
    wrap.appendChild(grid);
    var legend = el('div', 'month-legend');
    SIG.checkin.colors.forEach(function (c) {
      var item = el('span', 'legend-item');
      item.append(colorDot(c.id), document.createTextNode(c.name));
      legend.appendChild(item);
    });
    wrap.appendChild(legend);
    wrap.appendChild(el('p', 'screen-sub', SIG.checkin.monthNote));
    return wrap;
  }

  /* ---- Release the Red — the burning ritual ---- */

  /* The dove is a real photograph everywhere it appears — Paul's standing
   * rule: never SVG line art, never a CSS dove. This one builder is the
   * only dove the app knows: the photo in data.js (SIG.dove.image). */
  function buildDovePhoto(cls) {
    var img = document.createElement('img');
    img.src = SIG.dove.image;
    img.alt = SIG.dove.imageAlt || '';
    img.className = cls || 'dove-photo';
    img.setAttribute('loading', 'lazy');
    return img;
  }

  function openRelease() {
    var wrap = el('div', 'release-screen');
    wrap.append(el('p', 'eyebrow', 'A quiet ritual'), el('h2', '', SIG.release.title),
      el('p', 'screen-sub', SIG.release.intro));

    var stage = el('div', 'release-stage');
    var form = el('div');
    form.appendChild(el('p', 'lib-label', SIG.release.promptLabel));
    var chips = el('div', 'guide-starters');
    var input = document.createElement('textarea');
    input.className = 'release-input';
    input.rows = 3;
    input.placeholder = SIG.release.placeholder;
    input.setAttribute('aria-label', 'Write the lie, or the pain');
    SIG.releasePrompts.forEach(function (prompt) {
      var chip = el('button', '', prompt);
      chip.type = 'button';
      chip.addEventListener('click', function () { input.value = prompt; input.focus(); });
      chips.appendChild(chip);
    });
    form.appendChild(chips);
    form.appendChild(input);
    form.appendChild(el('p', 'release-privacy', SIG.release.privacyLine));
    var goBtn = el('button', 'btn btn-primary btn-block', SIG.release.buttonLabel);
    goBtn.type = 'button';
    form.appendChild(goBtn);
    wrap.append(form, stage);

    goBtn.addEventListener('click', function () {
      var text = input.value.trim();
      if (!text) { input.focus(); return; }
      form.hidden = true;
      runRelease(stage, text);
    });

    openScreen(SIG.release.title, wrap);
  }

  function runRelease(stage, text) {
    stage.replaceChildren();
    var card = el('div', 'release-card');
    card.appendChild(el('p', 'release-text', text));
    var canvas = document.createElement('canvas');
    canvas.className = 'release-canvas';
    var dove = el('div', 'release-dove');
    dove.appendChild(buildDovePhoto('dove-photo'));
    var after = el('div', 'release-after');
    after.hidden = true;
    after.appendChild(el('p', 'reader-quote', '“' + SIG.release.afterLine + '”'));
    var playBtn = el('button', 'btn btn-primary btn-block', SIG.release.playLabel);
    playBtn.type = 'button';
    playBtn.addEventListener('click', function () {
      var idx = DATA.tracks.findIndex(function (t) { return t.id === SIG.release.trackId; });
      if (idx >= 0) { closeScreen(); engine.select(idx); openNowPlaying(); }
    });
    after.appendChild(playBtn);
    stage.append(card, canvas, dove, after);

    var consolationIdx = DATA.tracks.findIndex(function (t) { return t.id === SIG.release.trackId; });
    var finish = function () {
      card.style.opacity = '0';
      canvas.style.opacity = '0';
      dove.style.opacity = '1';
      dove.classList.add('is-here');
      after.hidden = false;
      /* Her voice, as the dove forms. If the browser asks for a fresher
       * tap, the button above is the guaranteed path. */
      if (consolationIdx >= 0) engine.select(consolationIdx);
    };

    if (REDUCED || !canvas.getContext) {
      card.style.transition = 'opacity 1100ms ease';
      requestAnimationFrame(function () { card.style.opacity = '0'; });
      window.setTimeout(finish, 1150);
      return;
    }

    requestAnimationFrame(function () {
      var W = card.offsetWidth, H = card.offsetHeight;
      if (!W || !H) { finish(); return; }
      canvas.width = W; canvas.height = H;
      canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
      var ctx = canvas.getContext('2d');
      if (!ctx) { finish(); return; }
      /* Ember targets: points scattered across the dove photograph's own
       * area (an ellipse over the photo), in stage coordinates — the
       * embers rise and settle onto the real dove as it reveals. */
      var doveImg = dove.querySelector('img');
      var doveRect = (doveImg || dove).getBoundingClientRect();
      var stageRect = stage.getBoundingClientRect();
      var doveCx = doveRect.left - stageRect.left + doveRect.width / 2;
      var doveCy = doveRect.top - stageRect.top + doveRect.height / 2;
      var dovePts = [];
      for (var s = 0; s < 170; s++) {
        var ang = Math.random() * Math.PI * 2;
        var rad = Math.sqrt(Math.random());
        dovePts.push({
          x: doveCx + Math.cos(ang) * rad * doveRect.width * 0.44,
          y: doveCy + Math.sin(ang) * rad * doveRect.height * 0.42
        });
      }
      var particles = [];
      var start = performance.now();
      var DUR = 3600;
      var doneFlag = false;
      function frame(now) {
        var t = Math.min(1, (now - start) / DUR);
        var burn = t / 0.72; if (burn > 1) burn = 1;
        card.style.clipPath = 'inset(0 0 ' + (burn * 100) + '% 0)';
        var lineY = H * (1 - burn);
        var converging = t > 0.68;
        var spawn = converging ? 5 : 3;
        for (var i = 0; i < spawn; i++) {
          particles.push({
            x: Math.random() * W, y: lineY + Math.random() * 6,
            vx: (Math.random() - 0.5) * 0.3, vy: -(0.4 + Math.random() * 1.1),
            life: 1, decay: 0.004 + Math.random() * 0.008,
            size: 1 + Math.random() * 2.2, target: null
          });
        }
        if (converging && dovePts.length) {
          particles.forEach(function (p) {
            if (!p.target && Math.random() < 0.06) {
              var pt = dovePts[Math.floor(Math.random() * dovePts.length)];
              p.target = { x: pt.x, y: pt.y };
            }
          });
          dove.style.opacity = String(Math.min(0.35, (t - 0.68) * 1.1));
        }
        ctx.clearRect(0, 0, W, H);
        var grad = ctx.createLinearGradient(0, lineY - 4, 0, lineY + 10);
        grad.addColorStop(0, 'rgba(216,178,90,0)');
        grad.addColorStop(0.5, 'rgba(230,160,80,0.55)');
        grad.addColorStop(1, 'rgba(216,178,90,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, lineY - 4, W, 14);
        particles = particles.filter(function (p) { return p.life > 0; });
        particles.forEach(function (p) {
          if (p.target) {
            p.x += (p.target.x - p.x) * 0.07;
            p.y += (p.target.y - p.y) * 0.07;
            p.life -= p.decay * 0.4;
          } else {
            p.x += p.vx + Math.sin((now + p.y * 10) / 240) * 0.2;
            p.y += p.vy;
            p.life -= p.decay;
          }
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * Math.max(0.2, p.life), 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(230, 190, 100,' + (0.75 * Math.max(0, p.life)).toFixed(3) + ')';
          ctx.fill();
        });
        if (t < 1) requestAnimationFrame(frame);
        else if (!doneFlag) { doneFlag = true; window.setTimeout(finish, 350); }
      }
      requestAnimationFrame(frame);
    });
  }

  /* ---- Send a Dove ---- */

  function openDove(selection) {
    selection = selection || {};
    var wrap = el('div');
    wrap.append(el('p', 'eyebrow', 'Send a Dove'), el('h2', '', SIG.dove.title), el('p', '', SIG.dove.intro));
    var doveMark = buildDovePhoto('dove-photo dove-mark');
    wrap.appendChild(doveMark);
    var item = selection.kind === 'book' ? findById(DATA.books, selection.id)
      : selection.kind === 'track' ? findById(DATA.tracks, selection.id)
      : selection.kind === 'chapter' ? findById(DATA.chapters, selection.id) : null;
    var carrying = item ? (item.shortTitle || item.title) : '';
    if (!carrying) {
      var abT = doveAudiobookTarget(DATA, selection);
      if (abT && abT.book) {
        carrying = abT.chapter
          ? (abT.chapter.label + ' from ' + (abT.book.shortTitle || abT.book.title))
          : (abT.book.shortTitle || abT.book.title);
      }
    }
    if (carrying) wrap.appendChild(el('p', 'sheet-meta', 'Carrying: ' + carrying));

    var chosen = SIG.dove.lines[0];
    var list = el('div', 'dove-lines');
    SIG.dove.lines.forEach(function (line, i) {
      var b = el('button', 'dove-line-choice pressable' + (i === 0 ? ' is-chosen' : ''), '“' + line + '”');
      b.type = 'button';
      b.setAttribute('aria-pressed', i === 0 ? 'true' : 'false');
      b.addEventListener('click', function () {
        chosen = line;
        $$('.dove-line-choice', list).forEach(function (x) {
          x.classList.remove('is-chosen');
          x.setAttribute('aria-pressed', 'false');
        });
        b.classList.add('is-chosen');
        b.setAttribute('aria-pressed', 'true');
        refreshLinks();
      });
      list.appendChild(b);
    });
    wrap.appendChild(list);

    var base = window.location.href.split('#')[0];
    var waLink = el('a', 'btn btn-block', SIG.dove.whatsappLabel);
    waLink.target = '_blank'; waLink.rel = 'noopener noreferrer';
    var copyBtn = el('button', 'btn btn-block', SIG.dove.copyLabel);
    copyBtn.type = 'button';
    var shareBtn = null;
    if (window.navigator && window.navigator.share) {
      shareBtn = el('button', 'btn btn-primary btn-block', SIG.dove.shareLabel);
      shareBtn.type = 'button';
    }
    function currentPayload() {
      return buildDovePayload(DATA, {
        line: chosen, kind: selection.kind || null, id: selection.id || null, base: base
      });
    }
    function refreshLinks() {
      var payload = currentPayload();
      waLink.href = 'https://wa.me/?text=' + encodeURIComponent(payload.text + '\n' + payload.url);
    }
    if (shareBtn) {
      shareBtn.addEventListener('click', function () {
        var payload = currentPayload();
        try {
          window.navigator.share({ title: payload.title, text: payload.text, url: payload.url }).catch(function () {});
        } catch (e) {}
      });
      wrap.appendChild(shareBtn);
    }
    copyBtn.addEventListener('click', function () {
      var payload = currentPayload();
      var text = payload.text + '\n' + payload.url;
      var done = function () { copyBtn.textContent = SIG.dove.copiedLabel; };
      if (window.navigator.clipboard && window.navigator.clipboard.writeText) {
        window.navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
      } else { fallbackCopy(text); done(); }
    });
    wrap.append(copyBtn, waLink);
    refreshLinks();
    openSheet(wrap);
  }
  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    } catch (e) {}
  }

  /* ---------------- Guide (answers carry actions — F19) ---------------- */

  function guideAnswer(question) {
    var answers = DATA.guide.answers;
    var text = question.toLowerCase();
    var has = function (words) { return words.some(function (w) { return text.indexOf(w) !== -1; }); };
    if (has(['immediate danger', 'right now', 'currently unsafe', 'emergency', 'call 911', 'threatening me', 'hurt myself', 'suicide', 'kill myself', 'in danger', 'not safe'])) return { text: answers.safety, view: null };
    if (has(['womanifesto'])) return { text: answers.womanifesto, view: 'listen' };
    if (has(['audiobook', 'listen to her book', 'listen to her books', 'can i listen', 'is there an audiobook', 'hear her book', 'hear the book'])) {
      var abBooks = booksWithAudiobooks(DATA);
      if (abBooks.length) return { text: audiobookGuideText(DATA), view: 'listen', bookId: abBooks[0].id };
      return { text: answers.unsure, view: null };
    }
    if (has(['book', 'read', 'start with', 'recommend', 'which one'])) {
      if (has(['toxic', 'red flag', 'relationship', 'manipulation', 'self-worth'])) return { text: answers.bookToxic, view: 'books' };
      if (has(['hope', 'faith', 'restoration', 'sunshine', 'resilience', 'struggle'])) return { text: answers.bookSunshine, view: 'books' };
      if (has(['storm', 'hardship', 'recovery', 'recover'])) return { text: answers.bookStorm, view: 'books' };
      if (has(['abuse', 'survival', 'survivor', 'domestic violence', 'hidden pain'])) return { text: answers.bookPain, view: 'books' };
      return { text: answers.bookGeneral, view: 'books' };
    }
    if (has(['music', 'song', 'track', 'listen', 'consolation', 'gentillesse', 'wonderful', 'kindness', 'praise', 'gratitude', 'comfort'])) {
      if (has(['kindness', 'gentillesse', 'compassion'])) return { text: answers.gentillesse, view: 'listen' };
      if (has(['gratitude', 'praise', 'wonderful', 'goodness'])) return { text: answers.wonderful, view: 'listen' };
      if (has(['comfort', 'consolation', 'encouragement', 'restoration'])) return { text: answers.consolation, view: 'listen' };
      return {
        text: 'Carine’s featured music includes ' + DATA.tracks.map(function (t) { return t.title; }).join(', ') + '.',
        view: 'listen'
      };
    }
    if (has(['advocacy', 'advocate', 'mission', 'domestic violence', 'empowerment', 'healing', 'toxic relationship'])) return { text: answers.advocacy, view: 'story' };
    if (has(['invite', 'speak', 'booking', 'media', 'interview', 'collaboration', 'contact'])) return { text: answers.booking, view: 'invite' };
    if (has(['where', 'navigate', 'find', 'section', 'page'])) return { text: answers.navigation, view: null };
    if (has(['story', 'bio', 'background', 'healthcare', 'jacksonville', 'survivor', 'author', 'artist', 'carine'])) return { text: answers.biography, view: 'story' };
    if (has(['faith', 'resilience', 'restoration', 'emotional wellness', 'women'])) return { text: answers.faith, view: 'story' };
    return { text: answers.unsure, view: null };
  }

  var GUIDE_VIEW_LABELS = { listen: 'Open Listen', books: 'Browse Books', story: 'Read her Story', invite: 'Go to Invite' };
  function openGuide() {
    var wrap = el('div');
    wrap.append(el('p', 'eyebrow', DATA.guide.eyebrow), el('h2', '', DATA.guide.title));
    var messages = el('div');
    var addMsg = function (text, who) {
      var bubble = el('div', 'guide-msg ' + who, text);
      messages.appendChild(bubble);
      messages.scrollTop = messages.scrollHeight;
    };
    var ask = function (q) {
      addMsg(q, 'user');
      var answer = guideAnswer(q);
      addMsg(answer.text, 'bot');
      if (answer.bookId) {
        var bookAction = el('button', 'guide-action', 'Open ' + ((findById(DATA.books, answer.bookId) || {}).shortTitle || 'the book') + ' ›');
        bookAction.type = 'button';
        bookAction.addEventListener('click', function () {
          var target = findById(DATA.books, answer.bookId);
          closeSheet();
          if (target) openBookDetail(target); else go('listen');
        });
        messages.appendChild(bookAction);
        messages.scrollTop = messages.scrollHeight;
      } else if (answer.view) {
        var action = el('button', 'guide-action', GUIDE_VIEW_LABELS[answer.view] + ' ›');
        action.type = 'button';
        action.addEventListener('click', function () { closeSheet(); go(answer.view); });
        messages.appendChild(action);
        messages.scrollTop = messages.scrollHeight;
      }
    };
    addMsg(DATA.guide.welcome, 'bot');
    wrap.appendChild(messages);
    var starters = el('div', 'guide-starters');
    DATA.guide.starters.forEach(function (q) {
      var b = el('button', '', q);
      b.type = 'button';
      b.addEventListener('click', function () { ask(q); });
      starters.appendChild(b);
    });
    wrap.appendChild(starters);
    var form = document.createElement('form');
    form.className = 'guide-form';
    var input = document.createElement('input');
    input.type = 'text'; input.placeholder = DATA.guide.placeholder; input.autocomplete = 'off';
    input.setAttribute('aria-label', 'Ask a question about Carine’s books, music, or advocacy');
    var send = el('button', '', DATA.guide.sendLabel);
    send.type = 'submit';
    form.append(input, send);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var q = input.value.trim();
      if (!q) return;
      ask(q);
      input.value = '';
    });
    wrap.appendChild(form);
    wrap.appendChild(el('p', 'disclaimer', DATA.guide.notice));
    openSheet(wrap);
  }
  $('[data-guide-open]').addEventListener('click', openGuide);

  /* ---------------- Install (gated on splash + real engagement — F2) ---------------- */

  var deferredPrompt = null;
  var installBtn = $('[data-install-open]');
  var installOffered = false;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
    installBtn.hidden = false;
  });
  window.addEventListener('appinstalled', function () {
    store.set('carine-app-installed', 'true');
    installBtn.hidden = true;
  });
  function openInstallSheet() {
    var wrap = el('div');
    wrap.append(el('p', 'eyebrow', DATA.install.eyebrow), el('h2', '', DATA.install.title), el('p', '', DATA.install.text));
    if (deferredPrompt) {
      var install = el('button', 'btn btn-primary btn-block', DATA.install.buttonLabel);
      install.type = 'button';
      install.addEventListener('click', function () {
        deferredPrompt.prompt();
        deferredPrompt.userChoice.then(function () { deferredPrompt = null; closeSheet(); });
      });
      wrap.appendChild(install);
    } else {
      wrap.appendChild(el('p', '', DATA.install.iosInstructions));
    }
    var later = el('button', 'btn btn-block', DATA.install.laterLabel);
    later.type = 'button';
    later.addEventListener('click', function () {
      store.set('carine-app-install-dismissed', 'true');
      closeSheet();
    });
    wrap.appendChild(later);
    openSheet(wrap);
  }
  installBtn.addEventListener('click', openInstallSheet);
  function installEligible() {
    if (store.get('carine-app-installed') === 'true') return false;
    if (store.get('carine-app-install-dismissed') === 'true') return false;
    if (window.matchMedia('(display-mode: standalone)').matches) return false;
    return true;
  }
  /* One post-engagement prompt only: after the splash is done AND the
   * visitor has actually pressed play once. Never on first paint (F2). */
  function maybeOfferInstall(state) {
    if (installOffered || !splashFinished || !installEligible()) return;
    if (state && state.playing) {
      installOffered = true;
      window.setTimeout(function () { if (!layerStack.length) openInstallSheet(); }, 1500);
    }
  }
  if (!('BeforeInstallPromptEvent' in window)) {
    var isIos = /iphone|ipad|ipod/i.test(navigator.userAgent || '');
    if (isIos && !window.matchMedia('(display-mode: standalone)').matches) {
      installBtn.hidden = false;
    }
  }

  /* ---------------- First-run dock intro (after the splash — F2) ---------------- */

  function dockIntro() {
    if (store.get('carine-app-intro-seen') === 'true') return;
    store.set('carine-app-intro-seen', 'true');
    dockTabs.forEach(function (tab, i) {
      window.setTimeout(function () { tab.classList.add('intro-lit'); }, 350 * i);
      window.setTimeout(function () { tab.classList.remove('intro-lit'); }, 350 * i + 300);
    });
  }

  /* ---------------- Boot ---------------- */

  try { window.history.replaceState({ carineRoot: true }, ''); } catch (e) {}
  $('[data-profile-mark]').src = DATA.profile.mark;
  ensureRendered('home');              /* Home renders immediately — no fake skeleton wait (F23) */
  moveIndicator('home');
  onSplashDone(function () { window.setTimeout(dockIntro, 400); });

  /* Restore the last session's playback, paused, where they left it. */
  var savedPlayback = store.getJSON(PLAYBACK_KEY, null);
  if (savedPlayback && typeof savedPlayback.i === 'number') {
    engine.restore(savedPlayback.i, savedPlayback.t || 0);
    /* Shuffle/repeat are part of the session too: a mode the listener
     * chose must still be on when they come back, not silently reset. */
    if (savedPlayback.s) engine.setShuffle(true);
    if (savedPlayback.r && savedPlayback.r !== 'off') engine.setRepeat(savedPlayback.r);
  }
  renderPlayerMirrors(engine.state());

  /* Signature state: today counts as a return day for the Kintsugi
   * Heart (rendered with Home above; the count only ever grows). */
  noteVisitToday();
  refreshSignatureUI();

  /* Dove deep links: a dove someone sent lands on its item. */
  (function applyDeepLink() {
    var m = String(window.location.hash || '').match(/^#\/(book|song|chapter)\/([\w-]+)/);
    if (!m) return;
    var kind = m[1];
    var id = m[2];
    if (kind === 'book') {
      var book = findById(DATA.books, id);
      if (book) openBookDetail(book);
    } else if (kind === 'chapter') {
      var chapter = findById(DATA.chapters, id);
      if (chapter) openChapterDetail(chapter);
    } else if (kind === 'song') {
      var idx = DATA.tracks.findIndex(function (t) { return t.id === id; });
      if (idx >= 0) {
        go('listen');
        engine.select(idx, { autoplay: false });
        openNowPlaying();
      }
    }
  })();
})();
