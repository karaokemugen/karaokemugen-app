import { expect } from 'chai';
import { randomUUID } from 'crypto';

import { DBKara } from '../src/lib/types/database/kara.js';
import { KaraFileV4 } from '../src/lib/types/kara.js';
import { allKIDs, commandBackend, getToken, socket, testKara } from './util/util.js';

const freTag = 'fd8072b7-4d9b-45d4-8f5b-a931a830edef~5';

describe('Karas information', () => {
	let token: string;
	before(async () => {
		token = await getToken();
	});

	it('Get a random karaoke ID', async () => {
		const data = await commandBackend(token, 'getKaras', { random: 1 });
		expect(data.content).to.have.lengthOf(1);
		//Uncomment when we'll have our own test repo
		//expect(data.content[0].kid).to.be.oneOf(allKIDs);
	});

	it('Get all french songs', async () => {
		const data = await commandBackend(token, 'getKaras', { q: `t:${freTag}` });
		for (const kara of data.content) {
			expect(kara.tid).to.include(freTag);
		}
	});

	it('Get songs from 2004', async () => {
		const data = await commandBackend(token, 'getKaras', { q: 'y:2004' });
		for (const kara of data.content) {
			expect(kara.year).to.be.equal(2004);
		}
	});

	it('Get songs from 2004 AND french', async () => {
		const data = await commandBackend(token, 'getKaras', { q: `y:2004!t:${freTag}` });
		for (const kara of data.content) {
			expect(kara.year).to.be.equal(2004);
			expect(kara.tid).to.include(freTag);
		}
	});

	it('Get songs up to a duration', async () => {
		const kara = await commandBackend(token, 'getKara', { kid: allKIDs[0] });
		const data = await commandBackend(token, 'getKaras', { q: `durS:${kara.duration}`, size: 100 });
		expect(data.content.length).to.be.at.least(1);
		for (const k of data.content) {
			expect(k.duration).to.be.at.most(kara.duration);
		}
	});

	it('Get songs from a duration', async () => {
		const kara = await commandBackend(token, 'getKara', { kid: allKIDs[0] });
		const data = await commandBackend(token, 'getKaras', { q: `durL:${kara.duration}`, size: 100 });
		expect(data.content.length).to.be.at.least(1);
		for (const k of data.content) {
			expect(k.duration).to.be.at.least(kara.duration);
		}
	});

	it('Get songs in most recent order', async () => {
		const data = await commandBackend(token, 'getKaras', { order: 'recent', size: 400 });
		const dateList = data.content.map((k: DBKara) => k.created_at);
		const dateList2 = [].concat(dateList);
		dateList2.sort();
		expect(JSON.stringify(dateList)).to.be.equal(JSON.stringify(dateList2.reverse()));
	});

	it('Get complete list of karaokes with Dragon Ball in their name', async () => {
		const data = await commandBackend(token, 'getKaras', { filter: 'Dragon Ball' });
		// This is made so if we ever run tests on a full database, it'll work.
		for (const kara of data.content) {
			if (kara.series?.length > 0) expect(kara.series[0].name).to.include('Dragon').and.include('Ball');
			testKara(kara, { tagDetails: 'short', kara: true });
		}
	});

	it('Get complete list of karaokes (pagination test)', async () => {
		const data = await commandBackend(token, 'getKaras', { size: 10 });
		expect(data.content).to.have.lengthOf(10);		
	});

	it('Get complete list of PARENTS ONLY karaokes', async () => {
		const data = await commandBackend(token, 'getKaras', { parentsOnly: true, size: 10 });
		expect(data.content).to.have.lengthOf(10);
		for (const kara of data.content) {
			expect(kara.parents).to.have.lengthOf(0);
		}
	});

	it('Get song info from database', async () => {
		const data = await commandBackend(token, 'getKara', { kid: allKIDs[0] });
		expect(data.kid).to.be.equal(allKIDs[0]);
		testKara(data, { tagDetails: 'full', kara: true });
	});

	it('Get song lyrics', async () => {
		const data = await commandBackend(token, 'getKaraLyrics', { kid: allKIDs[0] });
		expect(data.length).to.be.at.least(1);
	});

	it('Get year list', async () => {
		const data = await commandBackend(token, 'getYears');
		expect(data.content.length).to.be.at.least(1);
		for (const year of data.content) {
			expect(year.year).to.be.not.NaN;
			expect(year.karacount).to.be.not.NaN;
		}
	});

	it('Get collections', async () => {
		const data = await commandBackend(token, 'getCollections');
		expect(data.availableCollections).to.be.an('array');
		for (const collection of data.availableCollections) {
			expect(collection.types).to.include(16);
		}
		expect(data.defaults).to.be.an('object');
	});

	let newKara: KaraFileV4;

	it('Create a song', async () => {
		const kara = await commandBackend(token, 'getKara', { kid: allKIDs[0] });
		const buffer = Buffer.from('test'); // File content won't be checked
		const upload = await commandBackend(token, 'importFile', { extension: 'mp4', buffer });
		newKara = {
			header: {
				version: 4,
				description: 'Karaoke Mugen Karaoke Data File',
			},
			medias: [
				{
					version: 'Default',
					filename: upload.filename,
					loudnorm: '',
					duration: 30,
					filesize: buffer.length,
					default: true,
					lyrics: [],
				},
			],
			data: {
				kid: randomUUID(),
				repository: 'My Custom Songs',
				titles: { eng: 'Test song' },
				titles_default_language: 'eng',
				year: 2024,
				tags: {
					langs: [kara.langs[0].tid],
					songtypes: [kara.songtypes[0].tid],
				},
				created_at: new Date().toISOString(),
				modified_at: new Date().toISOString(),
				ignoreHooks: false,
			},
			meta: {},
		};
		const data = await commandBackend(token, 'createKara', { kara: newKara });
		expect(data.code).to.be.equal(200);
		const created = await commandBackend(token, 'getKara', { kid: newKara.data.kid });
		expect(created.titles.eng).to.be.equal('Test song');
		expect(created.year).to.be.equal(2024);
		expect(created.repository).to.be.equal('My Custom Songs');
		expect(created.langs[0].tid).to.be.equal(kara.langs[0].tid);
		newKara.medias[0].filename = created.mediafile;
	});

	it('Edit a song', async () => {
		newKara.data.titles.eng = 'Test song edited';
		newKara.data.year = 2025;
		const data = await commandBackend(token, 'editKara', { kara: newKara });
		expect(data.code).to.be.equal(200);
		const edited = await commandBackend(token, 'getKara', { kid: newKara.data.kid });
		expect(edited.titles.eng).to.be.equal('Test song edited');
		expect(edited.year).to.be.equal(2025);
	});

	it('Validate the metadata of a song', async () => {
		const valid = await commandBackend(token, 'validateKara', { kara: newKara });
		expect(valid).to.be.deep.equal({ errors: [], warnings: [] });
		const kara = { ...newKara, data: { ...newKara.data, from_display_type: 'singers' } };
		const invalid = await commandBackend(token, 'validateKara', { kara });
		expect(invalid.errors).to.have.lengthOf(1);
		expect(invalid.errors[0]).to.include('display type without any tags');
	});

	it('Batch edit the songs of a playlist', async () => {
		const kara = await commandBackend(token, 'getKara', { kid: allKIDs[0] });
		const playlist = await commandBackend(token, 'createPlaylist', {
			name: 'batch_edit_playlist',
			flag_visible: true,
		});
		await commandBackend(token, 'addKaraToPlaylist', {
			kids: [newKara.data.kid],
			requestedby: 'Test',
			plaid: playlist.plaid,
		});
		// Wait for async success notification
		const edited = new Promise(resolve => {
			socket.on('operatorNotificationInfo', message => {
				if (message.code === 'NOTIFICATION.OPERATOR.INFO.BATCH_EDIT_COMPLETE') {
					socket.off('operatorNotificationInfo');
					resolve(true);
				}
			});
		});
		await commandBackend(token, 'editKaras', {
			plaid: playlist.plaid,
			action: 'addTag',
			id: kara.singers[0].tid,
			type: 2,
		});
		await edited;
		const data = await commandBackend(token, 'getKara', { kid: newKara.data.kid });
		expect(data.singers[0].tid).to.be.equal(kara.singers[0].tid);
		await commandBackend(token, 'deletePlaylist', { plaid: playlist.plaid });
	});

	it('Delete a song', async () => {
		const data = await commandBackend(token, 'deleteKaras', { kids: [newKara.data.kid] });
		expect(data.code).to.be.equal(200);
		const karas = await commandBackend(token, 'getKaras', { q: `k:${newKara.data.kid}` });
		expect(karas.content).to.have.lengthOf(0);
	});
});
