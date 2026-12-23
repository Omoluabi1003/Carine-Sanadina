// Carine Sanadina opening film splash.
//
// The film (carine-splash.mp4) is the site's only splash. It plays inside a
// standalone full-screen overlay on page load, once per browser session, and
// dismisses itself when it ends, when the visitor taps it, or after a hard
// timeout just past the film's length. If the film cannot load or play, the
// overlay removes itself immediately and the site opens directly — there is
// no fallback splash and the visitor is never trapped behind the overlay.
//
// Sound follows the same idea the site's music player already uses: media
// starts inside the first user gesture where the browser requires one
// (script.js registers capture-phase pointerdown/touchstart/click listeners
// to unlock its audio engine). The film first tries to play with sound;
// where the browser blocks that, it plays muted and the first gesture
// anywhere unmutes it, rather than the film failing.
(() => {
  'use strict';

  const SESSION_KEY = 'carine-sanadina-film-splash-seen';
  const HARD_STOP_MS = 9000;

  const overlay = document.querySelector('[data-film-splash]');
  const video = document.querySelector('[data-film-splash-video]');

  // The inline guard in index.html only matters if this file never runs;
  // once it does, this controller owns the overlay's dismissal.
  if (window.__carineFilmSplashGuard) {
    window.clearTimeout(window.__carineFilmSplashGuard);
    window.__carineFilmSplashGuard = null;
  }

  const revealSite = () => {
    document.documentElement.classList.add('splash-ready');
    document.documentElement.classList.remove('splash-booting');
    window.dispatchEvent(new CustomEvent('carine:splashcomplete'));
    window.setTimeout(() => {
      document.documentElement.classList.remove('splash-ready');
    }, 920);
  };

  if (!overlay || !video) {
    revealSite();
    return;
  }

  let alreadySeen = false;
  try {
    alreadySeen = window.sessionStorage.getItem(SESSION_KEY) === 'true';
  } catch (error) {
    alreadySeen = false;
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Repeat visit in the same session, or a visitor who prefers reduced
  // motion: no film and no other splash — the site opens directly.
  if (alreadySeen || reducedMotion) {
    overlay.remove();
    revealSite();
    return;
  }

  let finished = false;
  let hardStop = null;

  const gestureEvents = ['pointerdown', 'touchstart', 'click'];
  const removeGestureListeners = () => {
    gestureEvents.forEach((eventName) => {
      document.removeEventListener(eventName, unlockSound, true);
    });
  };

  const finish = () => {
    if (finished) return;
    finished = true;

    try {
      window.sessionStorage.setItem(SESSION_KEY, 'true');
    } catch (error) {
      /* Private browsing can disable storage; dismissal still proceeds. */
    }

    window.clearTimeout(hardStop);
    removeGestureListeners();

    try {
      video.pause();
    } catch (error) {
      /* Nothing to pause. */
    }

    overlay.classList.add('is-hiding');

    window.setTimeout(() => {
      overlay.remove();
      revealSite();
    }, 480);
  };

  // The site's gesture-unlock idea, mirrored for the film: the first gesture
  // anywhere unmutes the film (and resumes it if a browser paused it).
  function unlockSound() {
    if (finished) return;
    if (video.muted) video.muted = false;
    if (video.paused && !video.ended) {
      video.play().catch(() => {});
    }
  }

  gestureEvents.forEach((eventName) => {
    document.addEventListener(eventName, unlockSound, { capture: true, passive: true });
  });

  // Tap anywhere on the film skips it.
  overlay.addEventListener('click', finish);

  // The film ending is the primary dismissal.
  video.addEventListener('ended', finish);

  // A film that fails to load must never trap the visitor.
  video.addEventListener('error', finish);
  window.setTimeout(() => {
    if (!finished && video.readyState === 0 && video.networkState === HTMLMediaElement.NETWORK_NO_SOURCE) {
      finish();
    }
  }, 3500);

  // Hard backstop just past the film's 8s length.
  hardStop = window.setTimeout(finish, HARD_STOP_MS);

  // Try with sound first; where the browser blocks audible autoplay, fall
  // back to muted playback (the first gesture then unmutes) instead of
  // failing. If even muted playback is refused, dismiss the overlay.
  video.muted = false;
  let playAttempt = null;
  try {
    playAttempt = video.play();
  } catch (error) {
    playAttempt = null;
  }

  if (playAttempt && typeof playAttempt.catch === 'function') {
    playAttempt.catch(() => {
      if (finished) return;
      video.muted = true;
      video.play().catch(() => finish());
    });
  }
})();
