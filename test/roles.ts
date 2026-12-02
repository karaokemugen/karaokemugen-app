import { expect } from 'chai';

import { commandBackend, getToken } from './util/util.js';

// One operator command from each controller
const operatorCommands = [
	'getBackgroundFiles',
	'getDownloads',
	'openLyricsFile',
	'findFilesToImport',
	'getInbox',
	'deleteKaras',
	'getLogs',
	'displayPlayerMessage',
	'createPlaylist',
	'getPlaylistsFromKMServer',
	'getGames',
	'getRepo',
	'getSessions',
	'getCriterias',
	'addTag',
	'deleteUser',
];

describe('Roles', () => {
	let token: string;
	before(async () => {
		token = await getToken('publicTest');
	});

	for (const command of operatorCommands) {
		it(`Users cannot use ${command}`, async () => {
			const data = await commandBackend(token, command, undefined, true);
			expect(data.code).to.be.equal(403);
			expect(data.message.code).to.be.equal('ADMIN_PLEASE');
		});
	}

	it('Use a command without a token Error 401', async () => {
		const data = await commandBackend(undefined, 'getPlaylists', undefined, true);
		expect(data.code).to.be.equal(401);
	});
});
