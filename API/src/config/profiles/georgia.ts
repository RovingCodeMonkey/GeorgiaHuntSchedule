import type { BookletProfile } from '../profile.js';
import { GEORGIA_SEASON_ANIMALS } from './georgia-seasons.js';
import { GEORGIA_STATE_NAME, GEORGIA_WEB_NAME } from './georgia-web-name.js';

/** Small-game animals: their seasons default to small-game weapons, and they make the Small Game group. */
const SMALL_GAME_ANIMALS = [
  'Small Game',
  'Quail',
  'Rabbit',
  'Squirrel',
  'Grouse',
  'Fox',
  'Bobcat',
  'Raccoon',
  'Opossum',
];

/** A line that lets feral hogs be taken during its season (mostly the May coyote line). */
const FERAL_HOG_TEXT = /feral hogs? may (also )?be (hunted|taken)|hogs may be taken|coyote (&|and) hog season/i;

export const georgiaProfile: BookletProfile = {
  id: 'georgia',
  webName: GEORGIA_WEB_NAME,
  stateName: GEORGIA_STATE_NAME,
  regulations: { bookletMonth: 'August', url: 'https://georgiawildlife.com/regulations' },

  triage: {
    nonHunting: ['FRESHWATER FISHING', 'SALTWATER FISHING', 'FISH RECORDS'],
    referenceLegend: ['HOW TO READ A HUNT LISTING', 'GUIDE TO HUNTING TERMS'],
    propertyIndex: ['MAP OF STATE PROPERTIES'],
    // Section keywords (nonHunting, propertyIndex, areaListings, summaryTables) are
    // matched against a page's headline text: side tab, running header, big titles.
    summaryTables: ['YOUTH HUNT', 'QUOTA HUNT', 'MOBILITY-IMPAIRED HUNT', 'DOG TRAINING'],
    areaListings: [
      'SPECIFIC WMA',
      'STATE PARK OPPORTUNITIES',
      'STATE PARK HUNTING',
      'VPA REGULATIONS',
      'FEDERAL AREA REGULATIONS',
    ],
    rulesOnly: ['HUNTING REGULATIONS', 'PUBLIC HUNTING', 'LICENSE'],
  },

  locationSuffixes: [
    { pattern: /\bSTATE PARK\b/, type: 'State Park' },
    { pattern: /\bVPA\b/, type: 'VPA' },
    { pattern: /\bPFA\b/, type: 'PFA' },
    { pattern: /\b(NWR|NATIONAL FOREST|NS|USACE|FORT|ARMY AIRFIELD)\b/, type: 'Federal Land' },
    { pattern: /\bOKEFENOKEE\b/, type: 'Federal Land' },
    { pattern: /\b(WMA|NATURAL AREA|DOVE FIELDS?|DOVE FIELD|FISH HATCHERY|RECREATION AREA)\b/, type: 'WMA' },
  ],

  defaultLegend: [
    { glyph: 's', description: 'Sign-in', effect: { kind: 'tag', tag: 'Sign-in Required' } },
    { glyph: 'b', description: 'Bonus Deer hunt', effect: { kind: 'tag', tag: 'Bonus' } },
    { glyph: 'C', description: 'Youth Hunt', effect: { kind: 'tag', tag: 'Youth' } },
    { glyph: 'Q', description: 'Quota Hunt', effect: { kind: 'quota' } },
    { glyph: 'a', description: 'Archery Only Area', effect: { kind: 'tag', tag: 'Archery Only Area' } },
    { glyph: 'HC', description: 'Specialty Hunt', effect: { kind: 'tag', tag: 'Specialty' } },
    { glyph: 'l', description: 'Hunt & Learn', effect: { kind: 'tag', tag: 'Hunt & Learn' } },
    { glyph: 'Q', description: 'Antler Restricted Area', effect: { kind: 'tag', tag: 'Antler Restricted' } },
    { glyph: 'W', description: 'Mobility-Impaired Hunt', effect: { kind: 'tag', tag: 'Mobility-Impaired' } },
    { glyph: 'B', description: 'Bird Dog Training', effect: { kind: 'area-attribute', name: 'Bird Dog Training' } },
    {
      glyph: 'F',
      description: 'Furbearer Dog Training',
      effect: { kind: 'area-attribute', name: 'Furbearer Dog Training' },
    },
    { glyph: 'R', description: 'Rabbit Dog Training', effect: { kind: 'area-attribute', name: 'Rabbit Dog Training' } },
    { glyph: 'A', description: 'Archery Range', effect: { kind: 'area-attribute', name: 'Archery Range' } },
    {
      glyph: 'S',
      description: 'Firearms Shooting Range',
      effect: { kind: 'area-attribute', name: 'Firearms Shooting Range' },
    },
  ],

  // Owner's groups (Dec 7, 2026). Fox, Bobcat, Raccoon and Opossum are both small game and
  // furbearers; Coyote, Feral Hog, Alligator and Armadillo are in no group.
  animalGroups: [
    { key: 'big-game', label: 'Big game', animals: ['Deer', 'Bear', 'Turkey'] },
    { key: 'small-game', label: 'Small game', animals: SMALL_GAME_ANIMALS },
    {
      key: 'trapping',
      label: 'Trapping',
      animals: [
        'Furbearers',
        'Mink',
        'Muskrat',
        'Otter',
        'Beaver',
        'Skunk',
        'Weasel',
        'Fox',
        'Bobcat',
        'Raccoon',
        'Opossum',
      ],
    },
    {
      key: 'migratory-birds',
      label: 'Migratory birds',
      animals: [
        'Dove',
        'Waterfowl',
        'Duck',
        'Teal',
        'Canada Goose',
        'Snow Goose',
        'White-Fronted Goose',
        'White- Fronted Goose', // as one booklet year prints it
        'Coot',
        'Merganser',
        'Rail',
        'Gallinule',
        'Sora',
        'Snipe',
        'Woodcock',
        'Crow',
      ],
    },
  ],

  // Owner's choice (Dec 7, 2026): the header's one-tap searches. Feral hog added after Bear (Dec 9); it counts the
  // hunts made by the hog rule too, so it rarely hides.
  quickFilters: [
    { key: 'deer', label: 'Deer', animal: 'Deer' },
    { key: 'bear', label: 'Bear', animal: 'Bear' },
    { key: 'feral-hog', label: 'Feral hog', animal: 'Feral Hog' },
    { key: 'turkey', label: 'Turkey', animal: 'Turkey' },
    { key: 'migratory-birds', label: 'Migratory birds', group: 'migratory-birds' },
    { key: 'small-game', label: 'Small game', group: 'small-game' },
  ],

  seasonAnimals: GEORGIA_SEASON_ANIMALS,
  // "Zone Yellow" (deer), "Northern Zone (Bear)".
  seasonZone: /^(?:Zone (\w+)|(\w+) Zone)\b/,

  listings: {
    sectionTitles: [
      { pattern: /SPECIFIC WMA/i, type: 'WMA' },
      { pattern: /STATE PARK HUNTING/i, type: 'State Park' },
      { pattern: /VOLUNTARY PUBLIC|VPA\) LANDS/i, type: 'VPA' },
      { pattern: /FEDERAL AREA/i, type: 'Federal Land' },
    ],

    speciesAliases: {
      DEER: 'Deer',
      BEAR: 'Bear',
      TURKEY: 'Turkey',
      ALLIGATOR: 'Alligator',
      'FERAL HOG': 'Feral Hog',
      'FERAL HOGS': 'Feral Hog',
      HOG: 'Feral Hog',
      HOGS: 'Feral Hog',
      COYOTE: 'Coyote',
      DOVE: 'Dove',
      WATERFOWL: 'Waterfowl',
      'EARLY TEAL': 'Teal',
      TEAL: 'Teal',
      QUAIL: 'Quail',
      RABBIT: 'Rabbit',
      SQUIRREL: 'Squirrel',
      FOX: 'Fox',
      BOBCAT: 'Bobcat',
      RACCOON: 'Raccoon',
      OPOSSUM: 'Opossum',
      GROUSE: 'Grouse',
      SNIPE: 'Snipe',
      WOODCOCK: 'Woodcock',
      'SMALL GAME': 'Small Game',
      BEAVER: 'Beaver',
      ARMADILLO: 'Armadillo',
    },
    headerNoise: /\b(SEASONS?|HUNTS?)\b|:$/g,

    weaponHeaders: {
      ARCHERY: 'Archery',
      'ARCHERY ONLY': 'Archery',
      PRIMITIVE: 'Primitive Weapons',
      'PRIMITIVE WEAPONS': 'Primitive Weapons',
      'ARCHERY & PRIMITIVE': ['Archery', 'Primitive Weapons'],
      'ARCHERY & PRIMITIVE WEAPONS': ['Archery', 'Primitive Weapons'],
      FIREARMS: 'Firearms',
      'SHOTGUN ONLY': 'Shotgun Only',
      'SMALL GAME WEAPONS': 'Small Game Weapons',
      'SHOTGUN & ARCHERY': 'Shotgun & Archery',
      'SHOTGUN & ARCHERY ONLY': 'Shotgun & Archery',
    },

    // Order matters: more specific patterns first.
    qualifiers: [
      { pattern: /either[- ]sex last two days/i, effect: { tags: ['Either-Sex Last Two Days'] } },
      { pattern: /either[- ]sex last day/i, effect: { tags: ['Either-Sex Last Day'] } },
      { pattern: /antlerless last day/i, effect: { tags: ['Antlerless Last Day'] } },
      { pattern: /ant?lerless only|anterless only/i, effect: { tags: ['Antlerless Only'] } },
      { pattern: /buck only/i, effect: { tags: ['Buck Only'] } },
      { pattern: /\bbear only\b/i, effect: { animals: ['Bear'], tags: ['Bear Only'] } },
      { pattern: /dog\s*\/\s*bear/i, effect: { animals: ['Bear'], tags: ['Dog Hunting'] } },
      { pattern: /dog[- ]?deer|dog hunting/i, effect: { animals: ['Deer'], tags: ['Dog Hunting'] } },
      { pattern: /buckshot only/i, effect: { weapon: 'Shotgun (Buckshot Only)' } },
      { pattern: /youth or veteran/i, effect: { tags: ['Youth', 'Veteran'] } },
      { pattern: /youth only(?! on youth waterfowl days)|youth & adult/i, effect: { tags: ['Youth'] } },
      { pattern: /night hunting only/i, effect: { tags: ['Night Hunting Only'] } },
      { pattern: /archery only/i, effect: { weapon: 'Archery' } },
      { pattern: /(legal|shooting) hours end at (12 )?noon/i, effect: { tags: ['Shooting Hours End at Noon'] } },
    ],

    nonHuntBoxes: /DOG TRAINING|RABBIT DOG|BIRD DOG/i,
    areaNotesHeader: /^AREA NOTES?:?$|^ARE NOTES$/i,
    directionsHeader: /^DIRECTIONS:?$/i,
    areaInfoLine: /\bacres\b|^\s*\(?\d{3}\)?[\s.-]+\d{3}[\s.-]+\d{4}\s*\.?$/i,
    stateSeasonText:
      /\bstate(wide)?\s+(\w+\s+)?seasons?\b|\b2nd season\b|\bsmall game dates\b|\bduring (the )?season\b|\bduring archery, primitive weapons and firearms deer seasons\b|\bthrough last day of season\b/i,
    lastSplitText: /\b2nd season\b/i,
    restOfAreaText: /\bfor (?:the )?rest of (?:the )?(?:WMA|PFA|area)\b/i,
    partSeasonText: /^(?:([A-Z][\w '’&-]{1,40}):\s|([A-Z][\w '’&-]{1,40}?) (?:is|are) only open for\b)/,
    designatedDatesText: /\bon designated dates only\b/i,
    // Owner's choice (Dec 25, 2026): "If a wma displays specific quail dates, those are its only dates."
    ownDatesAnimals: ['Quail'],
    // The national forest: "QUAIL (WEST OF I-75): Jan. 1-31" leaves the daily season east of it (the owner, Dec 25, 2026).
    otherPart: { 'West of I-75': 'East of I-75', 'East of I-75': 'West of I-75' },
    closedAnimalsText: /^no ([a-z ,/&]+?)(?: (?:hunting|season))?[.;]?$/i,
    datesNotPublishedText:
      /for (season dates|a list of hunting opportunities|info and hunt regulations)|isportsman|visit each project|contact the appropriate (coe|corps)|hunting opportunit(y|ies) (may )?vary|\bsee page \d+/i,
    noSeasonText: /^no\b.*\bseason\b|^no (coyote|hog|small game|turkey)|closed to|no .*hunting\.?$/i,
    infoLineLabel: /\b(meeting|orientation)\b/i,
    notesHuntText: /\bhunting\b.*\b(allowed|open|permitted)\b/i,
    noHuntsText: /\bno (\w+ )?hunts?( \w+)? (this year|will be held)\b/i,
    sameSeasonsAsText: /same season dates (?:and regulations )?as ([A-Z][A-Za-z.'’ -]+?(?:WMA|PFA|VPA|State Park))/,
    alsoFeralHogText: FERAL_HOG_TEXT,

    weekdayWords: {
      SUNDAY: 'Sun',
      MONDAY: 'Mon',
      TUESDAY: 'Tue',
      WEDNESDAY: 'Wed',
      THURSDAY: 'Thu',
      FRIDAY: 'Fri',
      SATURDAY: 'Sat',
    },

    smallGameAnimals: SMALL_GAME_ANIMALS,
    // Deer by default: several areas' notes allow firearms for turkey and small game, and some say the rule
    // "applies only to deer" (docs/history/2026-12-archery-only-areas.md).
    archeryOnlyAnimals: ['Deer'],
    // "State seasons; archery only.", "Archery only for deer."; never "Shotgun & archery only for small game".
    archeryOnlyText: /(?<!&\s*)\barchery only(?:\s+for\s+([a-z &]+))?(?=[.,;]|$)/i,
    // Every animal only where the notes say so plainly (owner's choice, Dec 18): "No firearms hunting (is) allowed",
    // "Archery only for all species" (never "the archery-only area is archery only for all species": a part of the
    // area), "Archery Only, No firearms" (Morgan Lake 2023).
    archeryAllText:
      /\bno firearms hunting (?:is )?allowed\b|(?<!\bis\s)\barchery only for all species\b|\barchery only,\s*no firearms\b/i,
    firearmWeapons: ['Firearms', 'Primitive Weapons', 'Shotgun Only', 'Shotgun (Buckshot Only)'],
    signInRequiredAnimals: ['Deer', 'Bear', 'Turkey'],

    acronyms: ['WMA', 'WMAS', 'PFA', 'VPA', 'NWR', 'NS', 'USACE', 'GA', 'HWY', 'US', 'II', 'III', 'SP', 'MARSH'],
  },

  statewide: {
    zoneMap: {
      legend: ['Yellow', 'Magenta', 'Orange', 'Green', 'Cyan', 'Gray'],
      locationName: 'Zone $1',
      map: { id: 'deer-zones', label: 'Deer zones' },
    },
    countyZones: [
      {
        header: /^(Northern|Central|Southern) Bear Zone$/i,
        locationName: '$1 Zone (Bear)',
        animal: 'Bear',
        northText: /\band all counties north\b/i,
        endText: /^Restrictions:/i,
        map: {
          id: 'bear-zones',
          label: 'Bear zones',
          areas: {
            'Northern Zone (Bear)': { name: 'Northern', color: '#1c7ed6' },
            'Central Zone (Bear)': { name: 'Central', color: '#f08c00' },
            'Southern Zone (Bear)': { name: 'Southern', color: '#ae3ec9' },
          },
        },
      },
    ],
    countyListColor: '#e8590c',
    tables: [
      {
        name: 'zone',
        headers: ['EQUIPMENT', 'STARTING', 'ENDING', 'OPPORTUNITY'],
        anchor: 'STARTING',
        anchorPattern: /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*\d/i,
        values: ['ENDING', 'OPPORTUNITY'],
        labels: ['EQUIPMENT'],
        paragraphs: [],
        notesBelow: true,
      },
      {
        name: 'zone-counties',
        headers: ['COUNTIES', 'STARTING', 'ENDING', 'OPPORTUNITY'],
        anchor: 'STARTING',
        anchorPattern: /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*\d/i,
        values: ['ENDING', 'OPPORTUNITY'],
        labels: [],
        paragraphs: [{ column: 'COUNTIES', groupBy: null }],
        notesBelow: false,
      },
      {
        name: 'dog-deer',
        headers: ['COUNTY', 'EITHER SEX'],
        anchor: 'EITHER SEX',
        anchorPattern: /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*\d/i,
        values: [],
        labels: [],
        paragraphs: [{ column: 'COUNTY', groupBy: null }],
        notesBelow: false,
      },
      {
        name: 'summary',
        headers: ['SPECIES', 'SEASON', 'DATES', 'LIMITS & RESTRICTIONS'],
        anchor: 'SEASON',
        maxAnchorWidth: 130,
        values: ['DATES'],
        labels: ['SPECIES'],
        paragraphs: [{ column: 'LIMITS & RESTRICTIONS', groupBy: 'SPECIES' }],
        notesBelow: false,
      },
      {
        // Older booklets print small game / trapping as a separate table with a "LIMIT" column.
        name: 'species-limit',
        headers: ['SPECIES', 'SEASON', 'DATES', 'LIMIT'],
        anchor: 'SEASON',
        maxAnchorWidth: 80,
        values: ['DATES', 'LIMIT'],
        labels: ['SPECIES'],
        paragraphs: [],
        notesBelow: false,
      },
      {
        name: 'migratory',
        headers: ['SPECIES', 'SEASON', 'DATES', 'LIMIT*'],
        anchor: 'SEASON',
        maxAnchorWidth: 80,
        values: ['DATES', 'LIMIT*'],
        labels: ['SPECIES'],
        paragraphs: [],
        notesBelow: false,
      },
    ],

    seasonLabels: [
      { pattern: /^closed$/i, skip: true },
      {
        pattern: /extended archery/i,
        weapon: 'Archery',
        location: 'Extended Archery Counties',
        locationType: 'County Zone',
      },
      { pattern: /primitive weapons/i, weapon: 'Primitive Weapons' },
      { pattern: /^archery/i, weapon: 'Archery' },
      { pattern: /^firearms/i, weapon: 'Firearms' },
      { pattern: /^falconry/i, weapon: 'Falconry' },
      { pattern: /^(northern|central|southern) zone/i, locationType: 'County Zone' },
      { pattern: /special opportunity/i, tags: ['Youth', 'Mobility-Impaired'] },
      { pattern: /^private lands/i, location: 'Statewide (Private Lands)' },
      { pattern: /^public lands/i, location: 'Statewide (Public Lands)' },
      { pattern: /wmas, vpas/i, location: 'Statewide (WMAs, VPAs & National Forest)' },
      { pattern: /quota/i, tags: ['Quota'] },
    ],

    opportunityTags: [
      { pattern: /antlered bucks only|buck only/i, tags: ['Buck Only'] },
      { pattern: /antlerless only/i, tags: ['Antlerless Only'] },
      { pattern: /either[- ]sex/i, tags: ['Either-Sex'] },
    ],

    yearRoundText: /no closed season/i,

    animalAliases: {
      'MOURNING DOVES': 'Dove',
      'MOURNING DOVE': 'Dove',
      "COMMON (WILSON'S) SNIPE": 'Snipe',
      DUCKS: 'Duck',
      MERGANSERS: 'Merganser',
      GALLINULES: 'Gallinule',
      RAILS: 'Rail',
      'FOX SQUIRREL': 'Squirrel',
    },

    trappingCategory: /TRAPPING/i,
  },

  stateSeasons: {
    expansion: {
      'Small Game': ['Squirrel', 'Rabbit', 'Quail', 'Grouse', 'Raccoon', 'Opossum', 'Fox', 'Bobcat'],
      Waterfowl: ['Duck', 'Canada Goose', 'Snow Goose', 'White-Fronted Goose', 'Coot', 'Merganser'],
      Furbearers: ['Raccoon', 'Opossum', 'Fox', 'Bobcat'],
    },
    exclusions: [
      { pattern: /no furbearers?/i, remove: ['Raccoon', 'Opossum', 'Fox', 'Bobcat'] },
      { pattern: /no fox or bobcat|no bobcat,? or fox|no fox squirrel, bobcat,? or fox/i, remove: ['Fox', 'Bobcat'] },
      { pattern: /no quail/i, remove: ['Quail'] },
      { pattern: /squirrel only/i, keepOnly: ['Squirrel'] },
    ],
    smallGameDatesText: /\bsmall game dates\b/i,
    limitedHuntTags: ['Quota', 'Youth', 'Hunt & Learn'],
    publicLandPreference: ['Statewide (WMAs, VPAs & National Forest)', 'Statewide (Public Lands)'],
    specialWeapons: ['Falconry', 'Trapping'],
    zoneAnimals: ['Deer'],
  },

  harvest: {
    // "Deer/Bear Firearms …" is one check-in reporting both species.
    species: [
      { pattern: /^\s*deer\s*\/\s*bear\b/i, animals: ['Deer', 'Bear'] },
      { pattern: /^\s*bear\b/i, animals: ['Bear'] },
      { pattern: /^\s*deer\b/i, animals: ['Deer'] },
    ],
    otherSpecies: /^\s*(feral|hogs?\b|turkey|small game|waterfowl|dove)/i,
    // Older labels start with the weapon ("Archery Either Sex", "Buckshot Only Dog Deer…").
    defaultAnimals: ['Deer'],
    weapons: [
      // Deer dog hunts are buckshot only.
      { pattern: /\bbuckshot\b|\bdog\s+deer\b/i, weapon: 'Shotgun (Buckshot Only)' },
      { pattern: /\bprimitive\b|\bmuzzle-?loaders?\b/i, weapon: 'Primitive Weapons' },
      { pattern: /\barchery\b/i, weapon: 'Archery' },
      { pattern: /\bfirearms?\b/i, weapon: 'Firearms' },
    ],
    tags: [
      { pattern: /\byouth\b/i, tag: 'Youth' },
      { pattern: /\bspecialty\b/i, tag: 'Specialty' },
      { pattern: /\bmobility[\s-]*impaired\b/i, tag: 'Mobility-Impaired' },
      { pattern: /\bhunt[\s-]*(?:and|&)[\s-]*learn\b/i, tag: 'Hunt & Learn' },
      { pattern: /\bbonus\b/i, tag: 'Bonus' },
    ],
    areaAliases: {
      'STANDING BOY STATE PARK': 'Standing Boy Creek Recreation Area',
      'HUGH M GILLIS PFA': 'Hugh Gillis PFA',
      'RICH MT': 'Rich Mountain WMA', // the bear summaries' short name
      // Game Check turkey layer spellings
      'BF GRANT WMA': 'B. F. Grant WMA',
      'DILANE WMA': 'Di-Lane Plantation WMA',
      'JL LESTER WMA LESTER WMA': 'J. L. Lester WMA',
      // DNR's property layer spelling
      'DOERUN PITCHER PLANT BOG WMA': 'Doerun Pitcherplant Bog WMA',
    },
  },

  landLinks: {
    aliases: {
      // The booklet puts "East/West of I-75" after "(Outside of WMAS)"; our lands say it the other way round.
      'CHATTAHOOCHEE NATIONAL FOREST OUTSIDE OF WMAS EAST OF I 75':
        'Chattahoochee National Forest East of I-75 (Outside of WMAS)',
      'CHATTAHOOCHEE NATIONAL FOREST OUTSIDE OF WMAS WEST OF I 75':
        'Chattahoochee National Forest West of I-75 (Outside of WMAS)',
      // One place listed twice: as a state park and as a WMA "recreation area" (DNR: Standing Boy Creek WMA).
      'STANDING BOY STATE PARK': 'Standing Boy Creek Recreation Area',
      // Renamed in 2023 (the 2023 booklet still says Fort Gordon).
      'FORT GORDON': 'Fort Eisenhower',
    },
  },

  outlines: {
    // PAD-US spells designations out.
    nameWords: [
      { pattern: /\bWildlife Management Area\b/gi, replacement: 'WMA' },
      { pattern: /\bNational Wildlife Refuge\b/gi, replacement: 'NWR' },
      { pattern: /\bPublic Fishing Area\b/gi, replacement: 'PFA' },
      { pattern: /\bNational Seashore\b/gi, replacement: 'NS' },
    ],
    aliases: {
      // The booklet lists the post and its airfield as one place; DoD's map has two sites.
      'FORT STEWART': 'Fort Stewart & Hunter Army Airfield',
      'HUNTER ARMY AIRFIELD': 'Fort Stewart & Hunter Army Airfield',
      'COOSAWATTEE CARTERS LAKE WMA': 'Carters Lake WMA', // the Corps land around the lake; Coosawattee WMA has its own
      'CHARLIE ELLIOTT WILDLIFE CENTER CLYBEL WMA MARBEN PFA': 'Clybel WMA',
      'HANNAHATCHEE CREEK WMA': 'Hannahatchee WMA',
      'LANAHASSEE CREEK WMA': 'Lanahassee WMA',
      'MCDUFFIE PFA & HATCHERY': 'McDuffie PFA',
      'OCMULGEE WMA & PFA': 'Ocmulgee WMA',
    },
    parents: {
      'Ohoopee Dunes North WMA': 'Ohoopee Dunes WMA',
      'Ohoopee Dunes South WMA': 'Ohoopee Dunes WMA',
      // Both in Taylor County: the booklet's Sandhills WMA is DNR's Fall Line Sandhills WMA.
      'Sandhills WMA - East': 'Fall Line Sandhills WMA',
      'Sandhills WMA - West': 'Fall Line Sandhills WMA',
      // Neighbours, not parents: the nearest published outline, for staff to correct.
      'Rogers State Prison Farm Dove Fields': 'Rogers WMA',
      'Walton WMA': 'WALTON PUBLIC DOVE FIELD & HATCHERY',
      'Tallulah Gorge WMA': 'TALLULAH GORGE SP',
      // DNR's map doesn't outline it; its access point lies in the Almo tract ("VPA Tracts" by the dash rule).
      'Chattahoochee Fall Line WMA—Blackjack Crossing Area': 'Chattahoochee Fall Line WMA—Almo',
      // The refuge's hunt units: FWS outlines the refuge only.
      'Okefenokee - Cowhouse Unit': 'Okefenokee NWR',
      'Okefenokee - Pocket Unit': 'Okefenokee NWR',
      'Okefenokee NWR - Suwannee Canal Unit': 'Okefenokee NWR',
    },
    unitCounties: {
      // The unit maps in FWS's "Okefenokee National Wildlife Refuge Hunting Regulations 2026–2027", laid over the
      // Census county lines. The refuge also reaches into Clinch County, but none of its hunt units do.
      'Okefenokee - Cowhouse Unit': ['Ware'],
      'Okefenokee - Pocket Unit': ['Charlton', 'Ware'],
      'Okefenokee NWR - Suwannee Canal Unit': ['Charlton'],
    },
    unions: {
      'Chattahoochee Fall Line WMA—Almo, Ft. Perry, Hilliard': [
        'Chattahoochee Fall Line WMA—Almo',
        'Chattahoochee Fall Line WMA—Fort Perry Area',
        'Chattahoochee Fall Line WMA—Hilliard',
      ],
    },
    // The booklet's national forest listings are "(Outside of WMAS)": the WMAs on forest land are lands of their own.
    outside: ['Chattahoochee National Forest', 'Oconee National Forest'],
    splits: [
      {
        land: 'Chattahoochee National Forest East of I-75 (Outside of WMAS)',
        sourceName: 'Chattahoochee National Forest',
        side: 'east',
      },
      {
        land: 'Chattahoochee National Forest West of I-75 (Outside of WMAS)',
        sourceName: 'Chattahoochee National Forest',
        side: 'west',
      },
    ],
    // I-75 from Atlanta to the Tennessee line, roughly (a few km): Marietta, Cartersville, Adairsville,
    // Calhoun, Resaca, Dalton, Rocky Face, Ringgold.
    splitLine: [
      [-84.39, 33.75],
      [-84.52, 33.95],
      [-84.78, 34.17],
      [-84.93, 34.37],
      [-84.95, 34.5],
      [-84.94, 34.58],
      [-84.97, 34.77],
      [-85.03, 34.85],
      [-85.12, 34.92],
      [-85.2, 34.99],
    ],
    // The Corps lakes' Georgia land (PAD-US is split by state): the project's fee land, its park units left out.
    corps: [
      {
        land: 'Allatoona Lake (USACE)',
        padusUnits: ['Allatoona Recreation Area', 'Lake Allatoona Reservation'],
        reservoir: 'Lake Allatoona',
        recreationSite: 'ALLATOONA LAKE',
      },
      {
        land: 'Carters Lake (USACE)',
        padusUnits: ['Carters Recreation Area'],
        reservoir: 'Carters Lake',
        recreationSite: 'CARTERS LAKE',
      },
      {
        land: 'George W. Andrews Lake (USACE)',
        padusUnits: ['George W. Andrews Recreation Area'],
        reservoir: 'George W Andrews Lake',
        recreationSite: 'GEORGE W. ANDREWS LOCK - APALACHICOLA CHATTAHOOCHEE and FLINT',
      },
      {
        land: 'Hartwell Lake (USACE)',
        padusUnits: ['Hartwell Recreation Area'],
        reservoir: 'Hartwell Lake',
        recreationSite: 'HARTWELL DAM AND LAKE',
      },
      {
        land: 'J. Strom Thurmond Lake (USACE)',
        padusUnits: ['J. Strom Thurmond Recreation Area'],
        reservoir: 'J. Strom Thurmond Lake',
        recreationSite: 'J STROM THURMOND DAM AND LAKE',
      },
      {
        land: 'Lake Seminole (USACE)',
        padusUnits: ['Seminole Recreation Area'],
        reservoir: 'Lake Seminole',
        recreationSite: 'JIM WOODRUFF LOCK AND DAM - LAKE SEMINOLE',
      },
      {
        land: 'Lake Sidney Lanier (USACE)',
        padusUnits: ['Sidney Lanier Recreation Area'],
        reservoir: 'Lake Sidney Lanier',
        recreationSite: 'BUFORD DAM - LAKE SIDNEY LANIER',
      },
      {
        land: 'Richard B. Russell Lake (USACE)',
        padusUnits: ['Richard B. Russell Recreation Area'],
        reservoir: 'Richard B. Russell Lake',
        recreationSite: 'RICHARD B RUSSELL DAM AND LAKE',
      },
      {
        land: 'Walter F. George Lake (USACE)',
        padusUnits: ['Walter F. George Recreation Area'],
        reservoir: 'Walter F. George Lake',
        recreationSite: 'WALTER F GEORGE LOCK AND DAM',
      },
      {
        land: 'West Point Lake (USACE)',
        padusUnits: ['West Point Recreation Area'],
        reservoir: 'West Point Lake',
        recreationSite: 'WEST POINT LAKE',
      },
    ],
  },

  // The season calendar: Archery, muzzleloader, rifle (the booklet's names); each gets its own colour.
  weaponOrder: ['Archery', 'Primitive Weapons', 'Firearms'],
  recommendAnimals: ['Deer', 'Bear', 'Turkey'],

  animalIcons: {
    Deer: 'deer',
    Bear: 'bear',
    Turkey: 'turkey',
    Waterfowl: 'duck',
    Duck: 'duck',
    Teal: 'duck',
    Merganser: 'duck',
    Coot: 'duck',
    'Canada Goose': 'duck',
    'Snow Goose': 'duck',
    'White-Fronted Goose': 'duck',
    'White- Fronted Goose': 'duck',
    Gallinule: 'duck',
    Rail: 'duck',
    Sora: 'duck',
    Snipe: 'duck',
    Dove: 'bird',
    Quail: 'bird',
    Grouse: 'bird',
    Woodcock: 'bird',
    Crow: 'bird',
    Squirrel: 'squirrel',
    Rabbit: 'squirrel',
    'Small Game': 'squirrel',
    'Feral Hog': 'hog',
    // The animal groups' labels: a picked group's calendar bars carry its label as their animal.
    'Big game': 'deer',
    'Small game': 'squirrel',
    Trapping: 'paw',
    'Migratory birds': 'duck',
  },

  // DNR: on WMAs and National Forest land hogs may be taken during archery, primitive weapons and
  // firearms deer seasons, turkey season and small game season, with those seasons' weapons; also
  // incidentally during deer and bear seasons (391-4-2-.60(14)). No limit; no night hunting or bait.
  feralHogs: {
    animal: 'Feral Hog',
    locationTypes: ['WMA', 'PFA', 'VPA', 'State Park'],
    federalLandName: /national forest/i,
    sameWeaponAnimals: ['Deer', 'Bear'],
    turkeyAnimals: ['Turkey'],
    turkeyWeapon: 'Turkey Weapons',
    smallGameAnimals: SMALL_GAME_ANIMALS,
    smallGameWeapon: 'Small Game Weapons',
    smallGameExcluded: ['Falconry', 'Trapping'],
    noWeapon: 'Not Specified',
    evidenceText: FERAL_HOG_TEXT,
    withDogsText: /with dogs/i,
    noDogsText: /no dogs/i,
    notes: 'No limit. No hunting at night or over bait on public land.',
  },

  // Corps land is public, so a Corps hunt follows the public-land opening (turkey: April, not March).
  corps: {
    privateLandsName: /\bprivate lands?\b/i,
    publicLandsName: /\bpublic lands?\b|\bWMAs?\b/i,
    countyListName: /\bcounties\b/i,
    excludedWeapons: ['Falconry', 'Trapping'],
  },

  // Trophy bucks (trophy plan, Dec 2026). 135″ is the middle scored area; the estimate's numbers
  // were fitted by leaving each scored area out in turn (`npm run antler-test`), less 8″ for areas
  // missing from the list.
  trophy: {
    animals: ['Deer'],
    typicalEighths: 135 * 8,
    stepInches: 40,
    factorMin: 1 / 3,
    factorMax: 4,
    missingFactor: 0.7,
    validMin: 60 * 8,
    validMax: 260 * 8,
    dropWarnShare: 0.2,
    estimate: { base: 103, densityWeight: 10, checkinWeight: 3.7, defaultCheckins: 45, min: 100, max: 150 },
    registry: {
      pageUrl: 'https://georgiawildlife.com/georgia-deer-registry',
      listUrl: 'https://webapp.gadnr.org/wrd/showdeer_iframe.php',
      listForm: { sCounty: '', sRecType: 'all', Submit: 'Search' },
      minShare: 0.9,
      countyAliases: { chattahooch: 'Chattahoochee', olgethorpe: 'Oglethorpe', "henry'": 'Henry' },
    },
    publishers: { list: 'Georgia Outdoor News', registry: 'Georgia DNR' },
  },

  // DNR's page, read Dec 24, 2026: "annual deadlines … typically do not change from year to year". Its youth hunts have
  // the same dates as the adult ones.
  quotaDeadlines: {
    url: 'https://georgiawildlife.com/hunting/quota',
    deadlines: [
      { animal: 'Deer', tag: 'Dog Hunting', opens: '09-01', closes: '09-30' },
      { animal: 'Deer', opens: '06-01', closes: '09-01' },
      { animal: 'Bear', tag: 'Dog Hunting', opens: '08-01', closes: '08-15' },
      { animal: 'Feral Hog', opens: '06-01', closes: '10-15' },
      { animal: 'Waterfowl', opens: '06-01', closes: '10-15' },
      { animal: 'Quail', opens: '09-01', closes: '10-15' },
      { animal: 'Rabbit', opens: '09-01', closes: '10-15' },
      { animal: 'Dove', opens: '06-01', closes: '08-15' },
      { animal: 'Turkey', opens: '06-01', closes: '02-15' },
      { animal: 'Alligator', opens: '06-01', closes: '07-15' },
    ],
  },
};
