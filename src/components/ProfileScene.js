import React, { useEffect, useRef } from 'react';
import { View, Animated, Easing, StyleSheet } from 'react-native';
import Svg, { Defs, LinearGradient, Stop, Rect, Circle, Path, G, Ellipse } from 'react-native-svg';
import { useReducedMotion } from 'react-native-reanimated';
import { useTheme } from '../context/ThemeContext';

/*
 * Profile's header scene: a bright countryside (sky, sun, mountains, rolling
 * hills, a windmill, a little farm), drawn in code with soft shading for a
 * bit of depth.
 *
 * It comes in two layers so the screen can put your name BETWEEN them, like
 * the iPhone Lock Screen's depth effect (the picture in front of the clock):
 *
 *   <ProfileSceneBack />   sky, sun (its glow ripples, as in the logo), drifting
 *                          clouds (some behind the sun), birds, mountains, far hills
 *   …your big name…
 *   <ProfileSceneFront />  near hills, farm and the windmill (its blades turn)
 *
 * Both draw on a SCENE_W × SCENE_H grid scaled to the box's width (the box
 * should be width × SCENE_H / SCENE_W tall), so `sceneY(y, width)` turns a
 * grid height into points for placing things between the layers.
 */
export const SCENE_W = 400;
export const SCENE_H = 340;
export const sceneY = (y, width) => (y * width) / SCENE_W;

const C_DAY = {
  skyTop: '#7CC6EE',
  skyBottom: '#D9F0FA',
  sun: '#FFC93C',
  sunHalo: '#FFE7A3',
  far: '#9DB7D5',
  farShade: '#84A0C2',
  snow: '#FFFFFF',
  hillBackTop: '#A9DA88',
  hillBackBottom: '#86C66C',
  hillMidTop: '#7CC466',
  hillMidBottom: '#56A653',
  field: '#C9E58C',
  fieldLine: '#B4D877',
  hillNearTop: '#4FAA55',
  hillNearBottom: '#2F8545',
  hillFrontTop: '#2E8243',
  hillFrontBottom: '#1E6233',
  wall: '#FFF4E3',
  wallShade: '#EAD6B8',
  roof: '#E5533C',
  roofDark: '#B83A28',
  door: '#8A4B2A',
  window: '#7FC8EE',
  tower: '#F6EBDD',
  towerShade: '#DCC8AE',
  cap: '#D94A35',
  blade: '#FFFFFF',
  bladeLine: '#D8CFC4',
  trunk: '#8A5A34',
  tree: '#2F8F45',
  treeLight: '#4DAF5A',
  cloud: '#FFFFFF',
  bird: '#4A5D70',
};

/** The same countryside at night (dark mode): moon, stars, lit windows. */
const C_NIGHT = {
  skyTop: '#0B1530',
  skyBottom: '#22385A',
  sun: '#EEF2F7',
  sunHalo: '#9FB3D1',
  far: '#33465F',
  farShade: '#2A3B52',
  snow: '#A9B8CC',
  hillBackTop: '#335F43',
  hillBackBottom: '#2B543A',
  hillMidTop: '#2A5438',
  hillMidBottom: '#224A31',
  field: '#3F5B2E',
  fieldLine: '#4B6A37',
  hillNearTop: '#22492E',
  hillNearBottom: '#1B3D26',
  hillFrontTop: '#1A3B25',
  hillFrontBottom: '#13301D',
  wall: '#6B6457',
  wallShade: '#585246',
  roof: '#8E3A2C',
  roofDark: '#6E2C21',
  door: '#3F2618',
  window: '#FFD27A',
  tower: '#6E675B',
  towerShade: '#5A5449',
  cap: '#8E3A2C',
  blade: '#C9D3DE',
  bladeLine: '#7F8A96',
  trunk: '#4A3324',
  tree: '#1F4E2D',
  treeLight: '#2B6239',
  cloud: '#3A4C66',
  bird: '#9DB2C5',
  night: true,
};
const useC = () => (useTheme().isDark ? C_NIGHT : C_DAY);
const STARS = [[30, 30, 1.1], [150, 22, 0.9], [196, 54, 1.2], [270, 30, 0.8], [318, 74, 0.9], [380, 26, 1], [12, 120, 0.7], [210, 112, 0.6], [140, 60, 0.7]];
// Night: pale rings round the moon instead of the sun's warm ones.
const MOON_RINGS = ['#C9D6E2', '#B8C7D6', '#A8B8CA', '#98AABE', '#889CB2'];

// Windmill hub, on the grid (the blades turn around it).
const HUB = { x: 348, y: 128 };
const BLADE_R = 44;      // blade drawing size (grid units)
const BLADE_SHOWN = 70;  // how big the blades are shown: they sweep over the title
const TOWER_S = 1.45;    // tower scale, to match

function House({ x, y, s = 1, flip = false }) {
  const C = useC();
  return (
    <G transform={`translate(${x} ${y}) scale(${flip ? -s : s} ${s})`}>
      <Rect x="-14" y="-16" width="28" height="18" fill={C.wall} />
      <Rect x="5" y="-16" width="9" height="18" fill={C.wallShade} />
      <Path d="M -18 -15 L 0 -31 L 18 -15 Z" fill={C.roof} />
      <Path d="M 0 -31 L 18 -15 L 8 -15 Z" fill={C.roofDark} />
      <Rect x="-9" y="-9" width="6" height="11" fill={C.door} />
      <Rect x="1" y="-11" width="7" height="6" fill={C.window} />
    </G>
  );
}

function Tree({ x, y, s = 1 }) {
  const C = useC();
  return (
    <G transform={`translate(${x} ${y}) scale(${s})`}>
      <Rect x="-1.6" y="-6" width="3.2" height="8" fill={C.trunk} />
      <Circle cx="0" cy="-13" r="8.5" fill={C.tree} />
      <Circle cx="-2.8" cy="-15.5" r="4.2" fill={C.treeLight} />
    </G>
  );
}

/** Size the SVG to the box's width (height follows the grid's ratio). */
function useBox(width) {
  return { width, height: (width * SCENE_H) / SCENE_W };
}

// The sun, on the grid, and its glow rings (they ripple outwards, as in the logo).
const SUN = { x: 92, y: 96, r: 25, halo: 40 };
const SUN_RINGS = [
  { r: 31, color: '#FFC93C' },
  { r: 37, color: '#FFD15A' },
  { r: 43, color: '#FFD976' },
  { r: 49, color: '#FFE291' },
  { r: 55, color: '#FFEAAD' },
];

// Android redraws a moving view's drawing (here, SVG paths) every frame
// unless it's kept as a ready-made picture: these layers only move, fade
// and turn, so keep them that way. (iPhone does this by itself.)
const CACHED = { renderToHardwareTextureAndroid: true };

/** A layer the size of the scene, drawn on the same grid. */
function Layer({ box, style, children }) {
  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]} pointerEvents="none" {...CACHED}>
      <Svg width={box.width} height={box.height} viewBox={`0 0 ${SCENE_W} ${SCENE_H}`}>
        {children}
      </Svg>
    </Animated.View>
  );
}

/** A gentle back-and-forth loop (0 → 1 → 0), or nothing when motion is reduced. */
function useSwing(value, duration, enabled) {
  useEffect(() => {
    if (!enabled) return undefined;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(value, { toValue: 1, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(value, { toValue: 0, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [value, duration, enabled]);
}

/** A soft cloud: a flat base with puffs on top, centred on (x, y). */
function Cloud({ x, y, s = 1, opacity = 1 }) {
  const C = useC();
  return (
    <G transform={`translate(${x} ${y}) scale(${s})`} fill={C.cloud} opacity={opacity}>
      <Ellipse cx="0" cy="6" rx="30" ry="9" />
      <Ellipse cx="-12" cy="0" rx="13" ry="9" />
      <Ellipse cx="6" cy="-3" rx="17" ry="12" />
      <Ellipse cx="20" cy="2" rx="10" ry="7" />
    </G>
  );
}

// Birds: two little flocks crossing the sky, at different heights and speeds.
// Each bird is placed relative to its flock's leader (grid units).
const FLOCKS = [
  { y: 44, size: 1, duration: 34000, delay: 0, birds: [{ x: 0, y: 0 }, { x: -16, y: 7 }, { x: -28, y: -3 }] },
  { y: 70, size: 0.75, duration: 46000, delay: 15000, birds: [{ x: 0, y: 0 }, { x: -13, y: 5 }] },
];
const BIRD_W = 16; // a bird's width on the grid

/** A distant bird: two curved wings, flapping (squashing up and down). */
function Bird({ k, x, y, size, flap, phase }) {
  const C = useC();
  const w = BIRD_W * size * k;
  const h = w * 0.6;
  // The flap goes round 0 → 1; each bird starts at its own point in it.
  const steps = [0, 0.25, 0.5, 0.75, 1];
  const wing = (t) => 0.55 + 0.45 * Math.cos((t + phase) * Math.PI * 2); // 1 up … 0.1 down
  return (
    <Animated.View
      {...CACHED}
      style={{
        position: 'absolute',
        left: x * k - w / 2,
        top: y * k - h / 2,
        width: w,
        height: h,
        transform: [{ scaleY: flap.interpolate({ inputRange: steps, outputRange: steps.map(wing) }) }],
      }}
    >
      <Svg width={w} height={h} viewBox="-8 -5 16 10">
        <Path d="M -7 1 Q -3.5 -4 0 1 Q 3.5 -4 7 1" stroke={C.bird} strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </Svg>
    </Animated.View>
  );
}

/** A flock flying left to right across the scene, again and again. */
function Flock({ k, width, flock, flap, moving }) {
  const fly = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!moving) return undefined;
    fly.setValue(0);
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(flock.delay),
      Animated.timing(fly, { toValue: 1, duration: flock.duration, easing: Easing.linear, useNativeDriver: true }),
      Animated.timing(fly, { toValue: 0, duration: 0, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [fly, flock, moving]);
  // Still (reduced motion): the flock rests in the sky.
  const restX = width * 0.55;
  return (
    <Animated.View
      {...CACHED}
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, {
        transform: moving
          ? [
            { translateX: fly.interpolate({ inputRange: [0, 1], outputRange: [-40 * k, width + 50 * k] }) },
            // A slow rise and dip on the way across.
            { translateY: fly.interpolate({ inputRange: [0, 0.3, 0.6, 1], outputRange: [0, -6 * k, 3 * k, -2 * k] }) },
          ]
          : [{ translateX: restX }],
      }]}
    >
      {flock.birds.map((b, i) => (
        <Bird key={i} k={k} x={b.x} y={flock.y + b.y} size={flock.size} flap={flap} phase={i * 0.33} />
      ))}
    </Animated.View>
  );
}

export function ProfileSceneBack({ width }) {
  const C = useC();
  const box = useBox(width);
  const k = width / SCENE_W; // grid unit, in points
  const reduceMotion = useReducedMotion();
  const moving = !reduceMotion;

  // Sun: rings brighten in turn from the sun outwards; the halo breathes.
  const ripple = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!moving) return undefined;
    const loop = Animated.loop(Animated.timing(ripple, { toValue: 1, duration: 4200, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [ripple, moving]);
  const breathe = useRef(new Animated.Value(0)).current;
  useSwing(breathe, 2600, moving);

  // Clouds drift side to side; the far one slower and less (depth).
  const drift = useRef(new Animated.Value(0)).current;
  const driftFar = useRef(new Animated.Value(0)).current;
  const driftSun = useRef(new Animated.Value(0)).current;
  const driftHigh = useRef(new Animated.Value(0)).current;
  useSwing(drift, 9000, moving);
  useSwing(driftFar, 13000, moving);
  useSwing(driftSun, 11000, moving);
  useSwing(driftHigh, 16000, moving);

  // Wings: one beat shared by every bird (each at its own point in it).
  const flap = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!moving) return undefined;
    const loop = Animated.loop(Animated.timing(flap, { toValue: 1, duration: 700, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [flap, moving]);

  const haloSize = SUN.halo * 2 * k;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {/* Sky */}
      <Svg width={box.width} height={box.height} viewBox={`0 0 ${SCENE_W} ${SCENE_H}`} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="pSky" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={C.skyTop} />
            <Stop offset="1" stopColor={C.skyBottom} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width={SCENE_W} height={SCENE_H} fill="url(#pSky)" />
      </Svg>

      {/* High, thin clouds far back */}
      <Layer
        box={box}
        style={{ transform: [{ translateX: driftHigh.interpolate({ inputRange: [0, 1], outputRange: [-8 * k, 8 * k] }) }] }}
      >
        <Cloud x={166} y={40} s={0.55} opacity={0.75} />
        <Cloud x={20} y={34} s={0.45} opacity={0.7} />
      </Layer>

      {/* Clouds behind the sun: they peek out around it */}
      <Layer
        box={box}
        style={{ transform: [{ translateX: driftSun.interpolate({ inputRange: [0, 1], outputRange: [7 * k, -7 * k] }) }] }}
      >
        <Cloud x={120} y={108} s={0.9} opacity={0.95} />
        <Cloud x={58} y={82} s={0.6} opacity={0.85} />
      </Layer>

      {/* Sun glow rings, rippling outwards */}
      {SUN_RINGS.map((ring, i) => {
        const at = (i / SUN_RINGS.length) * 0.6;
        return (
          <Layer
            key={ring.r}
            box={box}
            style={{
              opacity: moving
                ? ripple.interpolate({
                  inputRange: [0, at, at + 0.14, at + 0.4, 1],
                  outputRange: [0.18, 0.18, 0.85, 0.18, 0.18],
                  extrapolate: 'clamp',
                })
                : 0.3,
            }}
          >
            <Circle cx={SUN.x} cy={SUN.y} r={ring.r} stroke={C.night ? MOON_RINGS[i] : ring.color} strokeWidth="2.2" fill="none" />
          </Layer>
        );
      })}

      {/* Halo, breathing around the sun */}
      <Animated.View
        {...CACHED}
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: (SUN.x - SUN.halo) * k,
          top: (SUN.y - SUN.halo) * k,
          width: haloSize,
          height: haloSize,
          opacity: breathe.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0.75] }),
          transform: [{ scale: breathe.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1.06] }) }],
        }}
      >
        <Svg width={haloSize} height={haloSize} viewBox={`0 0 ${SUN.halo * 2} ${SUN.halo * 2}`}>
          <Circle cx={SUN.halo} cy={SUN.halo} r={SUN.halo} fill={C.sunHalo} />
        </Svg>
      </Animated.View>

      {/* Sun */}
      <Layer box={box}>
        <Circle cx={SUN.x} cy={SUN.y} r={SUN.r} fill={C.sun} />
        {/* Night: a crescent, the disc partly covered by the sky. */}
        {C.night && <Circle cx={SUN.x + SUN.r * 0.55} cy={SUN.y - SUN.r * 0.35} r={SUN.r} fill={C.skyTop} />}
        {C.night && STARS.map(([x, y, rr], i) => <Circle key={`st${i}`} cx={x} cy={y} r={rr} fill="#FFFFFF" opacity={0.75} />)}
      </Layer>

      {/* Clouds, drifting */}
      <Layer
        box={box}
        style={{ transform: [{ translateX: drift.interpolate({ inputRange: [0, 1], outputRange: [-10 * k, 10 * k] }) }] }}
      >
        <G fill={C.cloud}>
          <Ellipse cx="236" cy="78" rx="30" ry="10" />
          <Ellipse cx="254" cy="70" rx="18" ry="12" />
          <Ellipse cx="224" cy="72" rx="13" ry="8" />
        </G>
      </Layer>
      <Layer
        box={box}
        style={{ transform: [{ translateX: driftFar.interpolate({ inputRange: [0, 1], outputRange: [6 * k, -6 * k] }) }] }}
      >
        <Ellipse cx="350" cy="58" rx="20" ry="7" fill={C.cloud} opacity="0.9" />
        <Cloud x={302} y={96} s={0.6} opacity={0.9} />
      </Layer>

      {/* Birds, crossing the sky */}
      {FLOCKS.map((f, i) => (
        <Flock key={i} k={k} width={width} flock={f} flap={flap} moving={moving} />
      ))}

      {/* Mountains (behind the name) and far hills, in front of the sky */}
      <Svg width={box.width} height={box.height} viewBox={`0 0 ${SCENE_W} ${SCENE_H}`} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="pBackHill" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={C.hillBackTop} />
            <Stop offset="1" stopColor={C.hillBackBottom} />
          </LinearGradient>
        </Defs>
        <Path d="M -10 200 L 70 118 L 128 176 L 196 106 L 268 182 L 332 132 L 410 196 L 410 340 L -10 340 Z" fill={C.far} />
        <Path d="M 196 106 L 268 182 L 226 182 Z" fill={C.farShade} />
        <Path d="M 70 118 L 128 176 L 98 176 Z" fill={C.farShade} />
        <Path d="M 70 118 L 86 134 L 76 132 L 68 138 L 60 128 Z" fill={C.snow} />
        <Path d="M 196 106 L 216 126 L 204 124 L 194 132 L 184 119 Z" fill={C.snow} />
        <Path d="M 332 132 L 346 144 L 337 143 L 330 148 L 322 140 Z" fill={C.snow} />

        <Path d="M -10 214 C 50 188 120 194 176 208 C 236 224 290 194 350 196 C 380 197 400 204 410 210 L 410 340 L -10 340 Z" fill="url(#pBackHill)" />
      </Svg>
    </View>
  );
}

export function ProfileSceneFront({ width }) {
  const C = useC();
  const box = useBox(width);
  const spin = useRef(new Animated.Value(0)).current;
  // Blades turn, unless motion is reduced (then they rest where they are).
  const reduceMotion = useReducedMotion();
  const moving = !reduceMotion;
  useEffect(() => {
    if (!moving) return undefined;
    const loop = Animated.loop(
      Animated.timing(spin, { toValue: 1, duration: 16000, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [spin, moving]);

  const scale = width / SCENE_W;
  const bladeBox = BLADE_SHOWN * 2 * scale;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width={box.width} height={box.height} viewBox={`0 0 ${SCENE_W} ${SCENE_H}`} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="pMid" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={C.hillMidTop} />
            <Stop offset="1" stopColor={C.hillMidBottom} />
          </LinearGradient>
          <LinearGradient id="pNear" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={C.hillNearTop} />
            <Stop offset="1" stopColor={C.hillNearBottom} />
          </LinearGradient>
          <LinearGradient id="pFront" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={C.hillFrontTop} />
            <Stop offset="1" stopColor={C.hillFrontBottom} />
          </LinearGradient>
        </Defs>

        {/* Mid hill: rises over the lower part of the name (the depth effect) */}
        <Path d="M -10 186 C 40 168 96 170 150 182 C 200 193 240 196 280 186 C 320 176 370 178 410 186 L 410 340 L -10 340 Z" fill="url(#pMid)" />
        {/* Field rows on it, for perspective */}
        <Path d="M 40 214 C 80 200 140 202 180 214 L 172 226 C 132 216 84 216 50 228 Z" fill={C.field} />
        <Path d="M 52 220 C 90 209 136 210 176 220" stroke={C.fieldLine} strokeWidth="2" fill="none" />

        {/* Farm */}
        <House x={100} y={196} s={1} />
        <House x={140} y={200} s={0.8} />
        <Tree x={70} y={200} s={1} />
        <Tree x={168} y={204} s={0.85} />

        {/* Windmill tower (blades are drawn separately, turning) */}
<G transform={`translate(${HUB.x} ${HUB.y}) scale(${TOWER_S}) translate(${-HUB.x} ${-HUB.y})`}>
                  <Path d={`M ${HUB.x - 13} ${HUB.y + 4} L ${HUB.x + 13} ${HUB.y + 4} L ${HUB.x + 21} ${HUB.y + 92} L ${HUB.x - 21} ${HUB.y + 92} Z`} fill={C.tower} />
          <Path d={`M ${HUB.x + 2} ${HUB.y + 4} L ${HUB.x + 13} ${HUB.y + 4} L ${HUB.x + 21} ${HUB.y + 92} L ${HUB.x + 6} ${HUB.y + 92} Z`} fill={C.towerShade} />
          <Rect x={HUB.x - 5} y={HUB.y + 66} width="10" height="18" rx="5" fill={C.door} />
          <Rect x={HUB.x - 4} y={HUB.y + 32} width="8" height="9" fill={C.window} />
          <Path d={`M ${HUB.x - 18} ${HUB.y + 6} L ${HUB.x} ${HUB.y - 14} L ${HUB.x + 18} ${HUB.y + 6} Z`} fill={C.cap} />
        </G>

        {/* Near hills */}
        <Path d="M -10 248 C 60 226 140 232 210 246 C 280 260 340 236 410 242 L 410 340 L -10 340 Z" fill="url(#pNear)" />
        <Tree x={36} y={246} s={1.3} />
        <Tree x={300} y={250} s={1.2} />

        {/* Front hills (dark, for text and the stats card) */}
        <Path d="M -10 282 C 70 266 150 274 210 284 C 280 296 340 272 410 278 L 410 340 L -10 340 Z" fill="url(#pFront)" />
      </Svg>

      {/* Windmill blades, turning slowly around the hub */}
      <Animated.View
        {...CACHED}
        style={{
          position: 'absolute',
          width: bladeBox,
          height: bladeBox,
          left: (HUB.x - BLADE_SHOWN) * scale,
          top: (HUB.y - BLADE_SHOWN) * scale,
          transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }],
        }}
      >
        <Svg width={bladeBox} height={bladeBox} viewBox={`${-BLADE_R} ${-BLADE_R} ${BLADE_R * 2} ${BLADE_R * 2}`}>
          {[0, 90, 180, 270].map((a) => (
            <G key={a} transform={`rotate(${a})`}>
              <Rect x="-2" y={-BLADE_R + 4} width="4" height={BLADE_R - 6} fill={C.bladeLine} />
              <Rect x="2" y={-BLADE_R + 4} width="13" height={BLADE_R - 14} fill={C.blade} stroke={C.bladeLine} strokeWidth="1" />
              <Path d={`M 2 ${-BLADE_R + 16} L 15 ${-BLADE_R + 16} M 2 ${-BLADE_R + 28} L 15 ${-BLADE_R + 28} M 2 ${-BLADE_R + 40} L 15 ${-BLADE_R + 40}`} stroke={C.bladeLine} strokeWidth="1" />
            </G>
          ))}
          <Circle cx="0" cy="0" r="5" fill={C.roofDark} />
        </Svg>
      </Animated.View>
    </View>
  );
}
