import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';

const origin = process.env.CADENCEFLOW_URL || 'http://127.0.0.1:3000';

test('React workspace supports registration, lead CRUD, sequences, CSV import and logout', { timeout: 120000 }, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const auth = () => page.getByRole('heading', { name: 'Lead workspace' });
    await page.goto(origin);
    await auth().waitFor();
    const email = randomUUID() + '@example.test';
    const password = 'Browser-test-passphrase!';
    const credentials = async () => {
      await page.getByLabel('Email', { exact: true }).fill(email);
      await page.getByLabel('Password', { exact: true }).fill(password);
    };
    await credentials();
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.getByRole('button', { name: 'Sign out' }).waitFor();
    await page.getByLabel('Name', { exact: true }).fill('Jordan Lee');
    await page.getByLabel('Email', { exact: true }).fill('jordan@example.test');
    await page.getByRole('button', { name: 'Add lead' }).click();
    const jordan = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Jordan Lee' }) });
    await jordan.getByText('Next step: Email', { exact: true }).waitFor();
    await jordan.getByRole('button', { name: 'Edit' }).click();
    const editor = page.getByRole('dialog');
    await editor.getByLabel('Stage').selectOption('Contacted');
    await editor.getByLabel('Sequence channels', { exact: false }).fill('Email, LinkedIn');
    await editor.getByRole('button', { name: 'Save changes' }).click();
    await editor.waitFor({ state: 'hidden' });
    await jordan.getByText('jordan@example.test · Contacted', { exact: true }).waitFor();
    await jordan.getByRole('button', { name: 'Advance step' }).click();
    await jordan.getByText('Next step: LinkedIn', { exact: true }).waitFor();

    await page.getByLabel('CSV file').setInputFiles({
      name: 'demo.csv', mimeType: 'text/csv',
      buffer: Buffer.from('name,email,stage\n"Taylor, Kim",taylor@example.test,Replied\nJordan Lee,jordan@example.test,Contacted')
    });
    await page.getByRole('alert').filter({ hasText: '1 added, 1 duplicates skipped.' }).waitFor();
    const metrics = page.getByRole('region', { name: 'Pipeline metrics' });
    await metrics.getByText('50%', { exact: true }).waitFor();
    await page.getByRole('searchbox', { name: 'Search by name or email' }).fill('Taylor');
    const taylor = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Taylor, Kim' }) });
    await taylor.waitFor();
    await jordan.waitFor({ state: 'hidden' });

    await page.getByRole('button', { name: 'Sign out' }).click();
    await auth().waitFor();
    await credentials();
    await page.getByRole('button', { name: 'Sign in' }).click();
    await jordan.getByText('Next step: LinkedIn', { exact: true }).waitFor();
    await taylor.waitFor();
    page.once('dialog', dialog => dialog.accept());
    await taylor.getByRole('button', { name: 'Delete' }).click();
    await taylor.waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
