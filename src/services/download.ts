import { randomUUID } from 'crypto';
import { promise as fastq, queueAsPromised } from 'fastq';
import { promises as fs } from 'fs';
import parallel from 'p-map';
import { basename, resolve } from 'path';

import {
	initDownloads,
	insertDownloads,
	selectDownloads,
	truncateDownload,
	updateDownload,
	updateDownloaded,
} from '../dao/download.js';
import { APIMessage } from '../lib/services/frontend.js';
import { getConfig, resolvedPath, resolvedPathRepos } from '../lib/utils/config.js';
import { downloadFile } from '../lib/utils/downloader.js';
import { ErrorKM } from '../lib/utils/error.js';
import { resolveFileInDirs, smartMove } from '../lib/utils/files.js';
import { fixedEncodeURIComponent } from '../lib/utils/http.js';
import logger, { profile } from '../lib/utils/logger.js';
import { createImagePreviews } from '../lib/utils/previews.js';
import { emit, on, once } from '../lib/utils/pubsub.js';
import Task from '../lib/utils/taskManager.js';
import { emitWS } from '../lib/utils/ws.js';
import { KaraDownload, KaraDownloadRequest, MediaDownloadCheck, QueueStatus } from '../types/download.js';
import { checkInternet } from '../utils/net.js';
import Sentry from '../utils/sentry.js';
import { getState } from '../utils/state.js';
import { getKaras } from './kara.js';
import { getRepo, getRepoFreeSpace } from './repo.js';

const service = 'Downloads';

export const downloadStatuses = ['MISSING', 'DOWNLOADING', 'DOWNLOADED'];

let downloaderReady = false;
let downloadQueueStatus: QueueStatus = 'stopped';

const dq: queueAsPromised<KaraDownload, void> = fastq(processDownload, 3);
const downloadedKIDs = new Set();
const runningMediaDownloads = new Map<string, Promise<void>>();

export function getDownloadQueueStatus() {
	try {
		return downloadQueueStatus;
	} catch (err) {
		logger.error(`Unable to get download queue : ${err}`, { service });
		Sentry.error(err);
		throw err instanceof ErrorKM ? err : new ErrorKM('DOWNLOADS_GET_ERROR');
	}
}

async function emitQueueStatus(status: QueueStatus) {
	downloadQueueStatus = status;
	emitWS('downloadQueueStatus');
}

export async function initDownloader() {
	profile('initDL');
	if (!downloaderReady) {
		downloaderReady = true;
		initDownloadQueue();
		initDownloads();
	}
	profile('initDL');
}

export function initDownloadQueue() {
	dq.error((err, task: KaraDownload) => {
		if (err) {
			logger.error(`Download of ${task.mediafile} failed`, { service, obj: err });
		}
		emitQueueStatus('updated');
	});
	dq.empty = () => emitQueueStatus('updated');
	dq.drain = async () => {
		logger.info('No tasks left, stopping queue', { service });
		emitQueueStatus('updated');
		emitQueueStatus('stopped');
		emit('downloadQueueDrained');
		const karas = await getKaras({
			q: `k:${[...downloadedKIDs].join(',')}`,
			ignoreCollections: true,
		});
		downloadedKIDs.clear();
		createImagePreviews(karas, 'single').catch(() => {});
	};
}

export async function startDownloads() {
	try {
		if (dq) resumeQueue();
		if (dq?.length() === 0) {
			const downloads = await selectDownloads(true);
			try {
				await checkInternet();
				downloads.forEach(dl => dq.push(dl));
				logger.info('Download queue starting up', { service });
				emitQueueStatus('started');
			} catch (err) {
				if (downloads.length > 0) {
					logger.warn('There are planned downloads, but your computer seems offline', { service });
				}
				emitQueueStatus('stopped');
			}
		}
	} catch (err) {
		logger.error('Unable to start download queue', { service });
		Sentry.error(err);
		throw err instanceof ErrorKM ? err : new ErrorKM('DOWNLOADS_START_ERROR');
	}
}

async function processDownload(download: KaraDownload) {
	const downloadTask = new Task({
		text: 'DOWNLOADING',
		subtext: download.name,
		value: 0,
		total: download.size,
	});
	try {
		const freeSpace = await getRepoFreeSpace(download.repository);
		if (freeSpace !== null && download.size > freeSpace) {
			logger.warn('Not enough free space for download, aborting', { service });
			emitWS('noFreeSpace');
			pauseQueue();
			throw new ErrorKM('NO_SPACE_LEFT_ON_DEVICE', 500, false);
		}
		setDownloadStatus(download.uuid, 'DL_RUNNING');
		updateDownloaded([download.kid], 'DOWNLOADING');
		emitWS('KIDUpdated', [{ kid: download.kid, download_status: 'DOWNLOADING' }]);
		const tempDir = resolvedPath('Temp');
		const mediafile = basename(download.mediafile);
		const localMedia = resolve(resolvedPathRepos('Medias', download.repository)[0], mediafile);
		const tempMedia = resolve(tempDir, mediafile);
		const repo = getRepo(download.repository);
		const downloadItem = {
			filename: tempMedia,
			name: download.name,
			url: `${repo.Secure ? 'https' : 'http'}://${download.repository}/downloads/medias/${fixedEncodeURIComponent(download.mediafile)}`,
			id: download.name,
		};
		if (!runningMediaDownloads.has(localMedia)) {
			runningMediaDownloads.set(
				localMedia,
				downloadFile(downloadItem, downloadTask)
					.then(() => smartMove(tempMedia, localMedia, { overwrite: true }))
					.finally(() => runningMediaDownloads.delete(localMedia))
			);
		}
		await runningMediaDownloads.get(localMedia);
		setDownloadStatus(download.uuid, 'DL_DONE');
		logger.info(`Media "${download.name}" downloaded`, { service });
		await updateDownloaded([download.kid], 'DOWNLOADED');
		emitWS('KIDUpdated', [{ kid: download.kid, download_status: 'DOWNLOADED' }]);
		downloadedKIDs.add(download.kid);
		if (dq.length() > 0) logger.info(`${dq.length() - 1} items left in queue`, { service });
		emitQueueStatus('updated');
		emit('songDownloaded', download.kid);
	} catch (err) {
		setDownloadStatus(download.uuid, 'DL_FAILED');
		emitWS('operatorNotificationError', APIMessage('NOTIFICATION.OPERATOR.ERROR.DOWNLOAD', err));
		updateDownloaded([download.kid], 'MISSING');
		emitWS('KIDUpdated', [{ kid: download.kid, download_status: 'MISSING' }]);
		emit('songDownloadFailed', { download, err });
		logger.error(`Failed to process download ${download.mediafile} (${download.uuid})`, { service, obj: err });
		if (err.code !== 'ETIMEDOUT' && err.code !== 'EBUSY' && err.code !== 'ECONNRESET' && err.code !== 'EACCESS') {
			Sentry.error(err);
		}
		throw err;
	} finally {
		downloadTask.end();
	}
}

export function pauseQueue() {
	// Queue is paused but the current running task is not paused.
	try {
		emitQueueStatus('paused');
		return dq.pause();
	} catch (err) {
		logger.error('Unable to pause downloads', { service });
		Sentry.error(err);
		throw err instanceof ErrorKM ? err : new ErrorKM('DOWNLOADS_PAUSE_ERROR');
	}
}

export function resumeQueue() {
	emitQueueStatus('started');
	return dq.resume();
}

/** Check if medias exists and downloads them if needed. Returns false if no download is done */
export async function checkMediaAndDownload(plcs: MediaDownloadCheck[], updateOnly = false): Promise<string[]> {
	if (!getConfig().Online.AllowDownloads) {
		logger.info('No media will be downloaded, settings disallows downloads', { service });
		return;
	}
	if (plcs.length === 0) return [];
	const mapper = async (plc: MediaDownloadCheck) => {
		return checkMediaAndDownloadSingleKara(plc, updateOnly);
	};
	const kidsToDownload = await parallel(plcs, mapper, {
		stopOnError: false,
		concurrency: 32,
	});
	// We remove nulls before returning the array
	return kidsToDownload.filter(k => k);
}

export async function checkMediaAndDownloadSingleKara(kara: MediaDownloadCheck, updateOnly = false) {
	let downloadMedia = false;
	let mediaPath: string;
	try {
		mediaPath = (await resolveFileInDirs(kara.mediafile, resolvedPathRepos('Medias', kara.repository)))[0];
	} catch {
		// We're checking only to update files. If the file was never found, we won't try to download it. Else we do.
		if (updateOnly) return;
		downloadMedia = true;
	}
	if (mediaPath) {
		// File exists so we're checking for its stats to check if we need to redownload it or not (different sizes)
		const mediaStats = await fs.stat(mediaPath);
		downloadMedia = mediaStats.size !== kara.mediasize;
	}
	const repo = getRepo(kara.repository);
	if (downloadMedia && !getState().isTest && repo.Online) {
		try {
			await addDownloads([
				{
					mediafile: kara.mediafile,
					name: kara.songname || kara.mediafile,
					size: kara.mediasize,
					repository: kara.repository,
					kid: kara.kid,
				},
			]);
		} catch (err) {
			// Non-fatal, probably the song is already in queue.
		} finally {
			return kara.kid;
		}
	}
}

export async function addDownloads(downloads: KaraDownloadRequest[]): Promise<number> {
	try {
		const currentDls = await getDownloads();
		const downloadsFiltered = downloads.filter(dl => {
			if (
				currentDls.find(
					cdl => dl.name === cdl.name && (cdl.status === 'DL_RUNNING' || cdl.status === 'DL_PLANNED')
				)
			) {
				return false;
			}
			return true;
		});
		if (downloadsFiltered.length === 0) throw new ErrorKM('DOWNLOADS_QUEUED_ALREADY_ADDED_ERROR', 409, false);
		const dls: KaraDownload[] = downloadsFiltered.map(dl => {
			logger.debug(`Adding download ${dl.name}`, { service });
			return {
				uuid: randomUUID(),
				name: dl.name,
				size: dl.size,
				mediafile: dl.mediafile,
				status: 'DL_PLANNED',
				repository: dl.repository,
				kid: dl.kid,
			};
		});
		await insertDownloads(dls);
		dls.forEach(dl => dq.push(dl));
		return dls.length;
	} catch (err) {
		logger.error(`Unable to queue new download : ${err}`, { service, obj: err });
		Sentry.error(err);
		throw err instanceof ErrorKM ? err : new ErrorKM('DOWNLOADS_QUEUED_ERROR');
	}
}

export function getDownloads() {
	try {
		return selectDownloads();
	} catch (err) {
		logger.error('Unable to get downloads', { service });
		Sentry.error(err);
		throw err instanceof ErrorKM ? err : new ErrorKM('DOWNLOADS_GET_ERROR');
	}
}

export function setDownloadStatus(uuid: string, status: string) {
	return updateDownload(uuid, status);
}

export function wipeDownloadQueue() {
	if (dq) dq.kill();
}

export function wipeDownloads() {
	try {
		wipeDownloadQueue();
		initDownloadQueue();
		emitQueueStatus('stopped');
		return truncateDownload();
	} catch (err) {
		logger.error('Unable to wipe downloads', { service });
		Sentry.error(err);
		throw err instanceof ErrorKM ? err : new ErrorKM('DOWNLOADS_WIPE_ERROR');
	}
}

export async function waitForSongsToDownload(kids: string[]): Promise<void> {
	return new Promise((resolvePromise, reject) => {
		const songs = new Set(kids);
		on('songDownloaded', (kid: string[]) => {
			songs.delete(kid[0]);
			if (songs.size === 0) resolvePromise();
		});
		once('songDownloadFailed', ([obj]: any) => {
			logger.error(`Failed to download one song (KID ${ obj.download?.kid } - NAME: ${obj.download?.name }) Error : ${obj.err}`, { service })
			reject(new ErrorKM('FAILED_TO_DOWNLOAD_SONG', 500, false));
		});
		once('downloadQueueDrained', () => {
			// Just putting it here to error out if the queue is drained and we definitely still have songs left to download. Could be the user who drained the download queue willingly, that idiot.
			// We wait a little bit just to make sure we're not caught at the same time/before songDownloaded above
			setTimeout(() => {
				if (songs.size > 0)
					logger.warn('Failed to download all songs, queue emptied before we were done', { service });
					reject(new ErrorKM('DOWNLOAD_QUEUE_DRAINED_BUT_SONGS_STILL_TO_DOWNLOAD', 410, false));
			}, 1000);
		});
	});
}
