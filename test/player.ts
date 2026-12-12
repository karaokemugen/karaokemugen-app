import { expect } from 'chai';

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
});
