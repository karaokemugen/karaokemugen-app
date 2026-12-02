import { expect } from 'chai';

import { allKIDs, commandBackend, getToken } from './util/util.js';

describe('Downloads', () => {
	let token: string;
	before(async () => {
		token = await getToken();
	});

	it('Get download queue', async () => {
		const data = await commandBackend(token, 'getDownloads');
		expect(data).to.be.an('array');
	});

	it('Get download queue status', async () => {
		const data = await commandBackend(token, 'getDownloadQueueStatus');
		expect(data).to.be.a('string');
	});

	it('Pause download queue', async () => {
		await commandBackend(token, 'pauseDownloads');
		const data = await commandBackend(token, 'getDownloadQueueStatus');
		expect(data).to.be.equal('paused');
	});

	const download = {
		mediafile: 'test.mp4',
		name: 'Test download',
		size: 1000,
		repository: 'My Custom Songs',
		kid: allKIDs[0],
	};

	it('Add a download to the paused queue', async () => {
		const data = await commandBackend(token, 'addDownloads', { downloads: [download] });
		expect(data.code).to.be.equal('DOWNLOADS_QUEUED');
		expect(data.data).to.be.equal(1);
	});

	it('Add the same download again Error 409', async () => {
		const data = await commandBackend(token, 'addDownloads', { downloads: [download] }, true);
		expect(data.code).to.be.equal(409);
		expect(data.message.code).to.be.equal('DOWNLOADS_QUEUED_ALREADY_ADDED_ERROR');
	});

	it('Get download queue with a planned download', async () => {
		const data = await commandBackend(token, 'getDownloads');
		expect(data).to.have.lengthOf(1);
		expect(data[0].name).to.be.equal(download.name);
		expect(data[0].status).to.be.equal('DL_PLANNED');
	});

	it('Empty download queue', async () => {
		await commandBackend(token, 'deleteDownloads');
		const data = await commandBackend(token, 'getDownloads');
		expect(data).to.have.lengthOf(0);
	});
});
