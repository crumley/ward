// An editor window's tint (design/0141-edit-at-a-scope/): every floor color
// paints the forty-six attributes of a gyokuro "standard" accent, in that
// file's order, from eight roles. The colors with a matching accent take that
// accent's roles (blue's are spelled out below, as the accent file has them);
// brown, gray and silver derive theirs from the floor's swatch, with every
// ink held to the palette's 4.5:1.
import { expect, test } from 'bun:test';
import {
  contrast,
  editorTint,
  parseHex,
  TINT_ATTRIBUTES,
  TINT_SOURCES,
  tintRoles,
} from '../../src/theme/editor-tint.ts';
import { FLOOR_COLORS, PALETTE, xtermRgb } from '../../src/theme/palette.ts';

test('every floor color has a source: eight accents, three from the swatch', () => {
  expect(TINT_SOURCES).toEqual({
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
  });
});

test('a tint sets every standard accent attribute, in order, each a hex color', () => {
  for (const color of FLOOR_COLORS) {
    const tint = editorTint(color);
    expect([color, Object.keys(tint)]).toEqual([color, TINT_ATTRIBUTES.map(([key]) => key)]);
    for (const value of Object.values(tint)) {
      expect([color, /^#[0-9A-F]{6}([0-9A-F]{2})?$/.test(value)]).toEqual([color, true]);
    }
  }
  expect(TINT_ATTRIBUTES).toHaveLength(46);
});

test("blue is gyokuro's blue standard accent, attribute for attribute", () => {
  const tint = editorTint('blue');
  expect(tint).toMatchObject({
    'statusBar.background': '#0080FF',
    'statusBar.foreground': '#E6F2FF',
    'activityBar.background': '#0056B3',
    'activityBar.inactiveForeground': '#80C0FF',
    'activityBar.activeBorder': '#00BFFF',
    'activityBarBadge.foreground': '#001F3F',
    'statusBarItem.hoverBackground': '#FFFFFF26',
    'statusBarItem.activeBackground': '#FFFFFF3D',
    'titleBar.activeBackground': '#0080FF',
    'titleBar.inactiveBackground': '#0056B3',
    'titleBar.inactiveForeground': '#80C0FF',
    'panelTitle.activeForeground': '#00BFFF',
    'statusBarItem.remoteBackground': '#1E90FF',
    'commandCenter.background': '#00BFFF',
    'commandCenter.foreground': '#001F3F',
    'commandCenter.border': '#0056B3',
  });
});

test("pink keeps the accent's own, darker pink rather than the palette's", () => {
  expect(tintRoles('pink').base).toBe('#B83280');
  expect(tintRoles('pink').base).not.toBe(hexOf(PALETTE.pink.xterm));
});

test("a derived tint's bar is the floor's swatch, and every ink reads at 4.5:1", () => {
  for (const color of ['brown', 'gray', 'silver'] as const) {
    const roles = tintRoles(color);
    expect([color, roles.base]).toEqual([color, hexOf(PALETTE[color].xterm)]);
    for (const [ink, ground] of [
      [roles.onBase, roles.base],
      [roles.onDeep, roles.deep],
      [roles.onBright, roles.bright],
    ] as const) {
      const ratio = contrast(parseHex(ink), parseHex(ground));
      expect([color, ink, ground, ratio >= 4.5]).toEqual([color, ink, ground, true]);
    }
  }
});

test('a derived deep band is darker than the bar, and the border lighter', () => {
  for (const color of ['brown', 'gray', 'silver'] as const) {
    const roles = tintRoles(color);
    const sum = (value: string) => parseHex(value).reduce((a, b) => a + b, 0);
    expect([color, sum(roles.deep) < sum(roles.base)]).toEqual([color, true]);
    expect([color, sum(roles.bright) > sum(roles.base)]).toEqual([color, true]);
  }
});

function hexOf(xterm: number): string {
  return `#${xtermRgb(xterm)
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`;
}
