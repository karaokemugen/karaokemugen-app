import '../styles/start/Start.scss';
import '../styles/start/WelcomePage.scss';

import {
	faChartLine,
	faCirclePlay,
	faCog,
	faEdit,
	faGlobe,
	faHandPointRight,
	faLaptop,
	faLayerGroup,
	faLink,
	faNetworkWired,
	faPencilAlt,
	faQuestionCircle,
	faSignOutAlt,
	faUser,
} from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import i18next from 'i18next';
import { useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import dayjs from 'dayjs';
import type { DBTag } from '../../../../src/lib/types/database/tag';
import type { DBKaraTag } from '../../../../src/lib/types/database/kara';
import type { DBStatsApp } from '../../../../src/types/database/database';
import type { DBDownload } from '../../../../src/types/database/download';
import type { Feed } from '../../../../src/types/feeds';
import type { Repository } from '../../../../src/lib/types/repo';
import type { Session } from '../../../../src/types/session';
import TasksEvent from '../../TasksEvent';
import logo from '../../assets/Logo-final-fond-transparent.png';
import { logout } from '../../store/actions/auth';
import { showModal } from '../../store/actions/modal';
import GlobalContext from '../../store/context';
import { useLocalSearch } from '../../utils/hooks';
import { commandBackend, getSocket } from '../../utils/socket';
import { displayMessage, secondsTimeSpanToHMS } from '../../utils/tools';
import { News } from '../types/news';
import { RemoteStatusData } from '../../../../src/types/remote';
import WelcomePageArticle from './WelcomePageArticle';
import Autocomplete from './generic/Autocomplete';
import OnlineStatsModal from './modals/OnlineStatsModal';
import ProfilModal from './modals/ProfilModal';
import RestartDownloadsModal from './modals/RestartDownloadsModal';
import { WS_CMD } from '../../utils/ws.mjs';
import { getTagInLocale } from '../../utils/kara';

function WelcomePage() {
	const context = useContext(GlobalContext);
	const navigate = useNavigate();

	const [news, setNews] = useState<News[]>([]);
	const [sessions, setSessions] = useState<Session[]>([]);
	const [activeSession, setActiveSession] = useState<Session>();
	const [catchphrase, setCatchphrase] = useState('');
	const [repositories, setRepositories] = useState<Repository[]>([]);
	const [collections, setCollections] = useState<DBTag[]>([]);
	const [stats, setStats] = useState<DBStatsApp>();
	const [remoteStatus, setRemoteStatus] = useState<RemoteStatusData>();
	let timeout: NodeJS.Timeout;

	const operatorNotificationInfo = (data: { code: string; data: string }) =>
		displayMessage('info', i18next.t(data.code, data.data));
	const operatorNotificationError = (data: { code: string; data: string }) =>
		displayMessage('error', i18next.t(data.code, data.data));
	const operatorNotificationWarning = (data: { code: string; data: string }) =>
		displayMessage('warning', i18next.t(data.code, data.data));
	const operatorNotificationSuccess = (data: { code: string; data: string }) =>
		displayMessage('success', i18next.t(data.code, data.data));

	useEffect(() => {
		getSocket().on('operatorNotificationInfo', operatorNotificationInfo);
		getSocket().on('operatorNotificationError', operatorNotificationError);
		getSocket().on('operatorNotificationWarning', operatorNotificationWarning);
		getSocket().on('operatorNotificationSuccess', operatorNotificationSuccess);
		return () => {
			getSocket().off('operatorNotificationInfo', operatorNotificationInfo);
			getSocket().off('operatorNotificationError', operatorNotificationError);
			getSocket().off('operatorNotificationWarning', operatorNotificationWarning);
			getSocket().off('operatorNotificationSuccess', operatorNotificationSuccess);
		};
	}, []);

	const getSessions = async () => {
		try {
			const res = await commandBackend(WS_CMD.GET_SESSIONS);
			setSessions(res);
			setActiveSession(res.filter((valueSession: Session) => valueSession.active)[0]);
		} catch (_) {
			// already display
		}
	};

	const getDownloadQueue = async () => {
		try {
			const [downloadQueue, downloadQueueStatus] = await Promise.all([
				commandBackend(WS_CMD.GET_DOWNLOADS, undefined, false, 300000) as Promise<DBDownload[]>,
				commandBackend(WS_CMD.GET_DOWNLOAD_QUEUE_STATUS, undefined, false, 300000),
			]);
			if (
				downloadQueueStatus === 'stopped' &&
				downloadQueue.some(kara => kara.status === 'DL_PLANNED') &&
				!sessionStorage.getItem('dlQueueRestart')
			) {
				showModal(context.globalDispatch, <RestartDownloadsModal />);
			}
		} catch (_) {
			// already display
		}
	};

	const updateRemoteData = async () => {
		try {
			const data = await commandBackend(WS_CMD.GET_REMOTE_DATA);
			setRemoteStatus(data);
		} catch (_) {
			// already display
		}
	};

	const getRepositories = async () => {
		const res = await commandBackend(WS_CMD.GET_REPOS);
		setRepositories(res.map(r => ({...r, BaseDir: null, MaintainerMode: null })));
	};

	const getStats = async () => {
		const res = await commandBackend(WS_CMD.GET_STATS, undefined, false, 300000);
		setStats(res);
	};

	const editActiveSession = async (value: string) => {
		const sessionsEdit = sessions.filter(session => session.name === value);
		if (sessionsEdit.length === 0) {
			await commandBackend(WS_CMD.CREATE_SESSION, { name: value });
			const sessionsList = await commandBackend(WS_CMD.GET_SESSIONS);
			setSessions(sessionsList);
			setActiveSession(sessionsList.filter((valueSession: Session) => valueSession.active)[0]);
		} else {
			setActiveSession(sessionsEdit[0]);
			commandBackend(WS_CMD.ACTIVATE_SESSION, { seid: sessionsEdit[0].seid });
		}
	};

	const getCatchphrase = async () => {
		const res = await commandBackend(WS_CMD.GET_CATCHPHRASE);
		setCatchphrase(res);
	};

	const getNewsFeed = async () => {
		try {
			const data: Feed[] = await commandBackend(WS_CMD.GET_NEWS_FEED, undefined, undefined, 300000);
			const repos = data.filter(d => d.name.startsWith('repo'));
			const appli = data.find(d => d.name === 'git_app');
			const mast = data.find(d => d.name === 'mastodon');
			const system = data.find(d => d.name === 'system');
			const news: News[] = [];
			for (const base of repos) {
				if (base?.body) {
					base.body = JSON.parse(base.body);
					if (base.body?.feed?.entry?.[0]?.summary?._text) {
						// Gitlab's feed doesn't report date anymore so we have to calculate it. We name base tags with the previous month as in 'the situation at the end of this month'. So when we have a tagname of 202410, the date it's created is actually 2024-11-01.
						const item = base.body.feed.entry[0];
						const date = item.title._text;
						const year = date.substring(0, 4);
						const month = date.substring(4);
						const dateObj = new Date(`${year}-${month}-01`);
						const realDate = new Date(dateObj.setMonth(dateObj.getMonth() + 1));
						news.push({
							html: item.summary._text,
							date,
							dateStr: dayjs(realDate).format('L LTS'),
							title:
								i18next.t('WELCOME_PAGE.BASE_UPDATE') +
								' : ' +
								base.body.feed.title._text +
								(item.summary._text
									? ' - ' + item.summary._text
									: ''),
							link: (item.link._attributes.href as string)
								.replace('tags', 'raw')
								.concat('/CHANGELOG.md'),
							type: 'base',
						});
					} else if (base.body?.rss?.channel?.item?.[0]?.title?._text) {
						const item = base.body.rss.channel.item[0];
						news.push({
							html: '',
							date:item.pubDate._text, 
							dateStr: dayjs(item.pubDate._text).format('L LTS'),
							title:
								i18next.t('WELCOME_PAGE.BASE_UPDATE') +
								' : ' +
								base.body.rss.channel.title._text +
								(item.title._text
									? ' - ' + item.title._text
									: ''),
							link: item.link._text,
							type: 'base',
						});
					}
				}
			}

			if (appli?.body) {
				appli.body = JSON.parse(appli.body);
				news.push({
					html: appli.body.feed.entry[0].content._text,
					date: appli.body.feed.entry[0].updated._text,
					dateStr: dayjs(appli.body.feed.entry[0].updated._text).format('L LTS'),
					title: i18next.t('WELCOME_PAGE.APP_UPDATE') + ' : ' + appli.body.feed.entry[0].title._text,
					link: appli.body.feed.entry[0].link._attributes.href,
					type: 'app',
				});
			}

			if (mast?.body) {
				mast.body = JSON.parse(mast.body);
				const max = mast.body.rss.channel.item.length > 3 ? 3 : mast.body.rss.channel.item.length;
				for (let i = 0; i < max; i++) {
					news.push({
						html: mast.body.rss.channel.item[i].description._text,
						date: mast.body.rss.channel.item[i].pubDate._text,
						dateStr: dayjs(mast.body.rss.channel.item[i].pubDate._text).format('L LTS'),
						title: i18next.t('WELCOME_PAGE.MASTODON_UPDATE'),
						link: mast.body.rss.channel.item[i].link._text,
						type: 'mast',
					});
				}
			}
			if (system?.body) {
				for (const message of JSON.parse(system.body)) {
					news.push(message);
				}
			}
			news.sort((a, b) => {
				const dateA = new Date(a.date);
				const dateB = new Date(b.date);
				return dateA < dateB ? 1 : dateA > dateB ? -1 : 0;
			});
			setNews(news);
		} catch (_) {
			// error already display
		}
	};

	const toggleProfileModal = () => {
		showModal(context.globalDispatch, <ProfilModal scope="admin" />);
	};

	const displayModal = async () => {
		let migrationsToDo;
		try {
			migrationsToDo =
				(await commandBackend(WS_CMD.GET_MIGRATIONS_FRONTEND)).filter(res => !res.flag_done).length > 0;
		} catch (_) {
			migrationsToDo = false;
		}
		if (migrationsToDo) {
			navigate('/migrate');
		} else if (context?.globalState.settings.data.config?.Online.ErrorTracking === undefined) {
			showModal(context.globalDispatch, <OnlineStatsModal />);
		} else {
			getDownloadQueue();
		}
	};

	const enableCollection = (tid: string) => {
		if (
			Object.values(context.globalState.settings.data.config.Karaoke.Collections).filter(c => c).length !== 1 ||
			!context.globalState.settings.data.config.Karaoke.Collections[tid]
		) {
			try {
				const collections = context.globalState.settings.data.config.Karaoke.Collections;
				collections[tid] = !collections[tid];
				commandBackend(WS_CMD.UPDATE_SETTINGS, {
					setting: {
						Karaoke: {
							Collections: collections,
						},
					},
				});
			} catch (_) {
				// error already display
			}
		}
	};

	const getWebappMode = () => {
		if (context?.globalState.settings.data.config?.Frontend?.Mode === 0) {
			return i18next.t('SETTINGS.INTERFACE.WEBAPPMODE_CLOSED_SHORT');
		} else if (context?.globalState.settings.data.config?.Frontend?.Mode === 1) {
			return i18next.t('SETTINGS.INTERFACE.WEBAPPMODE_LIMITED_SHORT');
		} else if (context?.globalState.settings.data.config?.Frontend?.Mode === 2) {
			return i18next.t('SETTINGS.INTERFACE.WEBAPPMODE_OPEN_SHORT');
		}
	};

	const getCollections = async () => setCollections((await commandBackend(WS_CMD.GET_COLLECTIONS)).availableCollections);

	useEffect(() => {
		displayModal();
		getCatchphrase();
		getNewsFeed();
		getSessions();
		getRepositories();
		getCollections();
		getStats();
		updateRemoteData();
		getSocket().on('statsRefresh', getStats);
		timeout = setInterval(updateRemoteData, 500);
		return () => {
			clearInterval(timeout);
			getSocket().off('statsRefresh', getStats);
		};
	}, []);

	const sessionsList = useMemo(
		() =>
			sessions.map(session => {
				return { label: session.name, value: session.name };
			}),
		[sessions]
	);
	const [sessionQuery, setSessionQuery] = useState('');
	const queriedList = useLocalSearch(sessionsList, sessionQuery);
	return (
		<div className="start-page">
			<div className="wrapper welcome">
				<div className="logo">
					<img src={logo} alt="Logo Karaoke Mugen" />
				</div>
				<TasksEvent limit={3} styleTask="page-tasks-wrapper" />
				<div className="aside">
					<nav>
						<ul>
							<li>
								<a href="https://mugen.karaokes.moe/contact.html">
									<FontAwesomeIcon icon={faPencilAlt} />
									{i18next.t('WELCOME_PAGE.CONTACT')}
								</a>
							</li>
							<li>
								<a href="https://mugen.karaokes.moe/">
									<FontAwesomeIcon icon={faLink} />
									{i18next.t('WELCOME_PAGE.SITE')}
								</a>
							</li>
							<li>
								<a href="#" onClick={toggleProfileModal}>
									<FontAwesomeIcon icon={faUser} />
									<span>{context.globalState.settings.data.user.nickname}</span>
								</a>
							</li>
							<li>
								<a
									href="#"
									title={i18next.t('LOGOUT')}
									className="logout"
									onClick={() => logout(context.globalDispatch)}
								>
									<FontAwesomeIcon icon={faSignOutAlt} />
									<span>{i18next.t('LOGOUT')}</span>
								</a>
							</li>
						</ul>
					</nav>
					<div className="session-setting">
						{sessionsList.length > 0 ? (
							<>
								<article>
									<label>{i18next.t('WELCOME_PAGE.ACTIVE_SESSION')}</label>
									<Autocomplete
										value={activeSession?.name}
										options={queriedList}
										onType={setSessionQuery}
										onChange={editActiveSession}
										acceptNewValues={true}
									/>
								</article>
								<article title={i18next.t('WELCOME_PAGE.EDIT_SESSION')}>
									<a href={`/system/sessions/${activeSession?.seid}?route=/welcome`}>
										<FontAwesomeIcon icon={faEdit} />
									</a>
								</article>
							</>
						) : null}
					</div>
				</div>

				<main className="main">
					<section className="tiles-panel">
						{context?.globalState.settings.data.user?.flag_tutorial_done ? (
							<article className="tile-manage">
								<button type="button" onClick={() => navigate('/admin' + window.location.search)}>
									<FontAwesomeIcon icon={faCirclePlay} />
									<span>{i18next.t('WELCOME_PAGE.KARAMANAGER')}</span>
								</button>
							</article>
						) : (
							<article className="tile-tutorial">
								<button type="button" onClick={() => navigate('/admin' + window.location.search)}>
									<FontAwesomeIcon icon={faHandPointRight} />
									<span>{i18next.t('WELCOME_PAGE.GETSTARTED')}</span>
								</button>
							</article>
						)}
						<article className="tile-system">
							<button type="button" onClick={() => navigate('/system')}>
								<FontAwesomeIcon icon={faCog} />
								<span>{i18next.t('WELCOME_PAGE.ADMINISTRATION')}</span>
							</button>
						</article>
						<article className="tile-system">
							<button type="button" onClick={() => navigate('/public' + window.location.search)}>
								<FontAwesomeIcon icon={faUser} />
								<span>{i18next.t('WELCOME_PAGE.PUBLIC')}</span>
							</button>
						</article>
						<article className="tile-help">
							<button type="button" onClick={() => window.open('https://docs.karaokes.moe/')}>
								<FontAwesomeIcon icon={faQuestionCircle} />
								<span>{i18next.t('WELCOME_PAGE.HELP')}</span>
							</button>
						</article>
						<article className="tile-stats">
							<blockquote>
								<label>
									<FontAwesomeIcon icon={faChartLine} />
									{i18next.t('WELCOME_PAGE.STATS')}
								</label>
								<ul>
									<li onClick={() => navigate('/system/karas')}>
										<strong>{i18next.t('WELCOME_PAGE.STATS_KARAS')}</strong>
										<span>{stats?.karas}</span>
									</li>
									<li onClick={() => navigate('/system/tags')}>
										<strong>{i18next.t('WELCOME_PAGE.STATS_TAGS')}</strong>
										<span>{stats?.tags}</span>
									</li>
								</ul>
								<ul>
									<li>
										<strong>{i18next.t('WELCOME_PAGE.STATS_USAGETIME')}</strong>
										<span>{secondsTimeSpanToHMS(stats?.usagetime, 'dhm')}</span>
									</li>
									<li>
										<strong>{i18next.t('WELCOME_PAGE.STATS_PLAYTIME')}</strong>
										<span>{secondsTimeSpanToHMS(stats?.playtime, 'dhm')}</span>
									</li>
								</ul>
								<ul>
									<li>
										<strong>{i18next.t('VERSION')}</strong>
										<span>
											v{context.globalState.settings.data.version.number}{' '}
											<em>({context.globalState.settings.data.version.sha})</em>
										</span>
									</li>
									<li>
										<strong>{i18next.t('REMOTE_URL')}</strong>
										<span>
											{remoteStatus?.active ? (
												'host' in remoteStatus.info ? (
													<a
														href={`http${
															context.globalState.settings.data.config.Online.RemoteAccess
																.Secure ? 's' : ''
														}://${remoteStatus.info.host}`}
													>
														{remoteStatus.info.host}
													</a>
												) : (
													<>
														{remoteStatus.info.reason === 'OUTDATED_CLIENT'
															? i18next.t('REMOTE_STATUS.OUTDATED_CLIENT')
															: null}
														{remoteStatus.info.reason === 'UNKNOWN_COMMAND'
															? i18next.t('REMOTE_STATUS.OUTDATED')
															: null}
														{!['OUTDATED_CLIENT', 'UNKNOWN_COMMAND'].includes(
															remoteStatus.info.reason
														) ? (
															<span>
																{i18next.t('REMOTE_STATUS.DISCONNECTED')}{' '}
																{remoteStatus.info.reason}
															</span>
														) : null}
													</>
												)
											) : (
												<div onClick={() => navigate('/admin/options/karaoke')}>
													{i18next.t('REMOTE_STATUS.DISCONNECTED')}
												</div>
											)}
										</span>
									</li>
									<li>
										<strong>{i18next.t('SETTINGS.INTERFACE.WEBAPPMODE_SHORT')}</strong>
										<span>{getWebappMode()}</span>
									</li>
								</ul>
							</blockquote>
						</article>
						<article className="tile-repositories">
							<blockquote>
								<button type="button" onClick={() => navigate('/system/repositories')}>
									<FontAwesomeIcon icon={faNetworkWired} />
									{i18next.t('WELCOME_PAGE.REPOSITORY')}
								</button>
								<ul>
									{repositories.map(repository => {
										return (
											<li
												key={repository.Name}
												className={repository.Enabled ? '' : 'disabled'}
												onClick={() => navigate(`/system/repositories/${repository.Name}`)}
											>
												<FontAwesomeIcon icon={repository.Online ? faGlobe : faLaptop} />
												<span>{repository.Name}</span>
											</li>
										);
									})}
								</ul>
							</blockquote>
							<blockquote>
								<button type="button" onClick={() => navigate('/system/repositories')}>
									<FontAwesomeIcon icon={faNetworkWired} />
									{i18next.t('WELCOME_PAGE.COLLECTIONS')}
								</button>
								<ul>
									{collections.map(collection => {
										return (
											<li
												key={collection.name}
												className={
													context.globalState.settings.data.config.Karaoke.Collections &&
													context.globalState.settings.data.config.Karaoke.Collections[
														collection.tid
													]
														? ''
														: 'disabled'
												}
												onClick={() => enableCollection(collection.tid)}
											>
												<FontAwesomeIcon icon={faLayerGroup} />
												<span>
													{
														getTagInLocale(
															context.globalState.settings.data,
															collection as unknown as DBKaraTag
														).i18n
													}
												</span>
											</li>
										);
									})}
								</ul>
							</blockquote>
						</article>
					</section>

					<section className="feed-panel">
						<header>
							<div className="feed-panel-title">{i18next.t('WELCOME_PAGE.NEWS')}</div>
							<p>{catchphrase}</p>
						</header>
						<div>
							{news.map((article, index) => {
								return <WelcomePageArticle key={index} article={article} />;
							})}
						</div>
					</section>
				</main>
			</div>
		</div>
	);
}

export default WelcomePage;
