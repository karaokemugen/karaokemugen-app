import { expect } from 'chai';

import { commandBackend, getToken } from './util/util.js';

describe('Quiz', () => {
	// We cannot start and test a proper game because mpv is necessary

	const gamename = 'Test game';
	let token: string;
	before(async () => {
		token = await getToken();
	});

	it('Get game state', async () => {
		const data = await commandBackend(token, 'getGameState');
		expect(data.running).to.be.false;
		expect(data.settings.Answers.Accepted).to.be.an('object');
		expect(data.settings.TimeSettings.GuessingTime).to.be.a('number');
	});

	it('Get list of games', async () => {
		const data = await commandBackend(token, 'getGames');
		expect(data).to.have.lengthOf(0);
	});

	it('Get own scores of a game', async () => {
		const data = await commandBackend(token, 'getGameScore', { gamename });
		expect(data).to.have.lengthOf(0);
	});

	it('Get total scores of a game', async () => {
		const data = await commandBackend(token, 'getTotalGameScore', { gamename });
		expect(data).to.have.lengthOf(0);
	});

	it('Get songs played in the game', async () => {
		const data = await commandBackend(token, 'getLastKaras');
		expect(data.content).to.have.lengthOf(0);
	});

	it('Get possible answers', async () => {
		const data = await commandBackend(token, 'getPossibleAnswers', { answer: 'Dragon Ball' });
		expect(data).to.have.lengthOf(0);
	});
});
