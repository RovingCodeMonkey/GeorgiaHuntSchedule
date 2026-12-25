import { describe, expect, it } from 'vitest';
import { fittingUserName, MAX_USER_NAME, userNameProblem } from '../../src/domain/user-names.js';

describe('userNameProblem', () => {
  it.each([
    'Ann',
    "Sean O'Neil-Smith",
    'J.R. Smith',
    'J.R.Smith',
    'Mary St.John',
    'Lee Woods, Jr.',
    'Lee.Jr',
    'José Ñandú',
    '山田 太郎',
    'x'.repeat(MAX_USER_NAME),
  ])('accepts %s', (name) => {
    expect(userNameProblem(name)).toBeNull();
  });

  it.each([
    'Free rifle at https://evil.example/win click now',
    'www.evil.example',
    'Win at evil.com',
    'evil.com/win',
    'EVIL.CO',
    // A full-width dot, and a character nobody sees, still make a link once it is read.
    'evil．com',
    'evil.\u200Bcom',
    'ftp://files',
  ])('refuses the address in %s', (name) => {
    expect(userNameProblem(name)).toBe('Leave web addresses out of your name');
  });

  it('refuses line breaks, blanks and long names', () => {
    expect(userNameProblem('Ann\nBcc: all')).toBe('Leave line breaks out of your name');
    expect(userNameProblem('Ann\u2028Lee')).toBe('Leave line breaks out of your name');
    expect(userNameProblem('  ')).toBe('Enter your name');
    expect(userNameProblem('\u200B')).toBe('Enter your name');
    expect(userNameProblem('x'.repeat(MAX_USER_NAME + 1))).toBe('Use at most 60 characters');
  });
});

describe('fittingUserName', () => {
  it('keeps a name that is fine', () => {
    expect(fittingUserName(' Ann Lee ', 'ann@example.org')).toBe('Ann Lee');
  });

  it('drops addresses and line breaks, and cuts a long name', () => {
    expect(fittingUserName('Ann https://evil.example/win Lee', 'ann@example.org')).toBe('Ann Lee');
    expect(fittingUserName('Ann\nLee', 'ann@example.org')).toBe('Ann Lee');
    expect(fittingUserName('Lee '.repeat(200), 'ann@example.org')).toHaveLength(MAX_USER_NAME - 1);
  });

  it('falls back on the email, then on a word, and always fits', () => {
    expect(fittingUserName('', 'hal.hunter@example.org')).toBe('hal hunter');
    expect(fittingUserName('www.evil.example', 'hal@example.org')).toBe('hal');
    expect(fittingUserName('', '...@example.org')).toBe('Hunter');
    for (const name of ['', 'evil.com', `${'a'.repeat(59)}.com x`, '\u200B', 'x'.repeat(5_000)]) {
      expect(userNameProblem(fittingUserName(name, 'a@example.org'))).toBeNull();
    }
  });
});
