import './PlaylistHeader.scss';

import {
	faCheckSquare as farCheckSquare,
	faClock as farClock,
	faSquare as farSquare,
} from '@fortawesome/free-regular-svg-icons';
import {
	faArrowRight,
	faCog,
	faEraser,
	faFilter,
	faFire,
	faListOl,
	faListUl,
	faSlidersH,
	faSortAlphaDown,
	faThumbsUp,
	faWrench,
} from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import i18next from 'i18next';
import { MouseEvent as MouseEventReact, useContext, useRef, useState } from 'react';
import { Trans } from 'react-i18next';

import { DBPL } from '../../../../../src/types/database/playlist';
import { setFilterValue } from '../../../store/actions/frontendContext';
import { closeModal, showModal } from '../../../store/actions/modal';
import GlobalContext from '../../../store/context';
import { useTagSearch } from '../../../utils/hooks';
import {
	getOppositePlaylistInfo,
	getPlaylistInfo,
	setOppositePlaylistInfo,
	setPlaylistInfo,
} from '../../../utils/kara';
import { getPlaylistIcon } from '../../../utils/playlist';
import { tagTypes, YEARS } from '../../../utils/tagTypes';
import { isNonStandardPlaylist, nonStandardPlaylists } from '../../../utils/tools';
import { KaraElement } from '../../types/kara';
import Autocomplete from '../generic/Autocomplete';
import SelectWithIcon from '../generic/SelectWithIcon';
import CheckedKaraMenuModal from '../modals/CheckedKaraMenuModal';
import PlaylistCommandsModal from '../modals/PlaylistCommandsModal';
import ActionsButtons from './ActionsButtons';
import KaraReviews from './KaraReviews';

interface IProps {
	side: 'left' | 'right';
	playlistList: DBPL[];
	searchMenuOpen?: boolean;
	checkedKaras: KaraElement[];
	selectAllKarasChecked: boolean;
	criteriasOpen: boolean;
	refreshLibraryBanner: boolean;
	getPlaylist: (searchType?: 'search' | 'recent' | 'requested', orderByLikes?: boolean) => void;
	onChangeTags: (type: number | string, value: string) => void;
	addAllKaras: () => void;
	selectAllKaras: () => void;
	transferCheckedKaras: () => void;
	deleteCheckedKaras: () => void;
	deleteCheckedFavorites: () => void;
	addCheckedKaras: () => void;
	refuseCheckedKara: () => void;
	acceptCheckedKara: () => void;
	toggleSearchMenu?: () => void;
	addRandomKaras: () => void;
	downloadAllMedias: () => void;
	openCloseCriterias: () => void;
}

function PlaylistHeader(props: IProps) {
	const timer = useRef<NodeJS.Timeout>(undefined);

	const context = useContext(GlobalContext);
	const [tagType, setTagType] = useState(2);
	const [karaMenu, setKaraMenu] = useState(false);
	const [playlistCommands, setPlaylistCommands] = useState(false);
	const [activeFilterUUID, setActiveFilterUUID] = useState('');
	const [orderByLikes, setOrderByLikes] = useState(false);
	const [activeFilter, setActiveFilter] = useState<'search' | 'recent' | 'requested'>('search');
	const [searchFilter, setSearchFilter] = useState(
		props.side === 'left'
			? context.globalState.frontendContext.filterValue1
			: context.globalState.frontendContext.filterValue2
	);

	const getKarasList = (activeFilter: 'search' | 'recent' | 'requested', orderByLikes = false) => {
		setActiveFilter(activeFilter);
		setOrderByLikes(orderByLikes);
		props.getPlaylist(activeFilter, orderByLikes);
	};

	const onChangeTags = (value: string) => {
		setActiveFilterUUID(value);
		props.onChangeTags(tagType, value);
	};

	const getListToSelect = () => {
		return props.playlistList.map(playlist => {
			return {
				value: playlist?.plaid,
				label: playlist?.name,
				icons: getPlaylistIcon(playlist, context),
			};
		});
	};

	const getFlagLabel = (playlist: DBPL) => {
		if (playlist?.flag_public && playlist?.flag_current) return ` (${i18next.t('FLAGS.CURRENT_PUBLIC')})`;
		if (playlist?.flag_public) return ` (${i18next.t('FLAGS.PUBLIC')})`;
		if (playlist?.flag_current) return ` (${i18next.t('FLAGS.CURRENT')})`;
		return '';
	};

	const openPlaylistCommands = (event: MouseEventReact) => {
		document.getElementById('root').click();
		if (event?.currentTarget) {
			const element = (event.currentTarget as Element).getBoundingClientRect();
			showModal(
				context.globalDispatch,
				<PlaylistCommandsModal
					side={props.side}
					criteriasOpen={props.criteriasOpen}
					topKaraMenu={element.bottom}
					leftKaraMenu={element.left}
					closePlaylistCommands={closePlaylistCommands}
					addAllKaras={props.addAllKaras}
					addRandomKaras={props.addRandomKaras}
					downloadAllMedias={props.downloadAllMedias}
					getListToSelect={getListToSelect}
				/>
			);
			setPlaylistCommands(true);
		}
	};

	const closePlaylistCommands = () => {
		closeModal(context.globalDispatch);
		setPlaylistCommands(false);
	};

	const openKaraMenu = (event: MouseEventReact) => {
		document.getElementById('root').click();
		if (event?.currentTarget) {
			const element = (event.currentTarget as Element).getBoundingClientRect();

			showModal(
				context.globalDispatch,
				<CheckedKaraMenuModal
					checkedKaras={props.checkedKaras}
					side={props.side}
					topKaraMenu={element.bottom}
					leftKaraMenu={element.left}
					closeKaraMenu={closeKaraMenu}
					transferKara={props.transferCheckedKaras}
				/>
			);
			setKaraMenu(true);
		}
	};

	const closeKaraMenu = () => {
		closeModal(context.globalDispatch);
		setKaraMenu(false);
	};

	const changeFilterValue = e => {
		setSearchFilter(e.target.value);
		clearTimeout(timer.current);
		timer.current = setTimeout(
			() => setFilterValue(context.globalDispatch, e.target.value, props.side, playlist?.plaid),
			1000
		);
	};

	const [tags, tagSearch] = useTagSearch(tagType, context);

	const playlist = getPlaylistInfo(props.side, context);
	const oppositePlaylist = getOppositePlaylistInfo(props.side, context);
	const plCommandsContainer = !props.criteriasOpen ? (
		<div className="actionDiv">
			<div className="btn-group">
				<button
					title={i18next.t('ADVANCED.SELECT_ALL')}
					onClick={() => {
						props.selectAllKaras();
					}}
					className="btn btn-default karaLineButton"
				>
					{props.selectAllKarasChecked ? (
						<FontAwesomeIcon icon={farCheckSquare} />
					) : (
						<FontAwesomeIcon icon={farSquare} />
					)}
				</button>
				<ActionsButtons
					side={props.side}
					scope="admin"
					isHeader={true}
					addKara={props.addCheckedKaras}
					deleteKara={props.deleteCheckedKaras}
					refuseKara={props.refuseCheckedKara}
					acceptKara={props.acceptCheckedKara}
					deleteFavorite={props.deleteCheckedFavorites}
					checkedKaras={props.checkedKaras?.length}
				/>
				<button
					title={i18next.t('KARA_MENU.KARA_COMMANDS')}
					onClick={event => {
						karaMenu ? closeKaraMenu() : openKaraMenu(event);
					}}
					className={'btn btn-action showPlaylistCommands karaLineButton' + (karaMenu ? ' btn-primary' : '')}
				>
					<FontAwesomeIcon icon={faWrench} />
				</button>
			</div>
		</div>
	) : null;

	const searchMenu = (
		<div className="searchMenuContainer">
			{[nonStandardPlaylists.library, nonStandardPlaylists.animelist].includes(playlist?.plaid) ? (
				<div className="filterContainer">
					<div
						className="filterButton"
						onClick={() => {
							setActiveFilterUUID('');
							props.onChangeTags(tagType, '');
						}}
					>
						<FontAwesomeIcon icon={faEraser} /> <span>{i18next.t('CLEAR_FILTER')}</span>
					</div>
					<select
						className="filterElement filterTags"
						onChange={e => {
							setTagType(parseInt(e.target.value));
							tagSearch('', parseInt(e.target.value));
							setActiveFilterUUID('');
						}}
						value={tagType}
					>
						{Object.entries(tagTypes).map(([key, value]) => (
							<option key={value.type} value={value.type}>
								{i18next.t(`TAG_TYPES.${key}_other`)}
							</option>
						))}
						<option key={YEARS.type} value={YEARS.type}>
							{i18next.t('DETAILS.YEAR')}
						</option>
					</select>
					<div className="filterElement filterTagsOptions">
						<Autocomplete
							value={activeFilterUUID || ''}
							options={tags}
							onType={tagSearch}
							onChange={onChangeTags}
						/>
					</div>
				</div>
			) : null}
			<div className="filterContainer">
				<div
					tabIndex={0}
					className={'filterElement ' + (activeFilter === 'search' ? 'filterElementActive' : '')}
					onClick={() => getKarasList('search')}
					onKeyDown={() => getKarasList('search')}
				>
					<FontAwesomeIcon icon={!isNonStandardPlaylist(playlist?.plaid) ? faListOl : faSortAlphaDown} />{' '}
					{i18next.t('VIEW_STANDARD')}
				</div>
				{isNonStandardPlaylist(playlist?.plaid) ? (
					<div
						tabIndex={0}
						className={'filterElement ' + (activeFilter === 'recent' ? 'filterElementActive' : '')}
						onClick={() => getKarasList('recent')}
						onKeyDown={() => getKarasList('recent')}
					>
						<FontAwesomeIcon icon={farClock} /> {i18next.t('VIEW_RECENT')}
					</div>
				) : null}
				{playlist?.plaid === nonStandardPlaylists.library ? (
					<div
						tabIndex={0}
						className={'filterElement ' + (activeFilter === 'requested' ? 'filterElementActive' : '')}
						onClick={() => getKarasList('requested')}
						onKeyDown={() => getKarasList('requested')}
					>
						<FontAwesomeIcon icon={faFire} /> {i18next.t('VIEW_POPULAR')}
					</div>
				) : null}
				{!isNonStandardPlaylist(playlist?.plaid) ? (
					<div
						tabIndex={0}
						className={'filterElement ' + (orderByLikes ? 'filterElementActive' : '')}
						onClick={() => getKarasList(undefined, true)}
						onKeyDown={() => getKarasList(undefined, true)}
						title={i18next.t('VIEW_LIKES_TOOLTIP')}
					>
						<FontAwesomeIcon icon={faThumbsUp} /> {i18next.t('VIEW_LIKES')}
					</div>
				) : null}
			</div>
		</div>
	);
	return (
		<>
			<div className="panel-heading plDashboard">
				<div className="btn-group">
					<div className="dropdown">
						<button
							title={i18next.t('ADVANCED.PLAYLIST_COMMANDS')}
							onClick={event => {
								playlistCommands ? closePlaylistCommands() : openPlaylistCommands(event);
							}}
							className={
								'btn btn-default showPlaylistCommands karaLineButton' +
								(playlistCommands ? ' btn-primary' : '')
							}
						>
							<FontAwesomeIcon icon={faCog} />
						</button>
					</div>
					<SelectWithIcon
						list={getListToSelect()}
						value={playlist?.plaid?.toString()}
						onChange={(value: any) => {
							if (props.searchMenuOpen) props.toggleSearchMenu();
							setPlaylistInfo(props.side, context, value);
						}}
					/>

					<div className="btn-group">
						{isNonStandardPlaylist(playlist?.plaid) ? (
							<button
								type="button"
								title={i18next.t('PLAYLIST_HEADER.FILTERS')}
								className={
									'btn btn-default karaLineButton' +
									(props.searchMenuOpen ||
									activeFilter !== 'search' ||
									activeFilterUUID !== '' ||
									orderByLikes
										? ' btn-primary'
										: '')
								}
								onClick={props.toggleSearchMenu}
							>
								<FontAwesomeIcon icon={faFilter} />
								{activeFilter !== 'search' || activeFilterUUID !== ''
									? i18next.t('PLAYLIST_HEADER.ACTIVE_FILTER')
									: null}
							</button>
						) : null}
						{playlist?.flag_smart ? (
							<button
								type="button"
								title={i18next.t(
									props.criteriasOpen ? 'PLAYLIST_HEADER.SHOW_SONGS' : 'PLAYLIST_HEADER.EDIT_CRITERIA'
								)}
								className={'btn btn-default' + (props.criteriasOpen ? ' btn-primary' : '')}
								onClick={props.openCloseCriterias}
							>
								<FontAwesomeIcon icon={props.criteriasOpen ? faListUl : faSlidersH} />
								{i18next.t(
									props.criteriasOpen ? 'PLAYLIST_HEADER.SHOW_SONGS' : 'PLAYLIST_HEADER.EDIT_CRITERIA'
								)}
							</button>
						) : null}
					</div>
				</div>
				<div className="plSearch">
					<input
						type="text"
						placeholder={`\uF002 ${i18next.t('SEARCH')}`}
						value={searchFilter}
						onChange={changeFilterValue}
						disabled={props.criteriasOpen}
					/>
					<button
						className="btn"
						onClick={() => {
							setSearchFilter('');
							setFilterValue(context.globalDispatch, '', props.side, playlist?.plaid);
						}}
					>
						<FontAwesomeIcon icon={faEraser} />
					</button>
				</div>
				{plCommandsContainer}
			</div>
			<div className="panel-heading mobile">
				<select value={playlist?.plaid} onChange={e => setPlaylistInfo(props.side, context, e.target.value)}>
					{props.playlistList?.map(playlist => {
						return (
							<option key={playlist?.plaid} value={playlist?.plaid}>
								{playlist?.name}
								{getFlagLabel(playlist)}
							</option>
						);
					})}
				</select>
				<FontAwesomeIcon icon={faArrowRight} />
				<select
					value={oppositePlaylist?.plaid}
					onChange={e => setOppositePlaylistInfo(props.side, context, e.target.value)}
				>
					{props.playlistList?.map(playlist => {
						return (
							<option key={playlist?.plaid} value={playlist?.plaid}>
								{playlist?.name}
								{getFlagLabel(playlist)}
							</option>
						);
					})}
				</select>
			</div>
			{props.searchMenuOpen ? searchMenu : null}
			{playlist?.flag_public && !playlist?.flag_current && playlist.karacount > 0 ? (
				<p className="playlist-tooltip">
					<a
						href="#"
						onClick={() => {
							showModal(context.globalDispatch, <KaraReviews side={props.side} />);
						}}
					>
						<strong>{i18next.t('KAROULETTE.START')}</strong>
					</a>
				</p>
			) : null}
			{playlist?.flag_smart ? (
				!props.criteriasOpen ? (
					<p className="playlist-tooltip">
						<Trans
							i18nKey="CRITERIA.EXPL"
							components={{ 1: <a href="#" onClick={() => props.openCloseCriterias()} /> }}
							defaults=""
						/>
					</p>
				) : (
					<p className="playlist-tooltip">
						<Trans
							i18nKey="CRITERIA.EXPL_OPEN"
							components={{ 1: <a href="#" onClick={() => props.openCloseCriterias()} /> }}
							defaults=""
						/>
					</p>
				)
			) : null}
			{props.refreshLibraryBanner && playlist.plaid === nonStandardPlaylists.library ? (
				<p className="playlist-tooltip-refresh">
					<Trans
						i18nKey="PLAYLIST_HEADER.REFRESH_LIBRARY_BANNER"
						components={{ 1: <a href="#" onClick={() => props.getPlaylist()} /> }}
						defaults=""
					/>
				</p>
			) : null}
		</>
	);
}

export default PlaylistHeader;
