import { expect } from 'chai';
import { promises as fs } from 'fs';
import { resolve } from 'path';

import { User } from '../src/lib/types/user.js';
import { allLangs, commandBackend, getToken, passwordAdmin, usernameAdmin } from './util/util.js';

const testUserData = {
	login: 'BakaToTest',
	password: 'ilyenapas',
};

describe('Users', () => {
	let token: string;
	before(async () => {
		token = await getToken();
	});
	it('Create a new user', async () => {
		const data = await commandBackend(undefined, 'createUser', testUserData);
		expect(data.code).to.be.equal(200);
	});

	it('Create new user (as admin)', async () => {
		const data = await commandBackend(token, 'createUser', {
			login: 'BakaToTest2',
			password: 'ilyenapas2',
			role: 'admin',
		});
		expect(data.code).to.be.equal(200);
	});

	it('Edit your own account', async () => {
		const buffer = await fs.readFile(resolve(process.cwd(), 'assets/guestAvatars/vegeta.jpg'));
		const upload = await commandBackend(token, 'importFile', { extension: 'jpg', buffer });
		expect(upload.filename).to.be.a('string');
		const data = await commandBackend(token, 'editMyAccount', {
			nickname: 'toto',
			avatar: { path: upload.filename },
		});
		expect(data.code).to.be.equal(200);
		const user: User = await commandBackend(token, 'getUser', { username: usernameAdmin });
		expect(user.nickname).to.be.equal('toto');
		expect(user.avatar_file).to.be.a('string').and.not.equal('blank.png');
	});

	it('Reset password with wrong security code', async () => {
		const data = await commandBackend(
			token,
			'resetUserPassword',
			{ username: 'BakaToTest', password: 'trololo' },
			true
		);
		expect(data.message.code).to.be.equal('USER_RESETPASSWORD_WRONGSECURITYCODE');
	});

	it('Test short password error when resetting it', async () => {
		const res = await commandBackend(undefined, 'getState');
		const securityCode = res.securityCode;

		const data = await commandBackend(
			token,
			'resetUserPassword',
			{ username: 'BakaToTest', password: 'trololo', securityCode },
			true
		);
		expect(data.message.code).to.be.equal('PASSWORD_TOO_SHORT');
	});

	it('Reset password with right security code', async () => {
		const data = await commandBackend(undefined, 'getState');
		const securityCode = data.securityCode;
		await commandBackend(token, 'resetUserPassword', {
			username: 'BakaToTest',
			password: 'trololo2020',
			securityCode: securityCode,
		});
	});

	it('Users cannot change the type', async () => {
		const login = await commandBackend(undefined, 'login', {
			username: 'BakaToTest',
			password: 'trololo2020',
		});
		const data = await commandBackend(login.token, 'editMyAccount', { type: 0 }, true);
		expect(data.message.code).to.be.equal('USER_CANNOT_CHANGE_TYPE');
		const user = await commandBackend(token, 'getUser', { username: 'BakaToTest' });
		expect(user.type).to.be.equal(1);
	});

	it('Lock the security code after too many wrong attempts', async () => {
		const state = await commandBackend(undefined, 'getState');
		for (let i = 0; i < 10; i += 1) {
			const data = await commandBackend(
				undefined,
				'resetUserPassword',
				{
					username: 'BakaToTest',
					password: 'trololo2020',
					securityCode: (state.securityCode + 1 + i) % 1000000,
				},
				true
			);
			expect(data.code).to.be.equal(403);
			expect(data.message.code).to.be.equal('USER_RESETPASSWORD_WRONGSECURITYCODE');
		}
		// Reset should be blocked with the right code when lock is active
		const data = await commandBackend(
			undefined,
			'resetUserPassword',
			{ username: 'BakaToTest', password: 'trololo2020', securityCode: state.securityCode },
			true
		);
		expect(data.code).to.be.equal(429);
		expect(data.message.code).to.be.equal('SECURITY_CODE_LOCKED');
	});


	it('List users AFTER create user', async () => {
		const data = await commandBackend(token, 'getUsers');
		expect(data).to.be.an('array');
		expect(data.length).to.be.at.least(1);
		expect(data.some((u: User) => u.login === 'bakatotest' && u.type === 1)).to.be.true;
		// Test all users info
		for (const user of data) {
			testUser(user);
		}
	});

	it('View own user details', async () => {
		const data = await commandBackend(token, 'getMyAccount');
		testUser(data, true);
	});

	it('View user details', async () => {
		const data = await commandBackend(token, 'getUser', { username: 'BakaToTest' });
		expect(data.type).to.be.equal(1);
		testUser(data);
	});

	it('Create an user with a login that already exists Error 409', async () => {
		const data = await commandBackend(undefined, 'createUser', testUserData, true);
		expect(data.code).to.be.equal(409);
		expect(data.message.code).to.be.equal('USER_ALREADY_EXISTS');
	});

	it('Create an user with an invalid login Error 400', async () => {
		const data = await commandBackend(
			undefined,
			'createUser',
			{ login: 'Baka To Test', password: 'ilyenapas' },
			true
		);
		expect(data.code).to.be.equal(400);
		expect(data.message.code).to.be.equal('USER_LOGIN_INVALID');
	});

	it('Edit another user (as admin)', async () => {
		const data = await commandBackend(token, 'editUser', { login: 'BakaToTest', nickname: 'bakainuse' });
		expect(data.code).to.be.equal(200);
		const user: User = await commandBackend(token, 'getUser', { username: 'BakaToTest' });
		expect(user.nickname).to.be.equal('bakainuse');
	});

	it('Edit your own account with a nickname already used Error 409', async () => {
		const data = await commandBackend(token, 'editMyAccount', { nickname: 'bakainuse' }, true);
		expect(data.code).to.be.equal(409);
		expect(data.message.code).to.be.equal('NICKNAME_ALREADY_IN_USE');
	});

	it('Edit an unknown user Error 404', async () => {
		const data = await commandBackend(token, 'editUser', { login: 'BakaToTest4', nickname: 'titi' }, true);
		expect(data.code).to.be.equal(404);
		expect(data.message.code).to.be.equal('UNKNOWN_USER');
	});

	it('Promote a user to admin and demote it again', async () => {
		await commandBackend(token, 'editUser', { login: 'BakaToTest', type: 0 });
		const login = await commandBackend(undefined, 'login', {
			username: 'BakaToTest',
			password: 'trololo2026',
		});
		expect(login.role).to.be.equal('admin');
		await commandBackend(login.token, 'getSessions');
		await commandBackend(token, 'editUser', { login: 'BakaToTest', type: 1 });
		const data = await commandBackend(login.token, 'getSessions', undefined, true);
		expect(data.code).to.be.equal(403);
		expect(data.message.code).to.be.equal('ADMIN_PLEASE');
	});

	it('Delete an unknown user Error 404', async () => {
		const data = await commandBackend(token, 'deleteUser', { username: 'BakaToTest4' }, true);
		expect(data.code).to.be.equal(404);
		expect(data.message.code).to.be.equal('UNKNOWN_USER');
	});

	it('Delete the admin account Error 406', async () => {
		const data = await commandBackend(token, 'deleteUser', { username: 'admin' }, true);
		expect(data.code).to.be.equal(406);
		expect(data.message.code).to.be.equal('USER_DELETE_ADMIN_DAMEDESU');
	});

	it('Delete an user', async () => {
		const data = await commandBackend(token, 'deleteUser', { username: 'BakaToTest' });
		expect(data.code).to.be.equal(200);
	});

	it('Delete another user', async () => {
		const data = await commandBackend(token, 'deleteUser', { username: 'BakaToTest2' });
		expect(data.code).to.be.equal(200);
	});

	it('Delete your own account', async () => {
		await commandBackend(undefined, 'createUser', { login: 'BakaToTest3', password: passwordAdmin });
		const userToken = await getToken('BakaToTest3');
		const data = await commandBackend(userToken, 'deleteMyAccount');
		expect(data.code).to.be.equal(200);
		const users = await commandBackend(token, 'getUsers');
		expect(users.some((u: User) => u.login === 'bakatotest3')).to.be.false;
	});
});

function testUser(u: User, full?: boolean) {
	expect(u.avatar_file).to.be.a('string');
	expect(u.flag_logged_in).to.be.a('boolean');
	expect(u.last_login_at).to.be.a('string');
	expect(u.login).to.be.a('string');
	expect(u.nickname).to.be.a('string');
	expect(u.type).to.be.a('number').and.at.least(0).and.at.most(2);
	if (full) {
		expect(u.bio).to.satisfy((e: any) => typeof e === 'string' || e === null);
		expect(u.email).to.satisfy((e: any) => typeof e === 'string' || e === null);
		expect(u.fallback_series_lang).to.satisfy((e: any) => typeof e === 'string' || e === null);
		expect(u.language).to.satisfy((e: any) => typeof e === 'string' || e === null);
		if (u.fallback_series_lang) {
			expect(allLangs).to.include(u.fallback_series_lang);
		}
		expect(u.main_series_lang).to.satisfy((e: any) => typeof e === 'string' || e === null);
		if (u.main_series_lang) {
			expect(allLangs).to.include(u.main_series_lang);
		}
		expect(u.url).to.satisfy((e: any) => typeof e === 'string' || e === null);
	}
}
