import { expect } from 'chai';

import { uuidRegexp } from '../src/lib/utils/constants.js';
import { commandBackend, getToken, socket } from './util/util.js';

describe('Player', () => {
	let token: string;
	before(async () => {
		token = await getToken();
	});
	it('Get player status', async () => {
		const data = await commandBackend(token, 'getPlayerStatus');
		expect(data.currentRequester).to.satisfy((e: any) => typeof e === 'string' || e === null);
		expect(data.currentSessionID).to.be.a('string').and.match(uuidRegexp);
		expect(data.defaultLocale).to.be.a('string').and.have.lengthOf(2);
		// other data cannot be tested because of mpv lack in CI
	});

	it('Send a message to the interface', async () => {
		const message = new Promise(resolve => {
			socket.once('adminMessage', resolve);
		});
		const data = await commandBackend(token, 'displayPlayerMessage', {
			message: 'Hello world',
			destination: 'users',
		});
		expect(data.code).to.be.equal(200);
		expect(await message).to.be.equal('Hello world');
	});
});
