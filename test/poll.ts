import { expect } from 'chai';

import { allKIDs, commandBackend, getToken, socket } from './util/util.js';

describe('Song Poll', () => {
	let token: string;
	before(async () => {
		token = await getToken();
	});
	it('Get current poll status', async () => {
		const data = await commandBackend(token, 'getPoll', undefined, true);
		expect(data.code).to.be.equal(425);
	});

	it('Set poll', async () => {
		const data = await commandBackend(token, 'votePoll', { index: 1 }, true);
		expect(data.message.code).to.be.equal('POLL_NOT_ACTIVE');
	});

	let currentPlaylistID: string;

	it('Create a public playlist with all songs and an empty current playlist', async () => {
		const playlist_public = {
			name: 'poll_public_playlist',
			flag_visible: true,
			flag_public: true,
			flag_current: false,
		};
		let data = await commandBackend(token, 'createPlaylist', playlist_public);
		await commandBackend(token, 'addKaraToPlaylist', {
			kids: allKIDs,
			requestedby: 'Test',
			plaid: data.plaid,
		});
		const playlist_current = {
			name: 'poll_current_playlist',
			flag_visible: true,
			flag_public: false,
			flag_current: true,
		};
		data = await commandBackend(token, 'createPlaylist', playlist_current);
		currentPlaylistID = data.plaid;
	});

	let pollSettings: any;

	it('Start poll', async () => {
		const settings = await commandBackend(token, 'getSettings');
		pollSettings = settings.config.Karaoke.Poll;
		const data = { setting: { Karaoke: { Poll: { Enabled: true, Timeout: 5 } } } };
		const started = new Promise(resolve => {
			socket.once('songPollStarted', resolve);
		});
		await commandBackend(token, 'updateSettings', data);
		await started;
		const state = await commandBackend(undefined, 'getState');
		expect(state.songPoll).to.be.true;
	});

	let votedKID: string;

	it('Get list of songs in the poll', async () => {
		const data = await commandBackend(token, 'getPoll');
		expect(data.poll.length).to.be.at.least(1);
		expect(data.infos.count).to.be.equal(data.poll.length);
		expect(data.timeLeft).to.be.a('number');
		expect(data.flag_uservoted).to.be.false;
		for (const [i, choice] of data.poll.entries()) {
			expect(choice.kid).to.be.oneOf(allKIDs);
			expect(choice.index).to.be.equal(i + 1);
			expect(choice.votes).to.be.equal(0);
		}
		votedKID = data.poll[0].kid;
	});

	it('Vote for a song', async () => {
		const data = await commandBackend(token, 'votePoll', { index: 1 });
		expect(data.message.code).to.be.equal('POLL_VOTED');
		expect(data.message.data[0].votes).to.be.equal(1);
		const poll = await commandBackend(token, 'getPoll');
		expect(poll.flag_uservoted).to.be.true;
	});

	it('Vote a second time Error 429', async () => {
		const data = await commandBackend(token, 'votePoll', { index: 1 }, true);
		expect(data.code).to.be.equal(429);
		expect(data.message.code).to.be.equal('POLL_USER_ALREADY_VOTED');
	});

	it('Voted song is added to current playlist after poll ended', async () => {
		await new Promise(resolve => {
			socket.once('songPollEnded', resolve);
		});
		const data = await commandBackend(token, 'getPlaylistContents', { plaid: currentPlaylistID });
		expect(data.content).to.have.lengthOf(1);
		expect(data.content[0].kid).to.be.equal(votedKID);
	});

	it('Stop poll', async () => {
		pollSettings.Enabled = false;
		await commandBackend(token, 'updateSettings', { setting: { Karaoke: { Poll: pollSettings } } });
		const state = await commandBackend(undefined, 'getState');
		expect(state.songPoll).to.be.false;
	});
});
