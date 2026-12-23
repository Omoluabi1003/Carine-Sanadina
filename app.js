// Carine Sanadina — app shell (preview overhaul).
//
// Re-houses the existing page into a five-tab app experience without
// changing any content or the existing players: on load it moves the
// page's own sections into tab views (Home / Books / Listen / Story /
// Invite), adds a slim top bar and a bottom dock, and mirrors the
// existing music players into a persistent mini-player above the dock.
// If anything here fails, the original scrolling page remains usable.
(() => {
  'use strict';

  const main = document.getElementById('main');
  if (!main) return;

  const VIEW_SECTIONS = {
    home: ['hero', 'discovery', 'quote-banner'],
    books: ['works'],
    listen: ['music', 'videos'],
    story: ['healing-journey', 'about', 'reflections', 'focus', 'positioning', 'quote-wall'],
    invite: ['advocacy-speaking', 'press', 'stay-in-the-circle', 'contact']
  };

  const CHAPTER_LABELS = [
    ['healing-journey', 'Chapter One · Pain'],
    ['about', 'Chapter Two · Survival'],
    ['reflections', 'Chapter Three · Healing'],
    ['focus', 'Chapter Four · Voice']
  ];

  const views = {};

  const buildViews = () => {
    Object.entries(VIEW_SECTIONS).forEach(([name, sectionIds]) => {
      const view = document.createElement('div');
      view.className = 'app-view';
      view.dataset.appView = name;
      view.hidden = name !== 'home';
      main.appendChild(view);
      views[name] = view;

      sectionIds.forEach((id) => {
        const section = document.getElementById(id);
        if (section) view.appendChild(section);
      });
    });

    // The healing-journey section ships hidden until the site's own
    // logic reveals it; inside the Story tab it is part of the journey,
    // so show it as a chapter.
    const journey = document.getElementById('healing-journey');
    if (journey) journey.hidden = false;

    CHAPTER_LABELS.forEach(([id, label]) => {
      const section = document.getElementById(id);
      if (!section) return;
      const marker = document.createElement('p');
      marker.className = 'app-chapter-label';
      marker.textContent = label;
      section.prepend(marker);
    });
  };

  const buildHomeHighlights = () => {
    const home = views.home;
    const discovery = document.getElementById('discovery');
    if (!home || !discovery) return;

    const strip = document.createElement('section');
    strip.className = 'section app-highlights';
    strip.setAttribute('aria-label', 'Highlights');

    const addCard = ({ kicker, title, imageSrc, tab }) => {
      if (!title) return;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'app-highlight-card';
      card.dataset.appGoto = tab;
      card.innerHTML = '';
      if (imageSrc) {
        const img = document.createElement('img');
        img.src = imageSrc;
        img.alt = '';
        img.loading = 'lazy';
        card.appendChild(img);
      }
      const copy = document.createElement('span');
      copy.className = 'app-highlight-copy';
      const k = document.createElement('span');
      k.className = 'app-highlight-kicker';
      k.textContent = kicker;
      const t = document.createElement('span');
      t.className = 'app-highlight-title';
      t.textContent = title;
      copy.appendChild(k);
      copy.appendChild(t);
      card.appendChild(copy);
      strip.appendChild(card);
    };

    const firstBook = document.querySelector('#works .book-card');
    if (firstBook) {
      addCard({
        kicker: 'Featured book',
        title: firstBook.querySelector('h3, h4')?.textContent.trim() || '',
        imageSrc: firstBook.querySelector('img')?.getAttribute('src') || '',
        tab: 'books'
      });
    }

    const firstTrack = document.querySelector('[data-audio-player][data-track-title]');
    if (firstTrack) {
      addCard({
        kicker: 'Featured track',
        title: firstTrack.dataset.trackTitle || '',
        imageSrc: firstTrack.dataset.trackCover || '',
        tab: 'listen'
      });
    }

    if (strip.children.length) {
      discovery.after(strip);
    }
  };

  const dockButtons = Array.from(document.querySelectorAll('[data-app-tab]'));

  const viewForElement = (element) => {
    const view = element?.closest?.('[data-app-view]');
    return view ? view.dataset.appView : null;
  };

  let activeView = 'home';

  // App-feel pass state: per-tab scroll memory and hooks the later
  // builders install (dock indicator, skeletons, segmented Listen,
  // Story sheets, Invite steps).
  const scrollPositions = {};
  let dockIndicatorMove = null;
  let primeViewSkeleton = null;
  let storySheetOpen = null;
  let inviteStepFor = null;
  let inviteApplyStep = null;
  let listenSegmentFor = null;

  const switchView = (name, { scroll = true } = {}) => {
    if (!views[name]) return;
    scrollPositions[activeView] = window.scrollY;
    activeView = name;
    Object.entries(views).forEach(([viewName, view]) => {
      view.hidden = viewName !== name;
    });
    dockButtons.forEach((button) => {
      const isActive = button.dataset.appTab === name;
      button.classList.toggle('is-active', isActive);
      if (isActive) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    if (dockIndicatorMove) dockIndicatorMove(name);
    if (primeViewSkeleton) primeViewSkeleton(name);
    if (scroll) window.scrollTo({ top: scrollPositions[name] || 0, behavior: 'auto' });
    try {
      window.history.replaceState(null, '', name === 'home' ? window.location.pathname : `#view-${name}`);
    } catch (error) {
      /* Hash is decorative; switching must never fail because of it. */
    }
  };

  const wireNavigation = () => {
    dockButtons.forEach((button) => {
      button.addEventListener('click', () => switchView(button.dataset.appTab));
    });

    document.querySelectorAll('[data-app-goto]').forEach((element) => {
      element.addEventListener('click', () => switchView(element.dataset.appGoto));
    });

    // In-page anchor links (hero buttons, nav, footer) switch tabs
    // instead of scrolling a page that is no longer one long scroll.
    document.addEventListener('click', (event) => {
      const link = event.target.closest?.('a[href^="#"]');
      if (!link) return;
      const hash = link.getAttribute('href');
      if (!hash || hash === '#') return;
      let target = null;
      try {
        target = document.querySelector(hash);
      } catch (error) {
        target = null;
      }
      if (!target) return;
      const viewName = viewForElement(target);
      if (!viewName) return;
      event.preventDefault();
      // Story chapters live in sheets: an anchor to one opens its sheet.
      const sheetSource = target.closest?.('.app-sheet-source');
      if (sheetSource && storySheetOpen) {
        switchView(viewName, { scroll: false });
        storySheetOpen(sheetSource);
        return;
      }
      // Invite sections live behind steps; Listen sections behind the
      // segmented control. Reveal the right group before scrolling.
      if (viewName === 'invite' && inviteStepFor && inviteApplyStep) {
        const step = inviteStepFor(target);
        if (step !== null) inviteApplyStep(step);
      }
      if (viewName === 'listen' && listenSegmentFor) listenSegmentFor(target);
      switchView(viewName, { scroll: false });
      window.setTimeout(() => {
        target.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }, 30);
    });

    const initial = (window.location.hash || '').replace('#view-', '');
    if (views[initial] && initial !== 'home') switchView(initial);
  };

  // --- Mini-player: mirrors the site's existing audio players. ---
  const wireMiniPlayer = () => {
    const bar = document.querySelector('[data-app-miniplayer]');
    const titleEl = document.querySelector('[data-app-mini-title]');
    const toggle = document.querySelector('[data-app-mini-toggle]');
    const listenButton = document.querySelector('[data-app-mini-listen]');
    if (!bar || !titleEl || !toggle) return;

    let activeAudio = null;

    const titleFor = (audio) => {
      const card = audio.closest?.('[data-audio-player]');
      return card?.dataset.trackTitle
        || audio.getAttribute('aria-label')
        || 'Carine Sanadina';
    };

    const syncToggle = () => {
      const playing = Boolean(activeAudio && !activeAudio.paused && !activeAudio.ended);
      toggle.textContent = playing ? '❚❚' : '▶';
      toggle.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    };

    document.addEventListener('play', (event) => {
      if (!(event.target instanceof HTMLAudioElement)) return;
      activeAudio = event.target;
      titleEl.textContent = titleFor(activeAudio);
      bar.hidden = false;
      document.body.classList.add('app-has-miniplayer');
      syncToggle();
    }, true);

    document.addEventListener('pause', (event) => {
      if (event.target === activeAudio) syncToggle();
    }, true);

    document.addEventListener('ended', (event) => {
      if (event.target === activeAudio) syncToggle();
    }, true);

    toggle.addEventListener('click', () => {
      if (!activeAudio) return;
      if (activeAudio.paused) activeAudio.play().catch(() => {});
      else activeAudio.pause();
      syncToggle();
    });

    if (listenButton) {
      listenButton.addEventListener('click', () => {
        switchView('listen', { scroll: false });
        const music = document.getElementById('music');
        if (music) music.scrollIntoView({ block: 'start' });
      });
    }

    // One continuous player surface: tapping the bar expands into the
    // full Listen player; flicking it up does the same; flicking it
    // down while paused collapses it away. Playback never interrupts —
    // it is the same audio element throughout.
    bar.addEventListener('click', (event) => {
      if (event.target.closest('button')) return;
      switchView('listen');
    });

    let dragStartY = null;
    let dragY = 0;
    bar.addEventListener('pointerdown', (event) => {
      if (event.target.closest('button')) return;
      dragStartY = event.clientY;
      dragY = 0;
      bar.classList.add('is-dragging');
      try { bar.setPointerCapture(event.pointerId); } catch (error) { /* optional */ }
    });
    bar.addEventListener('pointermove', (event) => {
      if (dragStartY === null) return;
      dragY = event.clientY - dragStartY;
      if (dragY > 0) bar.style.transform = `translateY(${dragY}px)`;
    });
    const endDrag = () => {
      if (dragStartY === null) return;
      bar.classList.remove('is-dragging');
      bar.style.transform = '';
      if (dragY < -44) switchView('listen');
      else if (dragY > 64 && activeAudio && activeAudio.paused) {
        bar.hidden = true;
        document.body.classList.remove('app-has-miniplayer');
      }
      dragStartY = null;
      dragY = 0;
    };
    bar.addEventListener('pointerup', endDrag);
    bar.addEventListener('pointercancel', endDrag);
  };

  // --- Install affordance (uses the browser prompt when offered). ---
  const wireInstall = () => {
    const button = document.querySelector('[data-app-install]');
    if (!button) return;

    let deferredPrompt = null;
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches
      || window.navigator.standalone === true;
    if (isStandalone) return;

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      deferredPrompt = event;
      button.hidden = false;
    });

    const isIos = /iphone|ipad|ipod/i.test(window.navigator.userAgent || '');
    if (isIos) button.hidden = false;

    button.addEventListener('click', async () => {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        try {
          await deferredPrompt.userChoice;
        } catch (error) {
          /* The visitor decided; nothing else to do. */
        }
        deferredPrompt = null;
        button.hidden = true;
        return;
      }
      // iOS and other browsers without the prompt: open the site's own
      // install instructions panel.
      const panel = document.querySelector('[data-install-panel]');
      if (panel) {
        panel.hidden = false;
        panel.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    });
  };

  // ============================================================
  // APP-FEEL PASS — screens, sheets, shelves, state.
  // One sheet language for every detail view; per-tab scroll
  // memory; a gliding dock indicator; skeletons on first visit;
  // pressed-state haptics where the device offers them.
  // ============================================================

  const buzz = () => {
    try {
      if (window.navigator && typeof window.navigator.vibrate === 'function') {
        window.navigator.vibrate(10);
      }
    } catch (error) { /* Haptics are a garnish, never a failure. */ }
  };

  // --- One bottom sheet for every detail (book, chapter, ...). ---
  let sheetRoot = null;
  let sheetPanel = null;
  let sheetBodyEl = null;
  let sheetTitleEl = null;
  let sheetReturn = null;

  const closeSheet = (instant = false) => {
    if (!sheetRoot) return;
    if (sheetReturn) {
      const { node, placeholder } = sheetReturn;
      node.classList.add('app-sheet-source');
      if (placeholder.parentNode) placeholder.parentNode.insertBefore(node, placeholder);
      placeholder.remove();
      sheetReturn = null;
    }
    sheetBodyEl.innerHTML = '';
    sheetPanel.classList.remove('is-full');
    sheetPanel.style.transform = '';
    sheetRoot.classList.remove('is-open');
    document.body.classList.remove('app-sheet-open');
    if (instant) sheetRoot.hidden = true;
    else window.setTimeout(() => { sheetRoot.hidden = true; }, 360);
  };

  const openSheet = ({ title = '', node = null, cloneNode = null } = {}) => {
    if (!sheetRoot) return;
    closeSheet(true);
    sheetRoot.hidden = false;
    sheetTitleEl.textContent = title;
    if (cloneNode) {
      sheetBodyEl.appendChild(cloneNode);
    } else if (node && node.parentNode) {
      const placeholder = document.createElement('div');
      placeholder.className = 'app-sheet-placeholder';
      node.parentNode.insertBefore(placeholder, node);
      node.classList.remove('app-sheet-source');
      sheetBodyEl.appendChild(node);
      sheetReturn = { node, placeholder };
    }
    document.body.classList.add('app-sheet-open');
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => sheetRoot.classList.add('is-open'));
    });
    sheetBodyEl.scrollTop = 0;
  };

  const buildSheet = () => {
    sheetRoot = document.createElement('div');
    sheetRoot.className = 'app-sheet';
    sheetRoot.hidden = true;
    sheetRoot.innerHTML = `
      <div class="app-sheet__backdrop" data-sheet-close></div>
      <div class="app-sheet__panel" role="dialog" aria-modal="true">
        <div class="app-sheet__grip" data-sheet-grip>
          <span class="app-sheet__handle" aria-hidden="true"></span>
          <button class="app-sheet__expand" type="button" data-sheet-expand aria-label="Expand sheet">&#10530;</button>
          <button class="app-sheet__close" type="button" data-sheet-close aria-label="Close sheet">&times;</button>
        </div>
        <h3 class="app-sheet__title"></h3>
        <div class="app-sheet__body"></div>
      </div>`;
    document.body.appendChild(sheetRoot);
    sheetPanel = sheetRoot.querySelector('.app-sheet__panel');
    sheetBodyEl = sheetRoot.querySelector('.app-sheet__body');
    sheetTitleEl = sheetRoot.querySelector('.app-sheet__title');

    sheetRoot.querySelectorAll('[data-sheet-close]').forEach((el) => {
      el.addEventListener('click', () => closeSheet());
    });
    sheetRoot.querySelector('[data-sheet-expand]').addEventListener('click', () => {
      sheetPanel.classList.toggle('is-full');
      sheetPanel.style.transform = '';
      buzz();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && sheetRoot && !sheetRoot.hidden) closeSheet();
    });

    // Pull-down to close, flick up to full screen — the sheet
    // follows the finger, then springs to its resting place.
    const grip = sheetRoot.querySelector('[data-sheet-grip]');
    let gripStartY = null;
    let gripY = 0;
    grip.addEventListener('pointerdown', (event) => {
      if (event.target.closest('button')) return;
      gripStartY = event.clientY;
      gripY = 0;
      sheetPanel.classList.add('is-dragging');
      try { grip.setPointerCapture(event.pointerId); } catch (error) { /* optional */ }
    });
    grip.addEventListener('pointermove', (event) => {
      if (gripStartY === null) return;
      gripY = event.clientY - gripStartY;
      if (gripY > 0 || sheetPanel.classList.contains('is-full')) {
        sheetPanel.style.transform = `translateY(${Math.max(gripY, 0)}px)`;
      }
    });
    const endGrip = () => {
      if (gripStartY === null) return;
      sheetPanel.classList.remove('is-dragging');
      if (gripY > 90) {
        closeSheet();
      } else if (gripY < -50 && !sheetPanel.classList.contains('is-full')) {
        sheetPanel.classList.add('is-full');
        sheetPanel.style.transform = '';
      } else {
        sheetPanel.style.transform = '';
      }
      gripStartY = null;
      gripY = 0;
    };
    grip.addEventListener('pointerup', endGrip);
    grip.addEventListener('pointercancel', endGrip);
  };

  // --- Screen heads + first-visit skeletons. ---
  const SCREEN_TITLES = { home: 'Home', books: 'Books', listen: 'Listen', story: 'Story', invite: 'Invite' };

  const buildScreenHeads = () => {
    Object.entries(views).forEach(([name, view]) => {
      const head = document.createElement('div');
      head.className = 'app-screen-head';
      const title = document.createElement('h2');
      title.className = 'app-screen-title';
      title.textContent = SCREEN_TITLES[name] || name;
      head.appendChild(title);
      view.insertBefore(head, view.firstChild);

      const skeleton = document.createElement('div');
      skeleton.className = 'app-skeleton';
      skeleton.setAttribute('aria-hidden', 'true');
      skeleton.innerHTML = '<span class="app-skeleton__card"></span><span class="app-skeleton__bar"></span><span class="app-skeleton__bar is-short"></span><span class="app-skeleton__card is-small"></span>';
      view.appendChild(skeleton);
    });

    primeViewSkeleton = (name) => {
      const view = views[name];
      if (!view || view.dataset.primed) return;
      view.dataset.primed = '1';
      const skeleton = view.querySelector('.app-skeleton');
      if (!skeleton) return;
      window.setTimeout(() => {
        skeleton.classList.add('is-done');
        window.setTimeout(() => skeleton.remove(), 400);
      }, 320);
    };
  };

  // --- Dock: gliding gold indicator + first-run light sequence. ---
  const buildDockIndicator = () => {
    const dock = document.querySelector('[data-app-dock]');
    if (!dock) return;
    const indicator = document.createElement('span');
    indicator.className = 'app-dock__indicator';
    indicator.setAttribute('aria-hidden', 'true');
    dock.appendChild(indicator);

    dockIndicatorMove = (name) => {
      const button = dockButtons.find((b) => b.dataset.appTab === name);
      if (!button) return;
      indicator.style.width = `${Math.min(button.offsetWidth * 0.52, 46)}px`;
      indicator.style.transform = `translateX(${button.offsetLeft + button.offsetWidth / 2}px) translateX(-50%)`;
    };
    window.addEventListener('resize', () => dockIndicatorMove(activeView));
    dockButtons.forEach((button) => button.addEventListener('click', buzz));
  };

  const runDockIntro = () => {
    let seen = false;
    try { seen = window.localStorage.getItem('carine-dock-intro-v1') === '1'; } catch (error) { /* private mode */ }
    if (seen) return;
    try { window.localStorage.setItem('carine-dock-intro-v1', '1'); } catch (error) { /* optional */ }
    dockButtons.forEach((button, index) => {
      window.setTimeout(() => button.classList.add('is-intro'), 650 + index * 170);
      window.setTimeout(() => button.classList.remove('is-intro'), 650 + index * 170 + 430);
    });
  };

  // --- Guide lives in the top bar now; nothing floats. ---
  const wireGuideButton = () => {
    const button = document.querySelector('[data-app-guide]');
    const toggle = document.querySelector('[data-guide-toggle]');
    if (!button || !toggle) return;
    button.addEventListener('click', () => {
      buzz();
      toggle.click();
    });
  };

  // --- Track rows: one builder for the Listen list and Home shelf. ---
  const trackCards = () => Array.from(document.querySelectorAll('[data-audio-player]'));

  const makeTrackRow = (card) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'app-track-row';
    row.dataset.trackId = card.dataset.trackId || '';
    const cover = document.createElement('img');
    cover.src = card.dataset.trackCover || '';
    cover.alt = '';
    cover.loading = 'lazy';
    const meta = document.createElement('span');
    meta.className = 'app-track-row__meta';
    const title = document.createElement('strong');
    title.textContent = card.dataset.trackTitle || '';
    const artist = document.createElement('span');
    artist.textContent = card.dataset.trackArtist || 'Carine Sanadina';
    meta.appendChild(title);
    meta.appendChild(artist);
    const duration = document.createElement('span');
    duration.className = 'app-track-row__duration';
    duration.textContent = card.querySelector('[data-duration]')?.textContent.trim() || '';
    const state = document.createElement('span');
    state.className = 'app-track-row__state';
    state.textContent = '▶';
    row.appendChild(cover);
    row.appendChild(meta);
    row.appendChild(duration);
    row.appendChild(state);
    row.addEventListener('click', () => {
      buzz();
      card.querySelector('[data-play-toggle]')?.click();
    });
    return row;
  };

  let continueRow = null;
  let continueCover = null;
  let continueTitle = null;
  let lastHeardAudio = null;

  const syncPlaybackSurfaces = () => {
    const cards = trackCards();
    document.querySelectorAll('.app-track-row').forEach((row) => {
      const card = cards.find((c) => (c.dataset.trackId || '') === row.dataset.trackId);
      const audio = card?.querySelector('audio');
      const playing = Boolean(audio && !audio.paused && !audio.ended);
      row.classList.toggle('is-playing', playing);
      const state = row.querySelector('.app-track-row__state');
      if (state) state.textContent = playing ? '❚❚' : '▶';
    });
    if (continueRow) {
      const audio = lastHeardAudio;
      const midPlay = Boolean(audio && audio.paused && !audio.ended && audio.currentTime > 2);
      continueRow.hidden = !midPlay;
      if (midPlay) {
        const card = audio.closest?.('[data-audio-player]');
        if (continueTitle) continueTitle.textContent = card?.dataset.trackTitle || '';
        if (continueCover && card?.dataset.trackCover) continueCover.src = card.dataset.trackCover;
      }
    }
  };

  const wirePlaybackState = () => {
    document.addEventListener('play', (event) => {
      if (event.target instanceof HTMLAudioElement) lastHeardAudio = event.target;
      syncPlaybackSurfaces();
    }, true);
    document.addEventListener('pause', syncPlaybackSurfaces, true);
    document.addEventListener('ended', syncPlaybackSurfaces, true);
    window.addEventListener('carine:languagechange', () => {
      window.setTimeout(syncPlaybackSurfaces, 60);
    });
  };

  // --- Home: dashboard (profile, tiles, shelves) under the hero. ---
  const buildHomeDashboard = () => {
    const home = views.home;
    const hero = document.getElementById('hero');
    if (!home || !hero) return;

    const dash = document.createElement('div');
    dash.className = 'app-dash';

    const profile = document.createElement('section');
    profile.className = 'app-profile';
    const thumb = document.createElement('img');
    thumb.className = 'app-profile__thumb';
    thumb.src = hero.querySelector('.portrait-image.is-active')?.getAttribute('src')
      || hero.querySelector('.portrait-image')?.getAttribute('src') || '';
    thumb.alt = '';
    const profileCopy = document.createElement('div');
    profileCopy.className = 'app-profile__copy';
    const profileName = document.createElement('h3');
    profileName.textContent = hero.querySelector('h1')?.textContent.trim() || 'Carine Sanadina';
    const profileRole = document.createElement('p');
    profileRole.textContent = hero.querySelector('.subtitle')?.textContent.trim() || '';
    profileCopy.appendChild(profileName);
    profileCopy.appendChild(profileRole);
    profile.appendChild(thumb);
    profile.appendChild(profileCopy);
    dash.appendChild(profile);

    const tiles = document.createElement('div');
    tiles.className = 'app-tiles';
    [['books', 'Books'], ['listen', 'Listen'], ['story', 'Story'], ['invite', 'Invite']].forEach(([tab, label]) => {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'app-tile';
      tile.dataset.appGoto = tab;
      const dockButton = dockButtons.find((b) => b.dataset.appTab === tab);
      const svg = dockButton?.querySelector('svg')?.cloneNode(true);
      if (svg) tile.appendChild(svg);
      const text = document.createElement('span');
      text.textContent = label;
      tile.appendChild(text);
      tile.addEventListener('click', buzz);
      tiles.appendChild(tile);
    });
    dash.appendChild(tiles);

    continueRow = document.createElement('button');
    continueRow.type = 'button';
    continueRow.className = 'app-continue';
    continueRow.hidden = true;
    continueCover = document.createElement('img');
    continueCover.alt = '';
    const continueMeta = document.createElement('span');
    continueMeta.className = 'app-continue__meta';
    const continueKicker = document.createElement('span');
    continueKicker.className = 'app-continue__kicker';
    continueKicker.textContent = 'Continue listening';
    continueTitle = document.createElement('strong');
    continueMeta.appendChild(continueKicker);
    continueMeta.appendChild(continueTitle);
    const continueState = document.createElement('span');
    continueState.className = 'app-track-row__state';
    continueState.textContent = '▶';
    continueRow.appendChild(continueCover);
    continueRow.appendChild(continueMeta);
    continueRow.appendChild(continueState);
    continueRow.addEventListener('click', () => {
      buzz();
      if (lastHeardAudio) lastHeardAudio.play().catch(() => {});
      switchView('listen');
    });
    dash.appendChild(continueRow);

    const makeShelfHead = (titleText, tab) => {
      const head = document.createElement('div');
      head.className = 'app-shelf__head';
      const h = document.createElement('h3');
      h.textContent = titleText;
      const seeAll = document.createElement('button');
      seeAll.type = 'button';
      seeAll.className = 'app-shelf__more';
      seeAll.dataset.appGoto = tab;
      seeAll.textContent = 'See all';
      head.appendChild(h);
      head.appendChild(seeAll);
      return head;
    };

    const booksShelf = document.createElement('section');
    booksShelf.className = 'app-shelf';
    booksShelf.appendChild(makeShelfHead('Books', 'books'));
    const shelfRow = document.createElement('div');
    shelfRow.className = 'app-shelf__row';
    document.querySelectorAll('#works .book-card').forEach((card, index) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'app-shelf__book';
      const img = document.createElement('img');
      img.src = card.querySelector('img')?.getAttribute('src') || '';
      img.alt = '';
      img.loading = 'lazy';
      const t = document.createElement('span');
      t.textContent = card.querySelector('h3')?.textContent.trim() || '';
      item.appendChild(img);
      item.appendChild(t);
      item.addEventListener('click', () => {
        buzz();
        switchView('books');
        openBookSheet(card);
      });
      shelfRow.appendChild(item);
      void index;
    });
    booksShelf.appendChild(shelfRow);
    dash.appendChild(booksShelf);

    // Center-focus: the card nearest the shelf's center sits full
    // and sharp; its neighbours recede a touch.
    if ('IntersectionObserver' in window) {
      const focusObserver = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (entry.intersectionRatio > 0.6) {
            shelfRow.querySelectorAll('.app-shelf__book.is-focus')
              .forEach((el) => el.classList.remove('is-focus'));
            entry.target.classList.add('is-focus');
          }
        });
      }, { root: shelfRow, threshold: [0.6, 0.9] });
      shelfRow.querySelectorAll('.app-shelf__book').forEach((el) => focusObserver.observe(el));
    }

    const musicShelf = document.createElement('section');
    musicShelf.className = 'app-shelf';
    musicShelf.appendChild(makeShelfHead('Music', 'listen'));
    const shelfTracks = document.createElement('div');
    shelfTracks.className = 'app-shelf__tracks';
    trackCards().slice(0, 4).forEach((card) => shelfTracks.appendChild(makeTrackRow(card)));
    musicShelf.appendChild(shelfTracks);
    dash.appendChild(musicShelf);

    hero.after(dash);
  };

  // --- Books: tap a floater card, get its detail sheet. ---
  const openBookSheet = (card) => {
    const clone = card.cloneNode(true);
    clone.classList.add('app-sheet-book');
    clone.classList.remove('reveal');
    clone.classList.add('is-visible');
    clone.removeAttribute('tabindex');
    clone.removeAttribute('role');
    openSheet({
      title: card.querySelector('h3')?.textContent.trim() || 'Book',
      cloneNode: clone
    });
  };

  const buildBooks = () => {
    document.querySelectorAll('#works .book-card').forEach((card) => {
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.addEventListener('click', (event) => {
        if (event.target.closest('a, button')) return;
        buzz();
        openBookSheet(card);
      });
      card.addEventListener('keydown', (event) => {
        if ((event.key === 'Enter' || event.key === ' ') && event.target === card) {
          event.preventDefault();
          buzz();
          openBookSheet(card);
        }
      });
    });
  };

  // --- Listen: segmented Songs | Videos + native track rows. ---
  const buildListen = () => {
    const listen = views.listen;
    const music = document.getElementById('music');
    const videos = document.getElementById('videos');
    if (!listen || !music) return;

    const seg = document.createElement('div');
    seg.className = 'app-segmented';
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'Listen sections');
    const songsButton = document.createElement('button');
    songsButton.type = 'button';
    songsButton.textContent = 'Songs';
    const videosButton = document.createElement('button');
    videosButton.type = 'button';
    videosButton.textContent = 'Videos';
    seg.appendChild(songsButton);
    seg.appendChild(videosButton);
    listen.insertBefore(seg, music);

    const setSegment = (which) => {
      const songs = which === 'songs';
      music.hidden = !songs;
      if (videos) videos.hidden = songs;
      songsButton.classList.toggle('is-active', songs);
      videosButton.classList.toggle('is-active', !songs);
      songsButton.setAttribute('aria-pressed', String(songs));
      videosButton.setAttribute('aria-pressed', String(!songs));
    };
    songsButton.addEventListener('click', () => { buzz(); setSegment('songs'); });
    videosButton.addEventListener('click', () => { buzz(); setSegment('videos'); });
    setSegment('songs');

    listenSegmentFor = (target) => {
      if (videos && (target === videos || videos.contains(target))) setSegment('videos');
      else if (target === music || music.contains(target)) setSegment('songs');
    };

    const miniListen = document.querySelector('[data-app-mini-listen]');
    if (miniListen) miniListen.addEventListener('click', () => setSegment('songs'));

    const list = document.createElement('div');
    list.className = 'app-track-list';
    const head = document.createElement('p');
    head.className = 'app-track-list__head';
    head.textContent = 'All tracks';
    list.appendChild(head);
    trackCards().forEach((card) => list.appendChild(makeTrackRow(card)));
    const experience = music.querySelector('.inline-listening-experience');
    if (experience) experience.after(list);
    else music.querySelector('.music-shell, .container')?.appendChild(list);
  };

  // --- Story: chapter rows; each chapter reads in the sheet. ---
  const buildStory = () => {
    const story = views.story;
    const journey = document.getElementById('healing-journey');
    if (!story || !journey) return;

    const entries = [
      { key: 'about', node: document.getElementById('about'), fallbackLabel: 'Chapter Two · Survival' },
      { key: 'credentials', node: document.querySelector('#about .credentials'), fallbackLabel: 'About Carine' },
      { key: 'reflections', node: document.getElementById('reflections'), fallbackLabel: 'Chapter Three · Healing' },
      { key: 'focus', node: document.getElementById('focus'), fallbackLabel: 'Chapter Four · Voice' },
      { key: 'positioning', node: document.getElementById('positioning'), fallbackLabel: 'Professional Positioning' },
      { key: 'quote-wall', node: document.getElementById('quote-wall'), fallbackLabel: 'Featured Quotes' }
    ].filter((entry) => entry.node);

    const nav = document.createElement('nav');
    nav.className = 'app-chapters';
    nav.setAttribute('aria-label', 'Story chapters');

    let lastChapter = null;
    try { lastChapter = window.localStorage.getItem('carine-last-chapter'); } catch (error) { /* optional */ }

    const openChapter = (entry) => {
      try { window.localStorage.setItem('carine-last-chapter', entry.key); } catch (error) { /* optional */ }
      nav.querySelectorAll('.app-chapter-row').forEach((row) => {
        const isThis = row.dataset.chapterKey === entry.key;
        row.classList.toggle('is-continue', isThis);
        const chip = row.querySelector('.app-chapter-row__chip');
        if (chip) chip.hidden = !isThis;
      });
      buzz();
      openSheet({ title: entry.title, node: entry.node });
    };

    entries.forEach((entry) => {
      entry.node.classList.add('app-sheet-source');
      entry.title = entry.node.querySelector('h2, h3')?.textContent.trim() || entry.fallbackLabel;
      const label = entry.node.querySelector('.app-chapter-label')?.textContent.trim()
        || entry.node.querySelector('.eyebrow')?.textContent.trim()
        || entry.fallbackLabel;
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'app-chapter-row';
      row.dataset.chapterKey = entry.key;
      const labelEl = document.createElement('span');
      labelEl.className = 'app-chapter-row__label';
      labelEl.textContent = label;
      const titleEl = document.createElement('span');
      titleEl.className = 'app-chapter-row__title';
      titleEl.textContent = entry.title;
      const chip = document.createElement('span');
      chip.className = 'app-chapter-row__chip';
      chip.textContent = 'Continue';
      chip.hidden = lastChapter !== entry.key;
      if (lastChapter === entry.key) row.classList.add('is-continue');
      const chev = document.createElement('span');
      chev.className = 'app-chapter-row__chev';
      chev.textContent = '›';
      row.appendChild(labelEl);
      row.appendChild(titleEl);
      row.appendChild(chip);
      row.appendChild(chev);
      row.addEventListener('click', () => openChapter(entry));
      nav.appendChild(row);
    });

    journey.after(nav);

    storySheetOpen = (node) => {
      const entry = entries.find((e) => e.node === node);
      if (entry) openChapter(entry);
    };
  };

  // --- Invite: a three-step guided flow over the same sections. ---
  const buildInviteSteps = () => {
    const invite = views.invite;
    if (!invite) return;
    const groups = [
      ['advocacy-speaking'],
      ['press', 'stay-in-the-circle'],
      ['contact']
    ].map((ids) => ids.map((id) => document.getElementById(id)).filter(Boolean));
    if (!groups[0].length || !groups[2].length) return;

    const stepNames = ['Type', 'Details', 'Send'];
    const progress = document.createElement('div');
    progress.className = 'app-steps-progress';
    const progressItems = stepNames.map((name, index) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'app-steps-progress__item';
      item.innerHTML = '';
      const dot = document.createElement('span');
      dot.className = 'app-steps-progress__dot';
      dot.textContent = String(index + 1);
      const label = document.createElement('span');
      label.textContent = name;
      item.appendChild(dot);
      item.appendChild(label);
      item.addEventListener('click', () => { buzz(); applyStep(index); });
      progress.appendChild(item);
      return item;
    });
    const screenHead = invite.querySelector('.app-screen-head');
    if (screenHead) screenHead.after(progress);
    else invite.insertBefore(progress, invite.firstChild);

    let current = 0;
    const applyStep = (index) => {
      current = index;
      groups.forEach((group, groupIndex) => {
        group.forEach((section) => section.classList.toggle('app-step-hidden', groupIndex !== index));
      });
      progressItems.forEach((item, itemIndex) => {
        item.classList.toggle('is-active', itemIndex === index);
        item.classList.toggle('is-done', itemIndex < index);
      });
    };
    inviteApplyStep = applyStep;
    inviteStepFor = (target) => {
      for (let i = 0; i < groups.length; i += 1) {
        if (groups[i].some((section) => section === target || section.contains(target))) return i;
      }
      return null;
    };

    groups.forEach((group, groupIndex) => {
      const bar = document.createElement('div');
      bar.className = 'app-step-nav';
      if (groupIndex > 0) {
        const back = document.createElement('button');
        back.type = 'button';
        back.className = 'app-step-nav__back';
        back.textContent = 'Back';
        back.addEventListener('click', () => { buzz(); applyStep(groupIndex - 1); window.scrollTo({ top: 0, behavior: 'auto' }); });
        bar.appendChild(back);
      }
      if (groupIndex < groups.length - 1) {
        const next = document.createElement('button');
        next.type = 'button';
        next.className = 'app-step-nav__next';
        next.textContent = groupIndex === 0 ? 'Continue' : 'Review & send';
        next.addEventListener('click', () => { buzz(); applyStep(groupIndex + 1); window.scrollTo({ top: 0, behavior: 'auto' }); });
        bar.appendChild(next);
      }
      group[group.length - 1].appendChild(bar);
    });

    // Step one is a real choice: picking a gathering type marks it
    // and carries the visitor to the details step.
    document.querySelectorAll('#advocacy-speaking .advocacy-card').forEach((card) => {
      card.addEventListener('click', () => {
        document.querySelectorAll('#advocacy-speaking .advocacy-card.is-selected')
          .forEach((c) => c.classList.remove('is-selected'));
        card.classList.add('is-selected');
        buzz();
        window.setTimeout(() => {
          applyStep(1);
          window.scrollTo({ top: 0, behavior: 'auto' });
        }, 380);
      });
    });

    applyStep(0);
    void current;
  };

  const buildAppFeel = () => {
    buildScreenHeads();
    buildSheet();
    buildHomeDashboard();
    buildBooks();
    buildListen();
    buildStory();
    buildInviteSteps();
    buildDockIndicator();
    wirePlaybackState();
  };

  // The classic header is hidden in app mode, but it holds the
  // nine-language switcher. Move that switcher into the app top bar
  // (listeners ride along with the node) so no language is lost.
  const rescueLanguageSwitcher = () => {
    const switcher = document.querySelector('.site-header .language-switcher');
    const topbar = document.querySelector('[data-app-topbar]');
    if (!switcher || !topbar) return;
    const install = topbar.querySelector('[data-app-install]');
    if (install) topbar.insertBefore(switcher, install);
    else topbar.appendChild(switcher);
  };

  try {
    buildViews();
    rescueLanguageSwitcher();
    buildAppFeel();
    wireNavigation();
    wireMiniPlayer();
    wireInstall();
    wireGuideButton();
    document.body.classList.add('app-shell-on');
    if (dockIndicatorMove) dockIndicatorMove(activeView);
    if (primeViewSkeleton) primeViewSkeleton(activeView);
    runDockIntro();
  } catch (error) {
    // The original scrolling page stays fully usable.
    document.body.classList.remove('app-shell-on');
  }
})();
