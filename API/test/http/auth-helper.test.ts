import { hashPassword } from 'better-auth/crypto';
import { describe, expect, it } from 'vitest';
import { authApp, credentialReport, signedInUser } from '../helpers/auth.js';

describe('credentialReport (what a refused sign-in in a test prints)', () => {
  it('names the user and says the stored hash verifies the test password', async () => {
    const ctx = authApp();
    const { userId, email } = await signedInUser(ctx);
    expect(await credentialReport(ctx, userId, email)).toBe(
      `users with this email: ${userId}; accounts of ${userId}: credential (hash verifies)`,
    );
  });

  it('says so when the stored hash no longer matches', async () => {
    const ctx = authApp();
    const { userId } = await signedInUser(ctx);
    const adapter = ctx.database.authDatabase({});
    await adapter.updateMany({
      model: 'account',
      where: [{ field: 'userId', value: userId }],
      update: { password: await hashPassword('another password entirely') },
    });
    expect(await credentialReport(ctx, userId)).toBe(`accounts of ${userId}: credential (hash does NOT verify)`);
  });

  it('says none for an account without rows', async () => {
    const ctx = authApp();
    expect(await credentialReport(ctx, 'nobody', 'nobody@example.org')).toBe(
      'users with this email: none; accounts of nobody: none',
    );
  });
});
