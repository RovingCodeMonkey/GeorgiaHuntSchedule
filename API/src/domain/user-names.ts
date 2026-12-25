/**
 * What may stand as a person's name. Other people read it in emails the site sends for them ("Ann invited you to…"), so
 * a name can't carry a web address or a second line: open sign-up would otherwise make it a way to send spam. The Web's
 * forms and the server check with the same function.
 */

/** Longest name accepted, in characters as people count them. */
export const MAX_USER_NAME = 60;
/** What is read of a name nobody typed here. */
const MAX_READ = 300;

const LINE_BREAK = /[\p{Cc}\u2028\u2029]/u;
/** Characters nobody sees, which would hide an address from the checks below. */
const INVISIBLE = /\p{Cf}/gu;
/** "https://…" and "www.…". */
const LINK = /\p{L}[\p{L}\p{N}+.-]*:\/\/|www\./iu;
/**
 * "evil.com" and "evil.com/win": what mail programs turn into links by themselves. Only endings that are web addresses,
 * after two letters or more, so "J.R. Smith", "Mary St.John" and "Lee.Jr" stay names.
 */
const DOMAIN =
  /[\p{L}\p{N}-]{2}\.(?:com|net|org|info|biz|xyz|top|site|online|website|shop|store|club|live|life|link|click|win|vip|icu|fun|pro|app|dev|page|blog|space|tech|today|world|news|email|example|(?!jr|sr|ii|iv|vi)[a-z]{2})(?![\p{L}\p{N}-])/iu;

const plain = (name: string): string => name.replace(INVISIBLE, '').normalize('NFKC');
const holdsAddress = (text: string): boolean => LINK.test(text) || DOMAIN.test(text);

/** Why a typed name is refused, in words for the person typing it; null when it is fine. */
export function userNameProblem(name: string): string | null {
  if (LINE_BREAK.test(name)) return 'Leave line breaks out of your name';
  if (Array.from(name.trim()).length > MAX_USER_NAME) return `Use at most ${String(MAX_USER_NAME)} characters`;
  const text = plain(name).trim();
  if (text === '') return 'Enter your name';
  return holdsAddress(text) ? 'Leave web addresses out of your name' : null;
}

/**
 * A name nobody typed here (a Google or Microsoft profile's, the part of an address before the @), made to fit: signing in
 * shouldn't fail over it. `email` gives a name when nothing is left.
 */
export function fittingUserName(name: string, email: string): string {
  if (userNameProblem(name) === null) return name.trim();
  const fit = (text: string): string => {
    const words = plain(text.slice(0, MAX_READ).replace(/[\p{Cc}\u2028\u2029]/gu, ' '))
      .split(/\s+/)
      .filter((word) => !holdsAddress(word));
    return Array.from(words.join(' ').trim()).slice(0, MAX_USER_NAME).join('').trim();
  };
  const fromEmail = (email.split('@')[0] ?? '').replace(/[._+]+/g, ' ');
  return [fit(name), fit(fromEmail)].find((candidate) => userNameProblem(candidate) === null) ?? 'Hunter';
}
