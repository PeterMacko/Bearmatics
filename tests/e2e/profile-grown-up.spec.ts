import { expect, test } from '@playwright/test';
import { SETTLE_WAIT_MS } from './support/timing';
import { mockProfileApi, openProfile, stubRandom } from './support/profile';

// SCRUM-281: the grown-up question before Sign out and Delete account (AC 5), with Math.random
// fixed so the answer is always 38.

for (const [language, names] of [
  [
    'en',
    {
      signOut: 'Sign out',
      del: 'Delete account',
      yes: 'Yes, delete forever',
      keep: 'Keep my account',
      said: '3 to the power of 3 plus 11',
      ask: 'Ask a grown-up to answer.',
      wrong: 'That is not right. Here is a new question.',
      empty: 'Type the answer first.',
      done: 'You are signed out.',
      deleted: 'Your account was deleted.',
    },
  ],
  [
    'sk',
    {
      signOut: 'Odhlásiť sa',
      del: 'Zmazať účet',
      yes: 'Áno, zmazať navždy',
      keep: 'Ponechať účet',
      said: '3 na tretiu plus 11',
      ask: 'Popros dospelého o odpoveď.',
      wrong: 'To nie je správne. Tu je nová otázka.',
      empty: 'Najprv napíš odpoveď.',
      done: 'Odhlásenie je hotové.',
      deleted: 'Tvoj účet je zmazaný.',
    },
  ],
] as const) {
  test(`AC5/6/7 ${language}: Sign out and Delete only after the right answer (stubbed random)`, async ({
    page,
  }) => {
    await stubRandom(page);
    const calls = await mockProfileApi(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await openProfile(page, language);
    const window = page.getByRole('dialog');
    // Delete: Keep first; Keep returns without change.
    await page.getByRole('button', { name: names.del }).click();
    await expect(window.getByRole('button', { name: names.keep })).toBeFocused();
    await expect(window).toContainText(names.ask);
    await expect(window.locator('.grown-up-question')).toHaveText('3³ + 11 = ?');
    const field = window.getByRole('textbox', { name: names.said });
    await expect(field).toHaveAttribute('inputmode', 'numeric');
    await page.waitForTimeout(SETTLE_WAIT_MS); // QA287-01: presses in the first 600 ms are ignored
    await window.getByRole('button', { name: names.keep }).click();
    await expect(window).toHaveCount(0);
    await expect(page.getByRole('button', { name: names.del })).toBeFocused();
    // Sign out: empty, wrong, then right.
    await page.getByRole('button', { name: names.signOut }).click();
    await expect(field).toBeFocused();
    await page.waitForTimeout(SETTLE_WAIT_MS);
    const go = window.getByRole('button', { name: names.signOut, exact: true });
    await go.click();
    await expect(window.getByRole('alert')).toHaveText(names.empty);
    await field.fill('37');
    await go.click();
    await expect(window.getByRole('alert')).toHaveText(names.wrong);
    await expect(field).toHaveValue('');
    await expect(field).toBeFocused();
    expect(calls).toEqual([]);
    await field.fill('38');
    await field.press('Enter');
    await expect(page.getByText(names.done)).toBeVisible();
    expect(calls).toEqual([{ method: 'POST', path: '/api/auth/signout' }]);
  });
}

test('AC5: a double tap on Delete account, or a quick tap after it opens, never deletes', async ({
  page,
}) => {
  await stubRandom(page);
  const calls = await mockProfileApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openProfile(page);
  // Double tap on Delete account: the window opens; nothing is deleted.
  await page.getByRole('button', { name: 'Delete account' }).dblclick();
  const window = page.getByRole('dialog', { name: 'Delete account' });
  await expect(window).toBeVisible();
  await window.getByRole('textbox').fill('38');
  // The second press of a double tap on "Yes, delete forever" (detail 2) is ignored.
  await page.waitForTimeout(SETTLE_WAIT_MS);
  const yes = window.getByRole('button', { name: 'Yes, delete forever' });
  const box = (await yes.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  await page.waitForTimeout(200);
  expect(calls).toEqual([]);
  await expect(window).toBeVisible();
  // Closed and opened again: a tap right after opening (with the right answer typed) is
  // ignored too. Done inside the page so it surely lands within the first 600 ms.
  await page.keyboard.press('Escape');
  await expect(window).toHaveCount(0);
  const quick = await page.evaluate(async () => {
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    const opened = performance.now();
    document.querySelector<HTMLButtonElement>('.profile-buttons .danger-button')!.click();
    await frame();
    const field = document.querySelector<HTMLInputElement>('.grown-up-field input')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setValue.call(field, '38');
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await frame();
    const yes = document.querySelector<HTMLButtonElement>('.profile-window .danger-button')!;
    yes.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    return performance.now() - opened;
  });
  expect(quick).toBeLessThan(600);
  await page.waitForTimeout(200);
  expect(calls).toEqual([]);
  await expect(window).toBeVisible();
  await expect(window.locator('.account-error')).toBeEmpty();
  // A deliberate tap later deletes.
  await page.waitForTimeout(SETTLE_WAIT_MS);
  await window.getByRole('button', { name: 'Yes, delete forever' }).click();
  await expect(page.getByText('Your account was deleted.')).toBeVisible();
  expect(calls).toEqual([{ method: 'DELETE', path: '/api/me' }]);
});
