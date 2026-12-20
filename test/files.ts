import { expect } from 'chai';

import { baseURL, commandBackend, getToken, passwordAdmin } from './util/util.js';

const testUser = 'UploadTest';
const testGuest = 'UploadGuest';
const userUploadMaxSize = 10 * 1024 * 1024;
const png = Buffer.from( // Smallest valid png
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
	'base64'
);

function upload(token: string, content: Buffer<ArrayBuffer>, name: string, type: string) {
	const form = new FormData();
	form.append('file', new Blob([content], { type }), name);
	return fetch(`${baseURL}/api/importFile`, { method: 'POST', body: form, headers: { authorization: token } });
}

describe('File uploads', () => {
	let adminToken: string;
	let userToken: string;
	let guestToken: string;
	before(async () => {
		adminToken = await getToken();
		await commandBackend(undefined, 'createUser', { login: testUser, password: passwordAdmin });
		userToken = await getToken(testUser);
		await commandBackend(adminToken, 'updateSettings', { setting: { Frontend: { AllowCustomTemporaryGuests: true } } });
		guestToken = (await commandBackend(undefined, 'loginGuest', { name: testGuest })).token;
	});
	after(async () => {
		await commandBackend(adminToken, 'deleteUser', { username: testUser });
		await commandBackend(adminToken, 'deleteUser', { username: testGuest });
		await commandBackend(adminToken, 'updateSettings', { setting: { Frontend: { AllowCustomTemporaryGuests: false } } });
	});

	it('Users can upload a picture (http importFile)', async () => {
		const res = await upload(userToken, png, 'avatar.png', 'image/png');
		expect(res.status).to.be.equal(200);
		const file = await res.json();
		expect(file.filename).to.be.a('string').and.match(/\.png$/);
		expect(file.size).to.be.equal(png.length);
	});

	it('Users can upload a picture (websocket commandBackend)', async () => {
		const data = await commandBackend(userToken, 'importFile', { extension: 'jpg', buffer: png });
		expect(data.filename).to.be.a('string').and.match(/\.jpg$/);
	});

	it('Users cannot upload a picture bigger than 10 MB', async () => {
		const res = await upload(userToken, Buffer.alloc(userUploadMaxSize + 1), 'big.png', 'image/png');
		expect(res.status).to.be.equal(413);
	});

	it('Operators can upload files bigger than 10 MB', async () => {
			const res = await upload(adminToken, Buffer.alloc(userUploadMaxSize + 1), 'media.mp4', 'video/mp4');
			expect(res.status).to.be.equal(200); 
	});

	it('Guests cannot upload files', async () => {
		const res = await upload(guestToken, png, 'avatar.png', 'image/png');
		expect(res.status).to.be.equal(403);
		const data = await commandBackend(guestToken, 'importFile', { extension: 'jpg', buffer: png }, true);
		expect(data.code).to.be.equal(403);
	});
});
