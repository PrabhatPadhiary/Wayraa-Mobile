/**
 * Centralized theme constants for the Wayraa Mobile app.
 *
 * Three colours, used 60 / 30 / 10 (shades of each count as the same colour):
 *   60%  Alpine frost  #EEF2F4  page backgrounds, sheets, quiet fills
 *   30%  Slate blue    #3F5A73  text (its darkest shade), icons, headings,
 *                               borders (its lightest), secondary surfaces
 *   10%  Blood orange  #D9481C  main buttons, active states, likes, stars
 * White cards sit on the frost. Error red and success green are kept muted
 * and only for their meaning. The logo keeps its own colours.
 */

/** The palette: each colour and its shades. Use COLORS (below) in screens. */
export const PALETTE = {
  frost: '#EEF2F4',
  frostDeep: '#E3E9ED',
  frostLight: '#F6F8F9',

  slate: '#3F5A73',
  slateLight: '#5E7A93',
  slatePale: '#DCE3E8',
  slateDark: '#2B3F51',
  slateInk: '#1C2833',

  orange: '#D9481C',
  orangeDeep: '#A8360F', // small text and labels: 4.5:1+ on white and frost
  orangeDark: '#B53A16',
  orangeTint: '#FDEFEA',
};

export const COLORS = {
  // 30%: slate blue
  primary: PALETTE.slateDark,
  primaryLight: PALETTE.slate,

  // 10%: blood orange
  accent: PALETTE.orange,
  accentHover: PALETTE.orangeDark,
  // Deeper orange for SMALL text and white-on-orange labels (the bright one is
  // too light for small text on white).
  accentDeep: PALETTE.orangeDeep,

  // 60%: alpine frost
  backgroundDark: '#121C25',
  backgroundWarm: PALETTE.frost,
  backgroundLight: '#ffffff',
  cardBackground: PALETTE.frostLight,
  // Image placeholders and soft card fills.
  sand: PALETTE.frostDeep,

  // Text: shades of slate
  textPrimary: PALETTE.slateInk,
  textSecondary: '#4F6070',
  textMuted: '#7F8D99',
  textLight: '#94A1AC',
  textWhite: '#ffffff',

  // Utility colors
  white: '#ffffff',
  black: '#000000',
  error: '#C8352B',
  success: '#3E8E63',
  warning: PALETTE.orange,

  // Border colors: palest slate
  border: PALETTE.slatePale,
  borderLight: '#E8EDF0',

  // Role colours. `white`, `primary` and `accentDeep` each do two jobs today
  // (a fill AND a text colour), which dark mode can't share. New and migrated
  // code should use these instead:
  surface: '#ffffff', // cards and sheets (was COLORS.white as a background)
  primaryFill: PALETTE.slateDark, // filled slate buttons with white text
  accentText: PALETTE.orangeDeep, // small orange text and labels
  inkFill: PALETTE.slateInk, // dark tiles and pills with white text
  field: '#ffffff', // search bars, inputs and pill rows
  fieldBorder: PALETTE.slatePale,
  shadow: PALETTE.slateDark, // shadowColor
};

/**
 * Dark mode: the same three colours, turned down for night.
 *   60%  Night slate  #0E151B  page; cards lift to #17212A, raised to #1F2B36
 *   30%  Mist slate   #C9D6E2  text and icons are light slate shades
 *   10%  Blood orange stays the same orange; small text uses a brighter one
 * No shadows on dark: cards stand out by being a lighter surface.
 * Every text colour is 4.4:1 or better on its background.
 */
export const PALETTE_DARK = {
  night: '#0E151B',
  nightCard: '#17212A',
  nightRaised: '#1F2B36',
  nightLine: '#283541',
  nightLineSoft: '#1F2A34',

  mist: '#C9D6E2',
  mistDim: '#9DB2C5',
  slateFill: '#3B556D',

  orange: '#E8582B',
  orangeFill: '#C2441B',
  orangeText: '#F08257',
  orangeTint: '#3A2119',
};

/** Same keys as COLORS, so a screen can swap one for the other. */
export const COLORS_DARK = {
  primary: PALETTE_DARK.mist,
  primaryLight: PALETTE_DARK.mistDim,

  accent: PALETTE_DARK.orange,
  accentHover: PALETTE.orange,
  accentDeep: PALETTE_DARK.orangeFill,

  backgroundDark: '#070B0F',
  backgroundWarm: PALETTE_DARK.night,
  backgroundLight: PALETTE_DARK.nightCard,
  cardBackground: PALETTE_DARK.nightCard,
  sand: PALETTE_DARK.nightRaised,

  textPrimary: '#E6ECF1',
  textSecondary: '#AEBBC6',
  textMuted: '#8594A1',
  textLight: '#6F7E8B',
  textWhite: '#ffffff',

  white: '#ffffff',
  black: '#000000',
  error: '#E8695F',
  success: '#5DB585',
  warning: PALETTE_DARK.orange,

  border: PALETTE_DARK.nightLine,
  borderLight: PALETTE_DARK.nightLineSoft,

  surface: PALETTE_DARK.nightCard,
  primaryFill: PALETTE_DARK.slateFill,
  accentText: PALETTE_DARK.orangeText,
  inkFill: PALETTE_DARK.nightLine,
  // A step lighter than cards, so search bars and pills stand out from the page.
  field: '#223040',
  fieldBorder: '#364757',
  shadow: '#000000',
};

export const FONTS = {
  regular: 'System',
  medium: 'System',
  semiBold: 'System',
  bold: 'System',
};

export const SIZES = {
  // Font sizes
  xs: 10,
  sm: 12,
  md: 14,
  base: 16,
  lg: 18,
  xl: 22,
  xxl: 28,
  xxxl: 36,
  title: 42,

  // Spacing
  spacing_xs: 4,
  spacing_sm: 8,
  spacing_md: 12,
  spacing_base: 16,
  spacing_lg: 24,
  spacing_xl: 32,
  spacing_xxl: 48,

  // Border radius
  radius_sm: 8,
  radius_md: 12,
  radius_lg: 20,
  radius_xl: 30,
  radius_full: 50,
};

export default { COLORS, FONTS, SIZES };
