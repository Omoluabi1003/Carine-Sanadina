/* Splash viewport lock regression tests.
 *
 * The fault (found 2026-12-30): the splash film was a grid item sized with
 * width/height 100% inside a place-items: center overlay. The grid area
 * sizes to the item, so the percentage height resolved as auto and the
 * portrait film (720x1280) took its height from its width, reaching
 * 1920x3413 in a 1920x1080 window: the splash was not fixed to the
 * viewport on desktop or any viewport wider than the film, and the name
 * lockup sat below the visible screen. The cure: the overlay clips, and
 * the film and poster fill it by absolute positioning, which resolves
 * against the overlay itself at every size. These tests pin that shape in
 * both stylesheets that carry the splash (the app and the classic page). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');

function ruleFor(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(escaped + '\\s*\\{([^}]*)\\}'));
  assert.ok(match, selector + ' rule exists');
  return match[1];
}

for (const [label, file] of [['app', join('app', 'client.css')], ['classic', 'splash.css']]) {
  const css = readFileSync(join(root, file), 'utf8');

  test(label + ' splash overlay is fixed to the viewport and clips its contents', () => {
    const rule = ruleFor(css, '.film-splash');
    assert.match(rule, /position:\s*fixed/);
    assert.match(rule, /inset:\s*0/);
    assert.match(rule, /overflow:\s*hidden/);
  });

  test(label + ' splash film fills the overlay by absolute positioning, whole picture kept', () => {
    const rule = ruleFor(css, '.film-splash-video');
    assert.match(rule, /position:\s*absolute/);
    assert.match(rule, /inset:\s*0/);
    assert.match(rule, /width:\s*100%/);
    assert.match(rule, /height:\s*100%/);
    assert.match(rule, /object-fit:\s*contain/);
  });
}

test('app splash poster (returning-visitor fast path) fills the overlay the same way', () => {
  const css = readFileSync(join(root, 'app', 'client.css'), 'utf8');
  const rule = ruleFor(css, '.film-splash-poster');
  assert.match(rule, /position:\s*absolute/);
  assert.match(rule, /inset:\s*0/);
  assert.match(rule, /object-fit:\s*contain/);
});
