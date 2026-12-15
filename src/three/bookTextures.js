import * as THREE from 'three';
import { Skia, AlphaType, ColorType, TileMode, BlendMode, BlurStyle } from '@shopify/react-native-skia';
import { Asset } from 'expo-asset';
import { isPlacePhoto, loadPlacePhoto } from '../services/placePhotoStore';
import { bookColor } from '../components/MemoryPage';
import { placeName } from '../components/TripBoardingPass';

/**
 * The pictures on the 3D books (cover, spine, back, endpapers, page edges),
 * drawn with Skia into memory and handed to three.js as raw pixels. Nothing
 * is written to disk: a Google photo on a cover stays in memory, as
 * everywhere else in the app (see placePhotoStore).
 *
 * Pixels are kept per trip while the app is open, so opening a book (its
 * own GL view) doesn't draw them again.
 */

// Cover art at this size (the book's proportions, 1.5 × 2.1).
export const COVER_W = 512;
export const COVER_H = 716;
const SPINE_W = 110;

let fonts = null;
async function loadFonts() {
  if (fonts) return fonts;
  const load = async (mod) => {
    const asset = Asset.fromModule(mod);
    await asset.downloadAsync();
    const data = await Skia.Data.fromURI(asset.localUri || asset.uri);
    return Skia.Typeface.MakeFreeTypeFaceFromData(data);
  };
  const [hand, sans, serif, serifItalic] = await Promise.all([
    load(require('@expo-google-fonts/caveat/700Bold/Caveat_700Bold.ttf')),
    load(require('@expo-google-fonts/poppins/600SemiBold/Poppins_600SemiBold.ttf')),
    load(require('@expo-google-fonts/playfair-display/400Regular/PlayfairDisplay_400Regular.ttf')),
    load(require('@expo-google-fonts/playfair-display/400Regular_Italic/PlayfairDisplay_400Regular_Italic.ttf')),
  ]);
  fonts = { hand, sans, serif, serifItalic };
  return fonts;
}

/** A picture into memory as a Skia image (Google photos via the in-memory store). */
async function loadImage(uri) {
  if (!uri) return null;
  try {
    let data;
    if (isPlacePhoto(uri)) {
      const dataUri = await loadPlacePhoto(uri);
      data = Skia.Data.fromBase64(String(dataUri).split(',')[1] || '');
    } else {
      data = await Skia.Data.fromURI(uri);
    }
    return Skia.Image.MakeImageFromEncoded(data);
  } catch {
    return null;
  }
}

const paint = (color) => {
  const p = Skia.Paint();
  p.setAntiAlias(true);
  if (color) p.setColor(Skia.Color(color));
  return p;
};

/** Draw with `draw(canvas)` on a w × h surface; its pixels, top row first. */
function render(w, h, draw) {
  const surface = Skia.Surface.Make(w, h);
  if (!surface) return null;
  draw(surface.getCanvas());
  surface.flush();
  const image = surface.makeImageSnapshot();
  const pixels = image.readPixels(0, 0, { width: w, height: h, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
  if (!pixels) return null;
  return { pixels: pixels instanceof Uint8Array ? pixels : new Uint8Array(pixels), width: w, height: h };
}

/** Book cloth: the book's colour with a faint woven grain. */
function cloth(canvas, w, h, color) {
  canvas.drawRect(Skia.XYWHRect(0, 0, w, h), paint(color));
  const grain = paint();
  grain.setShader(Skia.Shader.MakeFractalNoise(0.9, 0.08, 2, 7, 0, 0));
  grain.setAlphaf(0.1);
  grain.setBlendMode(BlendMode.Overlay);
  canvas.drawRect(Skia.XYWHRect(0, 0, w, h), grain);
}

/** Text centred on x, shrunk until it fits `maxW`. */
function centeredText(canvas, text, cx, y, typeface, size, maxW, color) {
  let s = size;
  let font = Skia.Font(typeface, s);
  let width = font.measureText(text).width;
  while (width > maxW && s > size * 0.45) {
    s -= 2;
    font = Skia.Font(typeface, s);
    width = font.measureText(text).width;
  }
  canvas.drawText(text, cx - width / 2, y, paint(color), font);
}

const yearOf = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? String(d.getUTCFullYear()) : '';
};

/** Words broken into lines no wider than `maxW` at this font. */
function wrap(text, font, maxW) {
  const lines = [];
  let line = '';
  text.split(/\s+/).filter(Boolean).forEach((word) => {
    const next = line ? `${line} ${word}` : word;
    if (line && font.measureText(next).width > maxW) {
      lines.push(line);
      line = word;
    } else line = next;
  });
  if (line) lines.push(line);
  return lines;
}

/** Text centred on x, with a soft shadow under it so it reads on any photo. */
function softText(canvas, text, cx, y, font, color) {
  const w = font.measureText(text).width;
  const shadow = paint('rgba(0,0,0,0.32)');
  shadow.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 7, true));
  canvas.drawText(text, cx - w / 2, y + 3, shadow, font);
  canvas.drawText(text, cx - w / 2, y, paint(color), font);
}

// The white binding down the spine side of the cover, this wide.
export const BINDING = 56;

function drawCover(canvas, trip, tint, photo, f) {
  const w = COVER_W;
  const h = COVER_H;
  cloth(canvas, w, h, bookColor(tint));
  if (photo) {
    // The photo to the edges (cover-fit), a little darker at the top and
    // bottom for the words.
    const iw = photo.width();
    const ih = photo.height();
    const scale = Math.max(w / iw, h / ih);
    const sw = w / scale;
    const sh = h / scale;
    canvas.drawImageRect(photo, Skia.XYWHRect((iw - sw) / 2, (ih - sh) / 2, sw, sh), Skia.XYWHRect(0, 0, w, h), paint());
    const shade = paint();
    shade.setShader(Skia.Shader.MakeLinearGradient(
      { x: 0, y: 0 }, { x: 0, y: h },
      [Skia.Color('rgba(0,0,0,0.38)'), Skia.Color('rgba(0,0,0,0)'), Skia.Color('rgba(0,0,0,0)'), Skia.Color('rgba(0,0,0,0.3)')],
      [0, 0.4, 0.72, 1], TileMode.Clamp,
    ));
    canvas.drawRect(Skia.XYWHRect(0, 0, w, h), shade);
  }
  const mid = BINDING + (w - BINDING) / 2;
  const room = w - BINDING - 70;
  // A small italic line, the name large in serif, centred near the top.
  const place = placeName(trip) || '';
  const kicker = place && place.toLowerCase() !== (trip.name || '').toLowerCase() ? `Memories of ${place}` : 'Memories of';
  softText(canvas, kicker, mid, 92, Skia.Font(f.serifItalic, 26), 'rgba(255,255,255,0.92)');
  let size = 78;
  let font = Skia.Font(f.serif, size);
  let lines = wrap(trip.name || '', font, room);
  while ((lines.length > 2 || lines.some((l) => font.measureText(l).width > room)) && size > 40) {
    size -= 4;
    font = Skia.Font(f.serif, size);
    lines = wrap(trip.name || '', font, room);
  }
  lines.slice(0, 2).forEach((line, i) => softText(canvas, line, mid, 112 + size * (0.95 + i * 1.08), font, '#FFFFFF'));
  // The dates at the foot, in italic.
  const year = yearOf(trip.startDate);
  const when = [trip.startDate ? shortDates(trip) : null, year].filter(Boolean).join(' ');
  if (when) softText(canvas, when, mid, h - 56, Skia.Font(f.serifItalic, 26), 'rgba(255,255,255,0.92)');

  // The binding: a white strip down the spine side with a soft crease,
  // and a faint shadow where it meets the cover.
  canvas.drawRect(Skia.XYWHRect(0, 0, BINDING, h), paint('#F6F5F1'));
  const band = (x, width, colors) => {
    const p = paint();
    p.setShader(Skia.Shader.MakeLinearGradient({ x, y: 0 }, { x: x + width, y: 0 }, colors.map((c) => Skia.Color(c)), null, TileMode.Clamp));
    canvas.drawRect(Skia.XYWHRect(x, 0, width, h), p);
  };
  band(0, 14, ['rgba(0,0,0,0.10)', 'rgba(0,0,0,0)']);
  band(BINDING - 18, 10, ['rgba(0,0,0,0)', 'rgba(0,0,0,0.09)']);
  band(BINDING - 8, 8, ['rgba(255,255,255,0)', 'rgba(255,255,255,0.9)']);
  band(BINDING, 16, ['rgba(0,0,0,0.22)', 'rgba(0,0,0,0)']);
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "28 Nov – 2 Dec" from a trip's dates. */
function shortDates(trip) {
  const s = new Date(trip.startDate);
  if (Number.isNaN(s.getTime())) return '';
  const e = trip.endDate ? new Date(trip.endDate) : null;
  const one = (d) => `${d.getUTCDate()} ${SHORT_MONTHS[d.getUTCMonth()]}`;
  if (!e || Number.isNaN(e.getTime())) return one(s);
  return s.getUTCMonth() === e.getUTCMonth() ? `${s.getUTCDate()}–${one(e)}` : `${one(s)} – ${one(e)}`;
}

function drawSpine(canvas, trip, tint, f) {
  const w = SPINE_W;
  const h = COVER_H;
  cloth(canvas, w, h, bookColor(tint));
  const band = paint('rgba(255,255,255,0.35)');
  canvas.drawRect(Skia.XYWHRect(0, 46, w, 6), band);
  canvas.drawRect(Skia.XYWHRect(0, h - 52, w, 6), band);
  // The title runs up the spine, bottom to top.
  canvas.save();
  canvas.translate(w / 2 + 18, h / 2);
  canvas.rotate(-90, 0, 0);
  centeredText(canvas, trip.name || '', 0, 0, f.hand, 64, h - 160, '#FFFFFF');
  canvas.restore();
}

function drawBack(canvas, tint, f) {
  cloth(canvas, COVER_W, COVER_H, bookColor(tint));
  centeredText(canvas, 'Wayraa', COVER_W / 2, COVER_H - 70, f.hand, 52, COVER_W, 'rgba(255,255,255,0.7)');
}

function drawEndpaper(canvas, tint) {
  canvas.drawRect(Skia.XYWHRect(0, 0, COVER_W, COVER_H), paint('#EEF2F4'));
  const dot = paint(bookColor(tint));
  dot.setAlphaf(0.35);
  for (let y = 24, row = 0; y < COVER_H; y += 40, row += 1) {
    for (let x = row % 2 ? 24 : 44; x < COVER_W; x += 40) canvas.drawCircle(x, y, 4, dot);
  }
}

function drawPaper(canvas) {
  canvas.drawRect(Skia.XYWHRect(0, 0, COVER_W, COVER_H), paint('#FBFCFC'));
  const grain = paint();
  grain.setShader(Skia.Shader.MakeFractalNoise(0.6, 0.6, 2, 3, 0, 0));
  grain.setAlphaf(0.05);
  canvas.drawRect(Skia.XYWHRect(0, 0, COVER_W, COVER_H), grain);
  // A soft shadow down the spine side.
  const fold = paint();
  fold.setShader(Skia.Shader.MakeLinearGradient(
    { x: 0, y: 0 }, { x: 60, y: 0 },
    [Skia.Color('rgba(28,40,51,0.2)'), Skia.Color('rgba(28,40,51,0)')],
    null, TileMode.Clamp,
  ));
  canvas.drawRect(Skia.XYWHRect(0, 0, 60, COVER_H), fold);
}

/** Stacked page edges: fine light and dark lines, made in plain JS. */
function edgePixels() {
  const w = 4;
  const h = 128;
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    const v = y % 4 === 0 ? 206 : y % 4 === 2 ? 236 : 246;
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      px[i] = v; px[i + 1] = v + 3; px[i + 2] = v + 6; px[i + 3] = 255;
    }
  }
  return { pixels: px, width: w, height: h };
}

/** A soft round shadow for under a book, made in plain JS. */
function blobPixels() {
  const n = 64;
  const px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      const dx = (x - n / 2 + 0.5) / (n / 2);
      const dy = (y - n / 2 + 0.5) / (n / 2);
      const r = Math.sqrt(dx * dx + dy * dy);
      const a = Math.max(0, 1 - r) ** 1.8;
      const i = (y * n + x) * 4;
      px[i] = 0; px[i + 1] = 0; px[i + 2] = 0; px[i + 3] = Math.round(a * 150);
    }
  }
  return { pixels: px, width: n, height: n };
}

/** Raw pixels as a three.js texture (top row first, so flipped on upload). */
export function toTexture(art, { repeat = false, srgb = true } = {}) {
  if (!art) return null;
  const tex = new THREE.DataTexture(art.pixels, art.width, art.height, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.flipY = true;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

const cache = new Map(); // `${tripId}:${tint}:${photo}` -> Promise<art>
let shared = null;

/** Art every book uses: page edges, paper, the shadow blob. */
export function sharedArt() {
  if (!shared) {
    shared = {
      edges: edgePixels(),
      blob: blobPixels(),
      paper: render(COVER_W, COVER_H, drawPaper),
    };
  }
  return shared;
}

/**
 * One trip's book art: { cover, spine, back, endpaper } as raw pixels.
 * `photoUri` is the cover photo (a story photo, or the trip's Google cover).
 */
export function bookArt(trip, tint, photoUri) {
  const key = `${trip.id}:${tint}:${photoUri || ''}:${trip.name}`;
  if (!cache.has(key)) {
    cache.set(key, (async () => {
      const [f, photo] = await Promise.all([loadFonts(), loadImage(photoUri)]);
      return {
        cover: render(COVER_W, COVER_H, (c) => drawCover(c, trip, tint, photo, f)),
        spine: render(SPINE_W, COVER_H, (c) => drawSpine(c, trip, tint, f)),
        back: render(COVER_W, COVER_H, (c) => drawBack(c, tint, f)),
        endpaper: render(COVER_W, COVER_H, (c) => drawEndpaper(c, tint)),
      };
    })().catch((e) => {
      cache.delete(key);
      throw e;
    }));
  }
  return cache.get(key);
}

/** Forget every book's art (memory only; it's drawn again when needed). */
export function forgetBookArt() {
  cache.clear();
}
