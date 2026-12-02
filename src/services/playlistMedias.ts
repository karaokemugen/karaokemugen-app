import { promises as fs } from 'fs';
import { remove } from 'fs-extra';
import { cloneDeep, sample, uniqBy } from 'lodash';
import { basename, resolve } from 'path';
import prettyBytes from 'pretty-bytes';
import z from 'zod';

import { PlaylistMedia, PlaylistMediaFile, PlaylistMedias, PlaylistMediaType } from '../lib/types/playlistMedias.js';
import { getConfig } from '../lib/utils/config.js';
import { downloadFiles } from '../lib/utils/downloader.js';
import { asyncCheckOrMkdir, isMediaFile } from '../lib/utils/files.js';
import HTTP, { fixedEncodeURIComponent } from '../lib/utils/http.js';
import logger from '../lib/utils/logger.js';
import Task from '../lib/utils/taskManager.js';
import { check, zNonEmptyString } from '../lib/utils/validators.js';
import { editConfig, resolvedMediaPath } from '../utils/config.js';
import { getRepo, getRepos } from './repo.js';

const service = 'PlaylistMedias';

export const medias: PlaylistMedias = {
	Intros: [],
	Outros: [],
	Encores: [],
	Jingles: [],
	Sponsors: [],
};

const currentMedias: Partial<PlaylistMedias> = {};

export async function buildAllMediasList() {
	for (const type of Object.keys(medias)) {
		await buildMediasList(type as PlaylistMediaType);
		// Failure is non-fatal
	}
}

export async function updatePlaylistMedias() {
	const updates = getConfig().Online.Updates.Medias;
	const task = new Task({
		text: 'UPDATING_PLMEDIAS',
	});
	const repos = getRepos().filter(r => r.Online && r.Enabled);
	for (const repo of repos) {
		for (const type of Object.keys(updates)) {
			task.update({
				subtext: type,
			});
			if (updates[type]) await updateMediasHTTP(type as PlaylistMediaType, repo.Name, task).catch(() => {});
			// Failure is non-fatal
		}
	}
	task.end();
}

async function listRemoteMedias(type: PlaylistMediaType, repoName: string): Promise<PlaylistMediaFile[]> {
	try {
		const repo = getRepo(repoName);
		const res = await HTTP.get(`${repo.Secure ? 'https' : 'http'}://${repo.Name}/api/playlistMedias/${type}`);
		check(res.data, z.array(
			z.object({
				basename: zNonEmptyString.refine(name => basename(name) === name && name !== '.' && name !== '..', {
					message: 'must be a plain file name',
				}),
				size: z.coerce.number().int().min(0),
			}).loose()
		));
		return res.data as PlaylistMediaFile[];
	} catch (err) {
		logger.warn(`Unable to fetch ${repoName} playlist medias ${type} list : ${err}`, { service, obj: err });
	}
}

async function listLocalFiles(dir: string): Promise<PlaylistMediaFile[]> {
	const localFiles = await fs.readdir(dir);
	const files = [];
	for (const file of localFiles) {
		const fstat = await fs.stat(resolve(dir, file));
		files.push({
			basename: file,
			size: fstat.size,
		});
	}
	return files;
}

async function removeFiles(files: string[], dir: string) {
	for (const file of files) {
		await remove(resolve(dir, file));
		logger.info(`Removed : ${file}`, { service });
	}
}

export async function updateMediasHTTP(type: PlaylistMediaType, repoName: string, task: Task) {
	try {
		const remoteFiles = await listRemoteMedias(type, repoName);
		// Unable to fetch remote playlist medias list, we stop now
		if (!remoteFiles) return;
		const localDir = resolve(resolvedMediaPath(type)[0], repoName);
		await asyncCheckOrMkdir(localDir);
		// Setting additional path if it doesn't exist in config (but it should if you used the defaults)
		const conf = getConfig();
		const slash = process.platform === 'win32' ? '\\' : '/';
		if (!conf.System.MediaPath[type].includes(`${conf.System.MediaPath[type][0] + slash}${repoName}`)) {
			conf.System.MediaPath[type].push(`${conf.System.MediaPath[type][0] + slash}${repoName}`);
			const configPart: any = {};
			configPart.System = { MediaPath: {} };
			configPart.System.MediaPath[type] = conf.System.MediaPath[type];
			editConfig(configPart);
		}
		const localFiles = await listLocalFiles(localDir);
		const removedFiles: PlaylistMediaFile[] = [];
		const addedFiles: PlaylistMediaFile[] = [];
		const updatedFiles: PlaylistMediaFile[] = [];
		for (const remoteFile of remoteFiles) {
			const filePresent = localFiles.some(localFile => {
				if (localFile.basename === remoteFile.basename) {
					if (localFile.size !== remoteFile.size) updatedFiles.push(remoteFile);
					return true;
				}
				return false;
			});
			if (!filePresent) addedFiles.push(remoteFile);
		}
		for (const localFile of localFiles) {
			const filePresent = remoteFiles.some(remoteFile => {
				return localFile.basename === remoteFile.basename;
			});
			if (!filePresent) removedFiles.push(localFile);
		}
		// Remove files to update to start over their download
		for (const file of updatedFiles) {
			await remove(resolve(localDir, file.basename));
		}
		const filesToDownload = addedFiles.concat(updatedFiles);
		if (removedFiles.length > 0) {
			await removeFiles(
				removedFiles.map(f => f.basename),
				localDir
			);
		}
		if (filesToDownload.length > 0) {
			filesToDownload.sort((a, b) => {
				return a.basename > b.basename ? 1 : b.basename > a.basename ? -1 : 0;
			});
			let bytesToDownload = 0;
			for (const file of filesToDownload) {
				bytesToDownload += file.size;
			}
			logger.info(
				`Downloading ${filesToDownload.length} new/updated ${type} medias (size : ${prettyBytes(
					bytesToDownload
				)})`,
				{ service }
			);
			await downloadMedias(filesToDownload, localDir, type, repoName, task);
			logger.info(`Update for ${type} done`, { service });
		}
	} catch (err) {
		logger.warn(`Failed to update ${type} medias`, { service, obj: err });
	}
}

async function downloadMedias(
	files: PlaylistMediaFile[],
	dir: string,
	type: PlaylistMediaType,
	repoName: string,
	task: Task
) {
	const repo = getRepo(repoName);
	const list = files.map(file => {
		return {
			filename: resolve(dir, file.basename),
			url: `${repo.Secure ? 'https' : 'http'}://${repo.Name}/playlistMedias/${type}/${fixedEncodeURIComponent(file.basename)}`,
			size: file.size,
		};
	});
	const fileErrors = await downloadFiles(list, task);
	if (fileErrors.length > 0) {
		throw `Error downloading these medias: ${fileErrors.map(err => basename(err)).toString()}`;
	}
	task.end();
}

export async function buildMediasList(type: PlaylistMediaType) {
	medias[type] = [];
	for (const resolvedPath of resolvedMediaPath(type)) {
		const files = [];
		// Playlist medias like jingles can either be in app/jingles or for each repository in app/jingles/repo-name
		for (const resolvedPathWithRepo of [resolvedPath, ...getRepos().map(repo => resolve(resolvedPath, repo.Name))]) {
			let dirFiles = [];
			try {
				dirFiles = await fs.readdir(resolvedPathWithRepo);
			} catch (err) {
				// Unable to read the repo's subfolder in that particular media type. It's okay, it doesn't have to exist.
			}
			for (const file of dirFiles) {
				const fullFilePath = resolve(resolvedPathWithRepo, file);
				if (isMediaFile(file)) {
					files.push({
						type,
						filename: fullFilePath,
						series: file.split(' - ')[0],
					});
				}
			}
		}		
		medias[type] = uniqBy(medias[type].concat(files), 'filename');
	}
	currentMedias[type] = cloneDeep(medias[type]);
}

export function getSingleMedia(type: PlaylistMediaType): PlaylistMedia | null {
	// If no medias exist, return null.
	if (!medias[type] || medias[type]?.length === 0) {
		return null;
	}
	if (currentMedias[type]?.length === 0) {
		// If our current files list is empty after the previous removal
		// Fill it again with the original list.
		currentMedias[type] = cloneDeep(medias[type]);
	}
	// Pick a media from a random series
	let media: PlaylistMedia | null = null;
	media = sample(currentMedias[type]);
	// Let's remove the series of the jingle we just selected so it won't be picked again next time.
	try {
		currentMedias[type] = currentMedias[type].filter(m => m.series !== media.series);
		logger.info(`${type} time !`, { service });
		return media;
	} catch (err) {
		logger.error(`No media could be returned. Possible race condition? : ${err}`, {service})
		return null;
	}
}
