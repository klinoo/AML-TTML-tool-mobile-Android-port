import {
	FastForward24Filled,
	Pause24Filled,
	Play24Filled,
	Rewind24Filled,
} from "@fluentui/react-icons";
import { Button, IconButton, Text } from "@radix-ui/themes";
import { useAtomValue } from "jotai";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useLoadAudio } from "$/hooks/useLoadAudio";
import { audioEngine } from "$/modules/audio/audio-engine";
import { AudioMenu } from "$/modules/audio/components/AudioMenu";
import { AudioSlider } from "$/modules/audio/components/AudioSlider";
import { useAudioEngineSync } from "$/modules/audio/hooks/useAudioEngineSync";
import {
	audioPlayingAtom,
	audioTaskStateAtom,
	currentDurationAtom,
	currentTimeAtom,
} from "$/modules/audio/states";
import { msToTimestamp } from "$/utils/timestamp";
import { nativeBridge } from "./bridge";

const JUMP_SECONDS = 3;

const jump = (seconds: number) =>
	audioEngine.seekMusic(
		Math.min(
			audioEngine.musicDuration,
			Math.max(0, audioEngine.musicCurrentTime + seconds),
		),
	);

const Clock = () => {
	const time = useAtomValue(currentTimeAtom);
	const duration = useAtomValue(currentDurationAtom);
	return (
		<Text size="2" className="m-clock">
			{msToTimestamp(time)}
			<Text size="1" color="gray">
				{" / "}
				{msToTimestamp(duration, { ms: false })}
			</Text>
		</Text>
	);
};

/** @param quiet leave the load button to the empty screen, which has its own */
export const Player = ({ quiet }: { quiet: boolean }) => {
	const { t } = useTranslation();
	const loaded = useAudioEngineSync();
	const playing = useAtomValue(audioPlayingAtom);
	const task = useAtomValue(audioTaskStateAtom);
	const { loadAudio } = useLoadAudio();

	useEffect(() => {
		nativeBridge()?.keepScreenOn(playing);
	}, [playing]);

	useEffect(() => {
		const onHide = () => {
			if (document.hidden && audioEngine.musicPlaying) audioEngine.pauseMusic();
		};
		document.addEventListener("visibilitychange", onHide);
		return () => document.removeEventListener("visibilitychange", onHide);
	}, []);

	return (
		<div className="m-player" hidden={!loaded && quiet && !task}>
			{/* Kept mounted: it draws the waveform and sets the song's length. */}
			<div className="m-wave" hidden={!loaded}>
				<AudioSlider />
			</div>
			{loaded ? (
				<div className="m-player-row">
					<AudioMenu />
					<Clock />
					<IconButton
						size="3"
						variant="ghost"
						color="gray"
						onClick={() => jump(-JUMP_SECONDS)}
						aria-label={`Back ${JUMP_SECONDS} seconds`}
					>
						<Rewind24Filled />
					</IconButton>
					<IconButton
						size="4"
						radius="full"
						onClick={() => {
							if (playing) audioEngine.pauseMusic();
							else void audioEngine.resumeOrSeekMusic();
						}}
						aria-label={t("audioPanel.playPause", "Play / pause music")}
					>
						{playing ? <Pause24Filled /> : <Play24Filled />}
					</IconButton>
					<IconButton
						size="3"
						variant="ghost"
						color="gray"
						onClick={() => jump(JUMP_SECONDS)}
						aria-label={`Forward ${JUMP_SECONDS} seconds`}
					>
						<FastForward24Filled />
					</IconButton>
				</div>
			) : (
				<Button
					size="3"
					variant="soft"
					loading={task !== null}
					onClick={loadAudio}
				>
					{t("spectrogram.loadAudio", "Load audio file")}
				</Button>
			)}
		</div>
	);
};
