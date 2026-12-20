import { expect } from 'chai';

import { DBKara } from '../src/lib/types/database/kara.js';
import { DBPLC } from '../src/lib/types/database/playlist.js';
import { DBPL } from '../src/types/database/playlist.js';
import { allKIDs, commandBackend, getToken, passwordAdmin, socket } from './util/util.js';

describe('Song requests', () => {
	let publicPlaylistID: string;
	let PLCID: number;
	let secondPLCID: number;
	let adminPLCID: number;
	let adminToken: string;
	let token: string;
	before(async () => {
		adminToken = await getToken();
		token = await getToken('publicTest');
	});

	it('Create a PUBLIC playlist', async () => {
		const playlist_public = {
			name: 'requests_public_playlist',
			flag_visible: true,
			flag_public: true,
			flag_current: false,
		};
		const data = await commandBackend(adminToken, 'createPlaylist', playlist_public);
		publicPlaylistID = data.plaid;
	});

	it('Add karaoke to public playlist as a user', async () => {
		const data = await commandBackend(token, 'addKaraToPublicPlaylist', { kids: [allKIDs[0]] });
		expect(data.plc.kid).to.be.equal(allKIDs[0]);
		expect(data.plc.username).to.be.equal('publictest');
		PLCID = data.plc.plcid;
	});

	it('Add the same karaoke again to see if it fails', async () => {
		const data = await commandBackend(token, 'addKaraToPublicPlaylist', { kids: [allKIDs[0]] }, true);
		expect(data.code).to.be.equal(409);
		expect(data.message.code).to.be.equal('PLAYLIST_MODE_ADD_SONG_ERROR_ALREADY_ADDED');
	});

	let quota: any;

	it('Set quota to one song and add a second karaoke Error 429', async () => {
		const settings = await commandBackend(adminToken, 'getSettings');
		quota = settings.config.Karaoke.Quota;
		await commandBackend(adminToken, 'updateSettings', { setting: { Karaoke: { Quota: { Type: 1, Songs: 1 } } } });
		const data = await commandBackend(token, 'addKaraToPublicPlaylist', { kids: [allKIDs[1]] }, true);
		expect(data.code).to.be.equal(429);
		expect(data.message.code).to.be.equal('PLAYLIST_MODE_ADD_SONG_ERROR_QUOTA_REACHED');
	});

	it('Free the first karaoke and add a second one', async () => {
		await commandBackend(adminToken, 'editPLC', { plc_ids: [PLCID], flag_free: true });
		const data = await commandBackend(token, 'addKaraToPublicPlaylist', { kids: [allKIDs[1]] });
		expect(data.plc.kid).to.be.equal(allKIDs[1]);
		secondPLCID = data.plc.plcid;
	});

	it('Remove quota', async () => {
		await commandBackend(adminToken, 'updateSettings', { setting: { Karaoke: { Quota: quota } } });
	});

	it('Delete a karaoke from another user Error 403', async () => {
		const added = await commandBackend(adminToken, 'addKaraToPublicPlaylist', { kids: [allKIDs[2]] });
		adminPLCID = added.plc.plcid;
		const data = await commandBackend(token, 'deleteKaraFromPlaylist', { plc_ids: [adminPLCID] }, true);
		expect(data.code).to.be.equal(403);
		expect(data.message.code).to.be.equal('CHECK_YOUR_PRIVILEGES');
	});

	it('Upvote a karaoke from another user', async () => {
		await commandBackend(token, 'votePLC', { plc_id: adminPLCID });
		const data = await commandBackend(token, 'getPlaylistContents', { plaid: publicPlaylistID });
		const plc: DBPLC = data.content.find((plc: DBPLC) => plc.plcid === adminPLCID);
		expect(plc.upvotes).to.be.equal(1);
		expect(plc.flag_upvoted).to.be.true;
	});

	it('Upvote the same karaoke again Error 403', async () => {
		const data = await commandBackend(token, 'votePLC', { plc_id: adminPLCID }, true);
		expect(data.code).to.be.equal(403);
		expect(data.message.code).to.be.equal('UPVOTE_ALREADY_DONE');
	});

	it('Delete own upvoted karaoke Error 403', async () => {
		await commandBackend(adminToken, 'votePLC', { plc_id: secondPLCID });
		const data = await commandBackend(token, 'deleteKaraFromPlaylist', { plc_ids: [secondPLCID] }, true);
		expect(data.code).to.be.equal(403);
		expect(data.message.code).to.be.equal('PL_DELETE_UPVOTED');
	});

	it('Delete own karaoke', async () => {
		await commandBackend(token, 'deleteKaraFromPlaylist', { plc_ids: [PLCID] });
		const data = await commandBackend(token, 'getPlaylistContents', { plaid: publicPlaylistID });
		expect(data.content.map((plc: DBPLC) => plc.plcid)).to.not.include(PLCID);
	});

	it('Upvote own karaoke Error 403', async () => {
		const data = await commandBackend(token, 'votePLC', { plc_id: secondPLCID }, true);
		expect(data.code).to.be.equal(403);
		expect(data.message.code).to.be.equal('UPVOTE_NO_SELF');
	});

	it('Add an unknown karaoke to public playlist Error 404', async () => {
		const data = await commandBackend(
			token,
			'addKaraToPublicPlaylist',
			{ kids: ['c28c8739-da02-49b4-889e-b15d1e9b2132'] },
			true
		);
		expect(data.code).to.be.equal(404);
		expect(data.message.code).to.be.equal('UNKNOWN_SONG');
	});

	it('List own incoming karaokes in public playlist', async () => {
		await commandBackend(adminToken, 'editPLC', { plc_ids: [adminPLCID], flag_playing: true });
		const added = await commandBackend(token, 'addKaraToPublicPlaylist', { kids: [allKIDs[4]] });
		const data = await commandBackend(token, 'getPlaylistContents', {
			plaid: publicPlaylistID,
			incomingSongs: true,
			filterByUser: 'publictest',
			from: 0,
			size: 400,
		});
		expect(data.content.map((plc: DBPLC) => plc.plcid)).to.deep.equal([added.plc.plcid]);
	});

	it('Get public playlist page by page', async () => {
		const all = await commandBackend(token, 'getPlaylistContents', { plaid: publicPlaylistID });
		expect(all.content).to.have.lengthOf(3);
		const data = await commandBackend(token, 'getPlaylistContents', { plaid: publicPlaylistID, from: 1, size: 1 });
		expect(data.content).to.have.lengthOf(1);
		expect(data.content[0].plcid).to.be.equal(all.content[1].plcid);
		expect(data.infos.count).to.be.equal(3);
	});

	let blacklistPlaylistID: string;
	let whitelistPlaylistID: string;

	function blacklistUpdated() {
		return new Promise(resolve => {
			socket.on('playlistContentsUpdated', plaid => {
				if (plaid === blacklistPlaylistID) {
					socket.off('playlistContentsUpdated');
					resolve(true);
				}
			});
		});
	}

	it('Blacklisted karaoke is hidden from the song list', async () => {
		const playlists = await commandBackend(adminToken, 'getPlaylists');
		blacklistPlaylistID = playlists.find((pl: DBPL) => pl.flag_blacklist).plaid;
		whitelistPlaylistID = playlists.find((pl: DBPL) => pl.flag_whitelist).plaid;
		const updated = blacklistUpdated();
		await commandBackend(adminToken, 'addCriterias', {
			criterias: [{ type: 1001, value: allKIDs[0], plaid: blacklistPlaylistID }],
		});
		await updated;
		let data = await commandBackend(token, 'getKaras', { q: `k:${allKIDs[0]}`, blacklist: true });
		expect(data.content).to.have.lengthOf(0);
		// The operator still finds it
		data = await commandBackend(adminToken, 'getKaras', { q: `k:${allKIDs[0]}` });
		expect(data.content).to.have.lengthOf(1);
	});

	it('Add a blacklisted karaoke to public playlist Error 451', async () => {
		const data = await commandBackend(token, 'addKaraToPublicPlaylist', { kids: [allKIDs[0]] }, true);
		expect(data.code).to.be.equal(451);
		expect(data.message.code).to.be.equal('PLAYLIST_MODE_ADD_SONG_ERROR_BLACKLISTED');
	});

	let whitelistPLCID: number;

	it('Add a blacklisted karaoke after it was whitelisted', async () => {
		const added = await commandBackend(adminToken, 'addKaraToPlaylist', {
			kids: [allKIDs[0]],
			requestedby: 'Test',
			plaid: whitelistPlaylistID,
		});
		whitelistPLCID = added.plc.plcid;
		const data = await commandBackend(token, 'addKaraToPublicPlaylist', { kids: [allKIDs[0]] });
		expect(data.plc.kid).to.be.equal(allKIDs[0]);
	});

	it('Remove the karaoke from blacklist and whitelist', async () => {
		await commandBackend(adminToken, 'deleteKaraFromPlaylist', { plc_ids: [whitelistPLCID] });
		const updated = blacklistUpdated();
		await commandBackend(adminToken, 'removeCriterias', {
			criterias: [{ type: 1001, value: allKIDs[0], plaid: blacklistPlaylistID }],
		});
		await updated;
	});

	it('Add a karaoke already added by another user Error 409', async () => {
		await commandBackend(adminToken, 'createUser', { login: 'publicTest2', password: passwordAdmin, role: 'user' });
		const secondToken = await getToken('publicTest2');
		const data = await commandBackend(secondToken, 'addKaraToPublicPlaylist', { kids: [allKIDs[1]] }, true);
		expect(data.code).to.be.equal(409);
		expect(data.message.code).to.be.equal('PLAYLIST_MODE_ADD_SONG_ERROR_ALREADY_ADDED');
	});

	it('Add a karaoke already added by another user when duplicates are allowed', async () => {
		await commandBackend(adminToken, 'updateSettings', {
			setting: { Playlist: { AllowPublicDuplicates: 'allowed' } },
		});
		const secondToken = await getToken('publicTest2');
		let data = await commandBackend(secondToken, 'addKaraToPublicPlaylist', { kids: [allKIDs[1]] });
		expect(data.plc.username).to.be.equal('publictest2');
		// The same user cannot add it twice
		data = await commandBackend(secondToken, 'addKaraToPublicPlaylist', { kids: [allKIDs[1]] }, true);
		expect(data.code).to.be.equal(409);
		await commandBackend(adminToken, 'updateSettings', {
			setting: { Playlist: { AllowPublicDuplicates: 'upvotes' } },
		});
		await commandBackend(adminToken, 'deleteUser', { username: 'publicTest2' });
	});

	it('Karaokes added by users are hidden when mystery songs are enabled', async () => {
		await commandBackend(adminToken, 'updateSettings', {
			setting: { Playlist: { MysterySongs: { AddedSongVisibilityPublic: false } } },
		});
		const data = await commandBackend(token, 'addKaraToPublicPlaylist', { kids: [allKIDs[5]] });
		expect(data.plc.flag_visible).to.be.false;
		await commandBackend(adminToken, 'updateSettings', {
			setting: { Playlist: { MysterySongs: { AddedSongVisibilityPublic: true } } },
		});
	});

	it('View a hidden playlist as an user Error 404', async () => {
		const playlist = await commandBackend(adminToken, 'createPlaylist', {
			name: 'requests_hidden_playlist',
			flag_visible: false,
		});
		for (const command of ['getPlaylist', 'getPlaylistContents', 'getPlaylistContentsMicro']) {
			const data = await commandBackend(token, command, { plaid: playlist.plaid }, true);
			expect(data.code).to.be.equal(404);
			expect(data.message.code).to.be.equal('UNKNOWN_PLAYLIST');
		}
		const playlists = await commandBackend(token, 'getPlaylists');
		expect(playlists.map((pl: DBPL) => pl.plaid)).to.not.include(playlist.plaid);
	});

	it('Get most requested songs', async () => {
		await commandBackend(adminToken, 'createPlaylist', {
			name: 'requests_ranking_playlist',
			flag_visible: true,
			flag_public: true,
			flag_current: false,
		});
		await commandBackend(token, 'addKaraToPublicPlaylist', { kids: [allKIDs[0]] });
		const requested = [allKIDs[0], allKIDs[1]]; // Requests should be three times and two times
		let data = await commandBackend(adminToken, 'getKaras', { order: 'requestedLocal', ignoreCollections: true });
		let kids = data.content.map((k: DBKara) => k.kid);
		expect(kids.filter((kid: string) => requested.includes(kid))).to.deep.equal(requested);
		expect(kids).to.not.include(allKIDs[4]); // Requested only once. The most requested list starts from at least two requests
		data = await commandBackend(adminToken, 'getKaras', {
			order: 'requestedLocal',
			direction: 'asc',
			ignoreCollections: true,
		});
		kids = data.content.map((k: DBKara) => k.kid).filter((kid: string) => requested.includes(kid));
		expect(kids).to.deep.equal([allKIDs[1], allKIDs[0]]);
	});
});
