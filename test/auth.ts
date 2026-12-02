import { expect } from 'chai';

import { commandBackend, getToken, passwordAdmin, usernameAdmin } from './util/util.js';

describe('Auth', () => {
	it('Login / Sign in (as guest)', async () => {
		const data = await commandBackend(undefined, 'loginGuest');
		expect(data.role).to.be.equal('guest');
	});
	it('Login / Sign in (as guest with a custom name)', async () => {
		const token = await getToken();
		await commandBackend(token, 'updateSettings', { setting: { Frontend: { AllowCustomTemporaryGuests: true } } });
		const data = await commandBackend(undefined, 'loginGuest', { name: 'Test guest' });
		expect(data.role).to.be.equal('guest');
		expect(data.username).to.be.equal('test_guest');
		const user = await commandBackend(token, 'getUser', { username: data.username });
		expect(user.nickname).to.be.equal('Test guest');
	});
	it('Login / Sign in (as guest with a name already taken) Error 409', async () => {
		const data = await commandBackend(undefined, 'loginGuest', { name: 'Test guest' }, true);
		expect(data.code).to.be.equal(409);
		expect(data.message.code).to.be.equal('USER_ALREADY_EXISTS');
	});
	it('Delete the guest and disallow custom names again', async () => {
		const token = await getToken();
		await commandBackend(token, 'deleteUser', { username: 'test_guest' });
		await commandBackend(token, 'updateSettings', { setting: { Frontend: { AllowCustomTemporaryGuests: false } } });
		const users = await commandBackend(token, 'getUsers');
		expect(users.some(user => user.login === 'test_guest')).to.be.false;
	});
	it('Login / Sign in', async () => {
		const data = await commandBackend(undefined, 'login', {
			username: usernameAdmin,
			password: passwordAdmin,
		});
		expect(data.role).to.be.equal('admin');
		expect(data.username).to.be.equal(data.username);
	});

	it('Login / Sign in Error 401', async () => {
		try {
			await commandBackend(
				undefined,
				'login',
				{
					username: '',
					password: '',
				},
				true
			);
		} catch (err) {
			console.log(err);
			expect(err.code).to.be.equal(401);
		}
	});
	it('Check a token', async () => {
		const data = await commandBackend(await getToken(), 'checkAuth');
		expect(data.username).to.be.equal(usernameAdmin.toLowerCase());
		expect(data.role).to.be.equal('admin');
	});
	it('Check without a token Error 401', async () => {
		const data = await commandBackend(undefined, 'checkAuth', undefined, true);
		expect(data.code).to.be.equal(401);
	});
});
