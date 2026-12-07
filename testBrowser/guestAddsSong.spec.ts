import { expect, test } from '@playwright/test';

import { commandBackend, disconnectSocket, getToken } from '../test/util/util.js';

const guestName = `guest${Date.now()}`;
let token: string;
let state: any;
let plaid: string;

test.beforeAll(async () => {
	token = await getToken();
	await commandBackend(token, 'updateSettings', { setting: { Frontend: { AllowCustomTemporaryGuests: true } } });
	({ state } = await commandBackend(token, 'getSettings'));
	({ plaid } = await commandBackend(token, 'createPlaylist', {
		name: 'Browser tests',
		flag_visible: true,
		flag_current: true,
		flag_public: true,
	}));
});

test.afterAll(async () => {
	// Cleanup
	await commandBackend(token, 'editPlaylist', { plaid: state.currentPlaid, flag_current: true });
	await commandBackend(token, 'editPlaylist', { plaid: state.publicPlaid, flag_public: true });
	await commandBackend(token, 'deletePlaylist', { plaid });
	await commandBackend(token, 'deleteUser', { username: guestName });
	await commandBackend(token, 'updateSettings', { setting: { Frontend: { AllowCustomTemporaryGuests: false } } });
	disconnectSocket();
});

test('Login with custom guest name and add song to the public playlist', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('button', { name: 'Continue as guest' }).click();
	await page.getByPlaceholder('Nickname').fill(guestName);
	await page.getByRole('button', { name: 'Log in' }).click();
	await page.getByRole('link', { name: 'Search songs' }).click();
	await page.getByPlaceholder('Search').fill('bad apple');
	const songs = page.locator('.list-group-item');
	const song = songs.filter({ hasText: /bad apple/i }).first();
	await songs.first().hover();
	await expect(async () => {
		if (!(await song.isVisible())) await page.mouse.wheel(0, 300);
		await expect(song).toBeVisible({ timeout: 500 });
	}).toPass();
	await song.click();
	await page
		.locator('button')
		.filter({ has: page.locator('[data-icon="plus"]') })
		.first()
		.click();
	await expect(page.getByText('Successfully added')).toBeVisible();
	await page.getByRole('link', { name: 'Next', exact: true }).click();
	await expect(songs).toHaveCount(1);
	await expect(songs).toContainText(/bad apple/i);
	
	// Verify it was added in backend
	const { content } = await commandBackend(token, 'getPlaylistContents', { plaid });
	expect(content).toHaveLength(1);
	expect(JSON.stringify(content[0])).toMatch(/bad apple/i);
});
