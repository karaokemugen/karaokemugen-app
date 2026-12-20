import { expect } from 'chai';

import { DBKara } from '../src/lib/types/database/kara.js';
import { uuidRegexp } from '../src/lib/utils/constants.js';
import { DBPL } from '../src/types/database/playlist.js';
import { allKIDs, commandBackend, getToken, socket } from './util/util.js';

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
			duration: 5000,
			destination: 'users',
		});
		expect(data.code).to.be.equal(200);
		expect(await message).to.deep.equal({ message: 'Hello world', duration: 5000 });
	});

	it('Play a song', async () => {
		await commandBackend(token, 'startPlayer');
		const playlists = await commandBackend(token, 'getPlaylists');
		const current = playlists.find((pl: DBPL) => pl.flag_current === true);
		const data = await commandBackend(token, 'addKaraToPlaylist', {
			kids: [allKIDs[0]],
			plaid: current.plaid,
		});
		const status: any = {}; // playerStatus and timeposition arrive over multiple events, so merge them until the song really plays
		const playing = new Promise(resolve => {
			socket.on('playerStatus', (part: any) => {
				Object.assign(status, part);
				if (status.playerStatus === 'play' && status.currentSong?.kid === allKIDs[0] && status.timeposition > 0) {
					socket.off('playerStatus');
					resolve(true);
				}
			});
		});
		await commandBackend(token, 'sendPlayerCommand', { command: 'play' });
		await playing;
		await commandBackend(token, 'sendPlayerCommand', { command: 'stopNow' });
		const player = await commandBackend(token, 'getPlayerStatus');
		expect(player.playerStatus).to.be.equal('stop');
		await commandBackend(token, 'deleteKaraFromPlaylist', { plc_ids: [data.plc.plcid] });
	});

	it('Get recently played songs', async () => {
		const playlists = await commandBackend(token, 'getPlaylists');
		const current = playlists.find((pl: DBPL) => pl.flag_current === true);
		for (const kid of [allKIDs[1], allKIDs[0]]) {
			const added = await commandBackend(token, 'addKaraToPlaylist', { kids: [kid], plaid: current.plaid });
			const playing = waitForPlayer(
				status => status.playerStatus === 'play' && status.currentSong?.kid === kid && status.timeposition > 0
			);
			await commandBackend(token, 'sendPlayerCommand', { command: 'play' });
			await playing; // A song counts as played when it reaches the end
			const kara = await commandBackend(token, 'getKara', { kid });
			const stopped = waitForPlayer(status => status.playerStatus === 'stop');
			await commandBackend(token, 'sendPlayerCommand', { command: 'goTo', options: kara.duration - 2 });
			await stopped;
			await commandBackend(token, 'deleteKaraFromPlaylist', { plc_ids: [added.plc.plcid] });
		}
		const played = [allKIDs[0], allKIDs[1]]; // Last played first
		let data = await commandBackend(token, 'getKaras', { order: 'history', ignoreCollections: true });
		let kids = data.content.map((k: DBKara) => k.kid).filter((kid: string) => played.includes(kid));
		expect(kids).to.deep.equal(played);
		data = await commandBackend(token, 'getKaras', { order: 'history', direction: 'asc', ignoreCollections: true });
		kids = data.content.map((k: DBKara) => k.kid).filter((kid: string) => played.includes(kid));
		expect(kids).to.deep.equal([allKIDs[1], allKIDs[0]]);
	});
});

// status events from the player only contain the changes and not the entire state, so we have to merge it until the check passes
function waitForPlayer(check: (status: any) => boolean): Promise<void> {
	const status: any = {};
	return new Promise(resolve => {
		const listener = (part: any) => {
			// A new song starts from the beginning, forget the position of the previous one
			if (part.currentSong) delete status.timeposition;
			Object.assign(status, part);
			if (check(status)) {
				socket.off('playerStatus', listener);
				resolve();
			}
		};
		socket.on('playerStatus', listener);
	});
}
