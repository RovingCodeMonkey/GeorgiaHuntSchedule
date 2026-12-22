import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { buildTheme, DARK_BODY, PAGE_BACKGROUND } from '../../src/app/themes';
import { HuntSpecificsFilter } from '../../src/components/filters/HuntSpecificsFilter';
import { TagBadges } from '../../src/components/results/TagBadges';
import { BAG_RULE_BADGE, BAG_RULE_TAGS, bagRulesFirst, SPECIFIC_CHIPS } from '../../src/search/specifics';
import { InRouter } from '../router';

/** WCAG contrast ratio of two `#rrggbb` colours. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string): number => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** The element around `el` matching `selector`; fails the test when there is none. */
function around(el: Element, selector: string): HTMLElement {
  const found = el.closest<HTMLElement>(selector);
  if (!found) throw new Error(`No ${selector} around the element`);
  return found;
}

/** The bag-rule red as the theme has it ("red.9"). */
function bagRuleRed(): string {
  const [name, shade] = BAG_RULE_BADGE.color.split('.') as [string, string];
  const colors = buildTheme('forest').colors as Record<string, readonly string[]>;
  const hex = colors[name]?.[Number(shade)];
  if (!hex) throw new Error(`No ${BAG_RULE_BADGE.color} in the theme`);
  return hex;
}

describe('deer bag rule badges', () => {
  it('are the API’s deer-only specifics, and come first in its order', () => {
    expect(BAG_RULE_TAGS).toEqual(['Bonus', 'Antler Restricted', 'Antlerless Only', 'Buck Only']);
    expect(bagRulesFirst(['Quota', 'Buck Only', 'Dog Hunting', 'Bonus'])).toEqual([
      'Bonus',
      'Buck Only',
      'Quota',
      'Dog Hunting',
    ]);
    expect(bagRulesFirst(['Quota', 'Youth'])).toEqual(['Quota', 'Youth']);
  });

  it('render first, filled, with an icon and the tag’s own text', async () => {
    render(
      <InRouter>
        <TagBadges tags={['Quota', 'Bonus', 'Buck Only']} />
      </InRouter>,
    );
    const quota = await screen.findByText('Quota');
    const badges = [screen.getByText('Bonus'), screen.getByText('Buck Only'), quota].map((label) =>
      around(label, '.mantine-Badge-root'),
    );
    // In the document's order: Bonus, Buck Only, then Quota.
    expect(badges[0]?.compareDocumentPosition(badges[1] as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(badges[1]?.compareDocumentPosition(badges[2] as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    for (const badge of badges.slice(0, 2)) {
      expect(badge).toHaveAttribute('data-variant', 'filled');
      expect(badge.querySelector('svg')).not.toBeNull();
    }
    expect(badges[0]).toHaveTextContent(/^Bonus$/);
    expect(badges[1]).toHaveTextContent(/^Buck Only$/);
    expect(badges[2]).toHaveAttribute('data-variant', 'light');
  });

  it('keep white text readable on their red in light and dark mode', () => {
    const red = bagRuleRed();
    // A filled badge's colour is the same shade in both schemes: white on it, and it against each page.
    expect(contrast('#ffffff', red)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(red, PAGE_BACKGROUND.light)).toBeGreaterThanOrEqual(3);
    expect(contrast(red, DARK_BODY)).toBeGreaterThan(1.5);
  });

  it('give the filter’s four chips their icon, and their red once picked', async () => {
    const user = userEvent.setup();
    function Filter(): React.JSX.Element {
      const [value, setValue] = useState<string[]>([]);
      return <HuntSpecificsFilter chips={SPECIFIC_CHIPS} value={value} onChange={setValue} otherAnimals={false} />;
    }
    render(
      <InRouter>
        <Filter />
      </InRouter>,
    );
    const group = await screen.findByRole('group', { name: 'Hunt specifics' });
    const label = (name: string): HTMLElement =>
      around(within(group).getByRole('checkbox', { name }), '.mantine-Chip-root');
    for (const name of ['Bonus', 'Antler restricted', 'Antlerless only', 'Buck only']) {
      expect(label(name).querySelector('label svg'), name).not.toBeNull();
    }
    expect(label('Dog hunting').querySelector('label svg')).toBeNull();

    await user.click(within(group).getByRole('checkbox', { name: 'Buck only' }));
    expect(within(group).getByRole('checkbox', { name: 'Buck only' })).toBeChecked();
    expect(label('Buck only').getAttribute('style') ?? '').toContain('red-9');
  });
});
