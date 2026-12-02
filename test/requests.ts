import { expect } from 'chai';

import { DBPLC } from '../src/lib/types/database/playlist.js';
import { allKIDs, commandBackend, getToken } from './util/util.js';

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
});
