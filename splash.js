// Carine Sanadina opening film splash.
//
// Plays the approved splash film (carine-splash.mp4) inside the site's
// existing cinematic splash overlay, once per browser session. The film
// dismisses itself when it ends, when the visitor taps it, or after a hard
// timeout just past the film's length; if the film cannot load or play, the
// layer removes itself immediately so the site is never trapped behind it.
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

  const splash = document.querySelector('[data-cinematic-splash]');
  const layer = document.querySelector('[data-splash-film-layer]');
  const video = document.querySelector('[data-splash-film]');

  if (!splash || !layer || !video) return;

  let alreadySeen = false;
  try {
    alreadySeen = window.sessionStorage.getItem(SESSION_KEY) === 'true';
  } catch (error) {
    alreadySeen = false;
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Repeat visit in the same session, or a visitor who prefers reduced
  // motion: no film. The legacy splash underneath behaves exactly as before.
  if (alreadySeen || reducedMotion) {
    layer.remove();
    return;
  }

  splash.classList.add('has-film');
  layer.hidden = false;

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

    layer.classList.add('is-hiding');

    window.setTimeout(() => {
      layer.remove();
      splash.classList.remove('has-film');

      // Hand dismissal of the whole overlay to the site's own splash
      // controller (the same completion path as its skip button) when it is
      // available. If it is not, the legacy controller still completes the
      // overlay on its own timing, so the visitor is never stuck.
      try {
        if (typeof completeCinematicSplash === 'function') {
          completeCinematicSplash();
        }
      } catch (error) {
        /* Legacy splash timing remains the fallback. */
      }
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
  layer.addEventListener('click', finish);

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
  // failing. If even muted playback is refused, dismiss the layer.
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
