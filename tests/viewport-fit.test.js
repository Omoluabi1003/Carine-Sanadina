/* Tablet and desktop viewport-fit regression tests.
 *
 * The fault (Paul's report, 2026-12-31): on desktop and tablets the app
 * did not fit the viewport and read as a scrollable website, while the
 * phone layout was good. Measured root causes in app/client.css: the
 * shell itself was already locked (body overflow hidden, .app at
 * 100dvh, views scrolling inside their own panes, the document never
 * scrolls at any size), but there was no width breakpoint above 380px,
 * so the phone column stretched edge to edge on wide windows. The Home
 * hero kept its 4/3.4 ratio at full width (about 1630px tall in a
 * 1920x1080 window, taller than the screen), the book grid stayed at
 * two roughly 940px columns, and text ran the full window width.
 * The cure is a min-width tier that frames the app (centred slab,
 * capped hero banner, column grids, readable reading measure, centred
 * player and sheets) while leaving every phone rule untouched. These
 * tests pin that tier's shape. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const css = readFileSync(join(__dirname, '..', 'app', 'client.css'), 'utf8');

function mediaBlock(query) {
  const start = css.indexOf('@media ' + query);
  assert.ok(start !== -1, 'media query ' + query + ' exists');
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    if (css[i] === '}') { depth--; if (depth === 0) return css.slice(open + 1, i); }
  }
  assert.fail('media query ' + query + ' is not closed');
}

function ruleIn(block, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = block.match(new RegExp(escaped + '\\s*\\{([^}]*)\\}'));
  assert.ok(match, selector + ' rule exists in the block');
  return match[1];
}

test('shell stays height-locked: body never scrolls, app is exactly the viewport height', () => {
  assert.match(css, /body \{[^}]*overflow:\s*hidden/);
  assert.match(css, /\.app \{[^}]*height:\s*100dvh/);
  assert.match(css, /\.view \{[^}]*overflow-y:\s*auto/);
});

test('tablet and desktop tier frames the app slab to the viewport width', () => {
  const block = mediaBlock('(min-width: 768px)');
  const app = ruleIn(block, '.app');
  assert.match(app, /max-width:\s*1180px/);
  assert.match(app, /margin:\s*0 auto/);
});

test('full-screen layers are centred on the same measure as the slab', () => {
  const block = mediaBlock('(min-width: 768px)');
  const layers = ruleIn(block, '.detail, .searchlayer, .screenlayer');
  assert.match(layers, /max-width:\s*1180px/);
  assert.match(layers, /margin-left:\s*auto/);
  assert.match(layers, /margin-right:\s*auto/);
});

test('hero is capped to a banner height on tablet and desktop', () => {
  const block = mediaBlock('(min-width: 768px)');
  const hero = ruleIn(block, '.hero-card img');
  assert.match(hero, /height:\s*clamp\(300px, 46vh, 520px\)/);
});

test('book grid gains columns on tablet and desktop, player and sheets are centred cards', () => {
  const tablet = mediaBlock('(min-width: 768px)');
  assert.match(ruleIn(tablet, '.book-grid'), /grid-template-columns:\s*repeat\(3, 1fr\)/);
  assert.match(ruleIn(tablet, '.nowplaying-card'), /width:\s*min\(600px, 100%\)/);
  assert.match(ruleIn(tablet, '.sheet'), /max-width:\s*600px/);
  const desktop = mediaBlock('(min-width: 1100px)');
  assert.match(ruleIn(desktop, '.book-grid'), /grid-template-columns:\s*repeat\(4, 1fr\)/);
  assert.match(ruleIn(desktop, '.tiles'), /grid-template-columns:\s*repeat\(4, 1fr\)/);
});

test('phone rules are untouched: no min-width tier reaches below 768px', () => {
  assert.ok(!/@media \(min-width: (?!768px|1100px)/.test(css), 'no unexpected min-width breakpoint');
  assert.match(css, /\.book-grid \{[^}]*grid-template-columns:\s*1fr 1fr/);
  assert.match(css, /\.hero-card img \{[^}]*aspect-ratio:\s*4\/3\.4/);
});
