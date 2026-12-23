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

  const switchView = (name, { scroll = true } = {}) => {
    if (!views[name]) return;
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
    if (scroll) window.scrollTo({ top: 0, behavior: 'auto' });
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
    buildHomeHighlights();
    wireNavigation();
    wireMiniPlayer();
    wireInstall();
    document.body.classList.add('app-shell-on');
  } catch (error) {
    // The original scrolling page stays fully usable.
    document.body.classList.remove('app-shell-on');
  }
})();
