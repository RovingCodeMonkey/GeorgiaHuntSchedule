import { describe, expect, it } from 'vitest';
import { cmaCounties, mainText } from '../../src/services/data-sources/cwd-page.js';

const NAMES = ['Atkinson', 'Berrien', 'Coffee', 'Cook', 'Lanier', 'Lowndes', 'Early', 'Ben Hill'];

/** Shaped like DNR's page (Dec 2026), trimmed. */
const PAGE = `<!DOCTYPE html><html><head><title>CWD</title><style>p{color:red}</style>
<script>var counties = "Early County";</script></head>
<body><header><a href="/">Wildlife Resources</a></header>
<nav><ul><li>Hunting</li><li>Early County news</li></ul></nav>
<main>
<p>These results include the first detection in Coffee County and will result in both Coffee and Cook counties to be added to the CMA.</p>
<p>Georgia DNR has implemented the state&rsquo;s CWD Response Plan and established a CWD Management Area (CMA), which includes the county where the positive samples were found.</p>
<p>The current CMA includes Atkinson, Lanier, Berrien, Lowndes, Coffee and Cook&nbsp;counties.</p>
<!-- old: The current CMA includes Ben Hill county. -->
</main>
<footer>&copy; Georgia DNR</footer></body></html>`;

describe('mainText', () => {
  it('drops scripts, styles, navigation, header, footer and comments, and decodes entities', () => {
    const text = mainText(PAGE);
    expect(text).not.toMatch(/Wildlife Resources|Hunting|color:red|var counties|Ben Hill|Georgia DNR$/);
    expect(text).toContain('the state’s CWD Response Plan');
    expect(text).toContain('Coffee and Cook counties.');
  });

  it('ignores a changed menu', () => {
    expect(mainText(PAGE.replace('<li>Hunting</li>', '<li>Fishing</li>'))).toBe(mainText(PAGE));
  });
});

describe('cmaCounties', () => {
  it('reads the counties a sentence says the area includes', () => {
    expect(cmaCounties(mainText(PAGE), NAMES)).toEqual(['Atkinson', 'Berrien', 'Coffee', 'Cook', 'Lanier', 'Lowndes']);
  });

  it('reads none when no sentence says what the area includes', () => {
    expect(cmaCounties('Coffee and Cook counties are to be added to the CMA.', NAMES)).toEqual([]);
    expect(cmaCounties('', NAMES)).toEqual([]);
  });

  it('matches whole, capitalised names only', () => {
    expect(cmaCounties('The CMA includes Cooks Bay and early counties.', NAMES)).toEqual([]);
    expect(cmaCounties('The CMA includes Ben Hill and Early counties.', NAMES)).toEqual(['Ben Hill', 'Early']);
  });
});
