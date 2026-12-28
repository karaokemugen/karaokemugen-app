import { expect } from 'chai';
import { randomUUID } from 'crypto';
import lodash from 'lodash';

import { DBKaraTag } from '../src/lib/types/database/kara.js';
import { DBPLC } from '../src/lib/types/database/playlist.js';
import { PlaylistExport } from '../src/lib/types/playlist.js';
import { uuidRegexp } from '../src/lib/utils/constants.js';
import { DBPL } from '../src/types/database/playlist.js';
import { allKIDs, commandBackend, getToken, setPlaid, socket, testKara } from './util/util.js';

const { sample } = lodash;

describe('Playlists', () => {
	let playlistExport: PlaylistExport;
	let newPlaylistID: string;
	let currentPlaylistID: string;
	let publicPlaylistID: string;
	let newCurrentPlaylistID: string;
	let newPublicPlaylistID: string;
	let newWhitelistPlaylistID: string;
	let newBlacklistPlaylistID: string;
	let whitelistedKID: string;
	let PLCID: number;
	const KIDToAdd = sample(allKIDs);
	const KIDToAdd2 = sample(allKIDs.filter((kid: string) => kid !== KIDToAdd));
	let token: string;
	before(async () => {
		token = await getToken();
	});

	it('Create a playlist', async () => {
		const playlist = {
			name: 'new_playlist',
			flag_visible: true,
			flag_public: false,
			flag_current: false,
		};
		const data = await commandBackend(token, 'createPlaylist', playlist);
		newPlaylistID = data.plaid;
		setPlaid(data.plaid);
	});

	it('Test findPlaying without any playing song set', async () => {
		const data = await commandBackend(token, 'findPlayingSongInPlaylist', { plaid: newPlaylistID });
		expect(data.index).to.be.equal(-1);
	});

	it(`Add all songs to playlist ${newPlaylistID}`, async () => {
		await commandBackend(token, 'addKaraToPlaylist', {
			kids: allKIDs,
			requestedby: 'Test',
			plaid: newPlaylistID,
		});
	});

	it(`Add karaoke ${KIDToAdd} again to playlist ${newPlaylistID} to see if it fails`, async () => {
		try {
			await commandBackend(token, 'addKaraToPlaylist', {
				kids: [KIDToAdd],
				requestedby: 'Test',
				plaid: newPlaylistID,
			});
		} catch (err) {
			expect(err.message.code).to.be.equal('PLAYLIST_MODE_ADD_SONG_ERROR_ALREADY_ADDED');
		}
	});

	it(`Add an unknown karaoke to playlist ${newPlaylistID} to see if it fails`, async () => {
		try {
			await commandBackend(
				token,
				'addKaraToPlaylist',
				{
					kids: ['c28c8739-da02-49b4-889e-b15d1e9b2132'],
					requestedby: 'Test',
					plaid: newPlaylistID,
				},
				true
			);
		} catch (err) {
			expect(err.message.code).to.be.equal('PL_ADD_SONG_ERROR');
		}
	});

	it(`Add karaoke ${KIDToAdd} to an unknown playlist to see if it fails`, async () => {
		try {
			await commandBackend(
				token,
				'addKaraToPlaylist',
				{
					kids: [KIDToAdd],
					requestedby: 'Test',
					plaid: '0f82b7df-efa0-4018-adfd-7bd104f9bd51',
				},
				true
			);
		} catch (err) {
			expect(err.message.code).to.be.equal('PL_ADD_SONG_ERROR');
		}
	});

	it('Get list of karaokes in a playlist', async () => {
		const data = await commandBackend(token, 'getPlaylistContents', { plaid: newPlaylistID });
		expect(data.content.length).to.be.at.least(1);
		for (const plc of data.content) {
			testKara(plc, { tagDetails: 'short', plc: true });
		}
		PLCID = data.content[0].plcid;
	});

	it('Get specific karaoke in a playlist', async () => {
		const data = await commandBackend(token, 'getPLC', {
			plc_id: PLCID,
		});
		testKara(data, { tagDetails: 'full', plcDetail: true, plc: true });
	});

	it('Create a CURRENT playlist', async () => {
		const playlist_current = {
			name: 'new_current_playlist',
			flag_visible: true,
			flag_public: false,
			flag_current: true,
		};
		const data = await commandBackend(token, 'createPlaylist', playlist_current);
		newCurrentPlaylistID = data.plaid;
	});

	it('Create a WHITELIST playlist', async () => {
		const playlist_current = {
			name: 'new_whitelist_playlist',
			flag_visible: true,
			flag_whitelist: true,
		};
		const data = await commandBackend(token, 'createPlaylist', playlist_current);
		newWhitelistPlaylistID = data.plaid;
	});

	it('Create a smart BLACKLIST playlist', async () => {
		const playlist_current = {
			name: 'new_blacklist_playlist',
			flag_visible: true,
			flag_blacklist: true,
			flag_smart: true,
		};
		const data = await commandBackend(token, 'createPlaylist', playlist_current);
		newBlacklistPlaylistID = data.plaid;
	});

	it('Create a PUBLIC playlist', async () => {
		const playlist_public = {
			name: 'new_public_playlist',
			flag_visible: true,
			flag_public: true,
			flag_current: false,
		};
		const data = await commandBackend(token, 'createPlaylist', playlist_public);
		publicPlaylistID = data.plaid;
		newPublicPlaylistID = data.plaid;
	});

	it('Delete a CURRENT playlist (should fail)', async () => {
		const data = await commandBackend(token, 'deletePlaylist', { plaid: newCurrentPlaylistID }, true);
		expect(data.message.code).to.be.equal('DELETE_PLAYLIST_ERROR_CURRENT');
	});

	it('Delete a PUBLIC playlist (should fail)', async () => {
		const data = await commandBackend(token, 'deletePlaylist', { plaid: newPublicPlaylistID }, true);
		expect(data.message.code).to.be.equal('DELETE_PLAYLIST_ERROR_PUBLIC');
	});

	it('Set playlist to current', async () => {
		const data = {
			plaid: newPlaylistID,
			flag_current: true,
		};
		try {
			await commandBackend(token, 'editPlaylist', data);
		} catch (err) {
			console.log(err);
			throw err;
		}
	});

	it('Set playlist to public', async () => {
		try {
			const data = {
				plaid: newPublicPlaylistID,
				flag_public: true,
			};
			await commandBackend(token, 'editPlaylist', data);
		} catch (err) {
			console.log(err);
			throw err;
		}
	});

	it('Get list of playlists AFTER setting new current/public PLs', async () => {
		const data = await commandBackend(token, 'getPlaylists');
		expect(data.length).to.be.at.least(2);
		const playlist = data.find((pl: DBPL) => pl.flag_current === true);
		const playlists: DBPL[] = data;
		currentPlaylistID = playlist.plaid;
		for (const pl of playlists) {
			if (pl.plaid === newPlaylistID) expect(pl.flag_current).to.be.true;
			if (pl.plaid === newPublicPlaylistID) expect(pl.flag_public).to.be.true;
		}
	});

	it('Copy karaokes to another playlist', async () => {
		await commandBackend(token, 'copyKaraToPlaylist', {
			plc_ids: [PLCID],
			plaid: newCurrentPlaylistID,
		});
	});

	it('Create a CURRENT+PUBLIC playlist', async () => {
		const playlist_current = {
			name: 'new_current_public_playlist',
			flag_visible: true,
			flag_public: true,
			flag_current: true,
		};
		const data = await commandBackend(token, 'createPlaylist', playlist_current);
		newCurrentPlaylistID = data.plaid;
		newPublicPlaylistID = data.plaid;
	});

	it('Add karaoke to public playlist', async () => {
		const data = await commandBackend(token, 'addKaraToPublicPlaylist', { kids: [KIDToAdd2] });
		expect(data.plc.kid).to.be.equal(KIDToAdd2);
		PLCID = data.plc.plcid;
	});

	it('Shuffle playlist', async () => {
		// First get playlist as is
		let data = await commandBackend(token, 'getPlaylistContents', { plaid: newPlaylistID });
		const playlist: DBPLC[] = data.content;
		await commandBackend(token, 'shufflePlaylist', { plaid: newPlaylistID, method: 'normal' });
		// Re-getting playlist to see if order changed
		data = await commandBackend(token, 'getPlaylistContents', { plaid: newPlaylistID });
		const shuffledPlaylist = data.content;
		expect(JSON.stringify(shuffledPlaylist)).to.not.be.equal(JSON.stringify(playlist));
	});

	it('Swap two karaokes in a playlist', async () => {
		let data = await commandBackend(token, 'getPlaylistContents', { plaid: newPlaylistID });
		const [first, second]: DBPLC[] = data.content;
		await commandBackend(token, 'swapPLCs', { plcid1: first.plcid, plcid2: second.plcid });
		data = await commandBackend(token, 'getPlaylistContents', { plaid: newPlaylistID });
		expect(data.content[0].plcid).to.be.equal(second.plcid);
		expect(data.content[1].plcid).to.be.equal(first.plcid);
	});

	it('Move a karaoke to a random position in a playlist', async () => {
		let data = await commandBackend(token, 'getPlaylistContents', { plaid: newPlaylistID });
		const plcids = data.content.map((plc: DBPLC) => plc.plcid);
		await commandBackend(token, 'randomizePLC', { plc_ids: [plcids[0]] });
		data = await commandBackend(token, 'getPlaylistContents', { plaid: newPlaylistID });
		expect(data.content.map((plc: DBPLC) => plc.plcid)).to.have.members(plcids);
	});

	it('Get list of karaokes in a playlist (IDs only)', async () => {
		const data = await commandBackend(token, 'getPlaylistContentsMicro', { plaid: newPlaylistID });
		expect(data.length).to.be.at.least(1);
		for (const plc of data) {
			expect(plc.kid).to.be.a('string').and.match(uuidRegexp);
			expect(plc.plcid).to.be.a('number');
		}
	});

	function testExport(data: PlaylistExport) {
		expect(data.Header.description).to.be.equal('Karaoke Mugen Playlist File');
		expect(data.PlaylistContents.length).to.be.at.least(1);
		for (const plc of data.PlaylistContents) {
			expect(plc.added_at).to.be.a('string');
			expect(plc.kid).to.be.a('string').and.match(uuidRegexp);
			expect(plc.username).to.be.a('string');
			expect(plc.nickname).to.be.a('string');
			expect(plc.pos).to.be.a('number');
			if (plc.flag_playing) expect(plc.flag_playing).to.be.a('boolean');
		}
		expect(data.PlaylistInformation.created_at).to.be.a('string');
		expect(data.PlaylistInformation.flag_visible).to.be.a('boolean');
		expect(data.PlaylistInformation.modified_at).to.be.a('string');
		expect(data.PlaylistInformation.name).to.be.a('string');
		for (const c of data.PlaylistCriterias) {
			expect(c.type).to.be.a('number');
			expect(c.value).to.exist;
		}
	}

	it('Export a dumb playlist', async () => {
		const data = await commandBackend(token, 'exportPlaylist', { plaid: newPlaylistID });
		testExport(data);
		playlistExport = data;
	});

	it('Import a dumb playlist', async () => {
		const data = {
			playlist: playlistExport,
		};
		const body = await commandBackend(token, 'importPlaylist', data);
		expect(body.message.code).to.be.equal('PL_IMPORTED');
		expect(body.message.data.unknownRepos).to.have.lengthOf(0);
	});

	it('Import a playlist (failure)', async () => {
		const data = {
			playlist: playlistExport.PlaylistContents,
		};
		const body = await commandBackend(token, 'importPlaylist', data, true);
		expect(body.message.code).to.include('INVALID_DATA');
	});

	it("Update a playlist's information", async () => {
		const data = {
			name: 'new_playlist',
			flag_visible: true,
			plaid: newPlaylistID,
		};
		await commandBackend(token, 'editPlaylist', data);
	});

	it('Get list of playlists', async () => {
		const data = await commandBackend(token, 'getPlaylists');
		expect(data.length).to.be.at.least(2);
		const playlist = data.find((pl: DBPL) => pl.flag_current === true);
		const playlists: DBPL[] = data;
		currentPlaylistID = playlist.plaid;
		for (const pl of playlists) {
			expect(pl.created_at).to.be.a('string');
			expect(pl.modified_at).to.be.a('string');
			expect(pl.duration).to.be.a('number').and.at.least(0);
			expect(pl.flag_current).to.be.a('boolean');
			expect(pl.flag_visible).to.be.a('boolean');
			expect(pl.flag_public).to.be.a('boolean');
			expect(pl.karacount).to.be.a('number').and.at.least(0);
			expect(pl.name).to.be.a('string');
			expect(pl.plaid).to.be.a('string').and.match(uuidRegexp);
			expect(pl.plcid_playing).to.be.a('number').and.at.least(0);
			expect(pl.time_left).to.be.a('number').and.at.least(0);
			expect(pl.username).to.be.a('string');
		}
	});

	it('Get current playlist information', async () => {
		const data = await commandBackend(token, 'getPlaylist', { plaid: currentPlaylistID });
		expect(data.flag_current).to.be.true;
	});

	let currentPLCID: number;

	it('List contents from public playlist', async () => {
		const data = await commandBackend(token, 'getPlaylistContents', { plaid: newPublicPlaylistID });
		// We get the PLC_ID of our last karaoke, the one we just added
		currentPLCID = data.content[data.content.length - 1].plcid;
		expect(data.content.length).to.be.at.least(1);
	});

	it('Edit karaoke from playlist : flag_playing', async () => {
		const data = {
			flag_playing: true,
			plc_ids: [currentPLCID],
		};
		await commandBackend(token, 'editPLC', data);
	});

	it('Test findPlaying after a playing flag is set', async () => {
		const data = await commandBackend(token, 'findPlayingSongInPlaylist', { plaid: newPublicPlaylistID });
		expect(data.index).to.be.at.least(0);
	});

	it('Edit karaoke from playlist : position', async () => {
		await commandBackend(token, 'editPLC', {
			plc_ids: [currentPLCID],
			pos: 1,
		});
	});

	it('List contents from public playlist AFTER position change', async () => {
		const data = await commandBackend(token, 'getPlaylistContents', { plaid: newPublicPlaylistID });
		// Our PLCID should be in first position now
		expect(data.content[0].plcid).to.be.equal(currentPLCID);
		expect(data.content[0].flag_playing).to.be.true;
	});

	it('Get playlist information AFTER new flag_playing', async () => {
		const data = await commandBackend(token, 'getPlaylist', { plaid: newPublicPlaylistID });
		expect(data.plcid_playing).to.be.equal(currentPLCID);
	});

	it('Get start times of the songs after the playing one', async () => {
		const playlist = await commandBackend(token, 'createPlaylist', { name: 'start_times_playlist', flag_visible: true });
		await commandBackend(token, 'addKaraToPlaylist', {
			kids: allKIDs.slice(0, 4),
			requestedby: 'Test',
			plaid: playlist.plaid,
		});
		let data = await commandBackend(token, 'getPlaylistContents', { plaid: playlist.plaid });
		await commandBackend(token, 'editPLC', { plc_ids: [data.content[1].plcid], flag_playing: true });
		data = await commandBackend(token, 'getPlaylistContents', { plaid: playlist.plaid });
		await commandBackend(token, 'deletePlaylist', { plaid: playlist.plaid });
		const content: DBPLC[] = data.content;
		expect(content).to.have.lengthOf(4);
		expect(content[0].playing_at).to.be.null;
		expect(content[1].playing_at).to.be.null;
		// Jingles and sponsors can add up to 10 seconds between two songs
		const afterPlaying = new Date(content[2].playing_at).getTime() - Date.now();
		expect(afterPlaying).to.be.within(content[1].duration * 1000 - 5000, content[1].duration * 1000 + 15000);
		const afterNext = new Date(content[3].playing_at).getTime() - new Date(content[2].playing_at).getTime();
		expect(afterNext).to.be.within(content[2].duration * 1000, content[2].duration * 1000 + 10000);
	});

	it('Up/downvote a song in public playlist Error 403', async () => {
		const data = await commandBackend(token, 'votePLC', { plc_id: currentPLCID }, true);
		expect(data.message.code).to.be.equal('UPVOTE_NO_SELF');
	});

	it('Upvote a song in public playlist', async () => {
		const token = await getToken('adminTest2');
		await commandBackend(token, 'votePLC', { plc_id: currentPLCID });
	});

	it('List contents from public playlist AFTER upvote', async () => {
		const token = await getToken('adminTest2');
		const data = await commandBackend(token, 'getPlaylistContents', { plaid: newPublicPlaylistID });
		// Our PLCID should be in first position now
		const plc: DBPLC = data.content.find(plc => plc.plcid === currentPLCID);
		expect(plc.upvotes).to.be.at.least(1);
		expect(plc.flag_upvoted).to.be.true;
	});

	it('Downvote a song in public playlist', async () => {
		const token = await getToken('adminTest2');
		await commandBackend(token, 'votePLC', { plc_id: currentPLCID, downvote: true });
	});

	it('List contents from public playlist AFTER downvote', async () => {
		const token = await getToken('adminTest2');
		const data = await commandBackend(token, 'getPlaylistContents', { plaid: newPublicPlaylistID });
		// Our PLCID should be in first position now
		const plc: DBPLC = data.content.find(plc => plc.plcid === currentPLCID);
		expect(plc.upvotes).to.be.at.below(1);
		expect(plc.flag_upvoted).to.be.false;
	});

	it('Delete karaokes from playlist', async () => {
		const data = {
			plc_ids: [PLCID],
		};
		await commandBackend(token, 'deleteKaraFromPlaylist', data);
	});

	it('Empty playlist', async () => {
		await commandBackend(token, 'emptyPlaylist', { plaid: newPublicPlaylistID });
	});

	it('List contents from public playlist AFTER empty', async () => {
		const data = await commandBackend(token, 'getPlaylistContents', { plaid: newPublicPlaylistID });
		expect(data.content).to.have.lengthOf(0);
	});

	it('Add the same song twice at the same time, only one is added', async () => {
		const data = { kids: [KIDToAdd], plaid: newPublicPlaylistID };
		const adds = await Promise.allSettled([
			commandBackend(token, 'addKaraToPlaylist', data),
			commandBackend(token, 'addKaraToPlaylist', data),
		]);
		const refused = adds.filter(add => add.status === 'rejected');
		expect(refused).to.have.lengthOf(1);
		expect(refused[0].reason.message.code).to.be.equal('PLAYLIST_MODE_ADD_SONG_ERROR_ALREADY_ADDED');
		const playlist = await commandBackend(token, 'getPlaylistContents', { plaid: newPublicPlaylistID });
		expect(playlist.content).to.have.lengthOf(1);
	});

	it('Delete a playlist', async () => {
		await commandBackend(token, 'deletePlaylist', { plaid: publicPlaylistID });
	});

	it('Get list of playlists AFTER deleting playlist', async () => {
		const data = await commandBackend(token, 'getPlaylists');
		const plIDs = data.map(pl => pl.plaid);
		expect(plIDs).to.not.include(publicPlaylistID);
	});

	let automixID: number;

	it('Generate a automix playlist', async () => {
		const data = {
			filters: {
				years: [2009],
			},
			limitType: 'duration',
			limitNumber: 20,
		};
		const body = await commandBackend(token, 'createAutomix', data);
		expect(body.plaid).to.not.be.NaN;
		expect(body.playlist_name).to.include('AutoMix');
		automixID = body.plaid;
	});

	it('Verify automix exists and has one song', async () => {
		const data = await commandBackend(token, 'getPlaylistContents', { plaid: automixID });
		expect(data.content).to.have.lengthOf.greaterThanOrEqual(1);
		expect(data.infos.count).to.be.greaterThanOrEqual(1);
	});

	it('Generate a automix playlist with a song limit', async () => {
		const data = {
			filters: {
				years: [2009],
			},
			limitType: 'songs',
			limitNumber: 1,
		};
		const body = await commandBackend(token, 'createAutomix', data);
		const playlist = await commandBackend(token, 'getPlaylistContents', { plaid: body.plaid });
		expect(playlist.content).to.have.lengthOf(1);
		expect(playlist.content[0].year).to.be.equal(2009);
	});

	it('Generate a automix playlist with a tag filter', async () => {
		const kara = await commandBackend(token, 'getKara', { kid: allKIDs[0] });
		const singer = kara.singers[0];
		const data = {
			filters: {
				tags: [{ tid: singer.tid, type: 2 }],
			},
		};
		const body = await commandBackend(token, 'createAutomix', data);
		const playlist = await commandBackend(token, 'getPlaylistContents', { plaid: body.plaid });
		expect(playlist.content.length).to.be.at.least(1);
		for (const plc of playlist.content) {
			expect(plc.singers.map((t: DBKaraTag) => t.tid)).to.include(singer.tid);
		}
	});

	it('Add song to whitelist', async () => {
		whitelistedKID = allKIDs[5];
		const data = {
			kids: [whitelistedKID],
			requestedby: 'Test',
			plaid: newWhitelistPlaylistID,
		};
		await commandBackend(token, 'addKaraToPlaylist', data);
	});

	it('Get list of karaokes in a playlist and see if flag_whitelisted is true', async () => {
		const data = await commandBackend(token, 'getPlaylistContents', { plaid: newPlaylistID });
		expect(data.content.length).to.be.at.least(1);
		const plc = data.content.find(plc => plc.kid === whitelistedKID);
		expect(plc.flag_whitelisted).to.be.true;
	});

	const bannedKID = allKIDs[3];

	async function requestBlacklist() {
		const data = await commandBackend(token, 'getPlaylistContents', {
			plaid: newBlacklistPlaylistID,
		});
		expect(data.content).to.have.lengthOf(1);
		expect(data.infos.count).to.be.equal(1);
		expect(data.content[0].kid).to.be.equal(bannedKID);
	}

	async function requestBlacklistCriterias(plaid: string) {
		const data = await commandBackend(token, 'getCriterias', {
			plaid,
		});
		expect(data.length).to.be.at.least(1);
		expect(data[0].type).to.be.equal(1001);
		expect(data[0].value.kid).to.be.equal(bannedKID);
	}

	async function requestEmptyBLC(plaid: string) {
		const data = await commandBackend(token, 'getCriterias', {
			plaid,
		});
		expect(data).to.have.lengthOf(0);
	}

	async function requestEmptyBL() {
		const data = await commandBackend(token, 'getPlaylistContents', { plaid: newBlacklistPlaylistID });
		expect(data.content).to.have.lengthOf(0);
		expect(data.infos.count).to.be.equal(0);
	}

	async function requestAddCriteria() {
		const data = {
			criterias: [
				{
					type: 1001,
					value: bannedKID,
					plaid: newBlacklistPlaylistID,
				},
			],
		};
		await commandBackend(token, 'addCriterias', data);
		return new Promise(resolve => {
			socket.on('playlistContentsUpdated', plaid => {
				if (plaid === newBlacklistPlaylistID) {
					socket.off('playlistContentsUpdated');
					resolve(true);
				}
			});
		});
	}

	it(`Add a blacklist criteria (song ${bannedKID}) and list karaokes (find one)`, () => {
		return new Promise(resolve => {
			socket.on('playlistContentsUpdated', plaid => {
				if (plaid === newBlacklistPlaylistID) {
					socket.off('playlistContentsUpdated');
					resolve(requestBlacklist());
				}
			});
			requestAddCriteria();
		});
	});

	it('Get list of blacklist criterias', async () => {
		return requestBlacklistCriterias(newBlacklistPlaylistID);
	});

	it('Delete a blacklist criteria', async () => {
		await commandBackend(token, 'removeCriterias', {
			criterias: [
				{
					type: 1001,
					value: bannedKID,
					plaid: newBlacklistPlaylistID,
				},
			],
		});
		return new Promise(resolve => {
			socket.on('playlistContentsUpdated', plaid => {
				if (plaid === newBlacklistPlaylistID) {
					socket.off('playlistContentsUpdated');
					resolve();
				}
			});
		});
	});

	it('Get list of blacklist criterias AFTER delete', async () => {
		return requestEmptyBLC(newBlacklistPlaylistID);
	});

	it('Get blacklist AFTER delete', async () => {
		return requestEmptyBL();
	});

	it('Re-add a blacklist criteria', async () => {
		return requestAddCriteria();
	});

	it('Empty list of blacklist criterias', async () => {
		await commandBackend(token, 'emptyCriterias', { plaid: newBlacklistPlaylistID });
	});

	it('Get blacklist AFTER empty', async () => {
		return requestEmptyBL();
	});

	it('Get blacklist criterias AFTER empty', async () => {
		return requestEmptyBLC(newBlacklistPlaylistID);
	});

	it('Re-add a blacklist criteria before testing sets', async () => {
		return requestAddCriteria();
	});

	it('Export a smart playlist', async () => {
		const data = await commandBackend(token, 'exportPlaylist', { plaid: newBlacklistPlaylistID });
		testExport(data);
		playlistExport = data;
	});

	let newSmartPlaylistID: string;

	it('Import a smart playlist', async () => {
		const data = {
			playlist: playlistExport,
		};
		const body = await commandBackend(token, 'importPlaylist', data);
		expect(body.message.code).to.be.equal('PL_IMPORTED');
		expect(body.message.data.unknownRepos).to.have.lengthOf(0);
		newSmartPlaylistID = body.message.data.plaid;
	});

	it('Get list of karaokes in a smart playlist', async () => {
		const data = await commandBackend(token, 'getPlaylistContents', { plaid: newSmartPlaylistID });
		expect(data.content.length).to.be.at.least(1);
		expect(data.content[0].kid === bannedKID);
	});

	it('Create the problematic songs smart playlist', async () => {
		await commandBackend(token, 'createProblematicSmartPlaylist');
		let data = await commandBackend(token, 'getPlaylists');
		const count = data.length;
		expect(data.some((pl: any) => pl.flag_smart && pl.username === 'admin')).to.be.true;
		await commandBackend(token, 'createProblematicSmartPlaylist');
		data = await commandBackend(token, 'getPlaylists');
		expect(data).to.have.lengthOf(count);
	});

	let karaokeCurrentPlaylistID: string;
	let karaokePublicPlaylistID: string;

	it('Create a CURRENT and a PUBLIC playlist for a karaoke', async () => {
		const playlist_current = {
			name: 'karaoke_current_playlist',
			flag_visible: true,
			flag_current: true,
		};
		let data = await commandBackend(token, 'createPlaylist', playlist_current);
		karaokeCurrentPlaylistID = data.plaid;
		const playlist_public = {
			name: 'karaoke_public_playlist',
			flag_visible: true,
			flag_public: true,
		};
		data = await commandBackend(token, 'createPlaylist', playlist_public);
		karaokePublicPlaylistID = data.plaid;
	});

	it('First karaoke added to an empty playlist is set as playing', async () => {
		await commandBackend(token, 'addKaraToPlaylist', {
			kids: allKIDs.slice(0, 4),
			requestedby: 'Test',
			plaid: karaokeCurrentPlaylistID,
		});
		const data = await commandBackend(token, 'getPlaylistContents', { plaid: karaokeCurrentPlaylistID });
		expect(data.content).to.have.lengthOf(4);
		expect(data.content[0].flag_playing).to.be.true;
	});

	it('Add a karaoke right after the playing one', async () => {
		await commandBackend(token, 'addKaraToPlaylist', {
			kids: [allKIDs[4]],
			requestedby: 'Test',
			plaid: karaokeCurrentPlaylistID,
			pos: -1,
		});
		const data = await commandBackend(token, 'getPlaylistContents', { plaid: karaokeCurrentPlaylistID });
		expect(data.content[1].kid).to.be.equal(allKIDs[4]);
	});

	it('Move a karaoke right after the playing one', async () => {
		let data = await commandBackend(token, 'getPlaylistContents', { plaid: karaokeCurrentPlaylistID });
		const lastPLCID = data.content[data.content.length - 1].plcid;
		await commandBackend(token, 'editPLC', { plc_ids: [lastPLCID], pos: -1 });
		data = await commandBackend(token, 'getPlaylistContents', { plaid: karaokeCurrentPlaylistID });
		expect(data.content[1].plcid).to.be.equal(lastPLCID);
	});

	it('Shuffle current playlist without moving the karaokes already played', async () => {
		let data = await commandBackend(token, 'getPlaylistContents', { plaid: karaokeCurrentPlaylistID });
		const plcids = data.content.map((plc: DBPLC) => plc.plcid);
		await commandBackend(token, 'editPLC', { plc_ids: [plcids[2]], flag_playing: true });
		await commandBackend(token, 'shufflePlaylist', { plaid: karaokeCurrentPlaylistID, method: 'normal' });
		data = await commandBackend(token, 'getPlaylistContents', { plaid: karaokeCurrentPlaylistID });
		const shuffledPLCIDs = data.content.map((plc: DBPLC) => plc.plcid);
		expect(shuffledPLCIDs.slice(0, 3)).to.deep.equal(plcids.slice(0, 3));
		expect(shuffledPLCIDs).to.have.members(plcids);
		expect(data.content[2].flag_playing).to.be.true;
	});

	it('Shuffle playlist all songs', async () => {
		let data = await commandBackend(token, 'getPlaylistContents', { plaid: karaokeCurrentPlaylistID });
		const plcids = data.content.map((plc: DBPLC) => plc.plcid);
		for (const method of ['normal', 'smart', 'balance', 'upvotes']) {
			await commandBackend(token, 'shufflePlaylist', {
				plaid: karaokeCurrentPlaylistID,
				method,
				fullShuffle: true,
			});
			data = await commandBackend(token, 'getPlaylistContents', { plaid: karaokeCurrentPlaylistID });
			expect(data.content.map((plc: DBPLC) => plc.plcid)).to.have.members(plcids);
			expect(data.content.map((plc: DBPLC) => plc.pos)).to.deep.equal([1, 2, 3, 4, 5]);
		}
	});

	it('Shuffle a playlist with a playing song and update its time left', async () => {
		const playlist = await commandBackend(token, 'createPlaylist', { name: 'shuffled_playlist', flag_visible: true });
		await commandBackend(token, 'addKaraToPlaylist', {
			kids: allKIDs.slice(0, 4),
			requestedby: 'Test',
			plaid: playlist.plaid,
		});
		let data = await commandBackend(token, 'getPlaylistContents', { plaid: playlist.plaid });
		const playingPLCID = data.content[1].plcid;
		await commandBackend(token, 'editPLC', { plc_ids: [playingPLCID], flag_playing: true });
		let playingIndex = 1;
		// A shuffle can leave the playing song where it was
		for (let i = 0; i < 20 && playingIndex === 1; i++) {
			await commandBackend(token, 'shufflePlaylist', { plaid: playlist.plaid, method: 'normal' });
			data = await commandBackend(token, 'getPlaylistContents', { plaid: playlist.plaid });
			playingIndex = data.content.findIndex((plc: DBPLC) => plc.plcid === playingPLCID);
		}
		const info: DBPL = await commandBackend(token, 'getPlaylist', { plaid: playlist.plaid });
		await commandBackend(token, 'deletePlaylist', { plaid: playlist.plaid });
		const durations: number[] = data.content.map((plc: DBPLC) => plc.duration);
		const sum = (list: number[]) => list.reduce((total, duration) => total + duration, 0);
		expect(playingIndex).to.not.be.equal(1);
		expect(info.songs_played).to.be.equal(playingIndex);
		expect(info.time_played).to.be.equal(sum(durations.slice(0, playingIndex)));
		expect(info.time_left).to.be.at.least(sum(durations.slice(playingIndex)));
	});

	it('Shuffle playlist with an unknown method Error 400', async () => {
		const data = await commandBackend(
			token,
			'shufflePlaylist',
			{ plaid: karaokeCurrentPlaylistID, method: 'random' },
			true
		);
		expect(data.code).to.be.equal(400);
	});

	let reviewPLCID: number;

	it('Accept a karaoke from the public playlist', async () => {
		let data = await commandBackend(token, 'addKaraToPublicPlaylist', { kids: [allKIDs[5]] });
		reviewPLCID = data.plc.plcid;
		await commandBackend(token, 'editPLC', { plc_ids: [reviewPLCID], flag_accepted: true });
		data = await commandBackend(token, 'getPlaylistContents', { plaid: karaokePublicPlaylistID });
		const plc: DBPLC = data.content.find((plc: DBPLC) => plc.plcid === reviewPLCID);
		expect(plc.flag_accepted).to.be.true;
		expect(plc.flag_free).to.be.true;
		// An accepted karaoke is copied to the current playlist
		data = await commandBackend(token, 'getPlaylistContents', { plaid: karaokeCurrentPlaylistID });
		expect(data.content.map((plc: DBPLC) => plc.kid)).to.include(allKIDs[5]);
	});

	it('Refuse a karaoke from the public playlist', async () => {
		// A refused karaoke is removed from the current playlist in the background
		const removed = new Promise(resolve => {
			socket.on('playlistContentsUpdated', plaid => {
				if (plaid === karaokeCurrentPlaylistID) {
					socket.off('playlistContentsUpdated');
					resolve(true);
				}
			});
		});
		await commandBackend(token, 'editPLC', { plc_ids: [reviewPLCID], flag_refused: true });
		await removed;
		let data = await commandBackend(token, 'getPlaylistContents', { plaid: karaokePublicPlaylistID });
		const plc: DBPLC = data.content.find((plc: DBPLC) => plc.plcid === reviewPLCID);
		expect(plc.flag_refused).to.be.true;
		expect(plc.flag_accepted).to.be.false;
		data = await commandBackend(token, 'getPlaylistContents', { plaid: karaokeCurrentPlaylistID });
		expect(data.content.map((plc: DBPLC) => plc.kid)).to.not.include(allKIDs[5]);
	});

	it('Change the requester of an accepted karaoke in both playlists', async () => {
		await commandBackend(token, 'editPLC', { plc_ids: [reviewPLCID], flag_accepted: true });
		let data = await commandBackend(token, 'getPlaylistContents', { plaid: karaokeCurrentPlaylistID });
		const currentPLC: DBPLC = data.content.find((plc: DBPLC) => plc.kid === allKIDs[5]);
		await commandBackend(token, 'editPLC', { plc_ids: [currentPLC.plcid], nickname: 'Not an user' });
		data = await commandBackend(token, 'getPLC', { plc_id: reviewPLCID });
		expect(data.nickname).to.be.equal('Not an user');
		expect(data.username).to.be.equal('admin');
		await commandBackend(token, 'editPLC', { plc_ids: [reviewPLCID], nickname: 'さくら' });
		data = await commandBackend(token, 'getPLC', { plc_id: currentPLC.plcid });
		expect(data.nickname).to.be.equal('さくら');
	});

	it('Change the requester of several karaokes to a name without account', async () => {
		let data = await commandBackend(token, 'getPlaylistContents', { plaid: karaokeCurrentPlaylistID });
		const plcids = data.content.slice(0, 2).map((plc: DBPLC) => plc.plcid);
		await commandBackend(token, 'editPLC', { plc_ids: plcids, nickname: ' Still not an user ' });
		data = await commandBackend(token, 'getPlaylistContents', { plaid: karaokeCurrentPlaylistID });
		for (const plc of data.content.slice(0, 2)) {
			expect(plc.nickname).to.be.equal('Still not an user');
			expect(plc.username).to.be.equal('admin');
		}
		expect(data.content[2].username).to.be.equal('admintest');
	});

	it('Change the requester of a karaoke to an existing user', async () => {
		let data = await commandBackend(token, 'getPlaylistContents', { plaid: karaokeCurrentPlaylistID });
		const { nickname, plcid } = data.content[2];
		await commandBackend(token, 'editPLC', { plc_ids: [plcid], nickname: 'Also not an user' });
		data = await commandBackend(token, 'getPLC', { plc_id: plcid });
		expect(data.nickname).to.be.equal('Also not an user');
		await commandBackend(token, 'editPLC', { plc_ids: [plcid], username: 'adminTest' });
		data = await commandBackend(token, 'getPLC', { plc_id: plcid });
		expect(data.nickname).to.be.equal(nickname);
		expect(data.username).to.be.equal('admintest');
	});

	it('Change the requester to an unknown user Error 404', async () => {
		const data = await commandBackend(token, 'editPLC', { plc_ids: [reviewPLCID], username: 'really_not_an_user' }, true);
		expect(data.code).to.be.equal(404);
		expect(data.message.code).to.be.equal('UNKNOWN_USER');
	});

	it('Change the requester to an empty or too long name Error 400', async () => {
		for (const nickname of ['', '  ', 'a'.repeat(51)]) {
			const data = await commandBackend(token, 'editPLC', { plc_ids: [reviewPLCID], nickname }, true);
			expect(data.code).to.be.equal(400);
		}
	});

	it('Change the requester as a user or a guest Error 403', async () => {
		await commandBackend(token, 'updateSettings', { setting: { Frontend: { AllowCustomTemporaryGuests: true } } });
		const guest = await commandBackend(undefined, 'loginGuest', { name: 'A real guest' });
		await commandBackend(token, 'updateSettings', { setting: { Frontend: { AllowCustomTemporaryGuests: false } } });
		for (const notAdminToken of [await getToken('publicTest'), guest.token]) {
			const data = await commandBackend(
				notAdminToken,
				'editPLC',
				{ plc_ids: [reviewPLCID], nickname: 'Not an user' },
				true
			);
			expect(data.code).to.be.equal(403);
		}
		await commandBackend(token, 'deleteUser', { username: guest.username });
	});

	let quota: any;

	it('Change the requester and see if quotas are updated', async () => {
		const userToken = await getToken('publicTest');
		const settings = await commandBackend(token, 'getSettings');
		quota = settings.config.Karaoke.Quota;
		await commandBackend(token, 'updateSettings', { setting: { Karaoke: { Quota: { Type: 1, Songs: 1 } } } });
		// The song of the old requester does not count anymore
		let data = await commandBackend(userToken, 'addKaraToPublicPlaylist', { kids: [allKIDs[0]] });
		const PLCID = data.plc.plcid;
		await commandBackend(token, 'editPLC', { plc_ids: [PLCID], nickname: 'Not an user' });
		data = await commandBackend(userToken, 'addKaraToPublicPlaylist', { kids: [allKIDs[1]] });
		await commandBackend(token, 'editPLC', { plc_ids: [data.plc.plcid], nickname: 'Not an user' });
		// The song counts for the new requester
		await commandBackend(token, 'editPLC', { plc_ids: [PLCID], username: 'publicTest' });
		data = await commandBackend(userToken, 'addKaraToPublicPlaylist', { kids: [allKIDs[2]] }, true);
		expect(data.code).to.be.equal(429);
	});

	it('Remove quota after changing requesters', async () => {
		await commandBackend(token, 'updateSettings', { setting: { Karaoke: { Quota: quota } } });
	});

	it('Export and import a playlist with names without account', async () => {
		const playlist: PlaylistExport = await commandBackend(token, 'exportPlaylist', {
			plaid: karaokeCurrentPlaylistID,
		});
		expect(playlist.PlaylistContents[0].nickname).to.be.equal('Still not an user');
		playlist.PlaylistInformation = {
			...playlist.PlaylistInformation,
			plaid: randomUUID(),
			flag_current: false,
		};
		Object.assign(playlist.PlaylistContents[1], { username: 'nobody', nickname: 'さくら' });
		Object.assign(playlist.PlaylistContents[2], { username: 'publicTest', nickname: 'Old name' });
		Object.assign(playlist.PlaylistContents[3], { username: 'nobody', nickname: undefined });
		const imported = await commandBackend(token, 'importPlaylist', { playlist });
		const { content } = await commandBackend(token, 'getPlaylistContents', { plaid: imported.message.data.plaid });
		const users = await commandBackend(token, 'getUsers');
		const nicknameOf = (login: string) => users.find((u: any) => u.login === login).nickname;
		expect(content.slice(0, 4).map((plc: DBPLC) => [plc.username, plc.nickname])).to.deep.equal([
			['admin', 'Still not an user'],
			['admin', 'さくら'],
			['publictest', nicknameOf('publictest')],
			['admin', nicknameOf('admin')],
		]);
	});

	it('Add karaokes with custom nickname and with specific existing user', async () => {
		const { plaid } = await commandBackend(token, 'createPlaylist', { name: 'new_playlist', flag_visible: true });
		await commandBackend(token, 'addKaraToPlaylist', {
			plaid,
			kids: allKIDs.slice(0, 2),
			nickname: ' Not an user ',
		});
		await commandBackend(token, 'addKaraToPlaylist', { plaid, kids: [allKIDs[2]], username: 'publicTest' });
		await commandBackend(token, 'addKaraToPlaylist', { plaid, kids: [allKIDs[3]] });
		const { content } = await commandBackend(token, 'getPlaylistContents', { plaid });
		expect(content.map((plc: DBPLC) => plc.username)).to.deep.equal(['admin', 'admin', 'publictest', 'admintest']);
		expect(content.slice(0, 2).map((plc: DBPLC) => plc.nickname)).to.deep.equal(['Not an user', 'Not an user']);
		const data = await commandBackend(
			token,
			'addKaraToPlaylist',
			{ plaid, kids: [allKIDs[4]], username: 'really_not_an_user' },
			true
		);
		expect(data.code).to.be.equal(404);
		expect(data.message.code).to.be.equal('UNKNOWN_USER');
		await commandBackend(token, 'deletePlaylist', { plaid });
	});

	it('Hide and show a karaoke in a playlist', async () => {
		await commandBackend(token, 'editPLC', { plc_ids: [reviewPLCID], flag_visible: false });
		let data = await commandBackend(token, 'getPLC', { plc_id: reviewPLCID });
		expect(data.flag_visible).to.be.false;
		await commandBackend(token, 'editPLC', { plc_ids: [reviewPLCID], flag_visible: true });
		data = await commandBackend(token, 'getPLC', { plc_id: reviewPLCID });
		expect(data.flag_visible).to.be.true;
	});

	it('Edit karaoke from playlist : flag_playing to false Error 400', async () => {
		const data = await commandBackend(token, 'editPLC', { plc_ids: [reviewPLCID], flag_playing: false }, true);
		expect(data.code).to.be.equal(400);
		expect(data.message.code).to.be.equal('INVALID_DATA');
	});

	it('Edit karaoke from playlist : position of several karaokes Error 409', async () => {
		let data = await commandBackend(token, 'getPlaylistContents', { plaid: karaokeCurrentPlaylistID });
		const plcids = data.content.map((plc: DBPLC) => plc.plcid);
		data = await commandBackend(token, 'editPLC', { plc_ids: plcids.slice(0, 2), pos: 1 }, true);
		expect(data.code).to.be.equal(409);
		expect(data.message.code).to.be.equal('INVALID_DATA');
	});

	it('Edit an unknown karaoke from playlist Error 404', async () => {
		const data = await commandBackend(token, 'editPLC', { plc_ids: [99999999], flag_free: true }, true);
		expect(data.code).to.be.equal(404);
		expect(data.message.code).to.be.equal('UNKNOWN_PLAYLIST_ITEM');
	});

	it('Delete an unknown karaoke from playlist Error 404', async () => {
		const data = await commandBackend(token, 'deleteKaraFromPlaylist', { plc_ids: [99999999] }, true);
		expect(data.code).to.be.equal(404);
		expect(data.message.code).to.be.equal('UNKNOWN_PLAYLIST_ITEM');
	});

	it('Edit, shuffle, empty, export and delete an unknown playlist Error 404', async () => {
		const plaid = '0f82b7df-efa0-4018-adfd-7bd104f9bd51';
		for (const [command, body] of [
			['editPlaylist', { plaid, name: 'unknown_playlist' }],
			['shufflePlaylist', { plaid, method: 'normal' }],
			['emptyPlaylist', { plaid }],
			['exportPlaylist', { plaid }],
			['deletePlaylist', { plaid }],
		] as [string, any][]) {
			const data = await commandBackend(token, command, body, true);
			expect(data.code).to.be.equal(404);
			expect(data.message.code).to.be.equal('UNKNOWN_PLAYLIST');
		}
	});
});
