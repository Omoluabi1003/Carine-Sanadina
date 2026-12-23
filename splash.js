// Carine Sanadina opening film splash.
//
// The film (carine-splash.mp4) is the site's only splash. It plays inside a
// standalone full-screen overlay on page load, once per browser session, and
// dismisses itself when it ends, when the visitor taps it (with sound on),
// or after a hard timeout just past the film's length. If the film cannot
// load or play, the overlay removes itself immediately and the site opens
// directly — there is no fallback splash and the visitor is never trapped
// behind the overlay.
//
// Sound: the film first tries to play with sound. Where the browser blocks
// audible autoplay (iOS Safari always does), the film plays muted and a
// pulsing "TAP FOR SOUND" cue is shown on the film. The first tap while the
// film is muted does NOT dismiss it: synchronously inside that tap's handler
// the film is unmuted, rewound to the start and played with sound — the same
// start-inside-the-gesture idea the site's music player uses — and the hard
// timeout is re-armed so the restarted film is never cut off mid-play. If
// that unmuted play attempt is rejected, the film stays up, muted playback
// resumes and the cue stays for the next tap. Once sound is on, a tap skips
// the film as before. A single click handler on the overlay makes this
// decision, so a tap can never both unmute and dismiss at once.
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

  // "Tap for sound" cue, created here so index.html stays untouched. It is
  // shown only while the film is playing muted, and it never takes the tap
  // itself: pointer-events are off, so every tap lands on the overlay's one
  // click handler below.
  const soundCue = document.createElement('div');
  soundCue.className = 'film-splash-sound-cue';
  soundCue.setAttribute('aria-hidden', 'true');
  soundCue.innerHTML =
    '<svg class="film-splash-sound-cue-icon" viewBox="0 0 24 24" width="20" height="20" focusable="false" aria-hidden="true">' +
    '<path fill="currentColor" d="M3 9v6h4l5 5V4L7 9H3z"/>' +
    '<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"/>' +
    '</svg>' +
    '<span class="film-splash-sound-cue-text">Tap for sound</span>';
  overlay.appendChild(soundCue);

  let finished = false;
  let soundOn = false;
  let hardStop = null;

  const showCue = () => {
    if (!finished && !soundOn) soundCue.classList.add('is-visible');
  };

  const hideCue = () => {
    soundCue.classList.remove('is-visible');
  };

  // (Re)arm the hard backstop from now, so a film restarted by the sound
  // tap gets its full run instead of being cut off by the original timer.
  const armHardStop = () => {
    window.clearTimeout(hardStop);
    hardStop = window.setTimeout(finish, HARD_STOP_MS);
  };

  function finish() {
    if (finished) return;
    finished = true;

    try {
      window.sessionStorage.setItem(SESSION_KEY, 'true');
    } catch (error) {
      /* Private browsing can disable storage; dismissal still proceeds. */
    }

    window.clearTimeout(hardStop);
    hideCue();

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
  }

  // Sound confirmed on: hide the cue for the rest of the film.
  const markSoundOn = () => {
    soundOn = true;
    hideCue();
  };

  // The one tap decision for the whole overlay. While the film is muted,
  // the tap is the sound ceremony — unmute, rewind, replay, all
  // synchronously inside the gesture so the browser accepts the audible
  // play — and it never dismisses. With sound on, the tap skips the film.
  const handleTap = () => {
    if (finished) return;

    if (soundOn) {
      finish();
      return;
    }

    video.muted = false;
    try {
      video.currentTime = 0;
    } catch (error) {
      /* Metadata not ready yet; the play below still starts the film. */
    }

    let restartAttempt = null;
    try {
      restartAttempt = video.play();
    } catch (error) {
      restartAttempt = null;
    }

    if (restartAttempt && typeof restartAttempt.catch === 'function') {
      restartAttempt.then(
        () => {
          if (finished) return;
          markSoundOn();
          armHardStop();
        },
        () => {
          if (finished) return;
          // The browser refused audible play even inside the tap: stay on
          // the film, keep it moving muted, and keep the cue for a retry.
          video.muted = true;
          video.play().catch(() => {});
          showCue();
        }
      );
    } else {
      // No promise back (older engines): the unmute was applied inside the
      // gesture, so treat sound as on and give the film its full run.
      markSoundOn();
      armHardStop();
    }
  };

  overlay.addEventListener('click', handleTap);

  // If audible playback is ever confirmed outside the tap (e.g. the
  // browser allowed it after all), the cue is no longer needed.
  video.addEventListener('playing', () => {
    if (!video.muted) markSoundOn();
  });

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
  armHardStop();

  // Try with sound first; where the browser blocks audible autoplay, fall
  // back to muted playback and show the sound cue instead of failing. If
  // even muted playback is refused, dismiss the overlay.
  video.muted = false;
  let playAttempt = null;
  try {
    playAttempt = video.play();
  } catch (error) {
    playAttempt = null;
  }

  if (playAttempt && typeof playAttempt.catch === 'function') {
    playAttempt.then(
      () => {
        // Audible autoplay was allowed: no cue, tap means skip.
        markSoundOn();
      },
      () => {
        if (finished) return;
        video.muted = true;
        video.play().then(
          () => showCue(),
          () => finish()
        );
      }
    );
  }
})();
