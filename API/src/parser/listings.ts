import type { BookletProfile } from '../config/profile.js';
import type { ExcerptBox, ExcerptIcon, ExcerptLine, ExcerptLineKind } from '../domain/booklet.js';
import type { DraftHunt, LocationType, SpecificationTag, Weekday } from '../domain/hunt.js';
import type { IconLegend } from '../domain/legend.js';
import { uprightItems, type PageText, type TextItem } from '../domain/text.js';
import { isBullet, isDecoration, learnFontRoles, startsWithBullet, type FontRoles } from './font-roles.js';
import { decodeHuntLine, type DecodedHunt } from './hunt-line.js';
import { parseDateList } from './dates.js';
import { DEFAULT_LAYOUT_OPTIONS, joinItems, readingOrderLines, type Line } from './layout.js';
import { legendBox, resolveIcon } from './legend.js';
import { readSeasonLimit } from './season-limit.js';
import { areaKey, cleanNote, isUpperCase, joinHeaderLines, normalizeHeader, toTitleCase } from './text.js';
import { closedAnimals, isWeekdayLabel, speciesOf, speciesWithWeapon, weaponsOf, weekdaysOf } from './vocab.js';

/** A problem the parser could not resolve; pages with issues are sent to the LLM. */
export interface ParseIssue {
  readonly page: number;
  readonly area: string | null;
  readonly message: string;
  readonly text: string;
}

export interface ParsedArea {
  readonly key: string;
  readonly name: string;
  readonly type: LocationType;
  readonly pages: readonly number[];
  /** Area-wide tags (Antler Restricted, Archery Only Area) applied to matching hunts. */
  readonly areaTags: readonly SpecificationTag[];
  /** Non-hunt amenities from header icons (dog training, ranges). */
  readonly attributes: readonly string[];
  readonly huntCount: number;
  /** Set when the booklet states the area has no hunts this year (not a parsing gap). */
  readonly noHuntsReason: string | null;
}

/** How every "»" bullet line was handled — lets verification prove no hunt line was dropped. */
export interface BulletStats {
  /** Decoded into a hunt draft. */
  hunts: number;
  /** Explicit "no season" statements. */
  noSeason: number;
  /** Could not be decoded (reported as issues). */
  unparsed: number;
  /** Inside AREA NOTES / DIRECTIONS / dog-training boxes (intentionally not hunts). */
  nonHuntSections: number;
  /** Before any area header — would indicate a missed area. */
  outsideArea: number;
}

/** An area's whole listing as printed, line by line, for the booklet excerpt. */
export interface ParsedListing {
  /** Unique per booklet: the area key, with "#2" when a name is printed twice. */
  readonly key: string;
  readonly name: string;
  readonly type: LocationType;
  readonly lines: readonly ExcerptLine[];
}

export interface ListingParseResult {
  readonly areas: readonly ParsedArea[];
  readonly listings: readonly ParsedListing[];
  readonly bullets: Readonly<BulletStats>;
  readonly hunts: readonly DraftHunt[];
  readonly issues: readonly ParseIssue[];
  /** Facts worth a reviewer's attention that are not parsing gaps (e.g. dates missing from the booklet). */
  readonly notices: readonly string[];
  readonly roles: FontRoles;
}

export interface ListingParserDeps {
  readonly legend: IconLegend;
  readonly profile: BookletProfile;
}

/**
 * Parses area listings (WMA/PFA, State Park, VPA, Federal) from their pages in
 * reading order. Areas may continue across columns and pages.
 */
export function parseListings(pages: readonly PageText[], deps: ListingParserDeps): ListingParseResult {
  const perPage = pages.map((p) => ({ page: p.page, ...pageLines(p) }));
  const roles = learnFontRoles(
    perPage.flatMap((p) => p.lines),
    deps.legend,
    deps.profile,
  );
  const parser = new ListingStateMachine(roles, deps);
  for (const { page, lines, display } of perPage) parser.processPage(page, lines, display);
  return { ...parser.finish(), roles };
}

// ---------------------------------------------------------------------------
// Page preprocessing
// ---------------------------------------------------------------------------

interface PageLine extends Line {
  readonly page: number;
}

/** Items much taller than body text are titles/ads; they are returned separately as display text. */
function splitDisplayText(page: PageText): { content: TextItem[]; display: string } {
  const upright = uprightItems(page.items);
  const heights = upright.map((i) => i.height).sort((a, b) => a - b);
  const median = heights[Math.floor(heights.length / 2)] ?? 0;
  const limit = median * 1.4;
  return {
    content: upright.filter((i) => i.height <= limit),
    display: upright
      .filter((i) => i.height > limit)
      .map((i) => i.str)
      .join(' '),
  };
}

function pageLines(page: PageText): { lines: PageLine[]; display: string } {
  const box = legendBox(page);
  const { content, display } = splitDisplayText(page);
  const items = content.filter(
    (i) =>
      !isDecoration(i.str) && // "■ BANKS LAKE NWR" → "BANKS LAKE NWR"
      !(box && i.x >= box.minX && i.x <= box.maxX && i.y >= box.minY && i.y <= box.maxY),
  );
  const lines = readingOrderLines({ ...page, items }, DEFAULT_LAYOUT_OPTIONS);
  return { lines: lines.map((l) => ({ ...l, page: page.page })), display };
}

// ---------------------------------------------------------------------------
// State machine
// ---------------------------------------------------------------------------

/** A species box ("DEER", "SMALL GAME SEASONS") or sub-area within an area. */
interface BoxState {
  readonly animals: readonly string[] | null;
  readonly subArea: string | null;
  readonly header: string;
  readonly page: number;
  /** The current label's weapons: several for "ARCHERY & PRIMITIVE", whose hunts become one draft each. */
  weapons: readonly string[] | null;
  /** Weapons declared at species-box level (before any sub-area label); sub-areas inherit them. */
  baseWeapons: readonly string[] | null;
  weekdays: readonly Weekday[];
  readonly notes: string[];
  /** The label the box's prose stands under, as it was when its state season was read. */
  prose: { readonly weapons: readonly string[] | null; readonly weekdays: readonly Weekday[] };
  readonly hunts: {
    readonly decoded: DecodedHunt;
    /** The label's weapons when the hunt line was read. */
    readonly weapons: readonly string[] | null;
    readonly page: number;
    readonly line: number;
  }[];
  /** Excerpt line of the box's heading (-1 when none), and of its prose. */
  headerLine: number;
  readonly noteLines: number[];
}

interface AreaState {
  readonly name: string;
  readonly key: string;
  /** The listing's excerpt key (`key`, or `key#2` for a name printed again). */
  readonly excerptKey: string;
  /** The listing as printed, for the excerpt. */
  readonly lines: ExcerptLine[];
  /** Excerpt lines whose text went to `text` (area notes and loose prose). */
  readonly noteLines: number[];
  /** The last physical line recorded, to tell wrapped prose from a new paragraph. */
  lastPhysical: PageLine | null;
  readonly type: LocationType;
  readonly pages: Set<number>;
  readonly areaTags: SpecificationTag[];
  /** Animals an "Archery Only Area, except …" line leaves out ("except small game"). */
  readonly archeryExcept: string[];
  /**
   * Hunts of this area (indexes in the parser's hunts) that print no weapon and kept their default one. When the
   * notes say the area is archery only for every animal (`archeryAllText`), `closeArea` makes them Archery.
   */
  readonly defaultWeapon: number[];
  /** Where the area's hunts start in the parser's hunts. */
  readonly firstHunt: number;
  /** Animals with a limited season of their own, which the area's general small game season then leaves out. */
  readonly ownSeasons: { readonly animal: string; readonly part: string | null }[];
  readonly attributes: string[];
  readonly text: string[];
  /** Every line of the listing, for area-level statements. */
  readonly allText: string[];
  /** Explicit "no season" statements seen in this area. */
  noSeasonStatements: number;
  huntCount: number;
}

type Mode = 'idle' | 'area' | 'notes' | 'directions' | 'skip';
type LineKind = 'bullet' | 'icons' | 'info' | 'header' | 'label' | 'body';

class ListingStateMachine {
  private readonly areas: ParsedArea[] = [];
  private readonly hunts: DraftHunt[] = [];
  private readonly issues: ParseIssue[] = [];
  private readonly notices: string[] = [];
  private readonly listings: ParsedListing[] = [];
  private readonly excerptKeys = new Set<string>();
  private readonly crossReferences: {
    readonly key: string;
    readonly excerptKey: string;
    readonly name: string;
    readonly type: LocationType;
    readonly page: number;
    readonly target: string;
  }[] = [];
  private readonly bullets: BulletStats = { hunts: 0, noSeason: 0, unparsed: 0, nonHuntSections: 0, outsideArea: 0 };

  private section: LocationType = 'WMA';
  private mode: Mode = 'idle';
  private area: AreaState | null = null;
  private box: BoxState | null = null;

  constructor(
    private readonly roles: FontRoles,
    private readonly deps: ListingParserDeps,
  ) {}

  private get vocab(): BookletProfile['listings'] {
    return this.deps.profile.listings;
  }

  finish(): Omit<ListingParseResult, 'roles'> {
    this.closeArea();
    this.resolveCrossReferences();
    return {
      areas: this.areas,
      listings: this.listings,
      hunts: this.hunts,
      issues: this.issues,
      notices: this.notices,
      bullets: this.bullets,
    };
  }

  /**
   * A "same season dates and regulations as X" listing's excerpt: its own lines, then X's boxes and seasons
   * marked as copied. Returns where each of X's lines went (absent: not copied).
   */
  private copyListing(refKey: string, targetKey: string): Map<number, number> {
    const moved = new Map<number, number>();
    const index = this.listings.findIndex((l) => l.key === refKey);
    const ref = this.listings[index];
    const target = this.listings.find((l) => l.key === targetKey);
    if (!ref || !target) return moved;
    const lines = [...ref.lines];
    let directions = false; // the other area's directions aren't this one's
    target.lines.forEach((line, k) => {
      if (line.kind === 'heading') directions = this.vocab.directionsHeader.test(normalizeHeader(line.text));
      if (directions || line.kind === 'title' || line.kind === 'icons' || line.kind === 'info') return;
      moved.set(k, lines.length);
      lines.push({ ...line, copied: true });
    });
    this.listings[index] = { ...ref, lines };
    return moved;
  }

  /** Copies the referenced area's hunts to areas that say "same season dates and regulations as X". */
  private resolveCrossReferences(): void {
    for (const ref of this.crossReferences) {
      const targetKey = areaKey(ref.target);
      const target = this.areas.find((a) => a.key === targetKey || a.key.startsWith(`${targetKey} `));
      const copies = target ? this.hunts.filter((h) => h.area_key === target.key) : [];
      if (!target || copies.length === 0) {
        this.issues.push({
          page: ref.page,
          area: ref.name,
          message: `cross-reference not found: ${ref.target}`,
          text: ref.name,
        });
        continue;
      }
      const targetExcerpt = copies[0]?.excerpt?.key;
      const moved = targetExcerpt ? this.copyListing(ref.excerptKey, targetExcerpt) : new Map<number, number>();
      for (const hunt of copies) {
        const lines = (hunt.excerpt?.lines ?? []).flatMap((k) => {
          const to = moved.get(k);
          return to === undefined ? [] : [to];
        });
        this.hunts.push({
          ...hunt,
          excerpt: lines.length > 0 ? { key: ref.excerptKey, lines } : undefined,
          page: ref.page,
          area_key: ref.key,
          location_type: ref.type,
          location_name: hunt.location_name.replace(target.name, ref.name),
          counties: [],
          bag_limit_notes: [`Same seasons as ${target.name}`, hunt.bag_limit_notes].filter(Boolean).join('; '),
        });
      }
      const index = this.areas.findIndex((a) => a.key === ref.key);
      const area = this.areas[index];
      if (area) this.areas[index] = { ...area, huntCount: copies.length };
    }
  }

  processPage(page: number, lines: readonly PageLine[], display: string): void {
    const sectionMatch = this.vocab.sectionTitles.find((s) => s.pattern.test(display));
    if (sectionMatch) {
      this.closeArea();
      this.section = sectionMatch.type;
    }

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      this.area?.pages.add(page);
      i = this.processLine(page, lines, i);
    }
  }

  /** Handles lines[i] (and any lines it consumes); returns the index of the last consumed line. */
  private processLine(page: number, lines: readonly PageLine[], i: number): number {
    const line = lines[i];
    if (!line) return i;
    const kind = this.classify(line);
    const vocab = this.vocab;

    // Noise-only continuation of a wrapped header ("SMALL GAME & WATERFOWL" / "SEASONS").
    if ((kind === 'header' || kind === 'label') && isNoiseOnly(line.text, vocab)) {
      this.appendToHeading(line);
      return i;
    }
    if (kind === 'header' && !this.isVocabHeader(line.text)) return this.handleNameHeader(page, lines, i);

    const area = this.area;
    if (!area) {
      if (kind === 'bullet') this.bullets.outsideArea++;
      return i;
    }
    const text = line.text;
    const upper = normalizeHeader(text);
    area.allText.push(text);

    if (kind === 'header' || kind === 'label') {
      const mode: Mode | null = vocab.areaNotesHeader.test(upper)
        ? 'notes'
        : vocab.directionsHeader.test(upper)
          ? 'directions'
          : vocab.nonHuntBoxes.test(upper)
            ? 'skip'
            : null;
      if (mode) {
        this.record('heading', lines, i);
        return this.switchMode(mode, i);
      }
    }

    if (this.applyTagLine(line, area)) {
      this.record('info', lines, i);
      return i;
    }
    if (this.mode === 'directions' || this.mode === 'notes') {
      if (kind === 'bullet') {
        this.bullets.nonHuntSections++;
        this.record('item', lines, i);
      } else {
        const at = this.record('body', lines, i);
        if (this.mode === 'notes') {
          area.text.push(text);
          area.noteLines.push(at);
        }
      }
      return i;
    }

    if (kind === 'label') {
      const label = this.joinWrappedLabel(lines, i);
      const before = this.box;
      const as = this.handleBoxHeader(page, kind, label.text);
      if (as) {
        this.recordBoxLine(as, before, lines, i, label.last);
        return label.last;
      }
    }
    if (kind === 'header') {
      const before = this.box;
      const as = this.handleBoxHeader(page, kind, text);
      if (as) {
        this.recordBoxLine(as, before, lines, i, i);
        return i;
      }
    }
    if (this.mode === 'skip') {
      if (kind === 'bullet') this.bullets.nonHuntSections++;
      this.record(kind === 'bullet' ? 'item' : 'body', lines, i);
      return i;
    }

    // "»" lines, and date lines whose bullet is missing in the booklet ("TURKEY" / "Apr. 3-May 15").
    // A date that continues a wrapped sentence ("…accepted Aug. 15-" / "Sept. 15 at …") is prose.
    const previous = lines[i - 1];
    const continuesProse =
      previous?.block === line.block &&
      this.classify(previous) === 'body' &&
      /(?:[-–,]|\b(?:after|through))\s*$/.test(previous.text); // "…state season after" / "Nov. 15."
    if (
      kind === 'bullet' ||
      (this.box && !continuesProse && (this.startsWithDate(line) || this.startsWithSpeciesLabel(line)))
    ) {
      return this.handleHuntLine(page, lines, i);
    }

    const at = this.record('body', lines, i);
    if (this.box) {
      this.addNote(this.box, text);
      this.box.noteLines.push(at);
    } else {
      area.text.push(text);
      area.noteLines.push(at);
    }
    return i;
  }

  // ----- the excerpt -----

  /**
   * Records lines[from..to] as one excerpt line of the current area and returns its index. Prose wrapped over
   * several lines joins the paragraph before it, and a note's bullet takes its indented wrapped lines.
   */
  private record(kind: ExcerptLineKind, lines: readonly PageLine[], from: number, to: number = from): number {
    const area = this.area;
    if (!area) return -1;
    const physical = lines.slice(from, to + 1);
    const first = physical[0];
    if (!first) return -1;
    const items = physical.flatMap((l) => l.items);
    const isGlyph = (i: TextItem): boolean => this.isGlyph(i);
    const text = printedText(items.filter((i) => !isGlyph(i)));
    const icons = this.iconsOf(items.filter(isGlyph));
    const box = boxOf(physical.filter((l) => l.page === first.page && l.block === first.block).flatMap((l) => l.items));
    const previous = area.lines.at(-1);
    const last = area.lastPhysical;
    area.lastPhysical = physical.at(-1) ?? first;

    if (kind === 'body' && previous && icons.length === 0 && last && continuesProse(previous, last, first)) {
      area.lines[area.lines.length - 1] = {
        ...previous,
        text: joinProse(previous.text, text),
        box: previous.page === first.page && previous.box && box ? unionBox(previous.box, box) : previous.box,
      };
      return area.lines.length - 1;
    }
    area.lines.push({ kind, text, ...(icons.length > 0 ? { icons } : {}), page: first.page, box });
    return area.lines.length - 1;
  }

  /** A box or label line; a line that opened a box becomes its heading line. */
  private recordBoxLine(
    kind: ExcerptLineKind,
    before: BoxState | null,
    lines: readonly PageLine[],
    from: number,
    to: number,
  ): void {
    const at = this.record(kind, lines, from, to);
    const box = this.box;
    if (box && box !== before) box.headerLine = at;
    else if (box && kind === 'body') box.noteLines.push(at);
  }

  /** "SEASONS" left over from a wrapped heading joins the heading it continues. */
  private appendToHeading(line: PageLine): void {
    const area = this.area;
    const previous = area?.lines.at(-1);
    if (!area || !previous || !['box', 'label', 'heading'].includes(previous.kind)) return;
    area.lines[area.lines.length - 1] = { ...previous, text: `${previous.text} ${printedText(line.items)}`.trim() };
    area.lastPhysical = line;
  }

  /** Icon and quota glyphs with their names in the booklet's legend. */
  private iconsOf(items: readonly TextItem[]): ExcerptIcon[] {
    const legend = this.deps.legend;
    const icons: ExcerptIcon[] = [];
    for (const item of items) {
      const str = item.str.trim();
      if (str === '') continue;
      if (this.roles.quota.has(item.font)) {
        const quota = legendName(legend.entries.find((e) => e.effect.kind === 'quota')?.description ?? 'Quota');
        for (const m of str.matchAll(/Q(\d+)?/g)) {
          icons.push({ glyph: m[0], name: m[1] ? `${quota} (${m[1]})` : quota });
        }
        continue;
      }
      for (const glyph of str.split(/\s+/)) {
        const effect = resolveIcon(legend, item.font, glyph);
        const same = effect ? JSON.stringify(effect) : null;
        const entry =
          legend.entries.find((e) => e.glyph === glyph && JSON.stringify(e.effect) === same) ??
          legend.entries.find((e) => e.glyph === glyph);
        icons.push({ glyph, name: legendName(entry?.description ?? glyph) });
      }
    }
    return icons.slice(0, 12);
  }

  /**
   * Joins a label wrapped over several lines ("EAST OF EBENEZER RD. (INCLUDES" / "LAKE JULIETTE):",
   * "Wednesdays, Saturdays during" / "state season"). Stops at a line that is itself vocabulary
   * (a weapon or species label) or once the label is closed by a trailing colon.
   */
  private joinWrappedLabel(lines: readonly PageLine[], i: number): { text: string; last: number } {
    const first = lines[i];
    let text = first?.text ?? '';
    let last = i;
    if (this.isVocabLabel(text)) return { text, last };
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j];
      if (!first || !next) break;
      if (next.block !== first.block || this.classify(next) !== 'label') break;
      if (/:\s*$/.test(text) || this.isVocabLabel(next.text)) break;
      text = `${text} ${next.text}`;
      last = j;
    }
    return { text, last };
  }

  private isVocabLabel(text: string): boolean {
    const vocab = this.vocab;
    return (
      weaponsOf(text, vocab) !== null ||
      speciesOf(text, vocab) !== null ||
      speciesWithWeapon(text, vocab) !== null ||
      isWeekdayLabel(text, vocab) ||
      isAreaTagText(text) ||
      vocab.areaNotesHeader.test(normalizeHeader(text)) ||
      vocab.directionsHeader.test(normalizeHeader(text)) ||
      vocab.nonHuntBoxes.test(text)
    );
  }

  private switchMode(mode: Mode, i: number): number {
    this.closeBox();
    this.mode = mode;
    return i;
  }

  /** An upper-case header that isn't vocabulary: a new area name, or a sub-area within the current one. */
  private handleNameHeader(page: number, lines: readonly PageLine[], i: number): number {
    const nameLines: string[] = [];
    let j = i;
    while (j < lines.length) {
      const next = lines[j];
      if (!next || this.classify(next) !== 'header') break;
      // A name ending in a dash/slash continues even through vocabulary words ("ALTAMAHA WMA—" / "WATERFOWL").
      const previous = nameLines.at(-1)?.trim() ?? '';
      if (previous.endsWith(')')) break; // a parenthetical suffix "(OUTSIDE OF WMAS)" closes the name
      const continues = /[-–—/&,]$/.test(previous);
      if (!continues && this.isVocabHeader(next.text)) break;
      nameLines.push(next.text);
      j++;
    }
    const name = joinHeaderLines(nameLines);
    const after = lines[j];
    const afterKind = after ? this.classify(after) : null;
    const hasAreaWord = this.deps.profile.locationSuffixes.some((s) => s.pattern.test(normalizeHeader(name)));
    const isArea = afterKind === 'icons' || afterKind === 'info' || (hasAreaWord && afterKind !== 'bullet');

    if (!isArea) {
      if (this.area) {
        this.openBox(page, normalizeHeader(name), null, toTitleCase(name, this.vocab.acronyms));
        const at = this.record('box', lines, i, j - 1);
        if (this.box) this.box.headerLine = at;
      }
      return j - 1;
    }

    this.closeArea();
    const display = toTitleCase(name, this.vocab.acronyms);
    const key = areaKey(display);
    let excerptKey = key;
    for (let n = 2; this.excerptKeys.has(excerptKey); n++) excerptKey = `${key}#${String(n)}`;
    this.excerptKeys.add(excerptKey);
    const area: AreaState = {
      name: display,
      key,
      excerptKey,
      lines: [],
      noteLines: [],
      lastPhysical: null,
      type: this.deps.profile.locationSuffixes.find((s) => s.pattern.test(normalizeHeader(name)))?.type ?? this.section,
      pages: new Set([page]),
      areaTags: [],
      archeryExcept: [],
      defaultWeapon: [],
      firstHunt: this.hunts.length,
      ownSeasons: [],
      attributes: [],
      text: [],
      allText: [],
      noSeasonStatements: 0,
      huntCount: 0,
    };
    this.area = area;
    this.mode = 'area';
    this.record('title', lines, i, j - 1);

    // Header icons, the area's tag line ("a Archery Only Area") and acres-phone lines that follow the name.
    while (j < lines.length) {
      const next = lines[j];
      const nextKind = next ? this.classify(next) : null;
      if (!next || nextKind === 'bullet') break;
      if (nextKind === 'icons') {
        this.applyHeaderIcons(next.items, area);
        this.record('icons', lines, j);
      } else if (nextKind === 'info' || this.applyTagLine(next, area)) this.record('info', lines, j);
      else break;
      j++;
    }
    return j - 1;
  }

  /** Species / weapon / weekday / sub-area headers. Returns the excerpt kind of a consumed line, else null. */
  private handleBoxHeader(page: number, kind: 'header' | 'label', rawText: string): ExcerptLineKind | null {
    const vocab = this.vocab;
    // "DEER (EAST OF I-75)": species plus a parenthetical sub-area.
    const { base, qualifier } = splitParenthetical(rawText, vocab);
    const text = base;
    const parenSubArea = qualifier ? toTitleCase(qualifier, vocab.acronyms) : null;

    const combo = speciesWithWeapon(text, vocab);
    const animals = combo?.animals ?? speciesOf(text, vocab);
    if (animals) {
      const subArea = parenSubArea ?? (kind === 'label' ? (this.box?.subArea ?? null) : null);
      this.openBox(page, normalizeHeader(text), animals, subArea);
      if (combo && this.box) this.box.weapons = combo.weapons;
      return 'box';
    }
    const box = this.box;
    const weapons = weaponsOf(text, vocab);
    if (weapons && box) {
      box.weapons = weapons;
      if (box.subArea === null) box.baseWeapons = weapons;
      box.weekdays = [];
      return 'label';
    }
    if (kind === 'label' && box && isWeekdayLabel(text, vocab)) {
      box.weekdays = weekdaysOf(text, vocab);
      return 'label';
    }
    const isStateSeasonPhrase = cleanNote(text.replace(vocab.stateSeasonText, ' ').replace(/\bduring\b/gi, '')) === '';
    if (kind === 'label' && box && (/:\s*\S/.test(text) || isStateSeasonPhrase)) {
      // "Montgomery Tract: Antler Restricted Area" / a wrapped "state season" — statements, not sub-areas.
      this.addNote(box, text);
      return 'body';
    }
    // "Squirrel & Waterfowl state season; no fox squirrel hunting.": those animals' season, not a sub-area.
    const season = kind === 'label' && box ? vocab.stateSeasonText.exec(text) : null;
    const seasonAnimals = season ? speciesOf(text.slice(0, season.index), vocab) : null;
    if (season && seasonAnimals && box) {
      this.openBox(page, normalizeHeader(text.slice(0, season.index)), seasonAnimals, box.subArea);
      if (this.box) this.addNote(this.box, text);
      return 'label';
    }
    if (kind === 'label' && box) {
      // A non-vocabulary label names a sub-area within the box ("FIELD 1 (MCDUFFIE)").
      this.openBox(page, box.header, box.animals, toTitleCase(cleanNote(text), vocab.acronyms));
      if (this.box) this.box.weapons = this.box.baseWeapons = box.baseWeapons;
      return 'label';
    }
    return null;
  }

  private handleHuntLine(page: number, lines: readonly PageLine[], i: number): number {
    const line = lines[i];
    if (!line) return i;
    const items: TextItem[] = [...line.items];
    let j = i;
    while (j + 1 < lines.length) {
      const next = lines[j + 1];
      const datesSoFar = parseDateList(joinItems(items)).ranges.length > 0;
      if (!next || !this.isContinuation(line, lines[j] ?? line, next, datesSoFar)) break;
      items.push(...next.items);
      j++;
    }

    const result = decodeHuntLine(items, { roles: this.roles, legend: this.deps.legend, profile: this.deps.profile });
    const at = this.record(result.kind === 'info' ? 'item' : 'hunt', lines, i, j);
    const counted = startsWithBullet(line.items[0]?.str ?? '');
    if (counted) {
      if (result.kind === 'hunt') this.bullets.hunts++;
      else if (result.kind === 'no-season') this.bullets.noSeason++;
      else if (result.kind === 'info') this.bullets.nonHuntSections++;
      else this.bullets.unparsed++;
    }
    if (result.kind === 'no-season' && this.area) this.area.noSeasonStatements++;
    if (result.kind === 'info' && this.box) this.addNote(this.box, result.source);
    if (result.kind === 'unparsed') {
      // Icon glyphs read as letters ("W C Q30"); spell out what they mean for the gap filler.
      const icons = [
        ...result.tags.filter((t) => t !== 'Quota'),
        ...(result.quotaSlots !== null
          ? [`Quota: ${String(result.quotaSlots)}`]
          : result.tags.includes('Quota')
            ? ['Quota']
            : []),
      ];
      this.issue(
        page,
        result.reason,
        icons.length > 0 ? `${result.source} [icons: ${icons.join(', ')}]` : result.source,
      );
    } else if (result.kind === 'hunt') {
      if (result.missingDates) {
        this.notices.push(
          `Booklet prints no dates on page ${String(page)} (${this.area?.name ?? 'unknown area'}): "${result.source}" — kept as Dates Not Published`,
        );
      }
      // No species box (e.g. a dove field listing): take the species from the area name if it names one.
      if (!this.box && this.area) {
        const named = mentionedSpecies(this.area.name, this.deps.profile);
        if (named.length === 1) this.openBox(page, normalizeHeader(this.area.name), named, null);
      }
      // Snapshot the box's current weapon/weekday context: later sub-headers must not rewrite earlier hunts.
      const box = this.box;
      if (box) {
        box.hunts.push({
          decoded: {
            ...result,
            weekdays: result.weekdays.length > 0 ? result.weekdays : box.weekdays,
          },
          weapons: box.weapons,
          page,
          line: at,
        });
      } else this.issue(page, 'hunt line outside a species box', result.source);
    }
    return j;
  }

  // ----- boxes & areas -----

  private openBox(page: number, header: string, animals: readonly string[] | null, subArea: string | null): void {
    this.closeBox();
    this.box = {
      animals,
      weapons: null,
      baseWeapons: null,
      weekdays: [],
      subArea,
      notes: [],
      prose: { weapons: null, weekdays: [] },
      hunts: [],
      page,
      header,
      headerLine: -1,
      noteLines: [],
    };
    this.mode = 'area';
  }

  /** Adds a line of prose to the box. The label above its state season is that season's, not one further down. */
  private addNote(box: BoxState, text: string): void {
    if (!this.vocab.stateSeasonText.test(box.notes.join(' '))) {
      box.prose = { weapons: box.weapons, weekdays: box.weekdays };
    }
    box.notes.push(text);
  }

  private closeBox(): void {
    const box = this.box;
    this.box = null;
    if (!box || !this.area) return;

    // Box notes are wrapped prose: join lines into one paragraph.
    const text = cleanNote(box.notes.join(' '));
    const boxNotes = text === '' ? [] : [text];
    const noteTags = qualifierTags(text, this.deps.profile);
    const proseLines = box.noteLines.length > 0 ? box.noteLines : [box.headerLine];
    // "No furbearer hunting." closes nothing but itself: the box's season is in its other sentences.
    const prose = openProse(text);
    const followsState = box.animals !== null && this.vocab.stateSeasonText.test(prose);
    if (box.animals && this.vocab.designatedDatesText.test(text)) this.ownSeason(box.animals, box.subArea);

    if (box.hunts.length > 0) {
      for (const { decoded, weapons, page, line } of box.hunts) {
        const tags = [...new Set([...decoded.tags, ...noteTags])];
        for (const hunt of splitArchers({ ...decoded, tags }, box.animals)) {
          // "State season & Dec. 1-Jan. 14": the label's state season, then the line's own dates.
          if (hunt.alsoStateSeason) {
            this.emit({ ...hunt, ranges: [], stateSeason: true }, page, box, boxNotes, [line], weapons);
          }
          this.emit(hunt, page, box, boxNotes, [line], weapons);
        }
      }
      if (!followsState) return;
      if (box.weekdays.length > 0 && cleanNote(prose.replace(this.vocab.stateSeasonText, ' ')) === '') {
        // "Wednesdays, Saturdays during" / "state season" heads the days listed below it: the same season, by its days.
        this.ownSeason(box.animals, box.subArea);
        return;
      }
      this.emitProseSeason(box, text, prose, noteTags, boxNotes, proseLines);
      return;
    }

    // A box with notes but no "»" lines. "No hunt this year. …" closes it, whatever the rest says.
    if (this.vocab.noHuntsText.exec(text)?.index === 0) return;
    if (followsState) {
      this.emitProseSeason(box, text, prose, noteTags, boxNotes, proseLines);
      return;
    }
    const dates = parseDateList(prose);
    if (this.vocab.noSeasonText.test(text) && (NO_SEASON_START.test(text) || dates.ranges.length === 0)) {
      this.area.noSeasonStatements++;
      return;
    }
    if (box.animals) {
      if (dates.ranges.length === 0 && dates.invalid.length === 0) return; // rule-only notes are not gaps
      if (dates.lists === 1 && dates.invalid.length === 0) {
        // Prose with a single date list ("Alligator hunting on Ocmulgee PFA allowed Sept. 5-7.").
        this.emit(
          {
            kind: 'hunt',
            animals: null,
            weapon: null,
            subArea: null,
            ranges: dates.ranges,
            stateSeason: false,
            datesNotPublished: false,
            weekdays: weekdaysOf(text, this.vocab),
            tags: noteTags,
            quotaSlots: null,
            notes: '',
            source: `${box.header}: ${text}`,
          },
          box.page,
          box,
          boxNotes,
          proseLines,
        );
      } else {
        // Several date lists in prose are ambiguous (units, meeting dates…): leave to the LLM.
        this.issue(box.page, 'species box with dates in prose', `${box.header}: ${text}`);
      }
    }
  }

  /**
   * The state season a box's prose gives its animals ("State seasons through Jan. 1."), alone or beside the box's
   * hunt lines ("Wed. & Sat. during state season." under two quota days). An animal those lines name for themselves
   * ("Rabbit: …" in a small game box) keeps their dates only.
   */
  private emitProseSeason(
    box: BoxState,
    text: string,
    prose: string,
    tags: readonly SpecificationTag[],
    boxNotes: readonly string[],
    lines: readonly number[],
  ): void {
    const vocab = this.vocab;
    const animals = box.animals ?? [];
    const { limit, rest } = readSeasonLimit(prose, vocab);
    const beside = box.hunts.length > 0;
    // "Heath Lake: State season.": the prose names the part of the area it opens.
    const part = beside ? partOf(prose, vocab) : null;
    const parts = part ? [part] : beside ? [{ name: null, season: rest }] : seasonParts(rest, vocab);
    const named = [...new Set(box.hunts.flatMap((h) => h.decoded.animals ?? []))].filter((a) => !animals.includes(a));
    const under: BoxState = {
      ...box,
      ...(beside ? { weapons: box.prose.weapons, weekdays: box.prose.weekdays } : {}),
      ...(vocab.restOfAreaText.test(prose) ? { subArea: null } : {}),
    };
    // "State seasons; archery only." names the weapon, for every animal of the box or the ones it says.
    const archers = archeryOnlyIn(text, animals, vocab);
    const groups = [
      { animals: archers, weapon: ARCHERY },
      { animals: animals.filter((a) => !archers.includes(a)), weapon: null },
    ];
    const drafts = groups.flatMap((group) => parts.map(({ name, season }) => ({ group, name, season })));
    for (const { group, name, season } of drafts) {
      if (group.animals.length === 0) continue;
      this.emit(
        {
          kind: 'hunt',
          ...group,
          subArea: name,
          ranges: [],
          stateSeason: true,
          ...(limit ? { seasonLimit: limit } : {}),
          ...(named.length > 0 ? { exceptAnimals: named } : {}),
          datesNotPublished: false,
          weekdays: weekdaysOf(season, vocab),
          tags,
          quotaSlots: null,
          notes: '',
          source: `${box.header}: ${text}`,
        },
        box.page,
        under,
        boxNotes,
        lines,
      );
    }
  }

  /** Notes that these animals have a season of their own at this place: the general one leaves them out. */
  private ownSeason(animals: readonly string[], subArea: string | null): void {
    const area = this.area;
    if (!area) return;
    for (const animal of animals) area.ownSeasons.push({ animal, part: subArea });
  }

  /**
   * Takes out of the area's general seasons ("SMALL GAME: State seasons") the animals with a season of their own, and
   * the ones the area's notes or the season's own close ("No fox or bobcat hunting."). An animal with a season of its
   * own in one part only ("QUAIL (WEST OF I-75)") keeps the general one in the other part.
   */
  private leaveOutAnimals(area: AreaState): void {
    const { profile } = this.deps;
    const { expansion } = profile.stateSeasons;
    const closed = closedAnimals(area.text.join(' '), profile);
    const ownAt = (place: string): string[] =>
      area.ownSeasons.filter((s) => placeName(area.name, s.part) === place).map((s) => s.animal);
    const inOtherPart: DraftHunt[] = [];
    for (let k = area.firstHunt; k < this.hunts.length; k++) {
      const hunt = this.hunts[k];
      if (!hunt?.follows_state_season) continue;
      const covers = new Set(hunt.animals.flatMap((a) => expansion[a] ?? []));
      const out = new Set(
        [...ownAt(hunt.location_name), ...closed, ...closedAnimals(hunt.bag_limit_notes, profile)].filter((a) =>
          covers.has(a),
        ),
      );
      const { except_animals: printed = [], ...general } = hunt;
      for (const { animal, part } of hunt.location_name === area.name ? area.ownSeasons : []) {
        const other = part === null ? undefined : this.vocab.otherPart[part];
        if (other === undefined || !covers.has(animal) || out.has(animal) || printed.includes(animal)) continue;
        out.add(animal);
        const place = placeName(area.name, other);
        if (!ownAt(place).includes(animal)) inOtherPart.push({ ...general, animals: [animal], location_name: place });
      }
      if (out.size > 0) this.hunts[k] = { ...hunt, except_animals: [...new Set([...printed, ...out])] };
    }
    this.hunts.push(...inOtherPart);
  }

  /**
   * A season stated only in the area notes ("Waterfowl hunting on PFA lake only allowed on
   * Wed., Dec. 9-Jan. 28; legal hours end at 12 noon."): one species, one date list, and an
   * explicit opening verb. Anything less certain stays a note.
   */
  private emitNoteHunts(area: AreaState, page: number): void {
    const profile = this.deps.profile;
    for (const sentence of cleanNote(area.text.join(' ')).split(/(?<=\.)\s+(?=[A-Z])/)) {
      if (!this.vocab.notesHuntText.test(sentence) || /^\s*no\b/i.test(sentence)) continue;
      const animals = mentionedSpecies(sentence, profile);
      const dates = parseDateList(sentence);
      if (animals.length !== 1 || dates.lists !== 1 || dates.invalid.length > 0 || dates.ranges.length === 0) continue;
      this.emit(
        {
          kind: 'hunt',
          animals,
          weapon: null,
          subArea: null,
          ranges: dates.ranges,
          stateSeason: false,
          datesNotPublished: false,
          weekdays: weekdaysOf(sentence, this.vocab),
          tags: qualifierTags(sentence, profile),
          quotaSlots: null,
          notes: sentence,
          source: sentence,
        },
        page,
        null,
        [],
        area.noteLines,
      );
    }
  }

  private closeArea(): void {
    this.closeBox();
    const area = this.area;
    if (!area) return;
    const firstPage = [...area.pages][0] ?? 0;
    this.emitNoteHunts(area, firstPage);
    this.applyArcheryAll(area);
    this.leaveOutAnimals(area);

    if (area.huntCount === 0) {
      const text = area.text.join(' ');
      const sameAs = this.vocab.sameSeasonsAsText.exec(text)?.[1]?.trim();
      if (sameAs) {
        // "This area has the same season dates and regulations as Dawson Forest WMA" — copied in finish().
        this.crossReferences.push({
          key: area.key,
          excerptKey: area.excerptKey,
          name: area.name,
          type: area.type,
          page: firstPage,
          target: sameAs,
        });
      } else if (
        this.vocab.datesNotPublishedText.test(text) ||
        /hunting (for .+ )?is offered|offers? .*hunts?/i.test(text)
      ) {
        const mentioned = mentionedSpecies(text, this.deps.profile);
        this.emit(
          {
            kind: 'hunt',
            animals: mentioned.length > 0 ? mentioned : ['Not Specified'],
            weapon: 'Not Specified',
            subArea: null,
            ranges: [],
            stateSeason: false,
            datesNotPublished: true,
            weekdays: [],
            tags: ['Dates Not Published'],
            quotaSlots: null,
            notes: text,
            source: text.slice(0, 300),
          },
          firstPage,
          null,
          [],
          area.noteLines,
        );
      } else if (this.noHuntsReason(area) === null) {
        this.issue(firstPage, 'area without any hunts', area.name);
      }
    }

    this.areas.push({
      key: area.key,
      name: area.name,
      type: area.type,
      pages: [...area.pages],
      areaTags: area.areaTags,
      attributes: area.attributes,
      huntCount: area.huntCount,
      noHuntsReason: area.huntCount === 0 ? this.noHuntsReason(area) : null,
    });
    if (area.lines.length > 0) {
      this.listings.push({ key: area.excerptKey, name: area.name, type: area.type, lines: area.lines });
    }
    this.area = null;
    this.mode = 'idle';
  }

  /**
   * An archery-only area whose notes say every animal is archery only ("No firearms hunting allowed"): its hunts
   * that printed no weapon take Archery too, not only the deer (`archeryOnlyAnimals`). Animals its line excepts
   * keep their default weapon, split into their own hunt when a box shares them. Run once the notes are read: they
   * often follow the hunts.
   */
  private applyArcheryAll(area: AreaState): void {
    if (area.defaultWeapon.length === 0 || !this.vocab.archeryAllText.test(area.text.join(' '))) return;
    for (const index of [...area.defaultWeapon].reverse()) {
      const hunt = this.hunts[index];
      if (!hunt) continue;
      const archers = hunt.animals.filter((a) => !area.archeryExcept.includes(a));
      if (archers.length === 0) continue;
      const kept = hunt.animals.filter((a) => area.archeryExcept.includes(a));
      const archery: DraftHunt = {
        ...hunt,
        animals: archers,
        weapon_type: 'Archery',
        specifications: [...new Set([...hunt.specifications, 'Archery Only Area' as const])],
      };
      this.hunts.splice(index, 1, archery, ...(kept.length > 0 ? [{ ...hunt, animals: kept }] : []));
    }
  }

  /** Why an area legitimately has no hunts ("No hunts this year", or only "no season" statements). */
  private noHuntsReason(area: AreaState): string | null {
    const stated = this.vocab.noHuntsText.exec(area.allText.join(' '))?.[0];
    if (stated) return stated;
    return area.noSeasonStatements > 0 ? 'Only "no season" statements listed' : null;
  }

  private emit(
    decoded: DecodedHunt,
    page: number,
    box: BoxState | null,
    extraNotes: readonly string[],
    lines: readonly number[],
    labelWeapons: readonly string[] | null = null,
  ): void {
    const area = this.area;
    if (!area) return;
    const excerptLines = [...new Set(lines.filter((k) => k >= 0))].sort((a, b) => a - b);
    const animals = decoded.animals ?? box?.animals ?? null;
    if (!animals || animals.length === 0) {
      this.issue(page, 'hunt without a species', decoded.source);
      return;
    }
    // The line's own weapon, else its label's: a label naming several ("ARCHERY & PRIMITIVE") gives a draft for each.
    const printedWeapons = decoded.weapon !== null ? [decoded.weapon] : (labelWeapons ?? box?.weapons ?? null);
    // An archery-only area's deer hunts print only dates: the area's line names the weapon. A printed weapon
    // always wins; a box shared with other animals ("DEER & SMALL GAME") splits so only the deer take Archery.
    const archeryArea = area.areaTags.includes('Archery Only Area');
    const archery =
      printedWeapons === null && archeryArea
        ? animals.filter((a) => this.vocab.archeryOnlyAnimals.includes(a) && !area.archeryExcept.includes(a))
        : [];
    const others = animals.filter((a) => !archery.includes(a));
    const notes = [...new Set([decoded.notes, ...extraNotes].map(cleanNote).filter(Boolean))];
    const subArea = decoded.subArea ?? box?.subArea ?? null;
    const weekdays = decoded.weekdays.length > 0 ? decoded.weekdays : (box?.weekdays ?? []);
    if (decoded.stateSeason && (decoded.seasonLimit || weekdays.length > 0)) this.ownSeason(animals, subArea);
    if (decoded.ranges.length > 0) {
      this.ownSeason(
        animals.filter((a) => this.vocab.ownDatesAnimals.includes(a)),
        subArea,
      );
    }

    const drafts = [archery, others].flatMap((group) =>
      (printedWeapons ?? [null]).map((printed) => ({ group, printed })),
    );
    for (const { group, printed } of drafts) {
      if (group.length === 0) continue;
      const isSmallGame = group.every((a) => this.vocab.smallGameAnimals.includes(a));
      const weapon = printed ?? (group === archery ? 'Archery' : isSmallGame ? 'Small Game Weapons' : 'Not Specified');
      // "Archery Only Area, except waterfowl": the excepted animals' hunts don't carry the tag, and neither does a
      // hunt printing a firearm (Clayhole Swamp's firearms deer hunts are outside its archery-only part).
      const excepted = group.some((a) => area.archeryExcept.includes(a));
      const firearm = printed !== null && this.vocab.firearmWeapons.includes(printed);
      const areaTags = excepted || firearm ? area.areaTags.filter((t) => t !== 'Archery Only Area') : area.areaTags;
      // "PRIMITIVE  State season." means the state's primitive weapons dates. A line naming its own weapon ("State
      // seasons; archery only.") follows the whole season with it, and so does an archery-only area.
      const ownSeason =
        decoded.stateSeason &&
        decoded.weapon === null &&
        printedWeapons !== null &&
        (printedWeapons.length > 1 || !areaTags.includes('Archery Only Area'));
      if (printed === null && group === others && archeryArea) area.defaultWeapon.push(this.hunts.length);
      this.hunts.push({
        origin: 'parser',
        page,
        area_key: area.key,
        location_type: area.type,
        location_name: placeName(area.name, subArea),
        counties: [],
        animals: group,
        weapon_type: weapon,
        date_ranges: decoded.ranges,
        follows_state_season: decoded.stateSeason,
        ...(ownSeason ? { own_weapon_season: true } : {}),
        ...(decoded.stateSeason && decoded.seasonLimit ? { season_limit: decoded.seasonLimit } : {}),
        ...(decoded.stateSeason && decoded.exceptAnimals ? { except_animals: decoded.exceptAnimals } : {}),
        dates_not_published: decoded.datesNotPublished,
        weekdays,
        specifications: [...new Set([...decoded.tags, ...areaTags])],
        quota_slots: decoded.quotaSlots,
        bag_limit_notes: notes.join('; '),
        source_text: decoded.source,
        ...(excerptLines.length > 0 ? { excerpt: { key: area.excerptKey, lines: excerptLines } } : {}),
      });
    }
    area.huntCount++;
  }

  private issue(page: number, message: string, text: string): void {
    this.issues.push({ page, area: this.area?.name ?? null, message, text });
  }

  // ----- line classification -----

  private classify(line: Line): LineKind {
    const roles = this.roles;
    const first = line.items[0];
    if (!first) return 'body';
    if (startsWithBullet(first.str)) return 'bullet';
    if (line.items.every((i) => roles.icon.has(i.font) || roles.quota.has(i.font))) return 'icons';
    if (this.vocab.areaInfoLine.test(line.text)) return 'info';
    if (line.items.every((i) => i.font === roles.header) && isUpperCase(line.text)) {
      return 'header';
    }
    if (roles.label && line.items.every((i) => i.font === roles.label)) return 'label';
    return 'body';
  }

  /** Legend icon or quota marker item. */
  private isGlyph(item: TextItem): boolean {
    return this.roles.icon.has(item.font) || this.roles.quota.has(item.font);
  }

  /** A body line that begins with a date once icon/quota glyphs are skipped. */
  private startsWithDate(line: Line): boolean {
    const isGlyph = (i: TextItem): boolean => this.isGlyph(i);
    const textOf = (items: readonly TextItem[]): string =>
      joinItems(items.filter((i) => !isGlyph(i)))
        .replace(/^[\s•»&,.;-]+/, '') // stray bullets / separators left by removed icons ("Q60 & WQ20 b Dec. 3-4")
        // short label ("Archery only:", "Rabbit Hunts:", "(Rabbit) Adult:", "Islands Unit —")
        .replace(/^\(?[A-Za-z][A-Za-z0-9 &/,'()-]{0,40}(?::|\s[—–])\s*/, '')
        // weekday lead-in ("Tues. & Sat. from Nov. 14-Jan. 27")
        .replace(LEADING_WEEKDAYS, '');
    if (DATE_START.test(textOf(line.items))) return true;

    // Icon-separated label: "Field 1, Q100 s Sept. 2" — a short name, the hunt's icons, then dates.
    const firstGlyph = line.items.findIndex(isGlyph);
    if (firstGlyph <= 0) return false;
    const label = joinItems(line.items.slice(0, firstGlyph));
    return label.length <= 24 && !label.includes(':') && DATE_START.test(textOf(line.items.slice(firstGlyph)));
  }

  /** An unbulleted "Squirrel: Limit 1 fox squirrel/day Aug." line: a bold species label opens a hunt. */
  private startsWithSpeciesLabel(line: Line): boolean {
    const first = line.items.find((i) => i.str.trim() !== '' && !isBullet(i.str.trim()));
    if (!first || first.font === this.roles.body) return false;
    const label = /^([^:]{1,30}):/.exec(first.str.trim())?.[1];
    return label !== undefined && speciesOf(label, this.vocab) !== null;
  }

  /** Header words that are vocabulary (species, weapons, notes) rather than area names. */
  private isVocabHeader(text: string): boolean {
    if (/^\(.*\)$/.test(text.trim())) return false; // "(OUTSIDE OF WMAS)" continues a name
    const vocab = this.vocab;
    const upper = normalizeHeader(text);
    const { base } = splitParenthetical(text, vocab);
    return (
      speciesOf(base, vocab) !== null ||
      speciesWithWeapon(base, vocab) !== null ||
      weaponsOf(text, vocab) !== null ||
      vocab.areaNotesHeader.test(upper) ||
      vocab.directionsHeader.test(upper) ||
      vocab.nonHuntBoxes.test(upper)
    );
  }

  /**
   * Wrapped continuation of a hunt line. After a "»" bullet: same block, indented,
   * not a new header/bullet. After an unbulleted date line (flush left, so indentation
   * says nothing): only when the break is mid-list ("22-25" / "/ Dec. 6-9", "Nov. 24-" / "27"),
   * mid-sentence ("during state" / "season."), or the dates have not started yet
   * ("Squirrel: Limit 1 fox squirrel/day" / "Aug. 15-Sept. 13, …").
   */
  private isContinuation(first: Line, previous: Line, next: Line, datesSoFar: boolean): boolean {
    if (next.block !== first.block) return false;
    const kind = this.classify(next);
    if (kind === 'bullet' || kind === 'header' || kind === 'icons' || kind === 'info') return false;
    if (startsWithBullet(first.items[0]?.str ?? '')) {
      const textStart = first.items[1]?.x ?? first.x + 4;
      if (next.x >= textStart - 1) return true;
      // Dates broken inside their list go on flush left ("… Oct. 12-24, Nov." / "10-Jan. 11").
      const midList = /,\s*$/.test(previous.text) || MONTH_END.test(previous.text);
      return kind === 'body' && midList && /^\s*\d{1,2}\s*[-–,]/.test(next.text);
    }
    return (
      kind === 'body' &&
      ((!datesSoFar && this.startsWithDate(next)) ||
        /^\s*[a-z]/.test(joinItems(next.items.filter((i) => !this.isGlyph(i)))) ||
        /[,&/:–—-]\s*$/.test(previous.text) || // "Adult: Dec. 9, Youth:" / "Jan. 5-7"
        MONTH_END.test(previous.text) || // "… 30, Oct." / "7, Nov. 18-26"
        /^\s*([/,&]|and\b)/.test(next.text))
    );
  }

  /**
   * An area tag line: "Antler Restricted Area", or "Archery Only Area" with its icon glyph on the same line
   * ("a Archery Only Area", "…, except small game"). Applies its tags and glyphs; false for any other line.
   */
  private applyTagLine(line: Line, area: AreaState): boolean {
    const isGlyph = (i: TextItem): boolean => this.isGlyph(i);
    const text = joinItems(line.items.filter((i) => !isGlyph(i))).replace(/^[\s•,;-]+/, '');
    if (!isAreaTagText(text)) return false;
    this.applyHeaderIcons(line.items.filter(isGlyph), area);
    addAreaTag(area, text, this.vocab);
    return true;
  }

  private applyHeaderIcons(items: readonly TextItem[], area: AreaState): void {
    for (const item of items) {
      if (this.roles.quota.has(item.font)) continue; // a header quota marker only signals that quota hunts exist
      for (const glyph of item.str.trim().split(/\s+/)) {
        const effect = resolveIcon(this.deps.legend, item.font, glyph);
        if (effect?.kind === 'tag' && (effect.tag === 'Antler Restricted' || effect.tag === 'Archery Only Area')) {
          if (!area.areaTags.includes(effect.tag)) area.areaTags.push(effect.tag);
        } else if (effect?.kind === 'area-attribute' && !area.attributes.includes(effect.name)) {
          area.attributes.push(effect.name);
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

const DATE_START = /^(jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*\.?\s*\d/i;
const LEADING_WEEKDAYS =
  /^(?:(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:days?)?\.?[\s,&-]*(?:and\s+)?)+(?:from|during)?\s*/i;
const MONTH_END = /\b(jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*\.?\s*$/i;

/** A legend description without its page pointer ("Youth Hunt (see pg. 22)" → "Youth Hunt"). */
function legendName(description: string): string {
  return description.replace(/\s*\(see\s+p[a-z]*\.?\s*\d+\)\s*$/i, '').trim() || description;
}

/** A line's words as printed, without its bullet. */
function printedText(items: readonly TextItem[]): string {
  const text = joinItems(items.filter((i) => !isBullet(i.str)));
  return startsWithBullet(text) ? text.slice(1).trim() : text;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** The items' rectangle in PDF points (`ExcerptBox`), or null without items. */
function boxOf(items: readonly TextItem[]): ExcerptBox | null {
  if (items.length === 0) return null;
  const minX = Math.min(...items.map((i) => i.x));
  const minY = Math.min(...items.map((i) => i.y));
  const maxX = Math.max(...items.map((i) => i.x + i.width));
  const maxY = Math.max(...items.map((i) => i.y + i.height));
  return [round1(minX), round1(minY), round1(maxX - minX), round1(maxY - minY)];
}

function unionBox(a: ExcerptBox, b: ExcerptBox): ExcerptBox {
  const minX = Math.min(a[0], b[0]);
  const minY = Math.min(a[1], b[1]);
  const maxX = Math.max(a[0] + a[2], b[0] + b[2]);
  const maxY = Math.max(a[1] + a[3], b[1] + b[3]);
  return [round1(minX), round1(minY), round1(maxX - minX), round1(maxY - minY)];
}

/**
 * Whether a prose line continues the excerpt line before it: a note's bullet takes its indented wrapped lines;
 * a paragraph goes on unless a label closes it (":") or a blank band sets the next one apart.
 */
function continuesProse(previous: ExcerptLine, last: PageLine, next: PageLine): boolean {
  if (previous.kind !== 'body' && previous.kind !== 'item') return false;
  if (/:\s*$/.test(previous.text)) return false;
  const sameColumn = last.page === next.page && last.block === next.block;
  if (previous.kind === 'item') return sameColumn && next.x > (previous.box?.[0] ?? next.x) + 1;
  if (!sameColumn) return true; // a paragraph carried on to the next column or page
  const height = Math.max(1, ...next.items.map((i) => i.height));
  return last.y - next.y <= height * PARAGRAPH_GAP;
}

/** Baseline distance, in line heights, past which prose starts a new paragraph. */
const PARAGRAPH_GAP = 1.6;

/** Joins a wrapped prose line onto its paragraph ("hunt-" + "ing" → "hunting"). */
function joinProse(text: string, next: string): string {
  if (next === '') return text;
  if (/[a-z]-$/.test(text) && /^[a-z]/.test(next)) return `${text.slice(0, -1)}${next}`;
  return `${text} ${next}`;
}

/** True for header lines made only of noise words ("SEASONS") left over from a wrapped header. */
function isNoiseOnly(text: string, vocab: BookletProfile['listings']): boolean {
  return (
    normalizeHeader(text)
      .replace(vocab.headerNoise, '')
      .replace(/[^A-Z]/g, '') === ''
  );
}

/**
 * "DEER (EAST OF I-75)" or "DEER (EAST OF I-75) & BEAR" → base "DEER [& BEAR]",
 * qualifier "EAST OF I-75" — when the text outside the parentheses is a species header.
 */
function splitParenthetical(
  text: string,
  vocab: BookletProfile['listings'],
): { base: string; qualifier: string | null } {
  const qualifiers = [...text.matchAll(/\(([^)]+)\)/g)].map((m) => m[1] ?? '');
  if (qualifiers.length === 0) return { base: text, qualifier: null };
  const base = text
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return speciesOf(base, vocab) ? { base, qualifier: qualifiers.join(', ') } : { base: text, qualifier: null };
}

/** Area tag lines; group 1, when present, holds what an archery-only area excepts ("small game"). */
const AREA_TAG_TEXT: readonly (readonly [RegExp, SpecificationTag])[] = [
  [/^antler restricted area\.?$/i, 'Antler Restricted'],
  [/^archery only area(?:, except (.*?))?\.?$/i, 'Archery Only Area'],
];

function isAreaTagText(text: string): boolean {
  return AREA_TAG_TEXT.some(([re]) => re.test(text.trim()));
}

function addAreaTag(area: AreaState, text: string, vocab: BookletProfile['listings']): void {
  for (const [re, tag] of AREA_TAG_TEXT) {
    const match = re.exec(text.trim());
    if (!match) continue;
    if (!area.areaTags.includes(tag)) area.areaTags.push(tag);
    const except = match[1];
    if (except === undefined) continue;
    for (const animal of speciesOf(except, vocab) ?? []) {
      if (!area.archeryExcept.includes(animal)) area.archeryExcept.push(animal);
    }
  }
}

/** Tags implied by box notes ("Legal hours end at noon."); species/weapon qualifiers are ignored here. */
function qualifierTags(text: string, profile: BookletProfile): SpecificationTag[] {
  const tags: SpecificationTag[] = [];
  for (const { pattern, effect } of profile.listings.qualifiers) {
    if (effect.animals || effect.weapon || !pattern.test(text)) continue;
    for (const tag of effect.tags ?? []) if (!tags.includes(tag)) tags.push(tag);
  }
  return tags;
}

const ARCHERY = 'Archery';

/** A statement that starts by closing something ("No May 16-31 coyote & hog season.", "Closed to …"). */
const NO_SEASON_START = /^(no|closed)\b/i;

/**
 * Prose without the sentences that only close something ("No furbearer hunting."), its wrapped words whole
 * ("state water-" / "fowl season"). For reading only: the row keeps the words as printed, which re-imports match by.
 */
function openProse(text: string): string {
  return text
    .replace(/([a-z])- (?=[a-z])/g, '$1')
    .split(/(?<=\.)\s+(?=[A-Z])/)
    .filter((sentence) => !NO_SEASON_START.test(sentence))
    .join(' ');
}

/** "Sunday hunting. Heath Lake: State season." → the part named right before the state season, and its words. */
function partOf(prose: string, vocab: BookletProfile['listings']): { name: string; season: string } | null {
  const season = vocab.stateSeasonText.exec(prose);
  if (!season) return null;
  const name = /(?:^|\.\s+)([A-Z][A-Za-z0-9 '’&-]{1,40}):\s*$/.exec(prose.slice(0, season.index))?.[1];
  return name === undefined ? null : { name, season: prose.slice(season.index) };
}

/**
 * The season of each part a box's prose names, and of the rest of the area (name null): "Big Lazer Creek PFA: Wed. & Sat.
 * during … state season. WMA outside of PFA is open during … state season.". Prose naming no part is one season.
 */
function seasonParts(
  prose: string,
  vocab: BookletProfile['listings'],
): readonly { readonly name: string | null; readonly season: string }[] {
  const named: { name: string; season: string }[] = [];
  const others: string[] = [];
  for (const sentence of prose.split(/(?<=\.)\s+(?=[A-Z])/)) {
    if (!vocab.stateSeasonText.test(sentence)) continue;
    const start = vocab.partSeasonText.exec(sentence);
    const name = start?.[1] ?? start?.[2];
    if (start && name !== undefined) named.push({ name, season: sentence.slice(start[0].length) });
    else others.push(sentence);
  }
  if (named.length === 0) return [{ name: null, season: prose }];
  return [...(others.length > 0 ? [{ name: null, season: others.join(' ') }] : []), ...named];
}

function placeName(area: string, subArea: string | null): string {
  return subArea ? `${area} (${subArea})` : area;
}

/** "Sept. 14-Jan. 12. Archery only for deer.": one hunt with a bow for the named animals, one for the box's others. */
function splitArchers(hunt: DecodedHunt, boxAnimals: readonly string[] | null): DecodedHunt[] {
  const { archeryFor } = hunt;
  if (!archeryFor) return [hunt];
  const animals = hunt.animals ?? boxAnimals ?? [];
  const archers = animals.filter((a) => archeryFor.includes(a));
  const others = animals.filter((a) => !archeryFor.includes(a));
  return [
    ...(archers.length > 0 ? [{ ...hunt, animals: archers, weapon: ARCHERY }] : []),
    ...(others.length > 0 || archers.length === 0 ? [{ ...hunt, animals: others.length > 0 ? others : null }] : []),
  ];
}

/**
 * The box's animals its prose limits to archery: all of them for "State seasons; archery only.", the named ones for
 * "Archery only for deer.".
 */
function archeryOnlyIn(text: string, animals: readonly string[], vocab: BookletProfile['listings']): string[] {
  const match = vocab.archeryOnlyText.exec(text);
  if (!match) return [];
  const named = match[1];
  if (named === undefined) return [...animals];
  const only = speciesOf(named, vocab) ?? [];
  return animals.filter((a) => only.includes(a));
}

/** Species named in descriptive text, ignoring negated sentences ("No alligator hunting."). */
function mentionedSpecies(text: string, profile: BookletProfile): string[] {
  const found: string[] = [];
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    if (/\b(no|not)\b/i.test(sentence)) continue;
    const upper = sentence.toUpperCase();
    for (const [alias, animal] of Object.entries(profile.listings.speciesAliases)) {
      if (alias === 'SMALL GAME') continue;
      const re = new RegExp(`\\b${alias.replace(/\s+/g, '\\s+')}S?\\b`);
      if (re.test(upper) && !found.includes(animal)) found.push(animal);
    }
  }
  return found;
}
