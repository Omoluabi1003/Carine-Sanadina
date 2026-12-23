/* Carine Sanadina — ground-up app client.
 * A data-driven single-page application. It owns its router and its audio
 * engine outright: track rows call the engine directly, the mini-player and
 * Now Playing are mirrors of the engine's state. Nothing here reaches into
 * the classic website's DOM or players. */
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
    this.listeners = {};
    var self = this;
    if (this.audio && this.audio.addEventListener) {
      this.audio.addEventListener('play', function () { self.playing = true; self.emit(); });
      this.audio.addEventListener('pause', function () { self.playing = false; self.emit(); });
      this.audio.addEventListener('ended', function () { self.next(); });
      this.audio.addEventListener('timeupdate', function () { self.emit(); });
      this.audio.addEventListener('loadedmetadata', function () { self.emit(); });
    }
  }
  PlayerEngine.prototype.on = function (fn) { (this.listeners.state = this.listeners.state || []).push(fn); };
  PlayerEngine.prototype.emit = function () {
    var state = this.state();
    (this.listeners.state || []).forEach(function (fn) { fn(state); });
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
      currentTime: this.audio ? (this.audio.currentTime || 0) : 0,
      duration: this.audio && isFinite(this.audio.duration) ? this.audio.duration : (track ? track.duration : null)
    };
  };
  PlayerEngine.prototype.select = function (index, opts) {
    opts = opts || {};
    if (index < 0 || index >= this.tracks.length) return false;
    var track = this.tracks[index];
    var sameTrack = index === this.index && this.audio && this.audio.src;
    this.index = index;
    if (!sameTrack) {
      this.audio.src = track.audio;
      if (typeof this.audio.load === 'function') this.audio.load();
    }
    this.updateMediaSession(track);
    if (opts.autoplay !== false) {
      var attempt = this.audio.play();
      if (attempt && typeof attempt.catch === 'function') attempt.catch(function () {});
      this.playing = true;
    }
    this.emit();
    return true;
  };
  PlayerEngine.prototype.toggle = function () {
    if (this.index < 0) return this.select(0);
    if (this.playing) { this.audio.pause(); this.playing = false; }
    else {
      var attempt = this.audio.play();
      if (attempt && typeof attempt.catch === 'function') attempt.catch(function () {});
      this.playing = true;
    }
    this.emit();
    return true;
  };
  PlayerEngine.prototype.next = function () {
    if (!this.tracks.length) return false;
    return this.select((this.index + 1) % this.tracks.length);
  };
  PlayerEngine.prototype.prev = function () {
    if (!this.tracks.length) return false;
    return this.select((this.index - 1 + this.tracks.length) % this.tracks.length);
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
      var self = this;
      this.mediaSession.setActionHandler('play', function () { self.toggle(); });
      this.mediaSession.setActionHandler('pause', function () { self.toggle(); });
      this.mediaSession.setActionHandler('previoustrack', function () { self.prev(); });
      this.mediaSession.setActionHandler('nexttrack', function () { self.next(); });
    } catch (e) { /* Media Session is progressive enhancement. */ }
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

  var api = { PlayerEngine: PlayerEngine, ViewRouter: ViewRouter };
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
    set: function (k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} }
  };
  var vibrate = function () { try { if (navigator.vibrate) navigator.vibrate(10); } catch (e) {} };

  /* ---------------- Splash (same film, same tap-for-sound behavior) ---------------- */

  (function initSplash() {
    var overlay = $('[data-splash]');
    var video = $('[data-splash-video]');
    if (!overlay || !video) return;
    var seen = false;
    try { seen = window.sessionStorage.getItem(DATA.splash.sessionKey) === 'true'; } catch (e) {}
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (seen || reduced) { overlay.remove(); return; }

    var cue = el('div', 'film-splash-cue');
    cue.setAttribute('aria-hidden', 'true');
    cue.textContent = 'Tap for sound';
    overlay.appendChild(cue);

    var finished = false, soundOn = false, hardStop = null;
    function arm() { window.clearTimeout(hardStop); hardStop = window.setTimeout(finish, DATA.splash.hardStopMs); }
    function finish() {
      if (finished) return;
      finished = true;
      try { window.sessionStorage.setItem(DATA.splash.sessionKey, 'true'); } catch (e) {}
      window.clearTimeout(hardStop);
      try { video.pause(); } catch (e) {}
      overlay.classList.add('is-hiding');
      window.setTimeout(function () { overlay.remove(); }, 480);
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

  /* ---------------- Sheet system ---------------- */

  var sheetRoot = $('[data-sheet-root]');
  var sheet = $('[data-sheet]');
  var sheetBody = $('[data-sheet-body]');
  var sheetCleanup = null;

  function openSheet(contentNode, opts) {
    opts = opts || {};
    closeSheet(true);
    sheetBody.replaceChildren(contentNode);
    sheet.classList.toggle('is-full', !!opts.full);
    sheetRoot.hidden = false;
    document.body.style.overflow = 'hidden';
    if (opts.onClose) sheetCleanup = opts.onClose;
  }
  function closeSheet(instant) {
    if (sheetRoot.hidden) return;
    sheetRoot.hidden = true;
    document.body.style.overflow = '';
    if (sheetCleanup) { var fn = sheetCleanup; sheetCleanup = null; fn(); }
    if (!instant) sheetBody.replaceChildren();
  }
  $('[data-sheet-close]').addEventListener('click', function () { closeSheet(); });
  $('[data-sheet-backdrop]').addEventListener('click', function () { closeSheet(); });
  $('[data-sheet-expand]').addEventListener('click', function () { sheet.classList.toggle('is-full'); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { closeSheet(); closeNowPlaying(); } });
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

  /* ---------------- Player wiring ---------------- */

  var audio = $('[data-audio]');
  var engine = new PlayerEngine({
    tracks: DATA.tracks,
    audio: audio,
    mediaSession: ('mediaSession' in navigator) ? navigator.mediaSession : null,
    mediaMetadata: (typeof window.MediaMetadata !== 'undefined') ? window.MediaMetadata : null
  });
  window.CarineAppPlayer = engine;

  var mini = $('[data-miniplayer]');
  var miniArt = $('[data-mini-art]');
  var miniTitle = $('[data-mini-title]');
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
  var seeking = false;

  function trackRowState(track) {
    var st = engine.state();
    if (!st.track || st.track.id !== track.id) return '';
    return st.playing ? '❚❚' : '▶';
  }

  function renderPlayerMirrors(state) {
    var track = state.track;
    if (!track) { mini.hidden = true; return; }
    mini.hidden = false;
    miniArt.src = track.cover;
    miniTitle.textContent = track.title;
    $('[data-mini-sub]').textContent = state.playing ? 'Now playing' : 'Paused';
    miniToggle.textContent = state.playing ? '❚❚' : '▶';
    miniToggle.setAttribute('aria-label', state.playing ? 'Pause' : 'Play');
    npArt.src = track.cover;
    npTitle.textContent = track.title;
    npArtist.textContent = track.artist;
    npAbout.textContent = track.about || track.description || '';
    npCredits.textContent = track.credits || '';
    npToggle.textContent = state.playing ? '❚❚' : '▶';
    npToggle.setAttribute('aria-label', state.playing ? 'Pause' : 'Play');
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
      var badge = row.querySelector('.tr-state');
      if (badge) badge.textContent = active ? (state.playing ? '❚❚' : '▶') : '▶';
    });
    renderContinueRow(state);
  }
  engine.on(renderPlayerMirrors);

  miniToggle.addEventListener('click', function (e) { e.stopPropagation(); vibrate(); engine.toggle(); });
  $('[data-mini-expand]').addEventListener('click', openNowPlaying);
  mini.addEventListener('click', function (e) { if (e.target === mini) openNowPlaying(); });
  npToggle.addEventListener('click', function () { vibrate(); engine.toggle(); });
  $('[data-np-next]').addEventListener('click', function () { engine.next(); });
  $('[data-np-prev]').addEventListener('click', function () { engine.prev(); });
  $('[data-nowplaying-close]').addEventListener('click', closeNowPlaying);
  npSeek.addEventListener('input', function () { seeking = true; npCurrent.textContent = fmt(Number(npSeek.value)); });
  npSeek.addEventListener('change', function () { seeking = false; engine.seek(Number(npSeek.value)); });

  function openNowPlaying() { if (engine.current()) { np.hidden = false; } }
  function closeNowPlaying() { np.hidden = true; }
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

  function moveIndicator(name) {
    var tab = dockTabs[VIEW_NAMES.indexOf(name)];
    if (!tab || !indicator) return;
    indicator.style.width = tab.offsetWidth * 0.52 + 'px';
    indicator.style.transform = 'translateX(' + (tab.offsetLeft + tab.offsetWidth * 0.24) + 'px)';
  }

  function go(name) {
    var currentEl = viewEls[router.current];
    var result = router.go(name, currentEl ? currentEl.scrollTop : 0);
    if (!result) { if (currentEl) currentEl.scrollTop = 0; return; }
    vibrate();
    var fromEl = viewEls[result.from];
    var toEl = viewEls[result.to];
    fromEl.classList.add('is-leaving');
    window.setTimeout(function () { fromEl.hidden = true; fromEl.classList.remove('is-leaving'); }, 120);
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
  }
  dockTabs.forEach(function (tab) {
    tab.addEventListener('click', function () { go(tab.dataset.tab); });
  });
  window.addEventListener('resize', function () { moveIndicator(router.current); });

  /* ---------------- Shared builders ---------------- */

  function trackRow(track, index) {
    var row = el('button', 'track-row pressable');
    row.type = 'button';
    row.dataset.index = index;
    var img = el('img'); img.src = track.cover; img.alt = ''; img.loading = 'lazy';
    var main = el('span', 'tr-main');
    var title = el('span', 'tr-title', track.title);
    var sub = el('span', 'tr-sub', [track.genre || track.mood, track.language].filter(Boolean).join(' · ') || track.description || '');
    main.append(title, sub);
    var dur = el('span', 'tr-dur', track.duration ? fmt(track.duration) : '');
    var state = el('span', 'tr-state', '▶');
    row.append(img, main, dur, state);
    row.addEventListener('click', function () {
      vibrate();
      var st = engine.state();
      if (st.track && st.track.id === track.id) { engine.toggle(); openNowPlaying(); return; }
      engine.select(index);           /* the app owns playback: sets src + play() */
      openNowPlaying();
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

  function skeleton(viewEl, kind) {
    var wrap = el('div', 'skeleton');
    var hero = el('div', 'sk sk-hero');
    wrap.appendChild(hero);
    for (var i = 0; i < (kind === 'grid' ? 2 : 4); i++) wrap.appendChild(el('div', kind === 'grid' ? 'sk sk-card' : 'sk sk-row'));
    viewEl.replaceChildren(wrap);
  }
  var visited = {};
  function firstVisit(name, renderFn) {
    var viewEl = viewEls[name];
    if (visited[name]) return;
    visited[name] = true;
    skeleton(viewEl, name === 'books' ? 'grid' : 'list');
    window.setTimeout(renderFn, 300);
  }

  /* ---------------- Home ---------------- */

  function renderHome() {
    var v = viewEls.home;
    var frag = document.createDocumentFragment();

    var hero = el('div', 'hero-card');
    var heroImg = el('img'); heroImg.src = DATA.profile.portrait; heroImg.alt = DATA.profile.portraitAlt;
    var cap = el('div', 'hero-caption', DATA.profile.caption);
    hero.append(heroImg, cap);
    frag.appendChild(hero);

    var head = el('div', 'profile-head');
    var thumb = el('img'); thumb.src = DATA.profile.portrait; thumb.alt = '';
    var headCopy = el('div');
    var loc = el('p', 'profile-loc', DATA.profile.location);
    var nm = el('h1', 'profile-name', DATA.profile.name);
    var role = el('p', 'profile-role', DATA.profile.role);
    headCopy.append(loc, nm, role);
    head.append(thumb, headCopy);
    frag.appendChild(head);
    frag.appendChild(el('h2', 'hero-heading', DATA.profile.heading));

    var stats = el('div', 'stat-row');
    DATA.profile.stats.forEach(function (s) {
      var box = el('div', 'stat');
      var strong = el('strong', '', s.value);
      var small = el('small', '', s.label);
      box.append(strong, small);
      stats.appendChild(box);
    });
    frag.appendChild(stats);

    continueHost = el('div');
    frag.appendChild(continueHost);
    renderContinueRow(engine.state());

    var tiles = el('div', 'tiles');
    [['books', '▤', 'Books', 'Four books, one testimony'], ['listen', '♪', 'Listen', 'Ten tracks'], ['story', '♥', 'Story', 'Chapters & reflections'], ['invite', '✉', 'Invite', 'Speaking & media']].forEach(function (t) {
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

    var shelfHead = el('div', 'section-label');
    shelfHead.appendChild(el('h3', '', 'Books'));
    var allBooks = el('button', '', 'See all'); allBooks.type = 'button';
    allBooks.addEventListener('click', function () { go('books'); });
    shelfHead.appendChild(allBooks);
    frag.appendChild(shelfHead);

    var shelf = el('div', 'shelf');
    DATA.books.forEach(function (book) {
      var card = el('button', 'shelf-book pressable');
      card.type = 'button';
      var img = el('img'); img.src = book.cover; img.alt = book.shortTitle + ' cover'; img.loading = 'lazy';
      var label = el('span', '', book.shortTitle);
      card.append(img, label);
      card.addEventListener('click', function () { go('books'); openBookSheet(book); });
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

    var discHead = el('div', 'section-label');
    discHead.appendChild(el('h3', '', DATA.profile.discoveryTitle));
    frag.appendChild(discHead);
    frag.appendChild(el('p', 'screen-sub', DATA.profile.discoveryIntro));

    var quote = el('div', 'quote-card');
    quote.appendChild(el('blockquote', '', '“' + DATA.profile.quote + '”'));
    frag.appendChild(quote);

    v.replaceChildren(frag);
  }

  /* ---------------- Books ---------------- */

  function openBookSheet(book) {
    var wrap = el('div');
    var meta = el('p', 'sheet-meta', 'Book ' + book.number + (book.isbn ? ' · ISBN ' + book.isbn : ''));
    var img = el('img', 'sheet-cover'); img.src = book.cover; img.alt = book.shortTitle + ' cover';
    var title = el('h2', '', book.title);
    var desc = el('p', '', book.description);
    var buy = el('a', 'btn btn-primary btn-block', book.buyLabel);
    buy.href = book.buyUrl; buy.target = '_blank'; buy.rel = 'noopener noreferrer';
    wrap.append(meta, img, title, desc, buy);
    openSheet(wrap);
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
      var title = el('h3', 'bc-title', book.title);
      var desc = el('p', 'bc-desc', book.description);
      card.append(num, img, title, desc);
      card.addEventListener('click', function () { vibrate(); openBookSheet(book); });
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

    var seg = el('div', 'segmented');
    var songsBtn = el('button', 'is-active', 'Songs'); songsBtn.type = 'button';
    var videosBtn = el('button', '', 'Videos'); videosBtn.type = 'button';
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
    var channel = el('a', 'channel-link', DATA.videos.channelLabel);
    channel.href = DATA.videos.channelUrl; channel.target = '_blank'; channel.rel = 'noopener noreferrer';
    videosPanel.appendChild(channel);
    frag.appendChild(videosPanel);

    function renderVideos(items) {
      videoList.replaceChildren();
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
    renderVideos(DATA.videos.items);
    if (window.fetch) {
      window.fetch(DATA.videos.endpoint).then(function (r) { return r.ok ? r.json() : null; }).then(function (payload) {
        if (payload && Array.isArray(payload.videos) && payload.videos.length) {
          var merged = payload.videos.map(function (item) {
            return {
              id: 'youtube-' + item.youtubeVideoId,
              title: item.title,
              youtubeVideoId: item.youtubeVideoId,
              thumbnail: item.thumbnail || ('https://img.youtube.com/vi/' + item.youtubeVideoId + '/hqdefault.jpg'),
              description: item.description || ''
            };
          });
          renderVideos(merged);
        }
      }).catch(function () { /* Manual catalog stays. */ });
    }

    function setPanel(which) {
      var songs = which === 'songs';
      songsBtn.classList.toggle('is-active', songs);
      videosBtn.classList.toggle('is-active', !songs);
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

  /* ---------------- Story ---------------- */

  function openChapter(chapter, viewEl) {
    store.set('carine-app-last-chapter', chapter.id);
    var wrap = el('div');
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
    openSheet(wrap);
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

  function renderStory() {
    var v = viewEls.story;
    var frag = document.createDocumentFragment();
    var head = el('div', 'screen-head');
    head.append(el('p', 'eyebrow', DATA.storyIntro.kicker), el('h2', 'screen-title', DATA.storyIntro.heading),
      el('p', 'screen-sub', DATA.storyIntro.reflectionsHeading));
    frag.appendChild(head);
    DATA.chapters.forEach(function (chapter) {
      var row = el('button', 'chapter-row pressable');
      row.type = 'button';
      row.dataset.chapter = chapter.id;
      if (chapter.cover) {
        var img = el('img'); img.src = chapter.cover; img.alt = ''; img.loading = 'lazy';
        row.appendChild(img);
      }
      var main = el('span', 'ch-main');
      main.append(el('span', 'ch-kicker', chapter.kicker), el('span', 'ch-title', chapter.title));
      row.appendChild(main);
      row.appendChild(el('span', 'ch-meta', chapter.readTime));
      row.addEventListener('click', function () { vibrate(); openChapter(chapter, v); });
      frag.appendChild(row);
    });
    v.replaceChildren(frag);
    markContinueChip();
  }

  /* ---------------- Invite ---------------- */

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

    /* Step 3 — review & send */
    var p3 = el('div');
    p3.hidden = true;
    var review = el('div');
    p3.appendChild(review);
    var nav3 = el('div', 'step-nav');
    var back3 = el('button', 'btn', 'Back'); back3.type = 'button';
    back3.addEventListener('click', function () { showStep(1); });
    nav3.appendChild(back3);
    p3.appendChild(nav3);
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
    }

    function showStep(i) {
      panels.forEach(function (p, idx) { p.hidden = idx !== i; });
      stepBtns.forEach(function (b, idx) {
        b.classList.toggle('is-active', idx === i);
        b.classList.toggle('is-done', idx < i);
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

  /* ---------------- Guide + language sheets ---------------- */

  function guideAnswer(question) {
    var answers = DATA.guide.answers;
    var text = question.toLowerCase();
    var has = function (words) { return words.some(function (w) { return text.indexOf(w) !== -1; }); };
    if (has(['immediate danger', 'right now', 'currently unsafe', 'emergency', 'call 911', 'threatening me', 'hurt myself', 'suicide', 'kill myself', 'in danger', 'not safe'])) return answers.safety;
    if (has(['womanifesto'])) return answers.womanifesto;
    if (has(['book', 'read', 'start with', 'recommend', 'which one'])) {
      if (has(['toxic', 'red flag', 'relationship', 'manipulation', 'self-worth'])) return answers.bookToxic;
      if (has(['hope', 'faith', 'restoration', 'sunshine', 'resilience', 'struggle'])) return answers.bookSunshine;
      if (has(['storm', 'hardship', 'recovery', 'recover'])) return answers.bookStorm;
      if (has(['abuse', 'survival', 'survivor', 'domestic violence', 'hidden pain'])) return answers.bookPain;
      return answers.bookGeneral;
    }
    if (has(['music', 'song', 'track', 'listen', 'consolation', 'gentillesse', 'wonderful', 'kindness', 'praise', 'gratitude', 'comfort'])) {
      if (has(['kindness', 'gentillesse', 'compassion'])) return answers.gentillesse;
      if (has(['gratitude', 'praise', 'wonderful', 'goodness'])) return answers.wonderful;
      if (has(['comfort', 'consolation', 'encouragement', 'restoration'])) return answers.consolation;
      return answers.musicGeneral;
    }
    if (has(['advocacy', 'advocate', 'mission', 'domestic violence', 'empowerment', 'healing', 'toxic relationship'])) return answers.advocacy;
    if (has(['invite', 'speak', 'booking', 'media', 'interview', 'collaboration', 'contact'])) return answers.booking;
    if (has(['where', 'navigate', 'find', 'section', 'page'])) return answers.navigation;
    if (has(['story', 'bio', 'background', 'healthcare', 'jacksonville', 'survivor', 'author', 'artist', 'carine'])) return answers.biography;
    if (has(['faith', 'resilience', 'restoration', 'emotional wellness', 'women'])) return answers.faith;
    return answers.unsure;
  }

  function openGuide() {
    var wrap = el('div');
    wrap.append(el('p', 'eyebrow', DATA.guide.eyebrow), el('h2', '', DATA.guide.title));
    var messages = el('div');
    var addMsg = function (text, who) {
      var bubble = el('div', 'guide-msg ' + who, text);
      messages.appendChild(bubble);
      messages.scrollTop = messages.scrollHeight;
    };
    addMsg(DATA.guide.welcome, 'bot');
    wrap.appendChild(messages);
    var starters = el('div', 'guide-starters');
    DATA.guide.starters.forEach(function (q) {
      var b = el('button', '', q);
      b.type = 'button';
      b.addEventListener('click', function () { addMsg(q, 'user'); addMsg(guideAnswer(q), 'bot'); });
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
      addMsg(q, 'user');
      addMsg(guideAnswer(q), 'bot');
      input.value = '';
    });
    wrap.appendChild(form);
    wrap.appendChild(el('p', 'disclaimer', DATA.guide.notice));
    openSheet(wrap);
  }
  $('[data-guide-open]').addEventListener('click', openGuide);

  function openLanguage() {
    var wrap = el('div');
    wrap.append(el('p', 'eyebrow', 'Language'), el('h2', '', 'Choose language'));
    var current = store.get('carine-app-language') || 'en';
    DATA.languages.forEach(function (lang) {
      var row = el('button', 'lang-row', lang.name);
      row.type = 'button';
      if (lang.code === current) row.appendChild(el('span', 'lang-check', '✓'));
      row.addEventListener('click', function () {
        store.set('carine-app-language', lang.code);
        $('[data-language-open]').textContent = lang.code.split('-')[0].toUpperCase();
        closeSheet();
      });
      wrap.appendChild(row);
    });
    wrap.appendChild(el('p', 'disclaimer', 'The app launches in English. Your language choice is saved on this device.'));
    openSheet(wrap);
  }
  $('[data-language-open]').addEventListener('click', openLanguage);
  var savedLang = store.get('carine-app-language');
  if (savedLang) $('[data-language-open]').textContent = savedLang.split('-')[0].toUpperCase();

  /* ---------------- Install ---------------- */

  var deferredPrompt = null;
  var installBtn = $('[data-install-open]');
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
    installBtn.hidden = false;
    maybeShowInstallSheet();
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
  function maybeShowInstallSheet() {
    if (store.get('carine-app-installed') === 'true') return;
    if (store.get('carine-app-install-dismissed') === 'true') return;
    if (window.matchMedia('(display-mode: standalone)').matches) return;
    window.setTimeout(openInstallSheet, 1200);
  }
  if (!('BeforeInstallPromptEvent' in window)) {
    var isIos = /iphone|ipad|ipod/i.test(navigator.userAgent || '');
    if (isIos && !window.matchMedia('(display-mode: standalone)').matches) {
      installBtn.hidden = false;
      maybeShowInstallSheet();
    }
  }

  /* ---------------- First-run dock intro ---------------- */

  function dockIntro() {
    if (store.get('carine-app-intro-seen') === 'true') return;
    store.set('carine-app-intro-seen', 'true');
    dockTabs.forEach(function (tab, i) {
      window.setTimeout(function () { tab.classList.add('intro-lit'); }, 350 * i);
      window.setTimeout(function () { tab.classList.remove('intro-lit'); }, 350 * i + 300);
    });
  }

  /* ---------------- Boot ---------------- */

  $('[data-profile-mark]').src = DATA.profile.mark;
  firstVisit('home', renderHome);
  firstVisit('books', renderBooks);
  firstVisit('listen', renderListen);
  firstVisit('story', renderStory);
  firstVisit('invite', renderInvite);
  moveIndicator('home');
  window.setTimeout(dockIntro, 600);
  renderPlayerMirrors(engine.state());
})();
