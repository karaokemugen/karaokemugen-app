import { useContext } from 'react';
import { useAsyncMemo } from 'use-async-memo';

import { DBKara } from '../../../../../src/lib/types/database/kara';
import GlobalContext from '../../../store/context';
import { isRemote } from '../../../utils/socket';
import { getProtocolForOnline, isRepoOnline } from '../../../utils/tools';
import { Scope } from '../../types/scope';

interface Props {
	show: boolean;
	kara: DBKara;
	scope: Scope;
}

export default function VideoPreview(props: Props) {
	const context = useContext(GlobalContext);

	const videoLink = useAsyncMemo<string>(
		async () => {
			if (isRepoOnline(context, props.kara.repository)) {
				const { subchecksum, mediasize } = await fetch(
					`${getProtocolForOnline(context, props.kara.repository)}://${props.kara.repository}/api/karas/${props.kara.kid}`
				).then(r => r.json());
				return props.kara.mediasize !== mediasize
					? videoLink
					: `${getProtocolForOnline(context, props.kara.repository)}://${props.kara.repository}/hardsubs/${props.kara.kid}.${props.kara.mediasize}.${subchecksum || 'no_ass_file'}.mp4`;
			} else {
				return videoLink;
			}
		},
		[props.kara.kid],
		(isRemote() || props.kara.download_status !== 'DOWNLOADED') && isRepoOnline(context, props.kara.repository)
			? `${getProtocolForOnline(context, props.kara.repository)}://${props.kara.repository}/downloads/medias/${props.kara.mediafile}`
			: `/medias/${props.kara.mediafile}`
	);

	return props.show ? (
		<video
			src={videoLink}
			controls={true}
			autoPlay={true}
			loop={true}
			playsInline={true}
			onLoadStart={e => (e.currentTarget.volume = 0.5)}
			className={`modal-video${props.scope === 'public' ? ' public' : ''}`}
		/>
	) : null;
}
