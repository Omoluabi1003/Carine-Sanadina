#!/usr/bin/env python3
"""Extract the tablet/desktop Home hero elements from the poster.

Paul's verdict on the PR #251 fix (2026-12-31): fitting the tall poster
into the wide hero banner with a blurred fill "looks very unprofessional"
and the image "does not fit the concept on desktop". The cure is a hero
composed for the wide frame: Carine's seated portrait on one side, the
poster's "Carine Sanadina" wordmark rebuilt on the other.

Both elements are real pixels lifted from the poster file itself
(0F2574B3-8BD8-42CF-B229-3CA96FA94214.png, 1086x1448, the full-resolution
source of the 810x1080 webp the phone hero uses). No imagery is
generated and her face is never redrawn; the only repairs are in the
poster's own navy background, where the poster's overlapping artwork
(the script tail beside her hat, the ghost portrait behind the
wordmark) would otherwise leave torn fragments inside a rectangular
crop. Edge fades melt each element into the hero's navy ground, which
is sampled from the poster.

Outputs (repo root, shipped to dist via scripts/build.js):
  hero-desktop-portrait.webp  786x1113  her whole seated portrait
  hero-desktop-wordmark.webp  870x485   the Carine Sanadina wordmark
"""
import numpy as np
from PIL import Image, ImageFilter

SRC = '0F2574B3-8BD8-42CF-B229-3CA96FA94214.png'


def smoothstep(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def ghost_fade(a, region, strength=0.98):
    """Fade the poster's ghost portrait (the blue-monochrome face the
    poster composites behind Carine) inside `region` (x0, y0, x1, y1
    in crop coordinates). Ghost pixels are the only ones in the poster
    with that washed blue tint: blue well above red, red lifted well
    above the navy ground, and low warmth. Her hat is far more
    saturated, her skin is warm, the chair is far darker, so the rule
    leaves every real part of her untouched."""
    x0, y0, x1, y1 = region
    sub = a[y0:y1, x0:x1]
    r, g, b = sub[..., 0], sub[..., 1], sub[..., 2]
    # Sampled from the poster: ghost pixels sit at (5-52, 27-74,
    # 65-126) — blue above green by 28-58, green above red by 12-45.
    # Her hat is far more saturated (blue above green by 65+), her
    # skin is warm, the chair is near-black; only the poster's plain
    # navy shares the rule, and fading that is harmless.
    mask = ((b - r > 40) & (g - r > 12) & (g - r < 45) &
            (r < 90) & (b < 175) & (b - g > 28) & (b - g < 58)).astype(np.float64)
    soft = np.asarray(Image.fromarray((mask * 255).astype(np.uint8))
                      .filter(ImageFilter.GaussianBlur(10)), dtype=np.float64) / 255.0
    return 1.0 - strength * soft


def save_webp(rgba, path):
    Image.fromarray(rgba, 'RGBA').save(path, 'WEBP', quality=90, method=6)
    print(path, rgba.shape[1], 'x', rgba.shape[0])


def portrait(poster):
    # Her whole seated figure: hat, face, outfit, chair, to the poster's
    # bottom edge. Crop in poster coordinates.
    crop = poster.crop((300, 335, 1086, 1448)).convert('RGB')
    a = np.asarray(crop).astype(np.float64)
    h, w, _ = a.shape
    Y, X = np.mgrid[0:h, 0:w]

    # Repair: the poster's gold script tail and flourish sweep cross the
    # crop's top-left (poster x 300-570, y 335-455) on plain navy. That
    # zone holds no part of Carine (her hat brim starts at poster
    # x ~445, y ~490), so refill it with the per-row navy sampled from
    # the clean background strip just right of the strokes (crop
    # x 300-390), ignoring the gold/white stroke pixels themselves,
    # then feather the patch out before the hat and chair begin.
    fill = np.zeros((h, w, 3))
    for y in range(h):
        row = a[y, 300:390]
        keep = row[(row.sum(axis=1) < 260) & (row[:, 2] > row[:, 0])]
        fill[y, :, :] = keep.mean(axis=0) if len(keep) else (14, 26, 56)
    m = np.minimum(smoothstep((285 - X) / 45), smoothstep((135 - Y) / 35))
    m = np.where((X < 300) & (Y < 150), m, 0.0)
    a = a * (1 - m[..., None]) + fill * m[..., None]

    # Second repair: the script's letter bottoms cross the top strip
    # right of the flourish (crop x 185-330, y 0-70, poster x 485-630),
    # again on plain navy and clear of her hat (which starts at poster
    # y ~455 there). Refill from the dark navy strip at crop x 345-430.
    fill2 = np.zeros((h, w, 3))
    for y in range(70):
        strip = a[y, 345:430]
        fill2[y, :, :] = np.median(strip, axis=0)
    m2 = np.minimum(smoothstep((335 - X) / 30), smoothstep((75 - Y) / 25))
    m2 = np.where((X > 175) & (X < 345) & (Y < 80), m2, 0.0)
    a = a * (1 - m2[..., None]) + fill2 * m2[..., None]

    # Third repair: letter fragments (the foot of the wordmark's final
    # "e") cross the top strip at crop x 455-655, y 0-58 (poster
    # x 755-955). Her hat's top arc stays below y 60 there, so the
    # strip can be refilled with the dark navy at crop x 660-740.
    fill3 = np.zeros((h, w, 3))
    for y in range(58):
        fill3[y, :, :] = np.median(a[y, 660:740], axis=0)
    m3 = np.minimum(smoothstep((660 - X) / 25), smoothstep((58 - Y) / 18))
    m3 = np.where((X > 445) & (X < 665) & (Y < 62), m3, 0.0)
    a = a * (1 - m3[..., None]) + fill3 * m3[..., None]

    alpha = np.full((h, w), 255.0)
    # The ghost portrait fills the crop's top-right (poster x 790+,
    # y 335-625) behind her hat; fade it by its tint, never by place,
    # so the hat in front of it keeps every pixel.
    alpha[0:310, 470:w] *= ghost_fade(a, (470, 0, w, 310))
    # The ghost's silver earring survives the tint rule (it is bright),
    # so the element's right edge also melts through the top half;
    # below that the chair's gold arm must stay solid.
    edge = 0.3 + 0.7 * smoothstep((w - X) / 70)
    alpha *= np.where(Y < 340, edge, 1.0)
    # Left edge melts into the hero ground (chair and navy only).
    alpha *= smoothstep(X / 95)
    # A breath of fade at the foot so the element sits on the ground.
    alpha *= 0.25 + 0.75 * smoothstep((h - Y) / 30)
    rgba = np.dstack([a, alpha]).astype(np.uint8)
    save_webp(rgba, 'hero-desktop-portrait.webp')


def wordmark(poster):
    # The full wordmark: crown, "Carine", the gold "Sanadina" script and
    # its flourish. Crop in poster coordinates.
    crop = poster.crop((35, 35, 905, 520)).convert('RGB')
    a = np.asarray(crop).astype(np.float64)
    h, w, _ = a.shape
    Y, X = np.mgrid[0:h, 0:w]

    # Unify the crop's own navy with the hero ground: background pixels
    # (dark, blue-dominant; never the white letters, the gold, or her
    # hat) are pulled 92% toward the same vertical navy gradient the
    # hero wears (client.css: #101d3e -> #0a1730 -> #060d24), so the
    # element's rectangle disappears into the ground and only its
    # lettering reads. A breath of the poster's light rays survives,
    # softened, inside the element.
    ground = np.zeros((h, w, 3))
    t = (Y / h)[..., None]
    ground[:] = (np.array([16.0, 29.0, 62.0]) * (1 - t) +
                 np.array([7.0, 14.0, 33.0]) * t)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    bg = ((b > r) & (r < 105) & (b < 150) & (r - b < 8)).astype(np.float64)
    bg = np.asarray(Image.fromarray((bg * 255).astype(np.uint8))
                    .filter(ImageFilter.GaussianBlur(6)), dtype=np.float64) / 255.0
    a = a * (1 - 0.92 * bg[..., None]) + ground * (0.92 * bg[..., None])

    alpha = np.full((h, w), 255.0)
    # The ghost portrait stands behind the wordmark's right side; fade
    # it by its tint, then melt the whole right edge out.
    alpha[:, 600:w] *= ghost_fade(a, (600, 0, w, h))
    alpha *= smoothstep((880 - X) / 100)
    # Bottom: a diagonal fade. On the left it only kisses the script's
    # flourish tail; toward the right it rises to melt the top of her
    # hat, which the poster composites under the wordmark, so no cut
    # dome is left floating under the script.
    start = 460 - 150 * smoothstep((X - 430) / 475)
    alpha *= smoothstep((start - Y) / 70)
    # Top and left keep a whisper of fade so nothing ends on a hard line.
    alpha *= 0.15 + 0.85 * smoothstep(Y / 30)
    alpha *= 0.15 + 0.85 * smoothstep(X / 30)
    rgba = np.dstack([a, alpha]).astype(np.uint8)
    save_webp(rgba, 'hero-desktop-wordmark.webp')


if __name__ == '__main__':
    poster = Image.open(SRC).convert('RGB')
    portrait(poster)
    wordmark(poster)
