/**
 * The words of the Help and FAQ page (`/help`). The server's HTML (`http/pages/help-content.ts`) and the Web
 * (`@ga-hunts/api/help-page`) both show them from here, so they always agree. Pure and dependency-free.
 *
 * A change to what a hunter sees or does on the site changes these words in the same pull request. Trips are left out
 * until they are announced.
 */
import { ABOUT_PATH, ASSISTANT_GUIDE_PATH, PRIVACY_PATH, TERMS_PATH } from './addresses.js';

/** What the words depend on. */
export interface HelpFacts {
  /** "Georgia". */
  readonly stateName: string;
  /** DNR's page about its regulations. */
  readonly regulationsUrl: string;
  /** There is an address to write to (`CONTACT_EMAIL`), so "Report a problem" shows. */
  readonly contact: boolean;
  /** AI assistants can be linked (`ASSISTANTS`). */
  readonly assistants: boolean;
}

/** The app's own icons that stand beside a word, so the help looks like the screen it explains. */
export type HelpIcon =
  | 'deer'
  | 'bear'
  | 'hog'
  | 'turkey'
  | 'duck'
  | 'squirrel'
  | 'filters'
  | 'quota'
  | 'youth'
  | 'specialty'
  | 'mobility'
  | 'veteran'
  | 'learn'
  | 'bonus'
  | 'antler-restricted'
  | 'antlerless'
  | 'buck'
  | 'archery-only'
  | 'land-change'
  | 'trophy'
  | 'star'
  | 'plan'
  | 'going'
  | 'ignored'
  | 'menu'
  | 'person';

/** A word on the screen, in bold, with its icon when it has one. */
export interface HelpTerm {
  readonly term: string;
  readonly icon?: HelpIcon;
}

export type HelpLink =
  | {
      readonly text: string;
      readonly page: typeof ABOUT_PATH | typeof PRIVACY_PATH | typeof TERMS_PATH | typeof ASSISTANT_GUIDE_PATH;
    }
  /** Another part of this page: a section's or a question's id. */
  | { readonly text: string; readonly part: string }
  | { readonly text: string; readonly href: string };

export type HelpText = string | readonly (string | HelpTerm | HelpLink)[];

export interface HelpQuestion {
  /** The question's address: `/help#faq-quota-hunts`. Never change one, as people share them. */
  readonly id: string;
  readonly question: string;
  readonly answer: readonly HelpText[];
}

/** The screenshots (`Web/public/help/<name>.png`), made by `Web/e2e/help-screenshots.spec.ts`. */
export type HelpPicture = 'filters' | 'hunt-card' | 'calendar-week' | 'area-page';

export interface HelpSection {
  /** The section's address: `/help#when`. Never change one, as people share them. */
  readonly id: string;
  readonly title: string;
  readonly text: readonly HelpText[];
  /** Points under the text. */
  readonly list?: readonly HelpText[];
  readonly picture?: HelpPicture;
  readonly questions: readonly HelpQuestion[];
}

export const HELP_HEADING = 'Help and FAQ';
export const helpTitle = (stateName: string): string => `Help and FAQ · ${stateName} Hunting Seasons`;
export const helpDescription = (stateName: string): string =>
  `How to find a hunt on ${stateName} Hunting Seasons: filters, dates, distance, quota hunts, rut dates, the calendar, harvest results, and hunting areas without a signal.`;
export const HELP_INTRO =
  'What each part of the site does, and answers to common questions. Pick a topic, or read from the top.';

const t = (term: string, icon?: HelpIcon): HelpTerm => (icon === undefined ? { term } : { term, icon });

const reportQuestion = (regulations: HelpLink): HelpQuestion => ({
  id: 'faq-report',
  question: 'A date looks wrong. What do I do?',
  answer: [
    [
      'Go by the ',
      regulations,
      ', and please tell us: ',
      t('Report a problem'),
      ' at the end of the hunt’s details or the area’s page starts an email that already names the hunt or the area.',
    ],
  ],
});

const assistantSection = (regulations: HelpLink): HelpSection => ({
  id: 'assistant',
  title: 'Plan with an AI assistant',
  text: [
    [
      'You can connect Claude, ChatGPT or another assistant to this site and ask it for a hunt plan around your days. It uses this site’s dates and rules. ',
      { text: 'The assistant guide', page: ASSISTANT_GUIDE_PATH },
      ' shows how to connect it, and helps you write the question.',
    ],
  ],
  questions: [
    {
      id: 'faq-assistant-changes',
      question: 'Can an assistant change my calendar by itself?',
      answer: [
        'No. It gives you a link to its plan, and nothing is saved until you press Save. If you link it to your account it can save a plan from the chat, but only when you approve it, and you can undo that on your account page.',
      ],
    },
    {
      id: 'faq-assistant-wrong',
      question: 'Can an assistant get things wrong?',
      answer: [['Yes. Check each hunt’s dates and rules here and in the ', regulations, ' before you go.']],
    },
  ],
});

export function helpSections(facts: HelpFacts): readonly HelpSection[] {
  const { stateName, regulationsUrl, contact, assistants } = facts;
  const regulations = { text: 'official regulations', href: regulationsUrl };
  return [
    {
      id: 'start',
      title: 'Start here',
      text: [
        `Each year ${stateName} DNR publishes its hunting seasons in a long booklet. This site turns it into a list, a map and a calendar you can search. You don’t need an account.`,
        [
          'The page opens on ',
          t('Open now'),
          ': what you can hunt on public land today. Tap an animal, or open ',
          t('Filters', 'filters'),
          ' to look for something else.',
        ],
        [
          'The year at the top is the ',
          t('hunt year'),
          '. It runs from late summer into the next spring, so 2026–27 holds the deer season of fall 2026 and the turkey season of spring 2027.',
        ],
      ],
      questions: [
        {
          id: 'faq-official',
          question: 'Is this an official site?',
          answer: [
            [
              `No. It is not a ${stateName} DNR site, and DNR has not checked it. The booklet decides. Read the `,
              regulations,
              ' and the signs at the area before you hunt. ',
              { text: 'About this site', page: ABOUT_PATH },
              ' says who runs it and where each kind of information comes from.',
            ],
          ],
        },
        {
          id: 'faq-booklet-year',
          question: 'Which booklet year am I seeing?',
          answer: [
            'The hunt year at the top of the page, and the line above the results (“897 hunts in 2026–2027”). The newest booklet shows unless you pick an older year.',
          ],
        },
        {
          id: 'faq-what-do-i-need',
          question: 'What do I need before I go?',
          answer: [
            [
              'This site has dates, places and many of the rules, but not all of them. Check licenses, bag limits, legal weapons and sign-in at the area in the ',
              regulations,
              '.',
            ],
          ],
        },
      ],
    },
    {
      id: 'sides',
      title: 'Public land, Statewide and Harvest',
      text: ['The switch under the header picks one of three sides:'],
      list: [
        [
          t('Public land'),
          ': hunts at WMAs, public fishing areas, VPA land, state parks and federal land. Each has a place on the map.',
        ],
        [
          t('Statewide'),
          ': the seasons for the whole state, for deer and bear zones, and for lists of counties. These cover private land too, where you have permission.',
        ],
        [t('Harvest'), ': what hunters took on WMAs in past seasons.'],
      ],
      questions: [
        {
          id: 'faq-statewide-map',
          question: 'Why don’t I see statewide seasons on the map?',
          answer: [
            [
              'They belong to no single place, so they have a side of their own. Pick ',
              t('Statewide'),
              ', then ',
              t('Map'),
              ', to see the zones by county. See ',
              { text: 'Zones and the county map', part: 'county-map' },
              '.',
            ],
          ],
        },
        {
          id: 'faq-choices-dropped',
          question: 'Why did some of my choices disappear when I switched?',
          answer: [
            'Your animal, weapon and dates come along. The location is cleared, because the two sides have different ones, and so is any choice the other side doesn’t have. The page says when that happens.',
          ],
        },
      ],
    },
    {
      id: 'quick-filters',
      title: 'Animal buttons',
      text: [
        [
          'One tap on ',
          t('Deer', 'deer'),
          ', ',
          t('Bear', 'bear'),
          ', ',
          t('Feral hog', 'hog'),
          ', ',
          t('Turkey', 'turkey'),
          ', ',
          t('Migratory birds', 'duck'),
          ' or ',
          t('Small game', 'squirrel'),
          ' shows that animal’s public land hunts open now or in the next 14 days.',
        ],
        'A button starts a fresh search, so it clears your other filters. Go back to undo that. Tap the button again to turn it off.',
      ],
      questions: [
        {
          id: 'faq-missing-button',
          question: 'Why is the Turkey button gone?',
          answer: [
            [
              'A button shows only while it has something to find. With no turkey hunt open in the next 14 days, there is no Turkey button. To see turkey hunts later in the year, open ',
              t('Filters', 'filters'),
              ', pick Turkey under Animal and ',
              t('Any time'),
              ' under When.',
            ],
          ],
        },
      ],
    },
    {
      id: 'filters',
      title: 'Filters',
      text: [
        [
          'On a phone, ',
          t('Filters', 'filters'),
          ' is the first button above the results. On a computer it shows or hides the panel at the left. The number on it says how many filters are on.',
        ],
      ],
      list: [
        [t('Animal'), ': one or more animals, or a whole group.'],
        [
          t('Weapon'),
          ', ',
          t('Location'),
          ' and ',
          t('Location type'),
          ': a hunt shows when it matches any of your picks.',
        ],
        ['Each filter that is on also shows above the results. Tap its × to remove it, or ', t('Clear all'), '.'],
      ],
      picture: 'filters',
      questions: [
        {
          id: 'faq-whole-group',
          question: 'What does “Small game (all)” do?',
          answer: [
            'It picks every small game animal at once. Hunts at the same place, on the same dates and with the same weapon are then shown as one result, with each animal under Details. Pick animals one by one to keep them apart.',
          ],
        },
        {
          id: 'faq-find-area',
          question: 'How do I find one WMA?',
          answer: [
            [
              'Open ',
              t('Filters', 'filters'),
              ', then ',
              t('Location'),
              ', and type part of its name. Set When to ',
              t('Any time'),
              ' to see its whole year. Its name on a result leads to a page about the area.',
            ],
          ],
        },
        {
          id: 'faq-nothing-found',
          question: 'Why does my search find nothing?',
          answer: [
            [
              'Most often it is the dates: the search starts on ',
              t('Open now'),
              '. Try ',
              t('Any time'),
              ', then take filters off one by one. When only quota, youth or other specialty hunts match, the page says how many and offers to show them.',
            ],
          ],
        },
      ],
    },
    {
      id: 'when',
      title: 'When',
      text: ['When picks the days to search. A hunt shows if it is open on at least one of them.'],
      list: [
        [t('Open now'), ': today. This is where the search starts.'],
        [t('This weekend'), ': the coming Saturday and Sunday.'],
        [t('Open soon'), ': from today through the next 14 days.'],
        [t('Any time'), ': the whole hunt year, also what is over.'],
        [t('Pick dates'), ': your own first and last day. You can leave either one empty.'],
      ],
      questions: [
        {
          id: 'faq-no-dates',
          question: 'Why does a hunt say “Dates not published”?',
          answer: [
            [
              'The booklet names the hunt but gives no dates for it. Ask the area or DNR. When you search by date these hunts are left out, unless you turn on ',
              t('Also show hunts without published dates'),
              '.',
            ],
          ],
        },
        {
          id: 'faq-july',
          question: 'Why is nothing open in July?',
          answer: [
            `The last public land season closes around the end of May, and the first ones open in August. In between, the page shows when each season was. ${stateName} DNR usually brings out the new booklet in August, and the page shows the new dates once we have loaded them.`,
            'Until then you see last season’s hunts, marked “Last season”. Dates change every year, so don’t hunt by those.',
          ],
        },
        {
          id: 'faq-season-dates',
          question: 'Where do I find the dates of one season, such as turkey?',
          answer: [
            [
              'Open the ',
              t('⋮ menu', 'menu'),
              ' and pick ',
              t('Seasons'),
              '. Each animal has a page with its statewide or zone dates and those of every public area.',
            ],
          ],
        },
      ],
    },
    {
      id: 'distance',
      title: 'Distance',
      text: [
        [
          'Under ',
          t('Distance from me'),
          ' in the filters, tap ',
          t('Use my location'),
          ', or ',
          t('Set on map'),
          ' to pick a spot such as your camp. Each hunt then shows how far away it is, and ',
          t('Within'),
          ' keeps those up to 10, 25, 50, 100 or 250 miles away.',
        ],
        'Distances are in a straight line, not by road. They are in whole miles, because the site only gets your place rounded. The Statewide side has no distance.',
      ],
      questions: [
        {
          id: 'faq-keep-location',
          question: 'Does the site keep my location?',
          answer: [
            [
              'Our server doesn’t. A search sends your place rounded to about 0.6 miles, and it is neither stored nor logged. Your browser remembers it on that device until you tap ',
              t('Clear'),
              ' or sign out. More on the ',
              { text: 'privacy page', page: PRIVACY_PATH },
              '.',
            ],
          ],
        },
        {
          id: 'faq-location-fails',
          question: 'Why can’t the site find my location?',
          answer: [
            [
              'Your phone or browser may be blocking it for this site. Allow location in its settings and try again, or use ',
              t('Set on map'),
              ', which needs no permission.',
            ],
          ],
        },
      ],
    },
    {
      id: 'specialty',
      title: 'Quota, youth and other specialty hunts',
      text: ['Not everyone can go on these hunts, so they stay hidden until you pick them under Specialty hunts:'],
      list: [
        [t('Quota', 'quota'), ': you apply first, and a drawing decides who goes.'],
        [
          t('Youth', 'youth'),
          ', ',
          t('Veteran', 'veteran'),
          ' and ',
          t('Mobility impaired', 'mobility'),
          ': for those hunters.',
        ],
        [t('Hunt & Learn', 'learn'), ': hunts that teach.'],
        [t('Other specialty', 'specialty'), ': hunts the booklet marks “Specialty”.'],
      ],
      questions: [
        {
          id: 'faq-quota-hunts',
          question: 'Why don’t I see quota hunts?',
          answer: [
            [
              'They are hidden unless you ask for them. Open ',
              t('Filters', 'filters'),
              ', then ',
              t('Specialty hunts'),
              ', and pick ',
              t('Quota', 'quota'),
              '. They then show together with the regular hunts.',
            ],
          ],
        },
        {
          id: 'faq-only-quota',
          question: 'How do I see only quota hunts?',
          answer: [
            [
              'Pick ',
              t('Quota', 'quota'),
              ' as above, then switch from ',
              t('With regular hunts'),
              ' to ',
              t('Only these'),
              '.',
            ],
          ],
        },
        {
          id: 'faq-quota-apply',
          question: 'Can I apply for a quota hunt here?',
          answer: [
            [
              'No. You apply to DNR, or to the agency that runs the hunt, before its deadline. Read how in the ',
              regulations,
              '.',
            ],
          ],
        },
      ],
    },
    {
      id: 'specifics',
      title: 'Hunt specifics',
      text: [
        'These narrow the search to hunts with a certain rule. With more than one picked, a hunt must have them all. The first four show only while you search for deer, and stand on a hunt as red badges, because they decide which deer you may take:',
      ],
      list: [
        [t('Bonus', 'bonus'), ': a deer taken here doesn’t count against your season limit.'],
        [t('Antler restricted', 'antler-restricted'), ': bucks need antlers of a certain size.'],
        [t('Antlerless only', 'antlerless'), ' and ', t('Buck only', 'buck'), ': as they say.'],
        [t('Archery only', 'archery-only'), ': only archery gear, on all or part of the area.'],
        [t('Dog hunting'), ': hunting with dogs is allowed.'],
        [
          t('New area', 'land-change'),
          ' and ',
          t('Expanded area', 'land-change'),
          ': land that is new to hunting, or has grown.',
        ],
      ],
      questions: [
        {
          id: 'faq-expanded-area',
          question: 'What is an “Expanded area”?',
          answer: [
            'An area that got at least 100 acres and 10% bigger since the last booklet. A new area is one that wasn’t open to hunting before. Both keep their badge for two hunt years. Tap the badge to see what changed.',
          ],
        },
      ],
    },
    {
      id: 'rut',
      title: 'Deer rut',
      text: [
        [
          'While you search for deer on public land, ',
          t('Deer rut'),
          ' keeps the hunts open during the stages you pick: pre-rut, seeking and chasing, peak breeding, post-rut or second rut. A deer hunt’s details say which stage its area is in.',
        ],
        'For the whole state, pick Statewide, then Map, and set “Map shows” to Peak rut week.',
      ],
      questions: [
        {
          id: 'faq-rut-sure',
          question: 'How sure are the rut dates?',
          answer: [
            [
              `They are estimates. ${stateName} DNR’s map gives each county’s peak week from past years, and we work out the other stages from that. A county with few records says “Less certain”. Weather, food and hunting pressure change what you see in the woods. `,
              t('About the rut map'),
              ' in the filter has the source and every county’s week.',
            ],
          ],
        },
      ],
    },
    {
      id: 'views',
      title: 'List, map and sorting',
      text: [
        [
          'The switch in the header shows the same search as a ',
          t('List'),
          ', a ',
          t('Map'),
          ' or a ',
          t('Calendar'),
          '. A computer also has ',
          t('Both'),
          ', the list beside the map.',
        ],
        'With no animal picked, the list has one card for each area, with its animals and dates. Pick an animal to get a card for each hunt. On a wide screen the list is a table with a row for each hunt.',
        'On the map, a circle with a number is a group of areas. Tap it to zoom in, and tap an area for its hunts.',
      ],
      questions: [
        {
          id: 'faq-sort-distance',
          question: 'How do I sort by distance?',
          answer: [
            [
              'Set your ',
              { text: 'location', part: 'distance' },
              ' first, then pick ',
              t('Nearest'),
              ' in the sort list above the results. In the table on a computer you can also click a column’s heading.',
            ],
          ],
        },
        {
          id: 'faq-recommended',
          question: 'What does “Recommended” weigh?',
          answer: [
            'For deer, how well hunters did there in past seasons. For bear and turkey, how many were taken around the area. It also weighs the distance once you set your location, and gives new and expanded land a small lift. It is not a forecast.',
          ],
        },
        {
          id: 'faq-trophy',
          question: 'What are the trophy buck scores?',
          answer: [
            [
              'A deer hunt’s badge such as ',
              t('162″', 'trophy'),
              ' is the best buck on record for that area, by the size of its antlers. A “~” means an estimate. With only Deer picked you can sort by ',
              t('Trophy bucks'),
              ', ',
              t('Trophy bucks + success'),
              ' or ',
              t('Best buck on record'),
              '. Buck success is how often hunters who checked in took a buck.',
            ],
            'A record can be decades old, and a county’s record includes private land. It tells you what has been taken there, not what you will see.',
          ],
        },
        {
          id: 'faq-spreadsheet',
          question: 'Can I get the hunts as a spreadsheet?',
          answer: [
            [
              'Yes. ',
              t('Export or ask AI'),
              ' above the list saves the hunts of your search as a CSV or Excel file. It also has a prompt to copy, so you can ask an AI assistant about them.',
            ],
          ],
        },
      ],
    },
    {
      id: 'calendar',
      title: 'Calendar',
      text: [
        'The calendar shows what is open, what opens and what closes, by week or by month. Your filters still count, all but When, as you pick the days here.',
        [
          'In a week, each bar is a group of hunts for one animal and weapon. Tap a bar to see its hunts under it. In a month, tap a day to see that day’s hunts. ',
          t('Opens'),
          ' and ',
          t('Closes'),
          ' keep only what changes.',
        ],
      ],
      picture: 'calendar-week',
      questions: [
        {
          id: 'faq-bar-length',
          question: 'What does a bar’s length mean?',
          answer: [
            'The days those hunts are open in the week you see. A rounded end is a real first or last day. A flat end with an arrow means the season goes on before or after this week, and the label says until when. The colour is the weapon.',
          ],
        },
        {
          id: 'faq-free-days',
          question: 'How do I find hunts for the days I’m free?',
          answer: [
            [
              'Without an account, use ',
              t('Pick dates'),
              ' under ',
              { text: 'When', part: 'when' },
              '. With one, open ',
              t('Availability'),
              ' in the calendar, tap your first and last free day, and it counts the hunts open on them. It keeps those days for next time and takes off the days you are already going on a hunt.',
            ],
          ],
        },
      ],
    },
    {
      id: 'cards',
      title: 'What a hunt card tells you',
      text: [
        [
          'The top has the place, the animal and weapon, the dates and the rules. Under them stand up to two lines about how it hunts. ',
          t('Details'),
          ' has the rest, with the booklet’s own words for the hunt.',
        ],
      ],
      list: [
        [t('Harvest'), ': how many hunters checked in at this hunt in past seasons, and what they took.'],
        [t('Rut'), ': the stage the area’s deer are in on those days, as an estimate.'],
        [
          t('Bears'),
          ' and ',
          t('gobblers'),
          ': how many are taken on or around the area. “County-wide” figures include private land.',
        ],
        [t('Acorns'), ': DNR’s fall survey, for bear hunts in the north of the state.'],
        [t('Corps permit'), ': land at an Army Corps of Engineers lake, which often needs the lake’s own permit.'],
        [
          t('CWD area'),
          ': chronic wasting disease rules apply to moving and testing deer. Tap the badge to read them.',
        ],
        [t('Directions'), ' and ', t('onX'), ': open the area in Google Maps or onX.'],
      ],
      picture: 'hunt-card',
      questions: [
        {
          id: 'faq-success',
          question: 'What does “success” mean?',
          answer: [
            'The number of animals taken, divided by the number of hunters who checked in. 85 deer by 461 hunters is 18%. It can pass 100% where a hunter may take more than one. It says how past hunts went, not what your odds are.',
          ],
        },
        {
          id: 'faq-hog-hunts',
          question: 'Why is there a feral hog hunt the booklet doesn’t list?',
          answer: [
            'On WMAs and national forest land you may take hogs during the other seasons, with those seasons’ weapons. So the site adds hog hunts where hogs are known to live, and Details names the seasons they follow. They show only while you search for feral hogs.',
          ],
        },
        {
          id: 'faq-corps-hunts',
          question: 'Why does a hunt say it isn’t in DNR’s booklet?',
          answer: [
            `The booklet says little about the Army Corps of Engineers lakes. For those the site puts each lake’s own hunting rules together with ${stateName}’s seasons. Check the lake’s rules and hunting map before you go. Details has the links.`,
          ],
        },
        ...(contact ? [reportQuestion(regulations)] : []),
      ],
    },
    {
      id: 'area',
      title: 'An area’s page',
      text: [
        [
          'Every public area has a page of its own. Tap the area’s name on a card, or ',
          t('Area page'),
          '. It has three tabs:',
        ],
      ],
      list: [
        [t('Seasons'), ': every hunt of the year on a timeline, then what is open now and what comes next.'],
        [t('Harvest'), ': what hunters took there, season by season.'],
        [t('Notes'), ': what the booklet prints about the area.'],
        [
          t('Directions'),
          ' opens Google Maps, ',
          t('Hunts in the search'),
          ' lists its hunts, and ',
          t('Add to my calendar'),
          ' saves each opening day as a calendar file.',
        ],
      ],
      picture: 'area-page',
      questions: [
        {
          id: 'faq-dot',
          question: 'Why is an area shown as a dot, not an outline?',
          answer: [
            'No agency has published a boundary for it that we can use, so the map shows one point inside it or at its entrance. Zoomed out, all areas are dots.',
          ],
        },
        {
          id: 'faq-boundary',
          question: 'Can I trust the boundary on the map?',
          answer: [
            'Use it to plan, not to decide where you may hunt. The line under the map says where the outline comes from, and whether it is approximate. On the ground, follow the signs.',
          ],
        },
      ],
    },
    {
      id: 'county-map',
      title: 'Zones and the county map',
      text: [
        [
          'Pick ',
          t('Statewide'),
          ', then ',
          t('Map'),
          '. ',
          t('Map shows'),
          ' switches between deer zones, bear zones, county-list hunts, the peak rut week, and bears and gobblers taken by county. A dashed line marks the counties with chronic wasting disease rules.',
        ],
      ],
      questions: [
        {
          id: 'faq-my-zone',
          question: 'Which zone is my county in?',
          answer: [
            [
              'Tap your county on that map. It names the zone, and ',
              t('Show these hunts'),
              ' lists the zone’s seasons. Deer and bear have different zones, so set ',
              t('Map shows'),
              ' first.',
            ],
          ],
        },
      ],
    },
    {
      id: 'harvest',
      title: 'Harvest results',
      text: [
        [
          t('Harvest'),
          ' lists DNR’s check-in results for deer and bear hunts on WMAs, season by season since 2019. Sort by success, hunters or harvest, or use ',
          t('Compare with'),
          ' to set one season beside another.',
        ],
        '“Hunters” are check-ins: someone who hunted three hunts counts three times.',
      ],
      questions: [
        {
          id: 'faq-harvest-dash',
          question: 'Why do some areas show “—”?',
          answer: [
            'Nobody checked in at that hunt, so there is no success rate. On a hunt in the search, “—” means DNR has no results for the same hunt in an earlier season. We don’t guess.',
          ],
        },
        {
          id: 'faq-harvest-turkey',
          question: 'Where are the turkey results?',
          answer: [
            'DNR publishes no check-in results for turkey. What hunters reported in Game Check stands on turkey hunts and on each area’s page, under Harvest.',
          ],
        },
      ],
    },
    {
      id: 'account',
      title: 'With an account',
      text: ['The whole search works without one. Anyone can make an account, and it is free. With one you can:'],
      list: [
        [t('Interested', 'star'), ': tap the star to keep a hunt on your list.'],
        [
          t('Plan', 'plan'),
          ': mark a hunt ',
          t('Going', 'going'),
          ' and pick your days, or ',
          t('Ignored', 'ignored'),
          ' to hide it from your searches.',
        ],
        [t('My hunts'), ' in the calendar: your hunts by month, with a warning when two share a day.'],
        [
          t('Availability'),
          ' in the calendar: the days you are free, and the hunts open on them. Only you see those days.',
        ],
        [
          t('Friends'),
          ': see which hunts your friends marked, and invite them to yours. They see yours too, unless you turn that off on your account page.',
        ],
        'Your last search comes back when you open the site, on any device. You can turn that off too.',
      ],
      questions: [
        {
          id: 'faq-get-account',
          question: 'How do I get an account?',
          answer: [
            [
              'Tap ',
              t('Sign in', 'person'),
              ' at the top of the page (on a phone, the icon of a person), then ',
              t('Create an account'),
              '. Give a name, your email address and a password, then open the link we email you.',
            ],
          ],
        },
        {
          id: 'faq-hunt-gone',
          question: 'A hunt disappeared from my searches. How do I get it back?',
          answer: [
            [
              'You probably marked it Ignored. Open the menu under your picture and tick ',
              t('Ignored'),
              ' under ',
              t('My marks'),
              '. Then find the hunt and change its mark.',
            ],
          ],
        },
        {
          id: 'faq-calendar-file',
          question: 'Can I put my hunts in my phone’s calendar?',
          answer: [
            [
              'Yes. In the menu under your picture, ',
              t('Add my Going hunts to my calendar'),
              ' saves a file that calendar apps can open. If your days change, save it again.',
            ],
          ],
        },
        {
          id: 'faq-friends-see',
          question: 'What do friends see?',
          answer: [
            [
              'Your name, your picture, and the hunts you marked Interested or Going, with your days. Never your email address, phone number, free days or ignored hunts. More on the ',
              { text: 'privacy page', page: PRIVACY_PATH },
              '.',
            ],
          ],
        },
      ],
    },
    ...(assistants ? [assistantSection(regulations)] : []),
    {
      id: 'offline',
      title: 'Without a signal',
      text: [
        'Your browser keeps the public pages and searches you opened on that device. Without a signal they open again, with a line at the top that says you are offline. Look up your area and its hunts before you leave home.',
        'You can also put the site on your home screen, where it opens like an app.',
      ],
      list: [
        [t('iPhone'), ': in Safari, open the ', t('Share'), ' menu and pick ', t('Add to Home Screen'), '.'],
        [
          t('Android'),
          ': in Chrome, open Chrome’s own menu and pick the item to add the site to your home screen or install it.',
        ],
      ],
      questions: [
        {
          id: 'faq-offline',
          question: 'What doesn’t work without a signal?',
          answer: [
            'A search you haven’t made before, the background of the map, your marks, and signing in. For the ground itself, save an offline map in an app made for that.',
          ],
        },
      ],
    },
    {
      id: 'privacy',
      title: 'Sharing and privacy',
      text: [
        [
          'Your search is in the page’s address, so a link shows someone else the same hunts. The ',
          t('⋮ menu', 'menu'),
          ' has ',
          t('Share this search'),
          ' or ',
          t('Share this page'),
          '.',
        ],
      ],
      questions: [
        {
          id: 'faq-shared-link',
          question: 'What does a shared link include?',
          answer: [
            [
              'Your filters, sort and view. Not your marks, free days or friends. Your location is left out too, unless you turned on ',
              t('Include my approximate location'),
              ' under Distance from me. It is then rounded to about 0.6 miles.',
            ],
          ],
        },
        {
          id: 'faq-what-kept',
          question: 'What does the site keep about me?',
          answer: [
            [
              'Without an account, nothing that says who you are. The ',
              { text: 'privacy page', page: PRIVACY_PATH },
              ' lists what an account keeps and how to delete it, and the ',
              { text: 'terms', page: TERMS_PATH },
              ' are the rules for using the site.',
            ],
          ],
        },
      ],
    },
  ];
}
