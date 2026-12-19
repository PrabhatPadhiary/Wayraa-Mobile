import * as THREE from 'three';
import { bookColor } from '../components/MemoryPage';
import { toTexture } from './bookTextures';

/**
 * A closed trip book as it stands on the Memories shelf, seen from the
 * front: a slim book whose cover is the trip's art to the edges (white
 * binding down the spine side, drawn into the art), square at the spine
 * and rounded on the open side. Its shadow has the book's own shape: a crisp
 * one close behind it, down and to the right, over a faint soft one.
 *
 * Units: 1.5 wide, 2.1 tall, the front cover on the z = 0 plane facing +z,
 * the spine on the left (-x). Built plain (book cloth) so it shows at
 * once; `dressBook` puts the trip's art on it when that's drawn.
 */
export const BOOK = { W: 1.5, H: 2.1, T: 0.14, R: 0.1 };

/** The book's outline: square corners at the spine, round ones at the fore edge. */
function outline() {
  const { W, H, R } = BOOK;
  const x0 = -W / 2;
  const x1 = W / 2;
  const y0 = -H / 2;
  const y1 = H / 2;
  const s = new THREE.Shape();
  s.moveTo(x0, y0);
  s.lineTo(x1 - R, y0);
  s.quadraticCurveTo(x1, y0, x1, y0 + R);
  s.lineTo(x1, y1 - R);
  s.quadraticCurveTo(x1, y1, x1 - R, y1);
  s.lineTo(x0, y1);
  s.lineTo(x0, y0);
  return s;
}

/**
 * The book's shape as a shadow, as alpha (made in plain JS): square
 * corners at the spine, round ones at the fore edge, like the book.
 * `blur` (book units) is how soft its edge is; the picture covers the book
 * plus `pad` all round, so the blur has room.
 */
function shadowTexture(blur, pad) {
  const { W, H, R } = BOOK;
  const fw = W + pad * 2;
  const fh = H + pad * 2;
  // Enough pixels that a short blur still looks smooth.
  const w = 256;
  const h = Math.round((w * fh) / fw);
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      // Where this pixel is on the book (book units, middle at 0).
      const bx = ((x + 0.5) / w) * fw - fw / 2;
      const by = ((y + 0.5) / h) * fh - fh / 2;
      // How far outside the book's outline (negative inside).
      const r = bx > 0 ? R : 0;
      const qx = Math.abs(bx) - W / 2 + r;
      const qy = Math.abs(by) - H / 2 + r;
      const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
      // Full just inside the edge, gone `blur` outside it.
      const k = Math.min(1, Math.max(0, (blur - d) / (blur * 1.5)));
      px[(y * w + x) * 4 + 3] = Math.round(k * k * (3 - 2 * k) * 255);
    }
  }
  const tex = new THREE.DataTexture(px, w, h, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return { tex, width: fw, height: fh };
}
// Made once, shared by every book: a crisp close shadow and a soft wide one.
let shadows = null;
function shadowArt() {
  if (!shadows) shadows = { crisp: shadowTexture(0.045, 0.1), soft: shadowTexture(0.3, 0.45) };
  return shadows;
}

export function makeBook(tint) {
  const { W, H, T } = BOOK;
  const color = new THREE.Color(bookColor(tint));
  const group = new THREE.Group();

  const geometry = new THREE.ExtrudeGeometry(outline(), { depth: T, bevelEnabled: false, curveSegments: 6 });
  geometry.translate(0, 0, -T);
  // The art spans the whole front: UVs from the outline's box.
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  for (let i = 0; i < pos.count; i += 1) uv.setXY(i, (pos.getX(i) + W / 2) / W, (pos.getY(i) + H / 2) / H);
  uv.needsUpdate = true;
  // Group 0: the front and back faces (the art, shown as drawn), group 1:
  // the edges (pages, lit).
  const coverMat = new THREE.MeshBasicMaterial({ color });
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0xf3f1ec, roughness: 0.9 });
  const book = new THREE.Mesh(geometry, [coverMat, edgeMat]);
  group.add(book);

  // The shadow, in the book's shape, behind it: a faint soft one further
  // down, and a crisp one just down and to the right of the book's edge.
  const art = shadowArt();
  const layer = (s, opacity, dx, dy, z, colour = 0x1c2833) => {
    const mat = new THREE.MeshBasicMaterial({ map: s.tex, color: colour, transparent: true, opacity, depthWrite: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(s.width, s.height), mat);
    m.position.set(dx, dy, z);
    group.add(m);
    return mat;
  };
  // Dark mode only: a faint cool glow around the book, behind its shadow,
  // so the dark shadow has something lighter to fall on (see setBookNight).
  const glow = layer(art.soft, 0, -0.02, 0.03, -T - 0.09, 0x9db2c5);
  const soft = layer(art.soft, 0.16, 0.07, -0.14, -T - 0.07);
  const crisp = layer(art.crisp, 0.34, 0.05, -0.07, -T - 0.05);

  group.userData = { tint, coverMat, dressed: false, shade: { glow, soft, crisp } };
  return { group, hit: [book] };
}

/**
 * Put a trip's art (from bookArt) on a book made by makeBook. Called again
 * when the cover photo changes (the trip's stories load after the shelf):
 * the old cover is swapped out and freed.
 */
export function dressBook(group, art) {
  const u = group.userData;
  if (!art?.cover) return;
  const tex = toTexture(art.cover);
  if (!tex) return;
  const old = u.coverMat.map;
  u.coverMat.map = tex;
  u.coverMat.color.set(0xffffff);
  u.coverMat.needsUpdate = true;
  u.dressed = true;
  if (old && old !== tex) old.dispose();
}

/**
 * Take a book's art off again (plain book cloth), freeing its picture: for
 * books far along the shelf, so a long shelf doesn't keep every cover it
 * has shown. dressBook puts it back when the book comes near again.
 */
export function undressBook(group) {
  const u = group.userData;
  if (!u.dressed) return;
  const old = u.coverMat.map;
  u.coverMat.map = null;
  u.coverMat.color.set(bookColor(u.tint));
  u.coverMat.needsUpdate = true;
  u.dressed = false;
  old?.dispose();
}

/** Light for the book's edges (the cover shows its art as drawn). */
/**
 * Light or dark page: on the dark page the slate shadow vanished, so the
 * books looked flat. At night the shadow is black and stronger, over a
 * faint glow, and the books lift off the page again.
 */
export function setBookNight(group, dark) {
  const sh = group.userData.shade;
  if (!sh) return;
  sh.soft.color.set(dark ? 0x000000 : 0x1c2833);
  sh.soft.opacity = dark ? 0.6 : 0.16;
  sh.crisp.color.set(dark ? 0x000000 : 0x1c2833);
  sh.crisp.opacity = dark ? 0.8 : 0.34;
  sh.glow.opacity = dark ? 0.14 : 0;
}

export function addLights(scene) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb8c2cc, 1.4));
  const key = new THREE.DirectionalLight(0xffffff, 1.2);
  key.position.set(3, 4, 6);
  scene.add(key);
}
