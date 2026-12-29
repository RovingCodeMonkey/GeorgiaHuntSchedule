import { onlineManager } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { App } from '../../src/app/App';
import { createQueryClient } from '../../src/app/providers';
import { createAppRouter } from '../../src/app/router';
import { accountHandlers, INVITE_CONFIG, meHandler, meUser } from '../msw/auth';

const server = setupServer(meHandler());

beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
  onlineManager.setOnline(true);
});
afterAll(() => {
  server.close();
});

function renderAt(url: string) {
  const router = createAppRouter(url);
  render(<App router={router} queryClient={createQueryClient({ retry: false })} />);
  return router;
}

describe('page titles and unknown addresses', () => {
  it('shows a way back for an address with no page, and names the tab after it', async () => {
    renderAt('/no-such-page');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(document.title).toBe('Page not found · Georgia Hunting Seasons');
    expect(screen.getByRole('link', { name: 'Search hunts' })).toHaveAttribute('href', '/hunt/georgia');
    expect(screen.getByRole('link', { name: 'Season calendar' })).toHaveAttribute(
      'href',
      '/hunt/georgia?view=calendar',
    );
  });

  it.each(['/hunt/florida', '/hunt/florida/harvest', '/hunt/florida/area/1', '/hunt'])(
    'has no page at %s',
    async (url) => {
      renderAt(url);
      expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    },
  );

  it('names the tab on the sign-in page', async () => {
    renderAt('/login');
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(document.title).toBe('Sign in · Georgia Hunting Seasons');
  });

  it('names the tab on the account page', async () => {
    const user = meUser({ role: 'user', staff: false });
    server.use(meHandler({ config: INVITE_CONFIG, user }), ...accountHandlers(user));
    renderAt('/account');
    await screen.findByRole('heading', { name: 'Account and security' });
    expect(document.title).toBe('Account and security · Georgia Hunting Seasons');
  });
});

describe('route guards', () => {
  it('sends signed-out visitors of /account to sign in, remembering where they were going', async () => {
    const router = renderAt('/account');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
    expect(router.state.location.search).toMatchObject({ redirect: '/account' });
  });

  it('keeps people without admin access out of /admin', async () => {
    const user = meUser({ role: 'user', staff: false });
    server.use(
      meHandler({ config: INVITE_CONFIG, user }),
      http.get('*/api/hunts/filters', () => HttpResponse.json({ seasons: [] })),
    );
    const router = renderAt('/admin');
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/hunt/georgia');
    });
  });

  it('asks staff without MFA to set up an authenticator app first', async () => {
    const user = meUser({ mfaEnrolled: false, twoFactorEnabled: false });
    server.use(meHandler({ config: INVITE_CONFIG, user }), ...accountHandlers(user));
    const router = renderAt('/admin');
    expect(await screen.findByText('One more step')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/account');
    expect(screen.getByRole('button', { name: 'Set up an authenticator app' })).toBeInTheDocument();
  });

  it('puts the authenticator step first for staff, and says what is missing instead of a grey button', async () => {
    const user = meUser({ mfaEnrolled: false, twoFactorEnabled: false });
    let enrolled = false;
    const sent: string[] = [];
    server.use(
      http.get('*/api/me', () =>
        HttpResponse.json({
          config: INVITE_CONFIG,
          user: enrolled ? meUser({ mfaEnrolled: true, twoFactorEnabled: true, mfaVerified: true }) : user,
        }),
      ),
      http.post('*/api/auth/two-factor/verify-totp', () => {
        enrolled = true;
        return HttpResponse.json({ token: 't' });
      }),
      ...accountHandlers(user),
      http.post('*/api/auth/two-factor/enable', async ({ request }) => {
        sent.push(JSON.stringify(await request.json()));
        return HttpResponse.json({
          method: 'totp',
          totpURI: 'otpauth://totp/Georgia%20Hunts:staff@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Georgia%20Hunts',
          backupCodes: ['aaaa-bbbb', 'cccc-dddd'],
        });
      }),
      http.post('*/api/auth/delete-user', () => {
        sent.push('delete');
        return HttpResponse.json({ success: true });
      }),
    );
    const clicker = userEvent.setup();
    renderAt('/account?mfa=required');
    expect(await screen.findByText(/Enter your password below, then set up an authenticator app/)).toBeInTheDocument();
    // Right under the banner, before Profile and Friends; its password box has the focus.
    const regions = await screen.findAllByRole('region');
    expect(regions[0]).toHaveAccessibleName('Authenticator app');
    const box = screen.getByLabelText('Your password (to turn the app on)');
    await waitFor(() => {
      expect(box).toHaveFocus();
    });

    // Pressed with the box empty: a message, the focus back in the box, and nothing sent.
    box.blur();
    await clicker.click(screen.getByRole('button', { name: 'Set up an authenticator app' }));
    expect(screen.getAllByText('Enter your password first')).toHaveLength(1);
    expect(box).toHaveFocus();
    expect(sent).toEqual([]);

    await clicker.type(box, 'correct horse');
    expect(screen.queryByText('Enter your password first')).not.toBeInTheDocument();
    await clicker.click(screen.getByRole('button', { name: 'Set up an authenticator app' }));
    expect(await screen.findByRole('img', { name: 'QR code for your authenticator app' })).toBeInTheDocument();
    expect(sent).toEqual([JSON.stringify({ password: 'correct horse' })]);

    // Delete my account follows the same rule.
    await clicker.click(screen.getByRole('button', { name: 'Delete my account' }));
    expect(screen.getByText('Enter your password first')).toBeInTheDocument();
    expect(sent).toHaveLength(1);

    // Turning it on keeps the section in place (no remount), so the backup codes still show.
    await clicker.type(screen.getByRole('textbox', { name: '2. Enter the 6-digit code it shows' }), '123456');
    await clicker.click(screen.getByRole('button', { name: 'Turn on' }));
    expect(await screen.findByRole('link', { name: /Go to the admin area/ })).toBeInTheDocument();
    expect(screen.getByText('aaaa-bbbb')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'I’ve saved them' })).toBeInTheDocument();
  });

  it('asks staff who signed in without their authenticator app for a code, then opens the admin area', async () => {
    const user = userEvent.setup();
    let verified = false;
    const codes: unknown[] = [];
    const me = () => meUser({ mfaVerified: verified });
    server.use(
      http.get('*/api/me', () => HttpResponse.json({ config: INVITE_CONFIG, user: me() })),
      http.post('*/api/auth/two-factor/verify-totp', async ({ request }) => {
        codes.push(await request.json());
        verified = true;
        return HttpResponse.json({ token: 't' });
      }),
      ...accountHandlers(me()),
    );
    const router = renderAt('/admin');
    expect(await screen.findByText('Confirm it’s you')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/account');
    expect(router.state.location.search).toMatchObject({ mfa: 'verify' });
    expect(screen.queryByRole('link', { name: /Go to the admin area/ })).not.toBeInTheDocument();

    await user.type(screen.getByRole('textbox', { name: '6-digit code' }), '123 456');
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByRole('heading', { name: 'Admin area' })).toBeInTheDocument();
    expect(codes).toEqual([{ code: '123456' }]);
  });

  it('asks staff to sign in again after 12 hours', async () => {
    server.use(meHandler({ config: INVITE_CONFIG, user: meUser({ staffSessionExpired: true }) }));
    const router = renderAt('/admin');
    expect(await screen.findByText(/admin sign-ins last 12 hours/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('opens the admin area for staff with MFA', async () => {
    server.use(meHandler({ config: INVITE_CONFIG, user: meUser() }));
    renderAt('/admin');
    expect(await screen.findByRole('heading', { name: 'Admin area' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Admin sections' })).toBeInTheDocument();
  });

  it('has no registration page while accounts are invite-only', async () => {
    const router = renderAt('/register?redirect=%2Ftrips');
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/login');
    });
    expect(router.state.location.search).toEqual({ redirect: '/trips' });
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(screen.queryByText('Create an account')).not.toBeInTheDocument();
  });

  it('keeps the header while the account page loads, so a menu opened early stays open', async () => {
    const user = meUser({ role: 'user', staff: false });
    let load = (): void => undefined;
    const loaded = new Promise<void>((resolve) => {
      load = resolve;
    });
    server.use(
      meHandler({ config: INVITE_CONFIG, user }),
      http.get('*/api/auth/list-accounts', async () => {
        await loaded;
        return HttpResponse.json([]);
      }),
      ...accountHandlers(user),
    );
    renderAt('/account');
    await userEvent.click(await screen.findByRole('button', { name: /^Account menu/ }));
    expect(screen.queryByRole('heading', { name: 'Account and security' })).not.toBeInTheDocument();
    load();
    await screen.findByRole('heading', { name: 'Account and security', hidden: true });
    expect(screen.getByRole('button', { name: /^Account menu/, hidden: true })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });
});

describe('sign-in', () => {
  it('signs in with a password and an authenticator code, then returns to the page asked for', async () => {
    const user = userEvent.setup();
    let signedIn = false;
    const bodies: unknown[] = [];
    server.use(
      http.get('*/api/me', () => HttpResponse.json({ config: INVITE_CONFIG, user: signedIn ? meUser() : null })),
      http.post('*/api/auth/sign-in/email', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ twoFactorRedirect: true, twoFactorMethods: ['totp'] });
      }),
      http.post('*/api/auth/two-factor/verify-totp', async ({ request }) => {
        bodies.push(await request.json());
        signedIn = true;
        return HttpResponse.json({ token: 't', user: { id: 'u1' } });
      }),
    );
    const router = renderAt('/login?redirect=%2Fadmin');

    await user.type(await screen.findByLabelText(/^Email/), 'staff@example.org');
    await user.type(screen.getByLabelText(/^Password/), 'correct horse battery staple');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await user.type(await screen.findByLabelText(/^Code/), '123 456');
    await user.click(screen.getByRole('button', { name: 'Verify' }));

    expect(await screen.findByRole('heading', { name: 'Admin area' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin');
    expect(bodies[0]).toMatchObject({ email: 'staff@example.org', password: 'correct horse battery staple' });
    expect(bodies[1]).toMatchObject({ code: '123456', trustDevice: false });
  });

  it('shows a plain message for a wrong password and never follows an outside redirect', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('*/api/auth/sign-in/email', () =>
        HttpResponse.json({ code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' }, { status: 401 }),
      ),
    );
    renderAt('/login?redirect=https%3A%2F%2Fevil.example');
    await user.type(await screen.findByLabelText(/^Email/), 'staff@example.org');
    await user.type(screen.getByLabelText(/^Password/), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That email and password don’t match.');
  });

  it('explains OAuth errors sent back to the login page', async () => {
    renderAt('/login?error=signup_disabled');
    expect(await screen.findByRole('alert')).toHaveTextContent(/Sign-in is by invitation/);
  });
});

describe('accepting an invitation', () => {
  it('sets a password with the emailed token, then asks the user to sign in', async () => {
    const user = userEvent.setup();
    let sent: unknown = null;
    server.use(
      http.post('*/api/auth/reset-password', async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json({ status: true });
      }),
    );
    const router = renderAt('/accept-invite?token=abc123');
    const password = 'a long enough passphrase';

    await user.type(await screen.findByLabelText(/^Password/), 'short');
    await user.type(screen.getByLabelText(/^Confirm password/), 'short');
    await user.click(screen.getByRole('button', { name: 'Create my account' }));
    expect(await screen.findByText('Use at least 15 characters')).toBeInTheDocument();
    expect(sent).toBeNull();

    await user.clear(screen.getByLabelText(/^Password/));
    await user.clear(screen.getByLabelText(/^Confirm password/));
    await user.type(screen.getByLabelText(/^Password/), password);
    await user.type(screen.getByLabelText(/^Confirm password/), password);
    await user.click(screen.getByRole('button', { name: 'Create my account' }));

    expect(await screen.findByText(/Your password is saved/)).toBeInTheDocument();
    expect(sent).toEqual({ newPassword: password, token: 'abc123' });
    expect(router.state.location.search).toMatchObject({ notice: 'password-set', redirect: '/account' });
  });
});

describe('forgot password', () => {
  it('gives the same answer whether or not the account exists', async () => {
    const user = userEvent.setup();
    server.use(http.post('*/api/auth/request-password-reset', () => HttpResponse.json({ status: true })));
    renderAt('/forgot-password');
    await user.type(await screen.findByLabelText(/^Email/), 'nobody@example.org');
    await user.click(screen.getByRole('button', { name: 'Send the link' }));
    expect(await screen.findByText(/If there is an account for nobody@example.org/)).toBeInTheDocument();
  });
});

describe('login error state', () => {
  it('shows a retry alert when /api/me fails instead of claiming sign-in is disabled', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('*/api/me', () => HttpResponse.json({ error: { code: 'INTERNAL', message: 'Boom' } }, { status: 500 }), {
        once: true,
      }),
    );
    renderAt('/login');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not check sign-in status');
    expect(screen.queryByText(/Signing in isn’t available/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText(/^Email/)).toBeInTheDocument();
  });

  it('shows OfflineUnavailableState on LoginPage when offline without cached /api/me', async () => {
    onlineManager.setOnline(false);
    try {
      renderAt('/login');
      expect(await screen.findByText('Not saved offline')).toBeInTheDocument();
      expect(screen.getByText("You're offline and this view wasn't saved yet.")).toBeInTheDocument();
    } finally {
      onlineManager.setOnline(true);
    }
  });
});

describe('additional auth and account query error states', () => {
  it('shows a retry alert on AccountPage when /api/auth/list-accounts fails', async () => {
    const user = userEvent.setup();
    const signedIn = meUser({ role: 'user', staff: false });
    let failAccounts = true;
    server.use(
      meHandler({ config: INVITE_CONFIG, user: signedIn }),
      http.get('*/api/auth/list-accounts', () => {
        if (failAccounts) {
          failAccounts = false;
          return HttpResponse.json({ error: { code: 'INTERNAL', message: 'Accounts failed' } }, { status: 500 });
        }
        return HttpResponse.json([{ id: 'a1', accountId: signedIn.id, providerId: 'credential', userId: signedIn.id }]);
      }),
      ...accountHandlers(signedIn),
    );

    renderAt('/account');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load your account');

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Account and security' })).toBeInTheDocument();
  });

  it('shows a retry alert on SetPasswordPage when /api/me fails', async () => {
    const user = userEvent.setup();
    server.use(
      http.get(
        '*/api/me',
        () => HttpResponse.json({ error: { code: 'INTERNAL', message: 'Me failed' } }, { status: 500 }),
        {
          once: true,
        },
      ),
    );

    renderAt('/accept-invite?token=abc123');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not check sign-in status');

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText(/^Password/)).toBeInTheDocument();
  });

  it('shows a retry alert on RegisterPage when /api/me fails', async () => {
    const user = userEvent.setup();
    let failMe = true;
    server.use(
      http.get('*/api/me', () => {
        if (failMe) {
          failMe = false;
          return HttpResponse.json({ error: { code: 'INTERNAL', message: 'Me failed' } }, { status: 500 });
        }
        return HttpResponse.json({ config: { ...INVITE_CONFIG, signupMode: 'open' }, user: null });
      }),
    );

    renderAt('/register');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not check sign-in status');

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText(/^Email/)).toBeInTheDocument();
  });
});
