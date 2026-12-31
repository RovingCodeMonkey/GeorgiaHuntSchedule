/**
 * The words of the About, Privacy and Terms pages. The server's HTML (`http/pages/site-content.ts`) and the Web
 * (`@ga-hunts/api/site-pages`) both show them from here, so they always agree. Pure and dependency-free.
 *
 * The owner approves this text. A change to what the site stores, shows to others or sends to another server changes the
 * Privacy page in the same pull request, with `SITE_TEXT_DATE`.
 */
import { ABOUT_PATH, PRIVACY_PATH, TERMS_PATH, huntYearLabel } from './addresses.js';

/** When these words last changed in meaning: shown on the Privacy and Terms pages. */
export const SITE_TEXT_DATE = 'December 30, 2026';

/** What the words depend on. */
export interface SiteFacts {
  /** "Georgia". */
  readonly stateName: string;
  /** Where visitors write to (`CONTACT_EMAIL`); null: the pages name no address. */
  readonly contactEmail: string | null;
  /** DNR's page about its regulations. */
  readonly regulationsUrl: string;
  /** The hunt years with a booklet, oldest first; empty while unknown. */
  readonly seasons: readonly number[];
  /** The visit counter is on (`STATS_URL`). */
  readonly counts: boolean;
  /** AI assistants can be linked (`ASSISTANTS`). */
  readonly assistants: boolean;
}

/** A link inside a sentence: to a page of this site, or an outside address (https: or mailto:). */
export type SiteLink =
  | { readonly text: string; readonly page: typeof ABOUT_PATH | typeof PRIVACY_PATH | typeof TERMS_PATH | '/account' }
  | { readonly text: string; readonly href: string };

/** Plain words, or words with links between them. */
export type SiteText = string | readonly (string | SiteLink)[];

export interface SiteSection {
  readonly heading: string;
  readonly text: readonly SiteText[];
  /** Points under the text. */
  readonly list?: readonly SiteText[];
}

export interface SitePage {
  /** As search results and the browser's tab show it. */
  readonly title: string;
  readonly heading: string;
  readonly description: string;
  readonly intro: readonly SiteText[];
  readonly sections: readonly SiteSection[];
}

export const SITE_PAGE_PATHS = [ABOUT_PATH, PRIVACY_PATH, TERMS_PATH] as const;
export type SitePagePath = (typeof SITE_PAGE_PATHS)[number];

const SITE_PAGE_LINKS: readonly { readonly path: SitePagePath; readonly label: string }[] = [
  { path: ABOUT_PATH, label: 'About this site' },
  { path: PRIVACY_PATH, label: 'Privacy' },
  { path: TERMS_PATH, label: 'Terms' },
];

/** The other two pages, linked at the foot of this one. */
export const otherSitePages = (path: SitePagePath): typeof SITE_PAGE_LINKS =>
  SITE_PAGE_LINKS.filter((page) => page.path !== path);

export function sitePage(path: SitePagePath, facts: SiteFacts): SitePage {
  return path === ABOUT_PATH ? aboutPage(facts) : path === PRIVACY_PATH ? privacyPage(facts) : termsPage(facts);
}

const mail = (address: string): SiteLink => ({ text: address, href: `mailto:${address}` });

/** The sections that hold only while there is an address to write to. */
const withContact = (
  { contactEmail }: SiteFacts,
  section: (address: SiteLink) => SiteSection,
): readonly SiteSection[] => (contactEmail === null ? [] : [section(mail(contactEmail))]);

function aboutPage(facts: SiteFacts): SitePage {
  const { stateName, regulationsUrl, seasons } = facts;
  const [first, last] = [seasons[0], seasons.at(-1)];
  const years =
    first === undefined || last === undefined
      ? ''
      : first === last
        ? ` We have the booklet for ${huntYearLabel(first)}.`
        : ` We have the booklets from ${huntYearLabel(first)} to ${huntYearLabel(last)}.`;
  return {
    title: `About ${stateName} Hunting Seasons`,
    heading: 'About this site',
    description: `Who runs ${stateName} Hunting Seasons, where its dates come from and how old they are. It is not a ${stateName} DNR site.`,
    intro: [
      `${stateName} Hunting Seasons turns the state’s booklet of hunting regulations into a list, a map and a calendar you can search. It is free, for any ${stateName} hunter, and run by a ${stateName} hunter in their spare time.`,
      [
        `This is not a ${stateName} DNR site, and DNR has not checked it. DNR’s booklet and website decide. `,
        { text: 'Read the official regulations', href: regulationsUrl },
        ' before you hunt.',
      ],
    ],
    sections: [
      {
        heading: 'Where the information comes from',
        text: ['Software reads most of it from what the agencies publish, so it can hold mistakes that they don’t.'],
        list: [
          `Seasons, dates and rules: ${stateName} DNR’s booklet of hunting and fishing regulations, which comes out once a year.${years} Each hunt shows the booklet’s own words and the page they are on. A change DNR makes during the season may be missing here.`,
          'Harvest results: what hunters reported when they checked in at a WMA, as DNR published it. Each figure names its season.',
          'Bears, turkeys and acorns: DNR’s yearly summaries and surveys. Some years were never published.',
          `Peak rut: DNR’s and the University of Georgia’s map by county, made from deer struck by vehicles. It is an average of past years, not a forecast.`,
          'Trophy bucks: the Georgia Deer Registry, and Georgia Outdoor News for single areas. Some areas are estimates, and say so.',
          'Maps of the areas: outlines from DNR, the US Army Corps of Engineers and other agencies. A line on the map is not a legal boundary: follow the signs on the ground.',
          'Chronic wasting disease: DNR’s list of counties.',
          'Hunting at Corps of Engineers lakes: each lake’s own hunting page and maps.',
          'Feral hogs: what the booklet says, and areas the site’s owner knows of.',
          'Background maps: OpenStreetMap’s contributors, through OpenFreeMap, and the US Geological Survey.',
        ],
      },
      ...withContact(facts, (address) => ({
        heading: 'Something wrong?',
        text: [
          [
            'Tell us about a wrong date, a missing area or a problem with your account: ',
            address,
            '. “Report a problem” on an area’s page and in a hunt’s details starts an email that already names the hunt.',
          ],
        ],
      })),
      {
        heading: 'Your information',
        text: [
          [
            'What the site keeps about you is on the ',
            { text: 'privacy page', page: PRIVACY_PATH },
            ', and the rules for using it are in the ',
            { text: 'terms', page: TERMS_PATH },
            '.',
          ],
        ],
      },
    ],
  };
}

function privacyPage(facts: SiteFacts): SitePage {
  const { stateName, counts, assistants } = facts;
  return {
    title: `Privacy · ${stateName} Hunting Seasons`,
    heading: 'Privacy',
    description:
      'What the site keeps about you, what your friends see, which other companies’ servers it uses, and how to delete it all.',
    intro: [
      `Last changed ${SITE_TEXT_DATE}.`,
      'You can search every hunt without an account. There are no ads, and we don’t sell or rent what we know about you.',
    ],
    sections: [
      {
        heading: 'Your location',
        text: [
          'Your place is used only when you give it, by sharing your phone’s location or by picking a spot. Your browser remembers it on that device. If you are signed in, it is cleared there when you sign out or someone else signs in.',
          'A search for hunts near you sends it rounded to about 0.6 miles. Our server works out the distances, and neither stores nor logs it. It is part of a link only when you choose to share one with your location in it, and then it is rounded too.',
          'The one time the exact place is saved is a check-in on a trip, and only while “Save where my phone is” is ticked. See “Trips” below.',
        ],
      },
      {
        heading: 'What an account keeps',
        text: ['Only if you make one:'],
        list: [
          'your name and email address, and your password in a scrambled form that can’t be turned back;',
          'if you sign in with Google or Microsoft: which account it is, and its picture;',
          'where you are signed in: the browser, the internet address and when. You can see the list on your account page, and sign a device out;',
          'the hunts you marked Interested, Going or Ignored, with their days;',
          'the free days you put on the calendar’s Availability;',
          'your settings, and your last search unless you turn that off. A saved search never holds your location;',
          'a phone number, only if you add one so that friends can find you by it;',
          'your friends, invites and trips.',
        ],
      },
      {
        heading: 'What friends see',
        text: [
          'Friends see your name, your picture and the hunts you marked Interested or Going. You can stop sharing those on your account page. They never see your free days, the hunts you ignored, your email address or your phone number.',
          'People find you by your exact email address or phone number. They can find you by name only if you allow it.',
          'When you invite a friend by email, we make an account with that address and write to it. The invited person decides whether to use it. One that nobody uses stays until someone deletes it.',
        ],
      },
      {
        heading: 'Trips',
        text: [
          'The people on a trip see its plans, unless you add a plan for some of them only, and what everyone says when checking in.',
        ],
        list: [
          'Where your phone is: saved at a check-in only while “Save where my phone is” is ticked. Nobody sees it unless you are 3 hours overdue; then the others on the trip and those who follow you do, until you are heard from. It is deleted an hour after everyone is home safe.',
          'Your phone number, vehicle and license plate (tag) under “If you’re overdue”: the others on the trip see them once you are 3 hours overdue, until you are heard from. The last ones you gave stay on your account, to fill in your next trip.',
          'Someone at home can follow you, as a friend or by a private link. They see your own plans and check-ins and, until you are home, your phone number, vehicle and plate; once you are 3 hours overdue, also where your phone was. Anyone who has the link can open it. It ends when you turn it off, or a week after everyone is home.',
          'Home safe from your phone: if you set this up, your phone tells us when it gets home. We don’t get your address or where your phone is, only the moment it called. We keep a fingerprint of the key your phone uses (not the key itself), when you made it, and when your phone last used it. If you are out on a trip, the people on it and whoever follows you from home are told that you are home safe, and that your phone noticed it. Turning it off deletes the key’s record, and so does deleting your account.',
          'The name and email address you give for a follower are kept until then. Every email to them has a way to stop them all.',
          'An email about someone overdue holds their name, last place, vehicle, phone number and county. It never holds the exact spot or the plate. You can’t turn these off while you are on a trip.',
          'If you turn on notifications, your browser gives us an address for that device at the company that makes it: Google, Apple, Mozilla or Microsoft. We keep it until you turn them off or sign out there. Each message passes through that company encrypted, so it can’t read it, but the names and places in it can show on a locked screen. You can turn off the ones about check-ins; those about someone overdue stop only when you turn off all of them.',
          'Your phone or computer keeps a copy of your trips that are on or near, with their messages, and any check-in (with where the phone was), message or photo still waiting for a signal. The copy goes when you sign out, or a week after the trip. A check-in that couldn’t be sent stays on it for up to 30 days, so that word that you’re safe isn’t lost. Anyone who can use the unlocked device can read it.',
          'Messages and photos: only people on the trip can see them (followers never do). Photos are shrunk on your device and stripped of hidden metadata, including location, before they are stored privately. Cached photo thumbnails are cleared from your device when you sign out. Messages and photos are deleted with the message, the trip, your account, or 90 days after everyone is home safe; we send one reminder email a week before then to save photos.',
          'Online status: others on the trip see when you have the trip open on your screen. The time you were last online is saved only when your connection closes, shown to nobody unless you are 3 hours overdue, and deleted with phone places an hour after everyone is home safe.',
          'The people who help run the site have no page that shows trips, with two exceptions. When someone reports a message, staff can read that message, its photo and the reason it was reported. When someone reports a request to look for a person who is overdue, staff can read who it was about, who asked, the area it named, who reported it and why. Opening or acting on a report is written to the change history. The site’s owner can still read the database trips are in.',
          'Asking other groups nearby (off by default on both sides): only if you turn it on, your group (with at least 2 confirmed members on the trip) or the site at 24 hours overdue can ask other opted-in hunters on the same public land or within 10 miles of your last saved phone check-in. Nearby hunters receive only your first name, general area, how long you are overdue, and a short vehicle description (never your last name, phone number, full license plate, trip name, other members, or exact coordinates). You are emailed right away with a link to stop the request, and recipients can report a request, which emails you a link to stop it and shows the request to staff. Sightings are added to the trip log and never end the overdue alarm.',
          'Check-ins, vehicles, phone numbers and times are deleted 90 days after everyone is home safe. If someone never says they are home, they stay. The trip and its plans stay until it is deleted.',
        ],
      },
      ...(assistants
        ? [
            {
              heading: 'AI assistants',
              text: [
                'If you link an assistant such as Claude or ChatGPT to your account, it can read the hunts you marked Interested or Going and your free days, and it changes your calendar only when you approve. What it then does with them is up to the company that runs it. We keep a list of its changes for 90 days, so you can undo them. You can unlink it on your account page at any time.',
              ],
            },
          ]
        : []),
      ...(counts
        ? [
            {
              heading: 'Counting visits',
              text: [
                'We count visits with our own counter, on our own server. It keeps totals for each public page and for features such as “Animal: Deer”, with the site you came from, your kind of browser and system, and your country.',
                'It sets no cookies. It never gets your location, what you type, or anything from your account, friends or trips. To count one visit once, it turns your internet address and browser into a code that is forgotten after 8 hours; it doesn’t store the address. If your browser sends Global Privacy Control, nothing is counted.',
              ],
            },
          ]
        : []),
      {
        heading: 'Other companies’ servers',
        text: ['Like any website, these see your internet address when your browser asks them for something:'],
        list: [
          'Maps: OpenFreeMap and the US Geological Survey send the background map, and so know which part of it you look at.',
          'Sign-in pictures: Google sends the pictures of people who sign in with Google.',
          'Google or Microsoft, if you choose to sign in with them.',
        ],
      },
      {
        heading: 'Companies that work for us',
        text: [
          'The site runs on Amazon Web Services in the United States, which also stores its backups and sends its emails.',
          'When you choose a password, our server asks the service Have I Been Pwned whether it is in a known leak. It sends only the first five characters of a scrambled form of it, never the password or who you are.',
          'We give information about you to nobody else, unless the law makes us.',
        ],
      },
      {
        heading: 'Our server’s own records',
        text: [
          'The server writes down which page or data was asked for, when, and whether it worked: not your internet address, and not what you searched for. To stop abuse it counts requests by internet address for a short while.',
        ],
      },
      {
        heading: 'Cookies and your browser',
        text: [
          'The only cookies are for signing in. Your browser also keeps your settings, and copies of public hunt pages so that they open without a signal.',
        ],
      },
      {
        heading: 'How long things stay',
        text: [
          [
            'You can delete your account on your ',
            { text: 'account page', page: '/account' },
            '. Your marks, free days, friends, settings and sign-ins go at once.',
          ],
        ],
        list: [
          'A trip with other people goes on without you. What you said about yourself goes, and what you said about others stays as “Someone on the trip”.',
          'Our record of changes says “deleted user” in place of your name and email address. The exception is people who help run the site: what they did stays in their name.',
          'Backups keep the old data for up to 120 days more. We use them only to repair the site.',
          'An account whose email address is never confirmed is deleted after 7 days.',
          'Our record of when you signed in is deleted after 12 months.',
        ],
      },
      {
        heading: 'Children',
        text: [
          'The site isn’t aimed at children, and doesn’t ask how old you are. If we learn that an account belongs to a child under 13, we delete it unless a parent agrees to it.',
          ...(facts.contactEmail === null
            ? []
            : [['Is your child’s information here? Write to ', mail(facts.contactEmail), '.'] as const]),
        ],
      },
      ...withContact(facts, (address) => ({
        heading: 'Questions',
        text: [['To ask what we hold about you, to have it corrected or to have it deleted, write to ', address, '.']],
      })),
      {
        heading: 'Changes',
        text: [
          'When the site starts to keep or share something else, this page changes with it, and so does its date.',
        ],
      },
    ],
  };
}

function termsPage(facts: SiteFacts): SitePage {
  const { stateName, regulationsUrl } = facts;
  return {
    title: `Terms · ${stateName} Hunting Seasons`,
    heading: 'Terms',
    description: `The rules for using ${stateName} Hunting Seasons: the official regulations decide, dates can be wrong, and it is not an emergency service.`,
    intro: [`Last changed ${SITE_TEXT_DATE}.`, 'By using the site you accept these terms.'],
    sections: [
      {
        heading: 'The official regulations decide',
        text: [
          [
            `This is not a ${stateName} DNR site. Dates, rules, maps and boundaries here can be wrong, old or missing, and we don’t promise that any of them is right. You are responsible for hunting legally: `,
            { text: 'read the official regulations', href: regulationsUrl },
            ' and the signs at the area before you hunt.',
          ],
        ],
      },
      {
        heading: 'Not an emergency service',
        text: [
          'Trips and check-ins help friends and family keep track of each other. They don’t call for help. A notice can come late or never: there may be no signal, it may land in a spam folder, or the site may be down.',
          'If you think someone is in danger, call 911. Don’t wait for the site.',
        ],
      },
      {
        heading: 'Your account',
        text: [
          'Keep your password to yourself, and give an email address that is yours. We may close an account that:',
        ],
        list: [
          'harasses people, or sends them requests, invites or emails they don’t want;',
          'pretends to be someone else;',
          'adds other people’s private information without their consent;',
          'tries to break into the site, get around its limits, or overload it;',
          'is used for something illegal.',
        ],
      },
      {
        heading: 'What you add',
        text: [
          'Your marks, trips, messages, photos and notes stay yours. You let us store them, and show them to the people you share them with.',
          'Do not post in messages or photos:',
        ],
        list: [
          'anything illegal, including child sexual abuse material;',
          'harassment, threats, or hate aimed at another person;',
          'other people’s private information or images without their consent;',
          'spam, malware, or links meant to trick people.',
        ],
      },
      {
        heading: 'Reported messages',
        text: [
          'Any member of a trip may report a message. Staff review only the reported message, its photo and the reason given, and may remove it or suspend the sender’s account. Suspending an account takes that person off their trips.',
        ],
      },
      {
        heading: 'No guarantee',
        text: [
          'The site is free and comes as it is. It may change, stop working for a while, or close. As far as the law allows, we aren’t liable for what comes of using it or of relying on what it says, such as a missed hunt, a fine or an injury.',
        ],
      },
      {
        heading: 'Changes',
        text: [
          'When these terms change, so does the date at the top.',
          [
            'What the site keeps about you is on the ',
            { text: 'privacy page', page: PRIVACY_PATH },
            '. Who runs it is on the ',
            { text: 'about page', page: ABOUT_PATH },
            '.',
          ],
        ],
      },
      ...withContact(facts, (address) => ({ heading: 'Questions', text: [['Write to ', address, '.']] })),
    ],
  };
}
