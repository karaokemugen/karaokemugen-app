import { expect } from 'chai';

import { DBKara } from '../src/lib/types/database/kara.js';
import { DBPLC } from '../src/lib/types/database/playlist.js';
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

	it('Play a song from the library', async () => {
		const playing = waitForPlayer(
			status => status.playerStatus === 'play' && status.currentSong?.kid === allKIDs[2] && status.timeposition > 0
		);
		await commandBackend(token, 'playKara', { kid: allKIDs[2] });
		await playing;
		await commandBackend(token, 'sendPlayerCommand', { command: 'stopNow' });
		const player = await commandBackend(token, 'getPlayerStatus');
		expect(player.playerStatus).to.be.equal('stop');
	});

	const commandPLCIDs: number[] = [];

	after(async () => {
		await commandBackend(token, 'sendPlayerCommand', { command: 'stopNow' });
		if (commandPLCIDs.length > 0) {
			await commandBackend(token, 'deleteKaraFromPlaylist', { plc_ids: commandPLCIDs });
		}
	});

	it('Play three songs for the player commands', async () => {
		const playlists = await commandBackend(token, 'getPlaylists');
		const current = playlists.find((pl: DBPL) => pl.flag_current === true);
		for (const kid of allKIDs.slice(0, 3)) {
			const data = await commandBackend(token, 'addKaraToPlaylist', { kids: [kid], plaid: current.plaid });
			commandPLCIDs.push(data.plc.plcid);
		}
		await playerCommand(
			token,
			{ command: 'play' },
			status => status.playerStatus === 'play' && status.currentSong?.kid === allKIDs[0] && status.timeposition > 0
		);
	});

	it('Pause and resume a song', async () => {
		await playerCommand(token, { command: 'pause' }, status => status.playerStatus === 'pause');
		await playerCommand(token, { command: 'play' }, status => status.playerStatus === 'play');
	});

	it('Mute and unmute the player', async () => {
		await playerCommand(token, { command: 'mute' }, status => status.mute === true);
		await playerCommand(token, { command: 'unmute' }, status => status.mute === false);
	});

	it('Set the volume', async () => {
		const player = await commandBackend(token, 'getPlayerStatus');
		await playerCommand(token, { command: 'setVolume', options: 50 }, status => status.volume === 50);
		await playerCommand(
			token,
			{ command: 'setVolume', options: player.volume },
			status => status.volume === player.volume
		);
	});

	it('Hide and show the lyrics', async () => {
		await playerCommand(token, { command: 'hideSubs' }, status => status.showSubs === false);
		await playerCommand(token, { command: 'showSubs' }, status => status.showSubs === true);
	});

	it('Blur and unblur the video', async () => {
		await playerCommand(token, { command: 'blurVideo' }, status => status.blurVideo === true);
		await playerCommand(token, { command: 'unblurVideo' }, status => status.blurVideo === false);
	});

	it('Set the speed and the pitch', async () => {
		await playerCommand(token, { command: 'setSpeed', options: 150 }, status => status.speed === 150);
		await playerCommand(
			token,
			{ command: 'setPitch', options: 2 },
			status => status.pitch === 2 && status.speed === 100
		);
		await playerCommand(token, { command: 'setPitch', options: 0 }, status => status.pitch === 0);
	});

	it('Set and remove several modifiers at once', async () => {
		await playerCommand(
			token,
			{ command: 'setModifiers', options: { Mute: true, NoLyrics: true, Blind: 'blur' } },
			status => status.mute === true && status.showSubs === false && status.blurVideo === true
		);
		await playerCommand(
			token,
			{ command: 'setModifiers', options: { Mute: false, NoLyrics: false, Blind: '' } },
			status => status.mute === false && status.showSubs === true && status.blurVideo === false
		);
	});

	it('Set the audio delay', async () => {
		let settings = await commandBackend(token, 'getSettings');
		const delay = settings.config.Player.AudioDelay;
		await commandBackend(token, 'sendPlayerCommand', { command: 'setAudioDelay', options: 100 });
		settings = await commandBackend(token, 'getSettings');
		expect(settings.config.Player.AudioDelay).to.be.equal(100);
		await commandBackend(token, 'sendPlayerCommand', { command: 'setAudioDelay', options: delay });
	});

	it('Send player commands with invalid values Error 400', async () => {
		for (const body of [
			{ command: 'unknown' },
			{ command: 'setVolume', options: 101 },
			{ command: 'setSpeed', options: 24 },
			{ command: 'setPitch', options: 7 },
			{ command: 'setAudioDelay', options: 5001 },
			{ command: 'setAudioDevice' },
			{ command: 'seek', options: 'abc' },
			{ command: 'goTo', options: 'abc' },
		]) {
			const data = await commandBackend(token, 'sendPlayerCommand', body, true);
			expect(data.code, body.command).to.be.equal(400);
		}
	});

	it('Toggle fullscreen', async () => {
		const player = await commandBackend(token, 'getPlayerStatus');
		await playerCommand(token, { command: 'toggleFullscreen' }, status => status.fullscreen === !player.fullscreen);
		await playerCommand(token, { command: 'toggleFullscreen' }, status => status.fullscreen === player.fullscreen);
	});

	it('Toggle always on top', async () => {
		const player = await commandBackend(token, 'getPlayerStatus');
		await playerCommand(token, { command: 'toggleAlwaysOnTop' }, status => status.onTop === !player.onTop);
		await playerCommand(token, { command: 'toggleAlwaysOnTop' }, status => status.onTop === player.onTop);
	});

	it('Toggle the window borders', async () => {
		const player = await commandBackend(token, 'getPlayerStatus');
		await playerCommand(token, { command: 'toggleBorders' }, status => status.border === !player.border);
		await playerCommand(token, { command: 'toggleBorders' }, status => status.border === player.border);
	});

	it('Go to a position in a song', async () => {
		await playerCommand(token, { command: 'goTo', options: 70 }, status => status.timeposition >= 70);
	});

	it('Skip to the next song', async () => {
		await playerCommand(
			token,
			{ command: 'skip' },
			status => status.currentSong?.kid === allKIDs[1] && status.timeposition > 0
		);
	});

	it('Go back to the previous song', async () => {
		await playerCommand(
			token,
			{ command: 'prev' },
			status => status.currentSong?.kid === allKIDs[0] && status.timeposition > 0
		);
	});

	// Songs are numbered in the order they were added, the first one (0) is playing
	async function moveSong(song: number, pos: number, expected: number[]) {
		await commandBackend(token, 'editPLC', { plc_ids: [commandPLCIDs[song]], pos });
		const { currentSong } = await commandBackend(token, 'getPlayerStatus');
		const { content } = await commandBackend(token, 'getPlaylistContents', { plaid: currentSong.plaid });
		expect(content.map((plc: DBPLC) => commandPLCIDs.indexOf(plc.plcid))).to.deep.equal(expected);
		// The page enables its previous and next buttons with this position
		expect(currentSong.pos).to.be.equal(expected.indexOf(0) + 1);
		const playlist: DBPL = await commandBackend(token, 'getPlaylist', { plaid: currentSong.plaid });
		const played: DBPLC[] = content.slice(0, expected.indexOf(0));
		expect(playlist.duration - playlist.time_left).to.be.equal(played.reduce((sum, plc) => sum + plc.duration, 0));
	}

	it('Move the playing song to the end and back up', async () => {
		await moveSong(0, 4, [1, 2, 0]);
		await moveSong(0, 2, [1, 0, 2]);
	});

	it('Move songs around the playing song', async () => {
		await moveSong(2, 2, [1, 2, 0]);
		await moveSong(1, -1, [2, 0, 1]); // -1 is right after the playing song
		await moveSong(2, 4, [0, 1, 2]);
		await moveSong(2, 2, [0, 2, 1]);
	});

	it('Stop the player now', async () => {
		await commandBackend(token, 'sendPlayerCommand', { command: 'stopNow' });
		const player = await commandBackend(token, 'getPlayerStatus');
		expect(player.playerStatus).to.be.equal('stop');
		expect(player.stopping).to.be.false;
	});

	it('Stop the player after the current song', async () => {
		await playerCommand(
			token,
			{ command: 'play' },
			status => status.playerStatus === 'play' && status.timeposition > 0
		);
		await commandBackend(token, 'sendPlayerCommand', { command: 'stopAfter' });
		const player = await commandBackend(token, 'getPlayerStatus');
		expect(player.stopping).to.be.true;

		await playerCommand(
			token,
			{ command: 'goTo', options: player.currentSong.duration - 2 },
			status => status.playerStatus === 'stop'
		);
	});
});

// Send a player command and wait for the state to reflect the change
async function playerCommand(token: string, body: any, check: (status: any) => boolean) {
	const changed = waitForPlayer(check);
	await commandBackend(token, 'sendPlayerCommand', body);
	await changed;
}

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
