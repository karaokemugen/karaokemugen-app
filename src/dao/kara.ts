import { buildClauses, buildTypeClauses, copyFromData, db, prepareNamedParamsQuery, transaction } from '../lib/dao/database.js';
import { WhereClause } from '../lib/types/database.js';
import { DBKara, DBKaraBase, DBYear, KaraOldData } from '../lib/types/database/kara.js';
import { Kara, KaraFileV4, KaraParams } from '../lib/types/kara.js';
import { getConfig } from '../lib/utils/config.js';
import { getTagTypeName, tagTypes } from '../lib/utils/constants.js';
import { now } from '../lib/utils/date.js';
import { getState } from '../utils/state.js';
import {
	sqladdRequested,
	sqladdViewcount,
	sqldeleteChildrenKara,
	sqldeleteKara,
	sqlgetAllKaras,
	sqlgetAllKarasMicro,
	sqlgetYears,
	sqlgetHistoryBySong,
	sqlinsertChildrenParentKara,
	sqlinsertKara,
	sqlTruncateOnlineRequested,
} from './sql/kara.js';
import logger from '../lib/utils/logger.js';

const service = 'KaraDAO';

export async function selectYears(): Promise<DBYear[]> {
	const collectionsClauses = [];
	const collections = getConfig().Karaoke.Collections;
	if (collections)
		for (const collection of Object.keys(collections)) {
			if (collections[collection] === true)
				collectionsClauses.push(`'${collection}~${tagTypes.collections}' = ANY(ak.tid)`);
		}
	const res = await db().query(sqlgetYears(collectionsClauses));
	return res.rows;
}

export async function insertKara(kara: KaraFileV4): Promise<KaraOldData> {
	const data = await db().query(
		prepareNamedParamsQuery(sqlinsertKara)({
			karafile: kara.meta.karaFile,
			mediafile: kara.medias[0].filename,
			lyrics_infos: JSON.stringify(kara.medias[0].lyrics),
			titles: kara.data.titles,
			titles_aliases: JSON.stringify(kara.data.titles_aliases || []),
			titles_default_language: kara.data.titles_default_language || 'eng',
			year: kara.data.year,
			songorder: kara.data.songorder || null,
			duration: kara.medias[0].duration,
			loudnorm: kara.medias[0].loudnorm,
			modified_at: new Date(kara.data.modified_at),
			created_at: new Date(kara.data.created_at),
			kid: kara.data.kid,
			repository: kara.data.repository,
			mediasize: kara.medias[0].filesize,
			download_status: 'DOWNLOADED', // Default
			comment: kara.data.comment,
			from_display_type: kara.data.from_display_type,
			announce_position_x: kara.medias[0].lyrics[0]?.announce_position_x || null,
			announce_position_y: kara.medias[0].lyrics[0]?.announce_position_y || null,
			ignoreHooks: kara.data.ignoreHooks || false,
			songname: kara.data.songname || null,
		})
	);
	return data.rows[0];
}

export async function deleteKara(kids: string[]) {
	await db().query(sqldeleteKara, [kids]);
}

function getKaraLineSortOrder(direction: 'asc' | 'desc' = 'asc'): { orderBy: string[]; groupBy: string[] } {
	const orderBy = [];
	const groupBy = [];
	const karaLineSort = getConfig().Frontend.Library.KaraLineSort;
	for (const e of karaLineSort) {
		if (typeof e === 'string' && Object.keys(tagTypes).includes(e)) {
			orderBy.push(`aks.${e} ${direction}`);
			groupBy.push(`aks.${e}`);
		} else if (Array.isArray(e) && e.length > 0) {
			orderBy.push(`aks.${e.join('_')} ${direction}`);
			groupBy.push(`aks.${e.join('_')}`);
		} else if (e === 'title') {
			orderBy.push(`aks.titles ${direction}`);
			groupBy.push(`aks.titles`);
		} else if (e === 'parents') {
			orderBy.push('parents');
		}
	}
	return {
		orderBy,
		groupBy,
	};
}

export async function selectAllKaras(params: KaraParams): Promise<DBKara[]> {
	const filterClauses: WhereClause = params.filter
		? buildClauses(params.filter, false, params.parentsOnly)
		: { sql: [], params: {}, additionalFrom: [] };
	const typeClauses = params.q
		? buildTypeClauses(params.q, params.order)
		: { sql: [], params: {}, additionalFrom: [] };
	const yesqlPayload = {
		sql: [...filterClauses.sql, ...typeClauses.sql],
		params: { ...filterClauses.params, ...typeClauses.params },
		additionalFrom: [...filterClauses.additionalFrom, ...typeClauses.additionalFrom],
	};
	const whereClauses = [];
	const withCTEs = ['blank AS (SELECT true)'];
	// Hide blacklisted songs
	if (params.blacklist) {
		withCTEs.push(
			`blacklist AS (SELECT fk_kid AS kid FROM playlist_content WHERE fk_plaid = '${getState().blacklistPlaid}')`
		);
		whereClauses.push('ak.pk_kid NOT IN (SELECT kid FROM blacklist)');
	}
	const orderClauses = [];
	let limitClause = '';
	let offsetClause = '';
	const groupClauses = [];
	let selectRequested = `COALESCE(MAX(rq.requested), 0) AS requested,
	MAX(rq.requested_at) AS lastrequested_at,
	`;
	const played = sqlgetHistoryBySong('played', params.order === 'sessionPlayed');
	const requested = sqlgetHistoryBySong('requested', params.order === 'sessionRequested');
	const joinClauses = [` LEFT OUTER JOIN ${requested} AS rq ON rq.fk_kid = ak.pk_kid `];
	// This is normal behaviour without anyone.
	if (params.random > 0) {
		orderClauses.push('RANDOM()');
		limitClause = `LIMIT ${params.random}`;
		whereClauses.push(`ak.pk_kid NOT IN (
			SELECT pc.fk_kid
			FROM playlist_content pc
			WHERE pc.fk_plaid = '${getState().publicPlaid}'
		)`);
	}
	// Search mode to filter karas played or requested in a particular session
	if (params.order === 'mediasize') {
		orderClauses.push(`mediasize ${params.direction === 'asc' ? '' : 'DESC'}`);
	} else if (params.order === 'history') {
		orderClauses.push(`lastplayed_at ${params.direction === 'asc' ? '' : 'DESC'} NULLS LAST`);
		// History only lists songs which have been played at least once, not the whole library
		whereClauses.push('p.played > 0');
	} else if (params.order === 'sessionPlayed') {
		orderClauses.push('p.played_at');
		groupClauses.push('p.played_at');
	} else if (params.order === 'sessionRequested') {
		orderClauses.push('rq.requested_at');
		groupClauses.push('rq.requested_at');
	} else if (params.order === 'recent') {
		orderClauses.push(`MAX(ak.created_at) ${params.direction === 'asc' ? '' : 'DESC'}`); // Optimized for PG 16 query planner
	} else if (params.order === 'requested' && getConfig().Online.FetchPopularSongs) {
		orderClauses.push(`requested ${params.direction === 'asc' ? '' : 'DESC'}`);
		groupClauses.push('requested');
		selectRequested = 'orq.requested AS requested, ';
		// Emptying joinClauses first before adding something to it.
		joinClauses.splice(0, joinClauses.length);
		joinClauses.push(' LEFT OUTER JOIN online_requested AS orq ON orq.fk_kid = ak.pk_kid ');
		whereClauses.push('requested > 1');
	} else if (
		params.order === 'requestedLocal' ||
		(params.order === 'requested' && !getConfig().Online.FetchPopularSongs)
	) {
		orderClauses.push(`requested ${params.direction === 'asc' ? '' : 'DESC'}`);
		whereClauses.push('rq.requested > 1');
	} else if (params.order === 'played') {
		orderClauses.push(`played ${params.direction === 'asc' ? '' : 'DESC'}`);
		whereClauses.push('p.played > 1');
	} else {
		// Build order here from config
		const q = getKaraLineSortOrder(params.direction);
		orderClauses.push(...q.orderBy);
		groupClauses.push(...q.groupBy);
	}
	if (params.from > 0 && !offsetClause) offsetClause = `OFFSET ${params.from} `;
	if (params.size > 0 && !limitClause) limitClause = `LIMIT ${params.size} `;
	// If we're asking for random songs, here we modify the query to get them.
	const collections = getConfig().Karaoke.Collections;
	if (params.parentsOnly) {
		const collectionsParentClauses = [];
		let collectionsParentJoin = '';
		if (!params.ignoreCollections) {
			collectionsParentJoin = `LEFT JOIN all_karas ak2 ON ak2.pk_kid = kr.fk_kid_parent`;
			if (collections)
				for (const collection of Object.keys(collections)) {
					if (collections[collection] === true)
						collectionsParentClauses.push(`'${collection}~${tagTypes.collections}' = ANY(ak2.tid)`);
				}
		}
		// List all songs which are parents or not children.
		withCTEs.push('parents AS (SELECT fk_kid_parent AS kid FROM kara_relation)');
		withCTEs.push(`children AS (SELECT kr.fk_kid_child AS kid FROM kara_relation kr
			${collectionsParentJoin}
			WHERE true
			${params.blacklist ? ' AND fk_kid_parent NOT IN (SELECT * FROM blacklist) ' : ''}
			${
				collectionsParentClauses.length > 0
					? ` AND ((${collectionsParentClauses.join(' OR ')}) OR (ak2.tags IS NOT NULL AND strpos(array_to_string(ak2.tid, ',') || ',', '~16,') = 0))`
					: ''
			}
		)`);
		whereClauses.push(`(ak.pk_kid IN (
			SELECT kid FROM parents
		) OR ak.pk_kid NOT IN (
			SELECT kid FROM children
		))`);
	}
	if (params.favorites) {
		whereClauses.push('uf.fk_login = :username_favs');
		joinClauses.push(' LEFT OUTER JOIN favorites AS uf ON uf.fk_login = :username_favs AND uf.fk_kid = ak.pk_kid ');
		yesqlPayload.params.username_favs = params.favorites;
	}
	if (params.userAnimeList) {
		withCTEs.push(
			'anime_list_infos AS (SELECT anime_list_ids, anime_list_to_fetch FROM users where users.pk_login = :username_anime_list)'
		);
		whereClauses.push(`((SELECT anime_list_to_fetch FROM anime_list_infos) = 'myanimelist' AND myanimelist_ids::int[] && (SELECT anime_list_ids FROM anime_list_infos)
		OR (SELECT anime_list_to_fetch FROM anime_list_infos) = 'anilist' AND anilist_ids::int[] && (SELECT anime_list_ids FROM anime_list_infos)
		OR (SELECT anime_list_to_fetch FROM anime_list_infos) = 'kitsu' AND kitsu_ids::int[] && (SELECT anime_list_ids FROM anime_list_infos))`);
		yesqlPayload.params.username_anime_list = params.userAnimeList;
	}
	const collectionClauses = [];
	if (!params.ignoreCollections) {
		if (collections && Object.keys(collections).length > 0) {
			for (const collection of Object.keys(collections)) {
				if (collections[collection] === true)
					collectionClauses.push(`'${collection}~${tagTypes.collections}' = ANY(ak.tid)`);
			}
			const collectionsSql = `((${collectionClauses
				.map(clause => `(${clause})`)
				.join(
					' OR '
				)}) OR (ak.tags IS NOT NULL AND strpos(array_to_string(ak.tid, ',') || ',', '~16,') = 0))
				`;
			if (collectionClauses.length > 0) whereClauses.push(collectionsSql);
		}
	}

	// q query

	if (yesqlPayload.sql.length > 0) {
		const qParams = `(${yesqlPayload.sql.join(` ${params.qType === 'OR' ? 'OR' : 'AND'} `)})`
		whereClauses.push(qParams)
	}
	
	const query = sqlgetAllKaras(
		whereClauses,
		groupClauses,
		orderClauses,
		played,
		limitClause,
		offsetClause,
		yesqlPayload.additionalFrom,
		selectRequested,
		joinClauses,
		withCTEs,
		params.blacklist
	);
	const queryParams = {
		publicPlaylist_id: getState().publicPlaid,
		dejavu_time: new Date(now() - getConfig().Playlist.MaxDejaVuTime * 60 * 1000),
		username: params.username || 'admin',
		...yesqlPayload.params,
	};
	try {
		const res = await db().query(prepareNamedParamsQuery(query)(queryParams));
		return res.rows.map(row => organizeTagsInKara(row));
	} catch (err) {
		logger.debug(`SelectAllKaras failed with params : ${JSON.stringify(params)}`, { service });
		throw err;
	}
}

export function organizeTagsInKara<T extends DBKara>(row: T & { tags: any }): T {
	const { tags, ...rowWithoutTags } = row;

	for (const tagType of Object.keys(tagTypes)) {
		rowWithoutTags[tagType] = [];
	}
	if (tags === null) {
		return <any>rowWithoutTags;
	}
	for (const tag of tags) {
		if (tag?.type_in_kara === null) continue;
		const type = getTagTypeName(tag.type_in_kara);
		if (!type) continue;
		rowWithoutTags[type].push(tag);
	}
	return <any>rowWithoutTags;
}

export async function selectAllKarasMicro(params: KaraParams): Promise<DBKaraBase[]> {
	const typeClauses = params.q
		? buildTypeClauses(params.q, params.order)
		: { sql: [], params: {}, additionalFrom: [] };
	const yesqlPayload = {
		sql: [...typeClauses.sql],
		params: { ...typeClauses.params },
		additionalFrom: [...typeClauses.additionalFrom],
	};
	const collectionClauses = [];
	if (!params.ignoreCollections) {
		const collections = getConfig().Karaoke.Collections;
		if (collections && Object.keys(collections).length > 0)
			for (const collection of Object.keys(collections)) {
				if (collections[collection] === true) collectionClauses.push(`'${collection}~${tagTypes.collections}' = ANY(ak.tid)`);
			}
	}
	const query = sqlgetAllKarasMicro(yesqlPayload.sql, yesqlPayload.additionalFrom, collectionClauses);
	const queryParams = {
		...yesqlPayload.params,
	};
	const res = await db().query(prepareNamedParamsQuery(query)(queryParams));
	return res.rows;
}

export function insertPlayed(kid: string) {
	return db().query(
		prepareNamedParamsQuery(sqladdViewcount)({
			kid,
			played_at: new Date(),
			seid: getState().currentSessionID,
		})
	);
}

export function insertKaraToRequests(username: string, karaList: string[]) {
	const karas = karaList.map(kara => [username, kara, new Date(), getState().currentSessionID]);
	return transaction({ params: karas, sql: sqladdRequested });
}

export function truncateOnlineRequested() {
	return db().query(sqlTruncateOnlineRequested);
}

export function insertOnlineRequested(requested: string[][]) {
	return copyFromData('online_requested', requested);
}

export async function updateKaraParents(kara: Kara) {
	// First removing all parents for that (child) karaoke
	await db().query(sqldeleteChildrenKara, [kara.kid]);
	if (!kara.parents) return;
	for (const pkid of kara.parents) {
		await db().query(
			prepareNamedParamsQuery(sqlinsertChildrenParentKara)({
				parent_kid: pkid,
				child_kid: kara.kid,
			})
		);
	}
}
