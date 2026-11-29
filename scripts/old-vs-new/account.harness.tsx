// Old-vs-new jsdom harness, part 5 (SCRUM-335 W3c, RF-18): the base revision's account screens
// and the working tree's (profile with its five windows, sign-up, Google completion) play the
// same steps against the same fake server. After every step it compares body.innerHTML (useId
// ids rebased), the focused element, every request (method, path, body) and the callbacks.
// Run: node scripts/old-vs-new/run.mjs.
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, test, vi } from 'vitest';
import { copy } from '../../src/i18n';
import type { Account } from '../../src/account/api';
import { ProfileView as NewProfile } from '../../src/account/ProfileView';
import { ProfileView as OldProfile } from '../../.old-vs-new/base/src/account/ProfileView';
import { SignUpView as NewSignUp } from '../../src/account/SignUpView';
import { SignUpView as OldSignUp } from '../../.old-vs-new/base/src/account/SignUpView';
import { GoogleNewView as NewGoogle } from '../../src/account/GoogleNewView';
import { GoogleNewView as OldGoogle } from '../../.old-vs-new/base/src/account/GoogleNewView';
import { appendStats, assertNoUnexpectedErrors, assertSameSteps } from './kit';

// The password key (PBKDF2 in WebCrypto) takes a varying time: the same fake key in both builds.
vi.mock('../../src/account/passwordKey', () => ({
  passwordKey: async (user: string, password: string) => `${user}:${password}`,
}));
vi.mock('../../.old-vs-new/base/src/account/passwordKey', () => ({
  passwordKey: async (user: string, password: string) => `${user}:${password}`,
}));

let seed = 1;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const KID: Account = {
  kind: 'password',
  username: 'kid',
  nickname: 'Cub',
  look: { fur: 2, background: 0, head: 3, neck: 0, eyes: 0 },
  email: 'parent@example.com',
  leaderboard: true,
};

let now = 1000;
let log: string[] = [];
let snaps: string[] = [];
let replies: { status: number; body: unknown }[] = [];

const desc = (el: Element | null) =>
  el
    ? `${el.tagName}.${el.getAttribute('class') ?? ''}[${el.getAttribute('aria-label') ?? ''}](${(el.textContent ?? '').slice(0, 40)})`
    : 'null';
function norm(html: string) {
  const ids = new Map<string, string>();
  return html.replace(/(«r[0-9a-z]+»|:r[0-9a-z]+:|_r_[0-9a-z]+_)/g, (m) => {
    if (!ids.has(m)) ids.set(m, `ID${ids.size}`);
    return ids.get(m)!;
  });
}
function snap(label: string) {
  snaps.push(
    `${label}\n${norm(document.body.innerHTML)}\nACTIVE ${norm(desc(document.activeElement))}\n${log.join('\n')}`,
  );
  log = [];
}
async function step(label: string, fn: () => unknown) {
  try {
    await act(async () => {
      await fn();
    });
    // passwordKey (WebCrypto) and the fake server answer outside fake timers: let them land.
    for (let i = 0; i < 5; i++) await act(() => new Promise((r) => setTimeout(r, 20)));
  } catch (e) {
    log.push(`ERR ${(e as Error).message.split('\n')[0]}`);
  }
  snap(label);
}
const q = <T extends HTMLElement = HTMLElement>(sel: string) => {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error(`no ${sel}`);
  return el;
};
const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];
const click = (el: HTMLElement) => fireEvent.click(el, { detail: 1 });
const type = (sel: string, value: string) => fireEvent.change(q(sel), { target: { value } });
const settle = () => {
  now += 700;
};
/** The open window's input `n` (0 = first). */
const input = (n = 0) => {
  const el = all('[role="dialog"] input, .account-form input')[n];
  if (!el) throw new Error(`no input ${n}`);
  return el;
};
const fill = (n: number, value: string) => fireEvent.change(input(n), { target: { value } });
const submit = () => fireEvent.submit(q('[role="dialog"] form, form.account-form'));

beforeEach(() => {
  now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(Math, 'random').mockImplementation(rnd);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: RequestInit) => {
      log.push(`fetch ${init.method} ${path} ${init.body ?? ''}`);
      const reply = replies.shift() ?? { status: 200, body: { account: KID } };
      return new Response(JSON.stringify(reply.body), {
        status: reply.status,
        headers: { 'content-type': 'application/json' },
      });
    }),
  );
  window.scrollTo = (() => {}) as never;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ok = (account: Partial<Account> = {}) => ({
  status: 200,
  body: { account: { ...KID, ...account } },
});
const fail = (error: string, status = 400) => ({ status, body: { error } });

type Screens = { Profile: typeof NewProfile; SignUp: typeof NewSignUp; Google: typeof NewGoogle };
type Flow = (s: Screens) => Promise<void>;

const profile: Flow = async ({ Profile }) => {
  const t = copy.en.account;
  let random = 0;
  function Harness() {
    return (
      <Profile
        t={t}
        headingRef={createRef()}
        onPrivacy={() => log.push('privacy')}
        account={KID}
        onAccount={(a) => log.push(`account ${JSON.stringify(a)}`)}
        onSignedOut={(r) => log.push(`signed out ${r}`)}
        random={() => [0, 0][random++ % 2]}
      />
    );
  }
  await step('render', () => render(<Harness />));
  const edit = (n: number) => () => click(all('.profile-edit')[n]);
  const leave = (n: number) => () => click(all('.profile-buttons button')[n]);
  // Nickname: empty, a server error, saved.
  await step('nickname open', edit(0));
  await step('nickname settle', settle);
  await step('nickname empty', () => fill(0, '  '));
  await step('nickname save empty', submit);
  replies = [fail('nickname_taken', 409)];
  await step('nickname taken', () => fill(0, 'Bear'));
  await step('nickname save taken', submit);
  replies = [ok({ nickname: 'Bear' })];
  await step('nickname save', submit);
  // Email: invalid, offline, removed.
  await step('email open', edit(1));
  await step('email settle', settle);
  await step('email invalid', () => fill(0, 'nope'));
  await step('email save invalid', submit);
  replies = [{ status: 500, body: {} }];
  await step('email valid', () => fill(0, ' new@example.com '));
  await step('email save error', submit);
  replies = [ok({ email: null })];
  await step('email remove', () => click(q('.profile-remove-email')));
  // Leaderboard: switch off, cancel; again, save.
  await step('board open', edit(2));
  await step('board settle', settle);
  await step('board switch', () => click(q('[role="dialog"] input')));
  await step('board cancel', () => click(all('[role="dialog"] .profile-window-actions button')[1]));
  await step('board open 2', edit(2));
  await step('board settle 2', settle);
  await step('board switch 2', () => click(q('[role="dialog"] input')));
  replies = [ok({ leaderboard: false })];
  await step('board save', submit);
  // Password: too short, mismatch, wrong current password, changed.
  await step('password open', leave(0));
  await step('password settle', settle);
  await step('password short', () => fill(1, 'abc'));
  await step('password save short', submit);
  await step('password mismatch', () => {
    fill(0, 'old-secret');
    fill(1, 'new-secret-1');
    fill(2, 'new-secret-2');
  });
  await step('password save mismatch', submit);
  await step('password again', () => fill(2, 'new-secret-1'));
  replies = [fail('wrong_password', 403)];
  await step('password save wrong', submit);
  replies = [{ status: 200, body: { ok: true } }];
  await step('password save', submit);
  // Sign out: empty, wrong, right. Delete: cancel.
  await step('sign out open', leave(1));
  await step('sign out settle', settle);
  await step('sign out empty', submit);
  await step('sign out wrong', () => fill(0, '1'));
  await step('sign out submit wrong', submit);
  await step('sign out right', () => fill(0, '38'));
  replies = [{ status: 200, body: { ok: true } }];
  await step('sign out submit', submit);
  await step('delete open', leave(2));
  await step('delete settle', settle);
  await step('delete escape', () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' }));
};

const newBear =
  (kind: 'signup' | 'google'): Flow =>
  async ({ SignUp, Google }) => {
    const t = copy.en.account;
    const View = kind === 'signup' ? SignUp : Google;
    await step('render', () =>
      render(
        <View
          t={t}
          headingRef={createRef()}
          onPrivacy={() => log.push('privacy')}
          onSubView={(close) => log.push(`sub view ${close ? 'open' : 'closed'}`)}
          onSignedIn={(a) => log.push(`signed in ${JSON.stringify(a)}`)}
        />,
      ),
    );
    await step('submit empty', submit);
    await step('look 2', () => click(all('.bear-option input')[1]));
    await step('customize', () => click(q('.look-customize')));
    await step('dress next', () => click(all('.look-option input')[3]));
    await step('dress cancel', () => click(q('.dress-actions .secondary-button')));
    await step('customize again', () => click(q('.look-customize')));
    await step('dress save', submit);
    if (kind === 'signup') {
      await step('fields', () => {
        fill(0, 'kid');
        fill(1, 'secret-123');
        fill(2, 'secret-124');
        fill(3, 'parent@example.com');
      });
      await step('submit mismatch', submit);
      await step('again', () => fill(2, 'secret-123'));
    }
    await step('nickname', () => fill(kind === 'signup' ? 4 : 0, 'Fuzzy'));
    await step('submit no parent', submit);
    await step('parent', () => click(q('.account-form input[type="checkbox"]')));
    replies = [fail(kind === 'signup' ? 'username_taken' : 'google_expired', 409)];
    await step('submit taken', submit);
    replies = [ok({ nickname: 'Fuzzy' })];
    if (kind === 'signup') await step('submit', submit);
  };

async function run(screens: Screens, flow: Flow) {
  snaps = [];
  log = [];
  now = 1000;
  replies = [];
  seed = 1;
  localStorage.clear();
  await flow(screens);
  const out = snaps;
  cleanup();
  return out;
}

const OLD = { Profile: OldProfile, SignUp: OldSignUp, Google: OldGoogle } as unknown as Screens;
const NEW: Screens = { Profile: NewProfile, SignUp: NewSignUp, Google: NewGoogle };

test.each([
  ['profile windows', profile, []],
  ['sign-up', newBear('signup'), []],
  ['Google completion', newBear('google'), []],
] as [string, Flow, string[]][])('%s: base and head identical', async (_name, flow, expected) => {
  const before = await run(OLD, flow);
  const after = await run(NEW, flow);
  assertSameSteps(before, after);
  assertNoUnexpectedErrors(after, expected);
  const requests = after.join('\n').split('\nfetch ').length - 1;
  appendStats(`steps=${after.length} requests=${requests}`, [], after);
});
