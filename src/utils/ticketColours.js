/**
 * Each destination's ticket colour (Create trip's ticket and the trip page's
 * pass use the same one): a pastel card colour and a deep "ink" in the same
 * hue for its text and stamps, picked from the place's name so a place
 * always gets the same colour. `back` is a second colour for a ticket peeking
 * out behind.
 */
const PALETTE = [
  { bg: '#F8C49C', ink: '#7A3410' }, // peach
  { bg: '#DCE5B3', ink: '#43521A' }, // sage
  { bg: '#E0DDF7', ink: '#3B3685' }, // lilac
  { bg: '#F5DE7A', ink: '#6E5200' }, // butter
  { bg: '#BEE2DE', ink: '#0F5751' }, // mint
];

export function ticketColours(placeName = '') {
  // "Goa, India" and "goa" are the same place here.
  const seed = String(placeName || '').split(',')[0].trim().toLowerCase();
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) | 0;
  const i = Math.abs(h) % PALETTE.length;
  return { front: PALETTE[i], back: PALETTE[(i + 2) % PALETTE.length] };
}

function mix(a, b, t) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The same ticket at night (dark mode): a deep card in the place's own hue,
 * printed in its pastel. Peach becomes deep brown with peach ink, and so on.
 */
export function nightTicket({ bg, ink }) {
  return { bg: mix(ink, '#0E151B', 0.5), ink: bg };
}
