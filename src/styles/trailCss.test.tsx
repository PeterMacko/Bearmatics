import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// SCRUM-417 review I1: the Next-step glow ring is the whole result of a help that costs points,
// so it must be findable: >= 3:1 (WCAG 1.4.11) against the page, the white card and an empty
// square, plus a cue that is not colour alone (a dashed or double ring), and reduced motion keeps
// the ring (it only stops the pulse). Read from the style sheets as styles/animationTimes does.

const css = (file: string) =>
  readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/**
 * The declarations of the top-level rules whose selector (or last selector of a list) is exactly
 * `selector` (Prettier writes `selector {` on its own line), later ones winning.
 */
function rule(text: string, selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  let at = text.indexOf(`\n${selector} {`);
  if (at < 0) throw new Error(`${selector} not found`);
  while (at >= 0) {
    const body = text.slice(text.indexOf('{', at) + 1, text.indexOf('}', at));
    for (const part of body.split(';').map((p) => p.trim())) {
      if (part)
        out[part.slice(0, part.indexOf(':')).trim()] = part.slice(part.indexOf(':') + 1).trim();
    }
    at = text.indexOf(`\n${selector} {`, at + 1);
  }
  return out;
}

const root = rule(css('base.css'), ':root');
/** A colour value with `var(--x)` resolved from :root. */
const colour = (value: string) => {
  const name = value.match(/var\((--[\w-]+)\)/)?.[1];
  const resolved = name ? root[name] : value;
  const hex = resolved?.match(/#[0-9a-f]{6}\b/i)?.[0];
  if (!hex) throw new Error(`no colour in "${value}"`);
  return hex;
};
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const trail = css('number-trail.css');
const ring = rule(trail, '.trail-square[data-hint]::after');
const ringColour = colour(ring.border);

describe('the Next-step glow ring (review I1)', () => {
  test.each([
    ['the page', colour(root['--page'])],
    ['the root background', colour(root.background)],
    ['the white card', colour(root['--paper'])],
    ['an empty square', colour(rule(trail, '.trail-square').background)],
  ])('ring >= 3:1 against %s', (_, behind) => {
    expect(contrast(ringColour, behind)).toBeGreaterThanOrEqual(3);
  });

  test('a cue that is not colour alone: the ring is dashed or double, at least 3 px', () => {
    expect(ring.border).toMatch(/\b(dashed|double)\b/);
    expect(Number(ring.border.match(/(\d+(\.\d+)?)px/)?.[1])).toBeGreaterThanOrEqual(3);
  });

  test('reduced motion stops the pulse only: the ring stays', () => {
    const media = trail.slice(trail.indexOf('@media (prefers-reduced-motion: reduce)'));
    const block = media.slice(media.indexOf('{') + 1, media.indexOf('}'));
    expect(block).toContain('.trail-square[data-hint]::after');
    expect(block).toMatch(/animation:\s*none/);
    expect(block).not.toMatch(/border|opacity|display|visibility/);
  });
});

describe('Number trail CSS shares the Logic rules (review I5)', () => {
  const logic = css('logic.css');
  test('the action row and the disabled look come from logic.css (opacity 0.45, no copy)', () => {
    expect(rule(logic, '.trail-actions')).toMatchObject({ display: 'flex', gap: '8px' });
    expect(rule(logic, ".trail-actions button[aria-disabled='true']").opacity).toBe('0.45');
    expect(trail).not.toMatch(/\n\.trail-actions \{/);
    expect(trail).not.toMatch(/aria-disabled/);
  });
  test('one set of two-column numbers (the container rule)', () => {
    expect(trail.match(/grid-template-columns:\s*minmax\(0, 1fr\) minmax\(/g)).toHaveLength(1);
  });
  test('page colours from the app variables, no copies', () => {
    expect(trail).not.toMatch(/#fffdf8|#2e3550/i);
  });
});
