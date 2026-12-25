import { promises as fs } from 'fs';
import { basename, isAbsolute, relative, resolve, sep } from 'path';
import { blockDevices } from 'systeminformation';
import { promisify } from 'util';
import zlib from 'zlib';

import { resolvedPath } from '../lib/utils/config.js';
import { isMediaFile } from '../lib/utils/files.js';
import logger from '../lib/utils/logger.js';
import { KMFileType, UploadedFile } from '../types/files.js';
import { getState } from './state.js';

const service = 'Files';

export async function decompressGzip(file: string) {
	const unzip = promisify(zlib.unzip);
	const buf = await fs.readFile(file);
	const fileData = await unzip(buf);
	await fs.writeFile(file.replace(/\.gz$/, ''), fileData, 'utf-8');
}

export function detectKMFileTypes(data: any): KMFileType {
	return data?.header?.description || data?.Header?.description;
}

export function pathIsContainedInAnother(p1: string, p2: string) {
	if (!isAbsolute(p1) || !isAbsolute(p2)) throw new Error('One of the paths is not absolute.');
	const rel = relative(p2, p1);
	return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

export async function getFreeSpace(path: string): Promise<number | null> {
	try {
		const { bavail, bsize } = await fs.statfs(path);
		return bavail * bsize;
	} catch (err) {
		logger.warn(`Unable to get free space of ${path}`, { service, obj: err });
		return null;
	}
}

export async function browseFs(dir: string, onlyMedias: boolean) {
	const directory = await fs.readdir(dir, {
		encoding: 'utf8',
		withFileTypes: true,
	});
	let list = directory.map(e => {
		return {
			name: e.name,
			isDirectory: e.isDirectory(),
		};
	});
	if (onlyMedias) list = list.filter(f => isMediaFile(f.name));
	const drives = getState().os === 'win32' ? await blockDevices() : null;
	const fullPath = resolve(dir).replace(/\/$/g, '');
	return {
		contents: list,
		drives,
		fullPath,
	};
}

export function resolveUploadedFileToTempPath(avatar: UploadedFile): UploadedFile {
	return { ...avatar, path: resolve(resolvedPath('Temp'), basename(avatar.path)) };
}