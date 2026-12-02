import { expect } from 'chai';

import { uuidRegexp } from '../src/lib/utils/constants.js';
import { DBStatsApp } from '../src/types/database/database.js';
import { allKIDs, commandBackend, getToken, setConfig } from './util/util.js';

describe('Main', () => {
	let token: string;
	before(async () => {
		token = await getToken();
	});
	it('Get settings', async () => {
		const data = await commandBackend(token, 'getSettings');
		expect(data).to.have.property('config');
		expect(data).to.have.property('state');
		expect(data).to.have.property('version');
		expect(data.state.appPath).to.be.a('string');
		expect(data.state.currentPlaid).to.be.a('string').and.match(uuidRegexp);
		expect(data.state.dataPath).to.be.a('string');
		expect(data.state.environment).to.satisfy((e: any) => e === undefined || typeof e === 'string');
		expect(data.state.os).to.be.a('string');
		expect(data.state.publicPlaid).to.be.a('string').and.match(uuidRegexp);
		expect(data.state.sentryTest).to.satisfy((e: any) => e === undefined || typeof e === 'boolean');
		expect(data.state.supportedLyrics).to.be.a('array');
		expect(data.state.supportedMedias).to.be.a('array');
		expect(data.config.System.FrontendPort).to.be.equal(1337);
		setConfig(data.config);
	});

	it('Get statistics', async () => {
		const data = await commandBackend(token, 'getStats');
		const stats: DBStatsApp = data;
		expect(stats.authors).to.be.a('number').and.at.least(0);
		expect(stats.creators).to.be.a('number').and.at.least(0);
		expect(stats.duration).to.be.a('number').and.at.least(0);
		expect(stats.karas).to.be.a('number').and.at.least(0);
		expect(stats.authors).to.be.a('number').and.at.least(0);
		expect(stats.languages).to.be.a('number').and.at.least(0);
		expect(stats.played).to.be.a('number').and.at.least(0);
		expect(stats.playlists).to.be.a('number').and.at.least(0);
		expect(stats.series).to.be.a('number').and.at.least(0);
		expect(stats.singers).to.be.a('number').and.at.least(0);
		expect(stats.songwriters).to.be.a('number').and.at.least(0);
		expect(stats.tags).to.be.a('number').and.at.least(0);
		expect(stats.mediasize).to.be.a('number').and.at.least(0);
	});

	it('Test catchphrases', async () => {
		const data = await commandBackend(token, 'getCatchphrase');
		expect(data).to.be.a('string');
	});

	it('Test logs', async () => {
		const data = await commandBackend(token, 'getLogs', { level: 'debug' });
		const levels = ['info', 'debug', 'error', 'warn'];
		for (const log of data) {
			expect(log.timestamp).to.be.a('string');
			if (log.service) expect(log.service).to.be.a('string');
			expect(log.message).to.be.a('string');
			expect(levels).to.include(log.level);
		}
	});

	it('Use FS API to query /', async () => {
		const data = await commandBackend(token, 'getFS', { path: '/' });
		for (const path of data.contents) {
			expect(path.isDirectory).to.be.a('boolean');
			expect(path.name).to.be.a('string');
		}
		expect(data.fullPath).to.be.a('string');
	});

	it('Get frontend migrations', async () => {
		const data = await commandBackend(token, 'getMigrationsFrontend');
		expect(data.length).to.be.at.least(1);
		for (const mig of data) {
			expect(mig.name).to.be.a('string');
			expect(mig.flag_done).to.be.a('boolean');
		}
	});

	it('Edit a frontend migration', async () => {
		let data = await commandBackend(token, 'getMigrationsFrontend');
		const mig = { name: data[0].name, flag_done: !data[0].flag_done };
		await commandBackend(token, 'setMigrationsFrontend', { mig });
		data = await commandBackend(token, 'getMigrationsFrontend');
		expect(data.find((m: any) => m.name === mig.name).flag_done).to.be.equal(mig.flag_done);
	});

	it('Get versions', async () => {
		const data = await commandBackend(token, 'getElectronVersions');
		expect(data.electron).to.be.a('string');
		expect(data.node).to.be.a('string');
	});

	it('Get displays', async () => {
		const data = await commandBackend(token, 'getDisplays');
		expect(data).to.be.an('array');
	});

	it('Get remote access status', async () => {
		const data = await commandBackend(token, 'getRemoteData');
		expect(data.active).to.be.a('boolean');
	});

	it('Backup settings', async () => {
		const data = await commandBackend(token, 'backupSettings');
		expect(data.code).to.be.equal(200);
	});

	it('Put interface in closed mode and test an API', async () => {
		await commandBackend(token, 'updateSettings', { setting: { Frontend: { Mode: 0 } } });
		const publicToken = await getToken('publicTest');
		const data = await commandBackend(publicToken, 'getKara', { kid: allKIDs[0] }, true);
		expect(data.code).to.be.equal(503);
	});
	it('Put interface in limited mode and add a karaoke Error 503', async () => {
		await commandBackend(token, 'updateSettings', { setting: { Frontend: { Mode: 1 } } });
		const publicToken = await getToken('publicTest');
		// Songs can still be viewed
		const kara = await commandBackend(publicToken, 'getKara', { kid: allKIDs[0] });
		expect(kara.kid).to.be.equal(allKIDs[0]);
		const data = await commandBackend(publicToken, 'addKaraToPublicPlaylist', { kids: [allKIDs[0]] }, true);
		expect(data.code).to.be.equal(503);
		expect(data.message.code).to.be.equal('WEBAPPMODE_CLOSED_API_MESSAGE');
	});
	it('Return interface to open mode', async () => {
		const data = { setting: { Frontend: { Mode: 2 } } };
		await commandBackend(token, 'updateSettings', data);
	});
});
