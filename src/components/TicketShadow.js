import React, { memo } from 'react';
import { Platform } from 'react-native';
import Svg, { G, Path } from 'react-native-svg';

const RINGS = 6; // strokes per layer: more is smoother, and costlier

/**
 * Android only: a ticket's shadow in its own shape, notches included.
 * Android's box shadow stops at the card's rectangle, so the notches stayed
 * the bare page while the page around them was shaded: light half circles.
 * Here each shadow layer is the outline stroked a few times, wider and
 * fainter, so the shade fades out from the edge like a blur (no SVG filters:
 * slow in a scrolling list), and falls into the notches too.
 *
 * Put it first inside the view the card sits at the top-left of (it draws
 * past that view's edges).
 *
 * @param {string} d       the ticket's outline (ticketPath)
 * @param {number} w
 * @param {number} h
 * @param {Array<{ y: number, blur: number, alpha: number }>} layers
 * @param {string} [color]
 */
function TicketShadow({ d, w, h, layers, color = '#1C2833' }) {
  if (Platform.OS !== 'android' || !d || !w || !h) return null;
  const pad = Math.ceil(Math.max(...layers.map((l) => l.blur + Math.abs(l.y))));
  return (
    <Svg
      width={w + pad * 2}
      height={h + pad * 2}
      style={{ position: 'absolute', left: -pad, top: -pad }}
      pointerEvents="none"
    >
      {layers.map(({ y, blur, alpha }, li) => {
        // Equal faint rings, so the shade falls off from the edge outwards.
        const each = 1 - (1 - alpha * 0.7) ** (1 / RINGS);
        return (
          <G key={li} transform={`translate(${pad} ${pad + y})`}>
            {Array.from({ length: RINGS }).map((_, i) => (
              <Path
                key={i}
                d={d}
                fill="none"
                stroke={color}
                strokeOpacity={each}
                strokeWidth={(2 * blur * (i + 1)) / RINGS}
                strokeLinejoin="round"
              />
            ))}
          </G>
        );
      })}
    </Svg>
  );
}

export default memo(TicketShadow);
