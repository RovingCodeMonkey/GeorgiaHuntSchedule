import { describe, expect, it } from 'vitest';
import { helpSections, type HelpFacts, type HelpText } from '../../src/domain/help-page.js';

const FACTS: HelpFacts = {
  stateName: 'Georgia',
  regulationsUrl: 'https://regulations.example.org',
  contact: true,
  assistants: true,
};

const textsOf = (facts: HelpFacts): HelpText[] =>
  helpSections(facts).flatMap((s) => [...s.text, ...(s.list ?? []), ...s.questions.flatMap((q) => q.answer)]);
const idsOf = (facts: HelpFacts): string[] =>
  helpSections(facts).flatMap((s) => [s.id, ...s.questions.map((q) => q.id)]);

describe('the help page’s words', () => {
  it('have an address of their own for every section and question', () => {
    const ids = idsOf(FACTS);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });

  it.each([true, false])('lead only to parts that are there (assistants and an address: %s)', (on) => {
    const facts = { ...FACTS, contact: on, assistants: on };
    const ids = idsOf(facts);
    const parts = textsOf(facts).flatMap((text) =>
      typeof text === 'string' ? [] : text.flatMap((p) => (typeof p === 'object' && 'part' in p ? [p.part] : [])),
    );
    expect(parts.length).toBeGreaterThan(0);
    for (const part of parts) expect(ids).toContain(part);
  });

  it('say nothing of trips until they are announced', () => {
    expect(JSON.stringify(helpSections(FACTS))).not.toMatch(/\btrips?\b/i);
  });
});
