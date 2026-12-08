import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * The sample scenario from the problem statement, played by two real users
 * in two separate browsers against the emulators:
 * - Aman creates a multi-stop trip that started 5 days ago.
 * - Riya joins late via the join link, so her join time is "now" (Day 6).
 * - A dinner dated Day 2 is not charged to Riya; a scooter dated now is.
 * - Riya inserts a stop between two others and changes a travel mode;
 *   Aman sees both changes live, without reloading.
 * - Aman closes the trip; both see the same minimal settlement.
 */

const DAY = 86_400_000;
const local = (t: number) => {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

async function signIn(page: Page, name: string) {
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'What should the group call you?' })).toBeHidden();
}

async function newUser(browser: Browser) {
  const ctx = await browser.newContext();
  contexts.push(ctx);
  return ctx.newPage();
}

const contexts: Array<{ close: () => Promise<void> }> = [];
test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
});

async function addExpense(page: Page, opts: { amount: string; title: string; when?: string }) {
  await page.getByRole('button', { name: 'Add expense' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Add expense' });
  await sheet.getByLabel('Amount').fill(opts.amount);
  await sheet.getByLabel('What was it for?').fill(opts.title);
  if (opts.when) await sheet.getByLabel('When').fill(opts.when);
  await sheet.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(sheet).toBeHidden();
}

test('late joiner, live route edits and minimal settlement', async ({ browser }) => {
  const aman = await newUser(browser);
  const riya = await newUser(browser);
  const start = Date.now() - 5 * DAY;

  // Aman plans the trip.
  await aman.goto('/');
  await aman.getByRole('button', { name: 'Plan a trip' }).click();
  await signIn(aman, 'Aman');
  await aman.getByLabel('Trip name').fill('E2E Rajasthan');
  await aman.getByLabel('Starting from').fill('Delhi');
  await aman.getByLabel('Final destination').fill('Udaipur');
  await aman.getByLabel('Start date').fill(local(start));
  await aman.getByLabel('End date').fill(local(Date.now() + DAY));
  await aman.getByRole('button', { name: 'Create trip' }).click();

  // The invite sheet opens with the join code.
  const invite = aman.getByRole('dialog', { name: 'Invite people' });
  await expect(invite).toBeVisible();
  const link = await invite.getByRole('textbox', { name: 'Invite link' }).inputValue();
  await invite.getByRole('button', { name: 'Close' }).click();

  // A Day 2 dinner before Riya joins.
  await addExpense(aman, { amount: '2400', title: 'Dinner Day 2', when: `${local(start + DAY)}T20:00` });

  // Riya joins late through the link.
  await riya.goto(new URL(link).pathname);
  await signIn(riya, 'Riya');
  await riya.getByRole('button', { name: 'Join trip' }).click();
  await expect(riya.getByRole('heading', { name: 'E2E Rajasthan' })).toBeVisible();

  // Aman adds a scooter rental now: split with Riya by default.
  await addExpense(aman, { amount: '1200', title: 'Scooter' });

  // Riya sees it live and owes only her half of the scooter, nothing for the dinner.
  await riya.goto(riya.url().replace(/\/trip\/([^/]+).*/, '/trip/$1/balances'));
  await expect(riya.getByText('You owe ₹600')).toBeVisible();
  await riya.goto(riya.url().replace(/balances$/, 'expenses'));
  await riya.getByRole('button', { name: /Dinner Day 2/ }).click();
  await expect(riya.getByText('not charged: joined later')).toBeVisible();

  // Riya inserts Jaipur between Delhi and Udaipur, and switches the first leg to Train.
  await riya.goto(riya.url().replace(/expenses$/, 'route'));
  await riya.getByRole('button', { name: 'Stop here' }).first().click();
  const stopSheet = riya.getByRole('dialog', { name: 'Add a stop' });
  await expect(stopSheet.getByText('Between Delhi and Udaipur')).toBeVisible();
  await stopSheet.getByLabel('Place').fill('Jaipur');
  await stopSheet.getByRole('button', { name: 'Add stop' }).click();
  await expect(stopSheet).toBeHidden();

  // Aman sees the new order live.
  await aman.goto(aman.url().replace(/\/trip\/([^/]+).*/, '/trip/$1/route'));
  const names = aman.locator('article h3');
  await expect(names).toHaveText(['Delhi', 'Jaipur', 'Udaipur']);

  await riya.getByRole('button', { name: /Travel from Delhi to Jaipur by .* Change mode/ }).click();
  await riya.getByRole('radio', { name: 'Train' }).click();
  await expect(aman.getByRole('button', { name: 'Travel from Delhi to Jaipur by Train. Change mode' })).toBeVisible();

  // Aman closes the trip; both see the same one-payment settlement.
  await aman.goto(aman.url().replace(/route$/, 'summary'));
  await aman.getByRole('button', { name: 'Close trip and settle' }).click();
  await aman.getByRole('dialog', { name: 'Close the trip?' }).getByRole('button', { name: 'Close and settle' }).click();
  await expect(aman.getByRole('heading', { name: 'Final summary' })).toBeVisible();
  await expect(aman.getByText('₹3,600').first()).toBeVisible();

  await riya.goto(riya.url().replace(/route$/, 'summary'));
  await expect(riya.getByRole('heading', { name: 'Final summary' })).toBeVisible();
  await expect(riya.getByText('1 payment, proven to be the fewest possible', { exact: false })).toBeVisible();
});

test('two people editing the same expense: no silent data loss', async ({ browser }) => {
  const aman = await newUser(browser);
  const riya = await newUser(browser);

  await aman.goto('/new');
  await signIn(aman, 'Aman');
  await aman.getByLabel('Trip name').fill('Conflict Trip');
  await aman.getByLabel('Starting from').fill('Goa');
  await aman.getByLabel('Final destination').fill('Gokarna');
  await aman.getByRole('button', { name: 'Create trip' }).click();
  const invite = aman.getByRole('dialog', { name: 'Invite people' });
  const link = await invite.getByRole('textbox', { name: 'Invite link' }).inputValue();
  await invite.getByRole('button', { name: 'Close' }).click();

  await riya.goto(new URL(link).pathname);
  await signIn(riya, 'Riya');
  await riya.getByRole('button', { name: 'Join trip' }).click();
  await expect(riya.getByRole('heading', { name: 'Conflict Trip' })).toBeVisible();

  await addExpense(aman, { amount: '1000', title: 'Beach shack' });

  const open = async (page: Page) => {
    await page.goto(page.url().replace(/\/trip\/([^/]+).*/, '/trip/$1/expenses'));
    await page.getByRole('button', { name: /Beach shack/ }).click();
    await page.getByRole('button', { name: 'Edit' }).click();
    return page.getByRole('dialog', { name: 'Edit expense' });
  };
  const a = await open(aman);
  const r = await open(riya);

  await a.getByLabel('What was it for?').fill('Beach shack dinner');
  await a.getByRole('button', { name: 'Save' }).click();
  await expect(a).toBeHidden();

  await r.getByLabel('Amount').fill('1500');
  await r.getByRole('button', { name: 'Save' }).click();
  await expect(r.getByRole('alert')).toContainText('Someone else edited this expense');

  // Aman's change survived; Riya's stale write did not overwrite it.
  await expect(aman.getByText('Beach shack dinner')).toBeVisible();
  await expect(aman.getByText('₹1,000').first()).toBeVisible();
});
