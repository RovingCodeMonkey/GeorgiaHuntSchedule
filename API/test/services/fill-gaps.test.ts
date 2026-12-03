import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import type { DocumentSource } from '../../src/domain/document.js';
import type { DraftHunt, ExtractedHunt } from '../../src/domain/hunt.js';
import type { LlmProvider, StructuredRequest, StructuredResult } from '../../src/infra/llm/types.js';
import { createLogger } from '../../src/lib/logger.js';
import type { ParseIssue } from '../../src/parser/listings.js';
import { fillGaps } from '../../src/services/fill-gaps.js';

const doc: DocumentSource = {
  pageCount: 60,
  pages: () => Promise.resolve([]),
  subset: () => Promise.resolve(new Uint8Array([0x25, 0x50, 0x44, 0x46])),
};

/** Answers each call with the next canned response and records the briefs it was sent. */
function fakeLlm(responses: ExtractedHunt[][]): LlmProvider & { briefs: string[] } {
  const briefs: string[] = [];
  return {
    name: 'fake',
    briefs,
    generateStructured<S extends z.ZodType>(req: StructuredRequest<S>): Promise<StructuredResult<z.infer<S>>> {
      briefs.push(req.parts.map((p) => (p.type === 'text' ? p.text : '[pdf]')).join('\n'));
      const hunts = responses.shift() ?? [];
      return Promise.resolve({ data: { hunts } as z.infer<S>, model: 'fake' });
    },
  };
}

const parserDraft = (overrides: Partial<DraftHunt>): DraftHunt => ({
  origin: 'parser',
  page: 47,
  area_key: 'REDLANDS WMA',
  location_type: 'WMA',
  location_name: 'Redlands WMA',
  counties: [],
  animals: ['Deer', 'Bear'],
  weapon_type: 'Archery',
  date_ranges: [{ start: { month: 9, day: 12 }, end: { month: 10, day: 9 } }],
  follows_state_season: false,
  dates_not_published: false,
  weekdays: [],
  specifications: [],
  quota_slots: null,
  bag_limit_notes: '',
  source_text: 'Sept. 12-Oct. 9',
  ...overrides,
});

const llmHunt = (overrides: Partial<ExtractedHunt>): ExtractedHunt => ({
  page_index: 1,
  location_type: 'WMA',
  location_name: 'Redlands WMA',
  counties: [],
  animal: 'Deer',
  weapon_type: 'Archery',
  date_ranges: [{ start: { month: 9, day: 12 }, end: { month: 10, day: 9 } }],
  follows_state_season: false,
  dates_not_published: false,
  weekdays: [],
  specifications: [],
  quota_slots: null,
  bag_limit_notes: '',
  source_text: '',
  ...overrides,
});

const issue: ParseIssue = {
  page: 47,
  area: 'Redlands WMA',
  message: 'impossible date range (end before start)',
  text: 'May 16-3, Hogs may be taken with dogs.',
};

const deps = (llm: LlmProvider) => ({ llm, logger: createLogger('error') });
const opts = { referencePages: [], pagesPerChunk: 5, concurrency: 1 };

describe('fillGaps', () => {
  it('keeps parser records and adds only what the parser lacks', async () => {
    const llm = fakeLlm([
      [
        llmHunt({ animal: 'Deer' }), // already parsed (as part of "Deer & Bear")
        llmHunt({ animal: 'Bear' }),
        llmHunt({
          animal: 'Coyote',
          weapon_type: 'Not Specified',
          date_ranges: [{ start: { month: 5, day: 16 }, end: { month: 5, day: 31 } }],
        }),
      ],
    ]);
    const result = await fillGaps([issue], [parserDraft({})], doc, deps(llm), opts);

    expect(result.llmCalls).toBe(1);
    expect(result.unresolved).toEqual([]);
    expect(result.drafts.map((d) => [d.origin, d.animals.join('+')])).toEqual([
      ['parser', 'Deer+Bear'],
      ['llm', 'Coyote'],
    ]);
    expect(llm.briefs[0]).toContain('May 16-3');
  });

  it('retries once when the LLM adds nothing, then reports the issue unresolved', async () => {
    const llm = fakeLlm([[llmHunt({ animal: 'Deer' })], [llmHunt({ animal: 'Bear' })]]);
    const result = await fillGaps([issue], [parserDraft({})], doc, deps(llm), opts);

    expect(result.llmCalls).toBe(2);
    expect(result.unresolved).toEqual([issue]);
    expect(result.drafts).toHaveLength(1);
  });

  it("maps the LLM's spelling of an area onto the parser's name", async () => {
    const nf: ParseIssue = { ...issue, area: 'Chattahoochee National Forest (Outside of WMAS)', page: 50 };
    const llm = fakeLlm([
      [
        llmHunt({
          location_name: 'Chattahoochee National Forest (Outside of WMAs) (West of I-75)',
          weapon_type: 'Firearms',
          date_ranges: [],
          dates_not_published: true,
        }),
      ],
    ]);
    const result = await fillGaps([nf], [], doc, deps(llm), opts);

    expect(result.drafts[0]?.location_name).toBe('Chattahoochee National Forest (Outside of WMAS) (West of I-75)');
    expect(result.drafts[0]?.area_key).toBe('CHATTAHOOCHEE NATIONAL FOREST OUTSIDE OF WMAS');
    expect(result.unresolved).toEqual([]);
  });
});
