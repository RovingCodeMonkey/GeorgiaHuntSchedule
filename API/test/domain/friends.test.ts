import { describe, expect, it } from 'vitest';
import { classifyQuery, FriendProfileBodySchema, normalizePhone } from '../../src/domain/friends.js';

describe('normalizePhone', () => {
  it('reads US numbers in the usual spellings as E.164', () => {
    for (const input of ['4045551234', '(404) 555-1234', '404.555.1234', '1 404 555 1234', '+1 (404) 555-1234']) {
      expect(normalizePhone(input)).toBe('+14045551234');
    }
  });

  it('refuses anything that is not a whole US number', () => {
    for (const input of ['555-1234', '24045551234', '+44 20 7946 0958', '404-555-12345', 'call 4045551234', '']) {
      expect(normalizePhone(input)).toBeNull();
    }
  });
});

describe('classifyQuery', () => {
  it('reads an email (lower-cased), a phone number, or part of a name', () => {
    expect(classifyQuery('  Ann@Example.org ')).toEqual({ kind: 'email', email: 'ann@example.org' });
    expect(classifyQuery('(404) 555-1234')).toEqual({ kind: 'phone', phone: '+14045551234' });
    expect(classifyQuery('  Sam   Lee ')).toEqual({ kind: 'name', name: 'Sam Lee' });
  });

  it('refuses names shorter than three characters and partial numbers', () => {
    expect(classifyQuery('Al')).toBeNull();
    expect(classifyQuery('555-12')).toBeNull();
  });
});

describe('FriendProfileBodySchema', () => {
  const base = { findable_by_name: true, share_marks: false, email_notices: true };

  it('normalises the phone, and blank means none', () => {
    expect(FriendProfileBodySchema.parse({ ...base, phone: '404 555 1234' }).phone).toBe('+14045551234');
    expect(FriendProfileBodySchema.parse({ ...base, phone: '  ' }).phone).toBeNull();
    expect(FriendProfileBodySchema.parse({ ...base, phone: null }).phone).toBeNull();
  });

  it('refuses a phone that is not a US number', () => {
    expect(FriendProfileBodySchema.safeParse({ ...base, phone: '12345' }).success).toBe(false);
  });
});
