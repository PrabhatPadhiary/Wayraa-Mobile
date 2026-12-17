import * as THREE from 'three';
import { bookColor } from '../components/MemoryPage';
import { toTexture } from './bookTextures';

/**
 * A closed trip book as it stands on the Memories shelf, seen from the
 * front: a slim book whose cover is the trip's art to the edges (white
 * binding down the spine side, drawn into the art), square at the spine
 * and rounded on the open side, with a big soft shadow falling down and to
 * the right behind it.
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

/** A soft rounded-rectangle shadow, as alpha (made in plain JS). */
function shadowTexture() {
  const w = 96;
  const h = 128;
  const px = new Uint8Array(w * h * 4);
  // Solid in the middle, fading out over the outer `soft` of each side.
  const soft = 0.24;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const u = (x + 0.5) / w;
      const v = (y + 0.5) / h;
      const dx = Math.max(soft - u, u - (1 - soft), 0) / soft;
      const dy = Math.max(soft - v, v - (1 - soft), 0) / soft;
      const k = 1 - Math.min(1, Math.sqrt(dx * dx + dy * dy));
      px[(y * w + x) * 4 + 3] = Math.round(k * k * (3 - 2 * k) * 255);
    }
  }
  const t = new THREE.DataTexture(px, w, h, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
let shadowTex = null;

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

  // The shadow: down and to the right, behind the book.
  if (!shadowTex) shadowTex = shadowTexture();
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(W * 1.2, H * 1.12),
    new THREE.MeshBasicMaterial({ map: shadowTex, color: 0x1c2833, transparent: true, opacity: 0.32, depthWrite: false }),
  );
  shadow.position.set(W * 0.13, -H * 0.17, -T - 0.05);
  group.add(shadow);

  group.userData = { tint, coverMat, dressed: false };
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

/** Light for the book's edges (the cover shows its art as drawn). */
export function addLights(scene) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb8c2cc, 1.4));
  const key = new THREE.DirectionalLight(0xffffff, 1.2);
  key.position.set(3, 4, 6);
  scene.add(key);
}
