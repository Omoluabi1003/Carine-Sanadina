const { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { basename, extname, join } = require('node:path');

const root = process.cwd();
const dist = join(root, 'dist');
const publicDir = join(root, 'public');

const hashedAssetName = (filename, contents) => {
  const extension = extname(filename);
  const base = basename(filename, extension);
  const hash = createHash('sha256').update(contents).digest('hex').slice(0, 12);

  return `${base}.${hash}${extension}`;
};

const replaceAppShellAssetReferences = (contents, assetMap) => Object.entries(assetMap).reduce(
  (nextContents, [sourceName, hashedName]) => nextContents
    .replaceAll(`href="${sourceName}"`, `href="${hashedName}"`)
    .replaceAll(`src="${sourceName}"`, `src="${hashedName}"`)
    .replaceAll(`href="../${sourceName}"`, `href="../${hashedName}"`)
    .replaceAll(`src="../${sourceName}"`, `src="../${hashedName}"`)
    .replaceAll(`'./${sourceName}'`, `'./${hashedName}'`),
  contents
);

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

const appShellAssets = ['styles.css', 'content-reflections.js', 'script.js', 'content-platform.js', 'splash.css', 'splash.js', 'app.css', 'app.js'];
const assetMap = {};

for (const file of appShellAssets) {
  const contents = readFileSync(join(root, file));
  const outputName = hashedAssetName(file, contents);
  assetMap[file] = outputName;
  writeFileSync(join(dist, outputName), contents);
}

for (const file of ['index.html', 'offline.html']) {
  const contents = readFileSync(join(root, file), 'utf8');
  writeFileSync(join(dist, file), replaceAppShellAssetReferences(contents, assetMap));
}

/* Ground-up app client (app/): the app is the site's front door.
 * Its assets are hashed like the shell assets and its entry document is
 * emitted as dist/index.html, replacing the classic website at the root.
 * The classic website document is still emitted, as dist/classic.html, so
 * nothing is lost; it simply stops being what visitors land on. */
const appClientAssets = ['client.css', 'data.js', 'client.js'];
const appAssetMap = {};

for (const file of appClientAssets) {
  const contents = readFileSync(join(root, 'app', file));
  const outputName = hashedAssetName(file, contents);
  appAssetMap[file] = outputName;
  writeFileSync(join(dist, outputName), contents);
}

const appIndexContents = readFileSync(join(root, 'app', 'index.html'), 'utf8');
writeFileSync(join(dist, 'index.html'), replaceAppShellAssetReferences(appIndexContents, appAssetMap));

const classicContents = readFileSync(join(root, 'index.html'), 'utf8');
writeFileSync(join(dist, 'classic.html'), replaceAppShellAssetReferences(classicContents, assetMap));

for (const file of ['manifest.json', 'sw.js']) {
  const contents = readFileSync(join(root, file), 'utf8');
  if (file === 'sw.js') {
    /* F17: the service worker precaches the ground-up app's hashed assets
     * alongside the classic shell's, and its cache version is derived from
     * the app build hash so every app deploy busts the cache exactly once. */
    let swContents = replaceAppShellAssetReferences(contents, assetMap);
    swContents = replaceAppShellAssetReferences(swContents, appAssetMap);
    const appHashMatch = appAssetMap['client.js'].match(/\.([a-f0-9]{12})\./);
    const appHash = appHashMatch ? appHashMatch[1] : 'dev';
    swContents = swContents.replace(
      /const APP_VERSION = '[^']*';/,
      `const APP_VERSION = 'carine-app-${appHash}';`
    );
    swContents = swContents.replace(
      "'./manifest.json',",
      `'./manifest.json',\n  './${appAssetMap['client.css']}',\n  './${appAssetMap['data.js']}',\n  './${appAssetMap['client.js']}',`
    );
    writeFileSync(join(dist, file), swContents);
    continue;
  }
  writeFileSync(join(dist, file), replaceAppShellAssetReferences(contents, assetMap));
}

/* dear-me-audiobook.html is the Dear Me audiobook share page: a static
 * page whose Open Graph and Twitter meta tags give a shared link a
 * visual card (the 3-D cover, title and description). It is copied
 * as-is, like the sitemap and robots files, so its meta tags reach
 * dist untouched. */
for (const file of ['sitemap.xml', 'robots.txt', 'dear-me-audiobook.html']) {
  const sourceFile = join(root, file);

  if (existsSync(sourceFile)) {
    cpSync(sourceFile, join(dist, file));
  }
}

const copyStaticDirectory = (relativeDirectory) => {
  const sourceDirectory = join(root, relativeDirectory);

  if (!existsSync(sourceDirectory) || !statSync(sourceDirectory).isDirectory()) {
    return;
  }

  cpSync(sourceDirectory, join(dist, relativeDirectory), { recursive: true });
};

const staticRootAssets = [
  'CS logo.png',
  'Carine Sanadina.webp',
  '0F2574B3-8BD8-42CF-B229-3CA96FA94214.webp',
  /* Tablet/desktop Home hero elements, extracted from the poster PNG
   * by scripts/extract-hero-desktop.py: her whole seated portrait and
   * the Carine Sanadina wordmark, composed for the wide hero frame. */
  'hero-desktop-portrait.webp',
  'hero-desktop-wordmark.webp',
  'Consolation Cover.webp',
  'D60D546C-83C3-401A-8C56-3B48FD5022E0.webp',
  'La Gentillesse.webp',
  'Wonderful cover.webp',
  '4B4AE259-EC5A-46A2-BB9A-355667A3C23C.webp',
  '00243680-B36E-4587-8623-9AEFD1896D1A.webp',
  'Halleluyah Cover.webp',
  'Hosanna.jpg',
  'Matondo.jpeg',
  'Work On Me.jpeg',
  'Work On Me.mp3',
  'carine-splash.mp4',
  'carine-splash-poster.jpg',
  /* Blocker B: the app streams nothing from raw.githubusercontent.com —
   * every track MP3 and cover ships in dist. The ten MP3s total
   * 50,832,451 bytes (~48.5 MiB) of added static weight; each file is
   * ~3–6 MB, cached by the service worker's media rules after first play. */
  'Consolation.mp3',
  'La Gentillesse.mp3',
  'Wonderful.mp3',
  'Womanifesto (1).mp3',
  'Paranoi\u0308a Perse\u0301cutive.mp3',
  'Reason.mp3',
  'Hallelujah.mp3',
  'Hosanna.mp3',
  'Matondo.mp3',
  '049325d2-9ac2-4808-ab0f-289f958847c8.jpeg',
  'd8dc62f7-2580-4ea4-849c-3ed6fbd94641.jpeg',
  '5c02f64d-5d18-4456-b8bf-3102a751bc86.jpeg',
  'f1b44262-8401-4cb3-a995-08788a969a55.jpeg',
  '0F2574B3-8BD8-42CF-B229-3CA96FA94214.png',
  /* Dear Me audiobook pre-release: the Dear Me cover (the 3-D book
   * version of the seedling artwork that Paul asked for) plus the
   * six finished chapters
   * (Introduction, Chapters One, Two, Three, Four and Five). Like the
   * dove photograph below, these binaries travel through the repo's
   * text-only push route as base64 text (Dear-Me-*.b64, split into
   * .partN files of about 3.5 MB because each push has a size ceiling)
   * and are decoded into dist
   * after this copy step. If a real file is ever uploaded to the repo
   * root, this copy wins and the decode is skipped. When the
   * Conclusion lands, the audiobook alone will add roughly 100 MB of
   * static weight to the deployment.
   * Flagged in the PR for Paul: Vercel serves the dist as static
   * files, so the size is a download cost on first play, not a build
   * cost, but the total is worth knowing. */
  'Dear-Me-Cover.png',
  'Dear-Me-Cover.webp',
  'Dear-Me-Introduction.mp3',
  'Dear-Me-Chapter-One-The-Parent-I-Became.mp3',
  'Dear-Me-Chapter-Two-When-Correction-Becomes-Abuse.mp3',
  'Dear-Me-Chapter-Three-How-Parents-Shape-Sibling-Relationships.mp3',
  'Dear-Me-Chapter-Four-Making-Home-a-Safe-Place.mp3',
  'Dear-Me-Chapter-Five-When-Children-Carry-Adult-Responsibilities.mp3'
];

for (const file of staticRootAssets) {
  const sourceFile = join(root, file);

  if (existsSync(sourceFile) && statSync(sourceFile).isFile()) {
    cpSync(sourceFile, join(dist, file));
  }
}

/* The wide hero elements (data.js profile.portraitWide and
 * profile.wordmarkWide). Like the dove photograph below, these
 * binaries travel through the repo's text-only push route as base64
 * text and are decoded into dist here; a real file copied by the
 * staticRootAssets step above always wins and skips the decode. */
for (const file of ['hero-desktop-portrait.webp', 'hero-desktop-wordmark.webp']) {
  const heroDistFile = join(dist, file);
  if (!existsSync(heroDistFile)) {
    const heroB64File = join(root, file + '.b64');
    if (existsSync(heroB64File)) {
      writeFileSync(heroDistFile, Buffer.from(readFileSync(heroB64File, 'utf8').replace(/\s+/g, ''), 'base64'));
    }
  }
}

/* The real dove photograph (data.js SIG.dove.image, '../carine-dove.webp').
 * The repo's push route is text-only, so the binary ships as base64 text in
 * carine-dove.webp.b64 and is decoded into dist here. If a real
 * carine-dove.webp is ever uploaded to the repo root, the staticRootAssets
 * copy above wins and this decode is skipped. */
const doveDistFile = join(dist, 'carine-dove.webp');
if (!existsSync(doveDistFile)) {
  const doveB64File = join(root, 'carine-dove.webp.b64');
  if (existsSync(doveB64File)) {
    writeFileSync(doveDistFile, Buffer.from(readFileSync(doveB64File, 'utf8').replace(/\s+/g, ''), 'base64'));
  }
}

/* The Dear Me audiobook binaries, decoded from their base64 text form
 * (see the staticRootAssets note above). A single .b64 file, or a run
 * of .b64.part1, .part2, ... files joined in order, both decode the
 * same way; a real file already copied into dist always wins. */
const dearMeAssets = [
  'Dear-Me-Cover.png',
  'Dear-Me-Cover.webp',
  'Dear-Me-Introduction.mp3',
  'Dear-Me-Chapter-One-The-Parent-I-Became.mp3',
  'Dear-Me-Chapter-Two-When-Correction-Becomes-Abuse.mp3',
  'Dear-Me-Chapter-Three-How-Parents-Shape-Sibling-Relationships.mp3',
  'Dear-Me-Chapter-Four-Making-Home-a-Safe-Place.mp3',
  'Dear-Me-Chapter-Five-When-Children-Carry-Adult-Responsibilities.mp3'
];

for (const file of dearMeAssets) {
  const distFile = join(dist, file);
  if (existsSync(distFile)) continue;
  const single = join(root, file + '.b64');
  let encoded = '';
  if (existsSync(single)) {
    encoded = readFileSync(single, 'utf8');
  } else {
    const parts = readdirSync(root)
      .filter((name) => name.startsWith(file + '.b64.part'))
      .sort((a, b) => Number(a.split('.part')[1]) - Number(b.split('.part')[1]));
    if (!parts.length) continue;
    encoded = parts.map((name) => readFileSync(join(root, name), 'utf8')).join('');
  }
  writeFileSync(distFile, Buffer.from(encoded.replace(/\s+/g, ''), 'base64'));
}

copyStaticDirectory('legal');
copyStaticDirectory('lyrics');

const legalIndex = join(dist, 'legal', 'index.html');
if (existsSync(legalIndex)) {
  const contents = readFileSync(legalIndex, 'utf8');
  writeFileSync(legalIndex, replaceAppShellAssetReferences(contents, assetMap));
}

if (existsSync(publicDir)) {
  cpSync(publicDir, dist, { recursive: true });
}

console.log('Static site built in dist/');
console.log(`Hashed app shell assets: ${Object.entries(assetMap).map(([source, output]) => `${source} -> ${output}`).join(', ')}`);

require('./audio-analysis').generate(root, dist);

// The cinematic hand is bundled in public/assets and copied above.
