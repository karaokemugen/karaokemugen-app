import { faCheck, faTimes } from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import i18next from 'i18next';
import { useContext, useEffect, useState } from 'react';

import { User } from '../../../../../src/lib/types/user';
import { closeModal } from '../../../store/actions/modal';
import GlobalContext from '../../../store/context';
import { useLocalSearch } from '../../../utils/hooks';
import { commandBackend } from '../../../utils/socket';
import { WS_CMD } from '../../../utils/ws.mjs';
import { KaraElement } from '../../types/kara';
import Autocomplete, { AutocompleteOption, AutocompleteOptions } from '../generic/Autocomplete';

interface IProps {
	plcs: Partial<KaraElement>[];
}

function RequesterModal(props: IProps) {
	const context = useContext(GlobalContext);
	const [users, setUsers] = useState<AutocompleteOptions>([]);
	const [name, setName] = useState('');
	const suggestions = useLocalSearch(users, name);

	const getUserList = async () => {
		const response: User[] = await commandBackend(WS_CMD.GET_USERS);
		setUsers(
			response
				.filter(u => u.type < 2 || u.flag_temporary || u.flag_logged_in) // Skip unused guests
				.map(u => ({ label: `${u.nickname} (${u.login})`, value: u.login }))
		);
	};

	const closeModalWithContext = () => closeModal(context.globalDispatch);

	const changeRequester = (requester: AutocompleteOption) => {
		if (!requester.label.trim()) return;
		commandBackend(WS_CMD.EDIT_PLC, {
			plc_ids: props.plcs.map(plc => plc.plcid),
			...(users.includes(requester) ? { username: requester.value as string } : { nickname: requester.label }),
		}).catch(() => {});
		closeModalWithContext();
	};

	const keyObserverHandler = (e: KeyboardEvent) => {
		if (e.code === 'Escape') {
			closeModalWithContext();
		}
	};

	useEffect(() => {
		getUserList();
		document.addEventListener('keyup', keyObserverHandler);
		return () => {
			document.removeEventListener('keyup', keyObserverHandler);
		};
	}, []);

	return (
		<div className="modal modalPage">
			<div className="modal-dialog modal-sm">
				<div className="modal-content">
					<ul className="modal-header">
						<h4 className="modal-title">{i18next.t('KARA_MENU.CHANGE_REQUESTER')}</h4>
						<button className="closeModal" onClick={closeModalWithContext}>
							<FontAwesomeIcon icon={faTimes} />
						</button>
					</ul>
					<div className="modal-body" style={{ overflow: 'visible' }}>
						<div className="modal-message">{i18next.t('MODAL.REQUESTER_MODAL.HINT')}</div>
						<div className="form">
							<Autocomplete
								value={props.plcs.length === 1 ? props.plcs[0].nickname : ''}
								options={suggestions}
								onType={setName}
								onChange={changeRequester}
								acceptNewValues={true}
								provideLabels={true}
								inputProps={{ autoFocus: true, maxLength: 50 }}
							/>
						</div>
					</div>
					<div className="modal-footer">
						<button
							type="button"
							className="btn btn-action btn-primary other"
							onClick={closeModalWithContext}
						>
							<FontAwesomeIcon icon={faTimes} /> {i18next.t('CANCEL')}
						</button>
						<button
							type="button"
							className="btn btn-action btn-default ok"
							onClick={() => changeRequester({ label: name, value: name })}
						>
							<FontAwesomeIcon icon={faCheck} /> {i18next.t('SUBMIT')}
						</button>
					</div>
				</div>
			</div>
		</div>
	);
}

export default RequesterModal;
