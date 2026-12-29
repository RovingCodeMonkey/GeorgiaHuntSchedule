import { describe, expect, it } from 'vitest';
import { adminErrorMessage } from '../../src/admin/messages';
import { ApiError } from '../../src/api/client';

describe('adminErrorMessage', () => {
  it.each([
    [409, 'CONFLICT', 'The server can’t read this file now, because a booklet is being imported.'],
    [422, 'PDF_INVALID', 'Uploaded file is not a readable PDF'],
    [503, 'JOB_STOPPED', 'This took too long, so it was stopped. Is it the right file?'],
  ])('shows the server’s own words for a file it didn’t read (%i %s)', (status, code, message) => {
    expect(adminErrorMessage(new ApiError(message, status, code, 'r1'))).toBe(message);
  });

  it('shows only the reference of an error nobody wrote words for', () => {
    const shown = adminErrorMessage(new ApiError('SQLITE_BUSY', 500, 'INTERNAL_ERROR', 'r1'));
    expect(shown).toBe('Something went wrong (reference r1). Try again.');
  });
});
