// Node modules
import { parseFeed } from 'feedsmith';

import { getRepoManifest } from '../lib/services/repo.js';
import HTTP from '../lib/utils/http.js';
// KM Imports
import logger from '../lib/utils/logger.js';
// Types
import { Feed } from '../types/feeds.js';
import { SystemMessage } from '../types/state.js';
import { getState, setState } from '../utils/state.js';
import { getRepos } from './repo.js';
import { checkInternet } from '../utils/net.js';

const service = 'Feeds';

const feeds = [
	{
		name: 'git_app',
		url: 'https://gitlab.com/karaokemugen/code/karaokemugen-app/-/releases?format=atom&sort=updated_desc',
	},
	{
		name: 'mastodon',
		url: 'https://shelter.moe/users/KaraokeMugen.rss',
	},
];

/** Get Karaoke Mugen main news feeds */
export async function getFeeds(): Promise<Feed[]> {
	const feedPromises: Promise<Feed>[] = [];
	try {
		await checkInternet();
		for (const feed of feeds) {
			feedPromises.push(fetchFeed(feed.url, feed.name));
		}
		for (const repo of getRepos().values()) {
			const manifest = getRepoManifest(repo.Name);
			if (manifest?.feedsURL) {
				manifest.feedsURL.forEach((feed, index) => {
					feedPromises.push(fetchFeed(feed, `repo_${index}_${repo.Name}`));
				});
			}
		}
	} catch (err) {
		logger.warn('This instance is not connected to the internets, cannot get online feeds', {
			service,
			obj: err,
		});
	}
	feedPromises.push(fetchSystemMessages());
	return Promise.all(feedPromises);
}

/** Get System Messages * */
async function fetchSystemMessages(): Promise<Feed> {
	return {
		name: 'system',
		body: JSON.stringify(getState().systemMessages),
	};
}

export function addSystemMessage(message: SystemMessage) {
	setState({ systemMessages: [...getState().systemMessages, message] });
}

/** Fetch and process a RSS feed */
async function fetchFeed(url: string, name: string): Promise<Feed> {
	let body: any;
	try {
		const response = await HTTP.get(url);
		const { format, feed } = parseFeed(response.data);
		// For Mastodon, we filter out #KaraokeMugen toots because we don't want to be spammed.
		if (name === 'mastodon' && format === 'rss') {
			feed.items = feed.items.filter(item => !item.categories?.some(c => c.name === 'karaokemugen'));
		} else if (format === 'atom') {
			feed.entries?.forEach(element => {
				if (element.content?.value)
					element.content.value = element.content.value.replace(/href="\//g, `href="${new URL(url).origin}/`);
			});
		}
		body = JSON.stringify({ format, feed });
	} catch (err) {
		logger.warn(`Unable to fetch feed ${name}`, { service, obj: err });
		body = null;
	} finally {
		return {
			name,
			body,
		};
	}
}
