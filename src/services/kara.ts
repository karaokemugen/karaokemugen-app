import { convertToASS as srt2ass } from 'convert-srt-to-ass';
import { parse } from 'path';

import { getStats } from '../dao/database.js';
import {
	insertOnlineRequested,
	insertPlayed,
	selectAllKaras,
	selectAllKarasMicro,
	selectYears,
	truncateOnlineRequested,
} from '../dao/kara.js';
import { formatKaraV4, getLyrics, getMediaFileInfo, validateMediaInfo } from '../lib/dao/karafile.js';
import { formatKaraList } from '../lib/services/kara.js';
import { checkKaraMetadata } from '../lib/services/karaValidation.js';
import { ASSLine } from '../lib/types/ass.js';
import { DBKara } from '../lib/types/database/kara.js';
import { KaraFileV4, KaraList, KaraParams, MediaInfo, YearList } from '../lib/types/kara.js';
import { JWTTokenWithRoles, OldJWTToken } from '../lib/types/user.js';
import { ASSToLyrics } from '../lib/utils/ass.js';
import { getConfig } from '../lib/utils/config.js';
import { ErrorKM } from '../lib/utils/error.js';
import HTTP from '../lib/utils/http.js';
import logger, { profile } from '../lib/utils/logger.js';
import { isUUID } from '../lib/utils/validators.js';
import { KaraValidationResult } from '../types/kara.js';
import { adminToken } from '../utils/constants.js';
import sentry from '../utils/sentry.js';
import { checkInternet } from '../utils/net.js';

const service = 'Kara';

let popularKaraFetchIntervalID: any;

export function initFetchPopularSongs() {
	if (!popularKaraFetchIntervalID) popularKaraFetchIntervalID = setInterval(fetchPopularSongs, 3600000);
	fetchPopularSongs();
}

export function stopFetchPopularSongs() {
	if (popularKaraFetchIntervalID) clearInterval(popularKaraFetchIntervalID);
}

export async function getKara(kid: string, token: OldJWTToken | JWTTokenWithRoles, lang?: string): Promise<DBKara> {
	try {
		profile('getKaraInfo');
		if (!isUUID(kid)) throw new ErrorKM('INVALID_DATA', 400, false);
		const res = await selectAllKaras({
			username: token.username.toLowerCase(),
			q: `k:${kid}`,
			lang,
			blacklist: false,
			ignoreCollections: true,
		});
		return res[0];
	} catch (err) {
		logger.error(`Error getting kara ${kid} : ${err}`, { service });
		sentry.error(err);
		throw err instanceof ErrorKM ? err : new ErrorKM('SONG_VIEW_ERROR');
	} finally {
		profile('getKaraInfo');
	}
}

export async function getKaraLyrics(kid: string): Promise<ASSLine[]> {
	try {
		const kara = await getKara(kid, adminToken);
		if (!kara) throw new ErrorKM('UNKNOWN_SONG', 404, false);
		if (!kara.lyrics_infos[0]?.filename) return;
		// FIXME: add support for converting lrc/vtt on the fly here
		const ext = parse(kara.lyrics_infos[0].filename).ext;
		let lyrics = await getLyrics(kara.lyrics_infos[0].filename, kara.repository);
		// If any other format we return.
		if (ext === '.srt') {
			lyrics = srt2ass(lyrics);
		}
		return ASSToLyrics(lyrics);
	} catch (err) {
		throw err instanceof ErrorKM ? err : new ErrorKM('LYRICS_VIEW_ERROR');
	}
}

export async function getKaraMediaInfo(kid: string): Promise<MediaInfo> {
	try {
		if (!isUUID(kid)) throw new ErrorKM('INVALID_DATA', 400, false);
		const kara = await getKara(kid, adminToken);
		if (!kara) throw new ErrorKM('UNKNOWN_SONG', 404, false);
		return await getMediaFileInfo(kara.mediafile, kara.repository);
	} catch (err) {
		logger.error(`Unable to retrieve kara media info : ${err}`, { service });
		sentry.error(err);
		throw err instanceof ErrorKM ? err : new ErrorKM('GET_MEDIA_INFO_ERROR');
	}
}

export function validateKaraMetadata(kara: KaraFileV4): KaraValidationResult {
	const errors: string[] = [];
	try {
		checkKaraMetadata([kara]);
	} catch (err) {
		errors.push(`${err}`);
	}
	return { errors, warnings: [] };
}

export async function validateKara(kara: DBKara, checkMedia: boolean): Promise<KaraValidationResult> {
	const { errors, warnings } = validateKaraMetadata(formatKaraV4(kara));
	if (checkMedia) {
		try {
			const mediaInfo = await getMediaFileInfo(kara.mediafile, kara.repository);
			for (const result of await validateMediaInfo(mediaInfo, kara.repository)) {
				(result.mandatory ? errors : warnings).push(result.name);
			}
			warnings.push(...(mediaInfo.warnings || []));
		} catch (err) {
			// Non-fatal
			logger.warn(`Unable to validate media ${kara.mediafile} : ${err}`, { service });
		}
	}
	if (errors.length > 0 || warnings.length > 0) return { errors, warnings };
}

export async function addPlayedKara(kid: string) {
	profile('addPlayed');
	await insertPlayed(kid);
	profile('addPlayed');
}

export async function getYears(): Promise<YearList> {
	try {
		const years = await selectYears();
		return {
			content: years,
			infos: {
				from: 0,
				to: years.length,
				count: years.length,
			},
		};
	} catch (err) {
		logger.error(`Error getting years : ${err}`, { service });
		sentry.error(err);
		throw err instanceof ErrorKM ? err : new ErrorKM('YEARS_LIST_ERROR');
	}
}

export async function getKarasMicro(kids: string[], ignoreCollectionsAndBlacklist = false) {
	profile('getKarasMicro');
	try {
		const pl = await selectAllKarasMicro({
			q: `k:${kids.join(',')}`,
			ignoreCollections: ignoreCollectionsAndBlacklist,
			blacklist: !ignoreCollectionsAndBlacklist,
		});
		return pl;
	} catch (err) {
		sentry.addErrorInfo('args', JSON.stringify(arguments, null, 2));
		sentry.error(err);
		throw err;
	} finally {
		profile('getKarasMicro');
	}
}

export async function getKaras(params: KaraParams): Promise<KaraList> {
	profile('getKaras');
	try {
		logger.debug(`Params for getKaras : ${JSON.stringify(params)}`, { service });
		const pl = await selectAllKaras({
			...params,
			username: params?.username || 'admin',
		});
		profile('formatList');
		const count =
			pl[0]?.count ?? (params.from > 0 ? (await getKaras({ ...params, from: 0, size: 1 })).infos.count : 0);
		const ret = formatKaraList(pl, params.from || 0, count);
		profile('formatList');
		return ret;
	} catch (err) {
		sentry.addErrorInfo('args', JSON.stringify(arguments, null, 2));
		sentry.error(err);
		throw err instanceof ErrorKM ? err : new ErrorKM('SONG_LIST_ERROR', 500, false);
	} finally {
		profile('getKaras');
	}
}

export async function fetchPopularSongs() {
	const conf = getConfig();
	if (!conf.Online.FetchPopularSongs) return;
	try {
		profile('initPopularSongs');
		// Requested number is a number but we store it as a string because we feed it to COPY FROM later.
		const popularKIDs: Map<string, string> = new Map();
		try {
			await checkInternet();
		} catch (err) {
			logger.warn('Internet not available, cannot init popular songs', { service, obj: err });
			return;
		}
		const repos = conf.System.Repositories.filter(r => r.Enabled && r.Online);
		for (const repo of repos) {
			try {
				// Limited to 100 first entries because it can get ugly for KM Server real fast.
				const res = await HTTP.get(
					`${repo.Secure ? 'https' : 'http'}://${repo.Name}/api/karas/search?order=requested&size=100`
				);
				const karas = res.data as any;
				// Parsing results. In case of multiple repositories sharing the same KIDs, we add the requested number.
				for (const kara of karas.content) {
					const requested = popularKIDs.get(kara.kid) || '0';
					popularKIDs.set(kara.kid, `${+requested + +kara.requested}`);
				}
			} catch (err) {
				logger.warn(`Failed to fetch popular songs from ${repo.Name}`);
				throw err;
			}
		}
		await truncateOnlineRequested();
		const kidRequested = [...popularKIDs.entries()];
		await insertOnlineRequested(kidRequested);
	} catch (err) {
		// Non fatal
	} finally {
		profile('initPopularSongs');
	}
}

export function getKMStats(selectedRepos?: string[]) {
	try {
		return getStats(selectedRepos);
	} catch (err) {
		logger.error(`Unable to fetch DB stats : ${err}`, { service });
		sentry.error(err);
		throw new ErrorKM('STATS_ERROR');
	}
}
