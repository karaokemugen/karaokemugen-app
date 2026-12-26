import './KaraMenuModal.scss';

import {
	faArrowsTurnToDots,
	faBan,
	faCheckCircle,
	faCheckSquare,
	faExchangeAlt,
	faEye,
	faEyeSlash,
	faGift,
	faLongArrowAltLeft,
	faLongArrowAltRight,
	faStar,
	faUser,
} from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import i18next from 'i18next';
import { useContext, useEffect, useState } from 'react';

import { showModal } from '../../../store/actions/modal';
import GlobalContext from '../../../store/context';
import { getOppositePlaylistInfo, getPlaylistInfo } from '../../../utils/kara';
import { commandBackend } from '../../../utils/socket';
import { displayMessage, is_touch_device, isNonStandardPlaylist, nonStandardPlaylists } from '../../../utils/tools';
import { KaraElement } from '../../types/kara';
import { WS_CMD } from '../../../utils/ws.mjs';
import RequesterModal from './RequesterModal';

interface IProps {
	checkedKaras: KaraElement[];
	side: 'left' | 'right';
	topKaraMenu: number;
	leftKaraMenu: number;
	closeKaraMenu: () => void;
	transferKara: (event: any, pos?: number) => void;
}

function CheckedKaraMenuModal(props: IProps) {
	const context = useContext(GlobalContext);
	const [effectFavorite, setEffectFavorite] = useState(false);
	const [effectBlacklist, setEffectBlacklist] = useState(false);
	const [effectWhitelist, setEffectWhitelist] = useState(false);
	const [effectFree, setEffectFree] = useState(false);
	const [effectVisibility, setEffectVisibility] = useState(false);
	const [effectShuffle, setEffectShuffle] = useState(false);

	const freeKara = async () => {
		if (props.checkedKaras.length === 0) {
			displayMessage('warning', i18next.t('SELECT_KARAS_REQUIRED'));
			return;
		}
		try {
			await commandBackend(WS_CMD.EDIT_PLC, {
				plc_ids: props.checkedKaras.map(a => a.plcid),
				flag_free: true,
			});
			setEffectFree(true);
			setTimeout(props.closeKaraMenu, 350);
		} catch (_) {
			//already display
		}
	};

	const changeVisibilityKaraOn = () => {
		if (!props.checkedKaras || props.checkedKaras?.length === 0) {
			displayMessage('warning', i18next.t('SELECT_KARAS_REQUIRED'));
			return;
		}
		try {
			commandBackend(WS_CMD.EDIT_PLC, {
				plc_ids: props.checkedKaras.map(a => a.plcid),
				flag_visible: true,
			});
			setEffectVisibility(true);
			setTimeout(props.closeKaraMenu, 350);
		} catch (_) {
			//already display
		}
	};

	const changeVisibilityKaraOff = () => {
		if (props.checkedKaras.length === 0) {
			displayMessage('warning', i18next.t('SELECT_KARAS_REQUIRED'));
			return;
		}
		try {
			commandBackend(WS_CMD.EDIT_PLC, {
				plc_ids: props.checkedKaras.map(a => a.plcid),
				flag_visible: false,
			});
			setEffectVisibility(true);
			setTimeout(props.closeKaraMenu, 350);
		} catch (_) {
			//already display
		}
	};

	const makeFavorite = () => {
		if (props.checkedKaras.length === 0) {
			displayMessage('warning', i18next.t('SELECT_KARAS_REQUIRED'));
			return;
		}
		try {
			commandBackend(WS_CMD.ADD_FAVORITES, {
				kids: props.checkedKaras.map(a => a.kid),
			});
			setEffectFavorite(true);
			setTimeout(props.closeKaraMenu, 350);
		} catch (_) {
			//already display
		}
	};

	const addToBlacklist = () => {
		if (props.checkedKaras.length === 0) {
			displayMessage('warning', i18next.t('SELECT_KARAS_REQUIRED'));
			return;
		}
		try {
			commandBackend(WS_CMD.ADD_CRITERIAS, {
				criterias: props.checkedKaras.map(a => {
					return { type: 1001, value: a.kid, plaid: context.globalState.settings.data.state.blacklistPlaid };
				}),
			});
			setEffectBlacklist(true);
			setTimeout(props.closeKaraMenu, 350);
		} catch (_) {
			//already display
		}
	};

	const addToWhitelist = () => {
		if (props.checkedKaras.length === 0) {
			displayMessage('warning', i18next.t('SELECT_KARAS_REQUIRED'));
			return;
		}
		try {
			commandBackend(WS_CMD.ADD_CRITERIAS, {
				criterias: props.checkedKaras.map(a => {
					return { type: 1001, value: a.kid, plaid: context.globalState.settings.data.state.whitelistPlaid };
				}),
			});
			setEffectWhitelist(true);
			setTimeout(props.closeKaraMenu, 350);
		} catch (_) {
			//already display
		}
	};

	const shuffleSongs = () => {
		if (props.checkedKaras.length === 0) {
			displayMessage('warning', i18next.t('SELECT_KARAS_REQUIRED'));
			return;
		}
		try {
			commandBackend(
				WS_CMD.RANDOMIZE_PLC,
				{
					plc_ids: props.checkedKaras.map(a => a.plcid),
				},
				false,
				60000
			);
			setEffectShuffle(true);
			setTimeout(props.closeKaraMenu, 350);
		} catch (_) {
			//already display
		}
	};

	const changeRequester = () => {
		if (props.checkedKaras.length === 0) {
			displayMessage('warning', i18next.t('SELECT_KARAS_REQUIRED'));
			return;
		}
		props.closeKaraMenu();
		showModal(context.globalDispatch, <RequesterModal plcs={props.checkedKaras} />);
	};

	const handleClick = (e: MouseEvent) => {
		if (!(e.target as Element).closest('#modal') && !(e.target as Element).closest('.karaLineButton')) {
			e.preventDefault();
			props.closeKaraMenu();
		}
	};

	useEffect(() => {
		document.getElementById('root').addEventListener('click', handleClick);
		return () => {
			document.getElementById('root').removeEventListener('click', handleClick);
		};
	}, []);

	const playlist = getPlaylistInfo(props.side, context);
	const oppositePlaylist = getOppositePlaylistInfo(props.side, context);
	return (
		<ul
			className="dropdown-menu"
			style={{
				position: 'absolute',
				zIndex: 9998,
				bottom:
					window.innerHeight < props.topKaraMenu + 250
						? window.innerHeight - props.topKaraMenu + (is_touch_device() ? 65 : 35)
						: undefined,
				top: window.innerHeight < props.topKaraMenu + 250 ? undefined : props.topKaraMenu,
				left: window.innerWidth < props.leftKaraMenu + 250 ? window.innerWidth - 250 : props.leftKaraMenu,
			}}
		>
			{!isNonStandardPlaylist(oppositePlaylist.plaid) && !isNonStandardPlaylist(playlist.plaid) ? (
				<li>
					<div
						onClick={event => {
							props.transferKara(event);
							props.closeKaraMenu();
						}}
					>
						<FontAwesomeIcon icon={props.side === 'left' ? faLongArrowAltRight : faLongArrowAltLeft} />
						&nbsp;
						{i18next.t('KARA_MENU.TRANSFER_SELECT_KARA')}
					</div>
				</li>
			) : null}
			{!isNonStandardPlaylist(oppositePlaylist.plaid) && !isNonStandardPlaylist(playlist.plaid) ? (
				<li>
					<div
						onClick={event => {
							props.transferKara(event, -1);
							props.closeKaraMenu();
						}}
					>
						<FontAwesomeIcon icon={faExchangeAlt} />
						&nbsp;
						{i18next.t('KARA_MENU.TRANSFER_SELECT_KARA_AFTER_PLAYING')}
					</div>
				</li>
			) : null}
			{playlist.plaid !== nonStandardPlaylists.favorites ? (
				<li className="animate-button-container">
					<div onClick={makeFavorite}>
						<FontAwesomeIcon icon={faStar} />
						&nbsp;
						{i18next.t('KARA_MENU.FAV')}
					</div>
					<div className={`animate-button-success${effectFavorite ? ' activate' : ''}`}>
						<FontAwesomeIcon icon={faCheckSquare} />
						&nbsp;
						{i18next.t('KARA_MENU.FAVORITES_ADDED')}
					</div>
				</li>
			) : null}
			{!isNonStandardPlaylist(playlist.plaid) &&
			!playlist.flag_smart &&
			!playlist.flag_blacklist &&
			!playlist.flag_whitelist ? (
				<li>
					<div onClick={changeRequester}>
						<FontAwesomeIcon icon={faUser} />
						&nbsp;
						{i18next.t('KARA_MENU.CHANGE_REQUESTER')}
					</div>
				</li>
			) : null}
			{playlist.flag_current || playlist.flag_public ? (
				<li className="animate-button-container">
					<div onClick={freeKara} title={i18next.t('KARA_MENU.FREE')}>
						<FontAwesomeIcon icon={faGift} />
						&nbsp;
						{i18next.t('KARA_MENU.FREE_SHORT')}
					</div>
					<div className={`animate-button-success${effectFree ? ' activate' : ''}`}>
						<FontAwesomeIcon icon={faCheckSquare} />
						&nbsp;
						{i18next.t('KARA_MENU.FREED')}
					</div>
				</li>
			) : null}
			{!isNonStandardPlaylist(playlist.plaid) ? (
				<li className="animate-button-container">
					<div onClick={changeVisibilityKaraOn} title={i18next.t('KARA_MENU.VISIBLE_ON')}>
						<FontAwesomeIcon icon={faEye} />
						&nbsp;
						{i18next.t('KARA_MENU.VISIBLE_ON_SHORT')}
					</div>
					<div className={`animate-button-success${effectVisibility ? ' activate' : ''}`}>
						<FontAwesomeIcon icon={faCheckSquare} />
						&nbsp;
						{i18next.t('KARA_MENU.SHOWN')}
					</div>
				</li>
			) : null}
			{!isNonStandardPlaylist(playlist.plaid) ? (
				<li className="animate-button-container">
					<div onClick={changeVisibilityKaraOff} title={i18next.t('KARA_MENU.VISIBLE_OFF')}>
						<FontAwesomeIcon icon={faEyeSlash} />
						&nbsp;
						{i18next.t('KARA_MENU.VISIBLE_OFF_SHORT')}
					</div>
					<div className={`animate-button-success${effectVisibility ? ' activate' : ''}`}>
						<FontAwesomeIcon icon={faCheckSquare} />
						&nbsp;
						{i18next.t('KARA_MENU.HIDDEN')}
					</div>
				</li>
			) : null}
			{!playlist.flag_blacklist ? (
				<li className="animate-button-container">
					<div onClick={addToBlacklist}>
						<FontAwesomeIcon icon={faBan} />
						&nbsp;
						{i18next.t('KARA_MENU.ADD_BLACKLIST')}
					</div>
					<div className={`animate-button-success${effectBlacklist ? ' activate' : ''}`}>
						<FontAwesomeIcon icon={faCheckSquare} />
						&nbsp;
						{i18next.t('KARA_MENU.BLACKLISTED')}
					</div>
				</li>
			) : null}
			{!playlist.flag_whitelist ? (
				<li className="animate-button-container">
					<div onClick={addToWhitelist}>
						<FontAwesomeIcon icon={faCheckCircle} />
						&nbsp;
						{i18next.t('KARA_MENU.ADD_WHITELIST')}
					</div>
					<div className={`animate-button-success${effectWhitelist ? ' activate' : ''}`}>
						<FontAwesomeIcon icon={faCheckSquare} />
						&nbsp;
						{i18next.t('KARA_MENU.WHITELISTED')}
					</div>
				</li>
			) : null}
			{!isNonStandardPlaylist(playlist.plaid) ? (
				<li className="animate-button-container">
					<div onClick={shuffleSongs}>
						<FontAwesomeIcon icon={faArrowsTurnToDots} />
						&nbsp;
						{i18next.t('KARA_MENU.SHUFFLE')}
					</div>
					<div className={`animate-button-success${effectShuffle ? ' activate' : ''}`}>
						<FontAwesomeIcon icon={faCheckSquare} />
						&nbsp;
						{i18next.t('KARA_MENU.SHUFFLED')}
					</div>
				</li>
			) : null}
		</ul>
	);
}

export default CheckedKaraMenuModal;
