// An editor window's tint (design/0141-edit-at-a-scope/;
// intent/02-subsystems/05-visual-theming.md): the floor's color worn by the
// bars of a VS Code window, written as `workbench.colorCustomizations` over
// whatever base theme the window has. A leaf module, like the palette it
// reads, so the tint can be checked without a workspace.
//
// The tint is modelled on the gyokuro theme's "standard" accent files
// (`accents/<color>-standard.jsonc`): the same attributes, painted from the
// same eight roles, so a floor's window looks like the accent a human would
// otherwise have pasted by hand. Where a floor color has a matching accent
// its role colors are that accent's, copied once here; where it has none
// (brown, gray, silver) the roles are derived from the floor's own swatch by
// the relations the accents keep between their roles.
import { type FloorColor, INK, PALETTE, xtermRgb } from './palette.ts';

/** The eight colors an accent paints every attribute from. */
export interface TintRoles {
  /** The bars: status bar, title bar, buttons. */
  readonly base: string;
  /** The darker band: activity bar, inactive title bar, button hover. */
  readonly deep: string;
  /** Borders, focus rings, the command center. */
  readonly bright: string;
  /** Ink on `base`. */
  readonly onBase: string;
  /** Ink on `deep`. */
  readonly onDeep: string;
  /** Inactive ink: an unfocused title, an idle activity icon. */
  readonly muted: string;
  /** Ink on `bright`, and on a badge. */
  readonly onBright: string;
  /** The remote indicator at the status bar's left end. */
  readonly remote: string;
}

/** Where a floor color's roles come from: a gyokuro accent by name, or the swatch. */
export type TintSource = { readonly accent: string } | { readonly derived: 'swatch' };

/**
 * Each floor color's source. Blue, orange, purple, yellow, red and pink are
 * accents of the same name; green takes `lime` and teal `cyan`, the accents of
 * those hues. Brown has no accent at all. Gray and silver are left to the
 * swatch: the only neutral accents are `black` and `white`, whose roles are not
 * the relations the colored accents keep (black's bars are near-black on a
 * dark theme, and white's inactive ink is white on light gray), so a gray
 * floor painted from either would not read as gray.
 */
export const TINT_SOURCES: Readonly<Record<FloorColor, TintSource>> = {
  blue: { accent: 'blue' },
  green: { accent: 'lime' },
  orange: { accent: 'orange' },
  purple: { accent: 'purple' },
  yellow: { accent: 'yellow' },
  teal: { accent: 'cyan' },
  red: { accent: 'red' },
  pink: { accent: 'pink' },
  brown: { derived: 'swatch' },
  gray: { derived: 'swatch' },
  silver: { derived: 'swatch' },
};

/**
 * The role colors of the accents a floor color takes, read off each
 * `<accent>-standard.jsonc` (gyokuro-theme, `accents/`). Pink's is darker
 * than the floor palette's pink (#B83280 against #FF5FAF): it is the accent's
 * own, kept as it is, since the tint is meant to be the accent.
 */
const ACCENT_ROLES: Readonly<Record<string, TintRoles>> = {
  blue: {
    base: '#0080FF',
    deep: '#0056B3',
    bright: '#00BFFF',
    onBase: '#E6F2FF',
    onDeep: '#E6F2FF',
    muted: '#80C0FF',
    onBright: '#001F3F',
    remote: '#1E90FF',
  },
  lime: {
    base: '#39FF14',
    deep: '#2D8B00',
    bright: '#7FFF00',
    onBase: '#001F00',
    onDeep: '#E0FFB3',
    muted: '#7FFF00',
    onBright: '#001F00',
    remote: '#32CD32',
  },
  orange: {
    base: '#FF6600',
    deep: '#CC4400',
    bright: '#FFA500',
    onBase: '#1F0A00',
    onDeep: '#FFD699',
    muted: '#FF9944',
    onBright: '#1F0A00',
    remote: '#FF8800',
  },
  purple: {
    base: '#9D00FF',
    deep: '#6B008B',
    bright: '#DA70D6',
    onBase: '#F0D0FF',
    onDeep: '#F0D0FF',
    muted: '#DA70D6',
    onBright: '#1F001F',
    remote: '#BF40BF',
  },
  yellow: {
    base: '#FFFF00',
    deep: '#CCCC00',
    bright: '#FFFF99',
    onBase: '#1A1A00',
    onDeep: '#1A1A00',
    muted: '#808000',
    onBright: '#1A1A00',
    remote: '#E6E600',
  },
  cyan: {
    base: '#00CED1',
    deep: '#008B8B',
    bright: '#7FFFD4',
    onBase: '#001F1F',
    onDeep: '#7FFFD4',
    muted: '#5F9EA0',
    onBright: '#001F1F',
    remote: '#20B2AA',
  },
  red: {
    base: '#DC143C',
    deep: '#8B0000',
    bright: '#FF6B6B',
    onBase: '#FFE6EA',
    onDeep: '#FFE6EA',
    muted: '#FF6B6B',
    onBright: '#1F0000',
    remote: '#B22222',
  },
  pink: {
    base: '#B83280',
    deep: '#8B2252',
    bright: '#F8BBD9',
    onBase: '#F8BBD9',
    onDeep: '#F8BBD9',
    muted: '#D8A7CA',
    onBright: '#1F001F',
    remote: '#D63384',
  },
};

type Role = keyof TintRoles;

/**
 * Every attribute a standard accent sets, in the accent files' order, and the
 * role (or the fixed translucent white) it is painted with.
 */
export const TINT_ATTRIBUTES: readonly (readonly [string, Role | `#${string}`])[] = [
  ['statusBar.background', 'base'],
  ['statusBar.foreground', 'onBase'],
  ['statusBar.noFolderBackground', 'base'],
  ['statusBar.debuggingBackground', 'deep'],
  ['statusBar.debuggingForeground', 'onDeep'],
  ['activityBar.background', 'deep'],
  ['activityBar.foreground', 'onDeep'],
  ['activityBar.inactiveForeground', 'muted'],
  ['activityBar.border', 'deep'],
  ['activityBar.activeBackground', 'base'],
  ['activityBar.activeBorder', 'bright'],
  ['activityBar.activeFocusBorder', 'bright'],
  ['activityBar.dropBorder', 'bright'],
  ['activityBarBadge.background', 'base'],
  ['activityBarBadge.foreground', 'onBright'],
  ['activityBarTop.background', 'deep'],
  ['activityBarTop.foreground', 'onDeep'],
  ['activityBarTop.inactiveForeground', 'muted'],
  ['activityBarTop.activeBackground', 'base'],
  ['activityBarTop.activeBorder', 'bright'],
  ['activityBarTop.dropBorder', 'bright'],
  ['sideBarActivityBarTop.border', 'deep'],
  ['statusBarItem.hoverBackground', '#FFFFFF26'],
  ['statusBarItem.activeBackground', '#FFFFFF3D'],
  ['statusBarItem.focusBorder', 'bright'],
  ['statusBar.focusBorder', 'bright'],
  ['sash.hoverBorder', 'bright'],
  ['titleBar.activeBackground', 'base'],
  ['titleBar.activeForeground', 'onBase'],
  ['titleBar.inactiveBackground', 'deep'],
  ['titleBar.inactiveForeground', 'muted'],
  ['titleBar.border', 'base'],
  ['panelTitle.activeBorder', 'bright'],
  ['panelTitle.activeForeground', 'bright'],
  ['panelTitle.inactiveForeground', 'muted'],
  ['focusBorder', 'bright'],
  ['button.background', 'base'],
  ['button.foreground', 'onBase'],
  ['button.hoverBackground', 'deep'],
  ['statusBarItem.remoteBackground', 'remote'],
  ['statusBarItem.remoteForeground', 'onBase'],
  ['commandCenter.background', 'bright'],
  ['commandCenter.foreground', 'onBright'],
  ['commandCenter.activeBackground', 'base'],
  ['commandCenter.activeForeground', 'onBase'],
  ['commandCenter.border', 'deep'],
];

/** A floor color's eight roles: its accent's, or derived from its swatch. */
export function tintRoles(color: FloorColor): TintRoles {
  const source = TINT_SOURCES[color];
  if ('accent' in source) {
    const roles = ACCENT_ROLES[source.accent];
    if (roles !== undefined) return roles;
  }
  return derivedRoles(xtermRgb(PALETTE[color].xterm));
}

/** The `workbench.colorCustomizations` a floor of this color wears. */
export function editorTint(color: FloorColor): Readonly<Record<string, string>> {
  const roles = tintRoles(color);
  return Object.fromEntries(
    TINT_ATTRIBUTES.map(([key, paint]) => [
      key,
      paint.startsWith('#') ? paint : roles[paint as Role],
    ]),
  );
}

// -- the derivation ----------------------------------------------------------
// The colored accents keep their roles in fixed relations to the bar color:
// the deep band is the bar darkened by about a third, the inactive ink the
// bar halfway to white (blue's #80C0FF is exactly that), the border the bar
// lifted toward white. Inks are near-white or near-black tints of the hue,
// whichever reads better on what they sit on, held to the palette's 4.5:1.

type Rgb = readonly [number, number, number];

const WHITE: Rgb = xtermRgb(INK.light);
const BLACK: Rgb = xtermRgb(INK.dark);

export function derivedRoles(base: Rgb): TintRoles {
  const deep = mix(base, BLACK, 0.3);
  const bright = mix(base, WHITE, 0.35);
  const lightInk = mix(base, WHITE, 0.9);
  const darkInk = mix(base, BLACK, 0.88);
  // The tinted ink that reads better, or the pure ink where even that tint
  // falls short of 4.5:1 (brown's bar takes white, as its swatch does).
  const inkOn = (ground: Rgb) => {
    const light = contrast(lightInk, ground) >= contrast(darkInk, ground);
    const tinted = light ? lightInk : darkInk;
    if (contrast(tinted, ground) >= 4.5) return tinted;
    return light ? WHITE : BLACK;
  };
  return {
    base: hex(base),
    deep: hex(deep),
    bright: hex(bright),
    onBase: hex(inkOn(base)),
    onDeep: hex(inkOn(deep)),
    muted: hex(mix(base, WHITE, 0.5)),
    onBright: hex(inkOn(bright)),
    remote: hex(mix(base, WHITE, 0.12)),
  };
}

function mix(from: Rgb, to: Rgb, amount: number): Rgb {
  const channel = (index: 0 | 1 | 2) =>
    Math.round(from[index] + (to[index] - from[index]) * amount);
  return [channel(0), channel(1), channel(2)];
}

function hex(rgb: Rgb): string {
  return `#${rgb.map((channel) => channel.toString(16).padStart(2, '0').toUpperCase()).join('')}`;
}

/** The WCAG contrast ratio between two colors. */
export function contrast(a: Rgb, b: Rgb): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (lighter + 0.05) / (darker + 0.05);
}

/** A `#RRGGBB` color as red, green, blue. */
export function parseHex(color: string): Rgb {
  const value = Number.parseInt(color.slice(1, 7), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function luminance(rgb: Rgb): number {
  const linear = rgb.map((channel) => {
    const unit = channel / 255;
    return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (linear[0] ?? 0) + 0.7152 * (linear[1] ?? 0) + 0.0722 * (linear[2] ?? 0);
}
