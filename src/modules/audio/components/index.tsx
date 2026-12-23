/*
 * Copyright 2023-2025 Steve Xiao (stevexmh@qq.com) and contributors.
 *
 * 本源代码文件是属于 AMLL TTML Tool 项目的一部分。
 * This source code file is a part of AMLL TTML Tool project.
 * 本项目的源代码的使用受到 GNU GENERAL PUBLIC LICENSE version 3 许可证的约束，具体可以参阅以下链接。
 * Use of this source code is governed by the GNU GPLv3 license that can be found through the following link.
 *
 * https://github.com/spicylyrics/ttml-tool/blob/main/LICENSE
 */

import {
	ChevronDownFilled,
	ChevronUpFilled,
	PauseFilled,
	PlayFilled,
} from "@fluentui/react-icons";
import { Card, Flex, IconButton, Inset, Text, Tooltip } from "@radix-ui/themes";
import { useAtomValue } from "jotai";
import {
	type CSSProperties,
	type FC,
	memo,
	useCallback,
	useState,
} from "react";
import { useTranslation } from "react-i18next";
import { audioEngine } from "$/modules/audio/audio-engine";
import { AudioMenu } from "$/modules/audio/components/AudioMenu";
import { AudioSlider } from "$/modules/audio/components/AudioSlider";
import { useAudioEngineSync } from "$/modules/audio/hooks/useAudioEngineSync";
import { usePlaybackActions } from "$/modules/audio/hooks/usePlaybackActions";
import {
	audioPlayingAtom,
	currentDurationAtom,
	currentTimeAtom,
} from "$/modules/audio/states";
import { AuditionKeyBinding } from "$/modules/keyboard/components/AuditionKeyBinding";
import { AudioSpectrogram } from "$/modules/spectrogram/components/AudioSpectrogram";
import {
	keyPlaybackRateDownAtom,
	keyPlaybackRateResetAtom,
	keyPlaybackRateUpAtom,
	keyPlayPauseAtom,
	keySeekBackwardAtom,
	keySeekForwardAtom,
	keyVolumeDownAtom,
	keyVolumeUpAtom,
} from "$/states/keybindings.ts";
import { useKeyBindingAtom } from "$/utils/keybindings.ts";
import { msToTimestamp } from "$/utils/timestamp.ts";

const AudioPlaybackKeyBinding = memo(() => {
	const actions = usePlaybackActions();

	useKeyBindingAtom(keyPlayPauseAtom, actions.playPause, [actions]);
	useKeyBindingAtom(keySeekForwardAtom, actions.seekForward, [actions], {
		repeat: true,
	});
	useKeyBindingAtom(keySeekBackwardAtom, actions.seekBackward, [actions], {
		repeat: true,
	});
	useKeyBindingAtom(keyVolumeUpAtom, actions.volumeUp, [actions]);
	useKeyBindingAtom(keyVolumeDownAtom, actions.volumeDown, [actions]);
	useKeyBindingAtom(keyPlaybackRateUpAtom, actions.faster, [actions]);
	useKeyBindingAtom(keyPlaybackRateDownAtom, actions.slower, [actions]);
	useKeyBindingAtom(keyPlaybackRateResetAtom, actions.resetSpeed, [actions]);

	return null;
});

// Never wrap or shrink: the inherited overflow-wrap breaks off the last digit
// when the fallback monospace font (Menlo on macOS) runs wider than min-width.
const timeLabelStyle: CSSProperties = {
	minWidth: "5.5em",
	flexShrink: 0,
	whiteSpace: "nowrap",
	fontVariantNumeric: "tabular-nums",
	color: "var(--audio-bar-text, inherit)",
	fontFamily: "var(--timestamp-font-family)",
};

const CurrentTimeLabel: FC = () => {
	const currentTime = useAtomValue(currentTimeAtom);
	return (
		<Text size="2" style={{ ...timeLabelStyle, textAlign: "left" }}>
			{msToTimestamp(currentTime)}
		</Text>
	);
};

export const AudioControls: FC = memo(() => {
	const audioLoaded = useAudioEngineSync();
	const [spectrogramVisible, setSpectrogramVisible] = useState(false);
	const currentDuration = useAtomValue(currentDurationAtom);
	const audioPlaying = useAtomValue(audioPlayingAtom);
	const { t } = useTranslation();

	const onTogglePlay = useCallback(() => {
		if (audioEngine.musicPlaying) {
			audioEngine.pauseMusic();
		} else {
			audioEngine.resumeOrSeekMusic();
		}
	}, []);

	return (
		<Card
			data-guide-target="audio"
			m="0"
			style={
				{
					backgroundColor: "var(--audio-bar-bg, var(--rt-color-panel-solid))",
					height: "100%",
					minHeight: 0,
					borderRadius: 0,
					// borderRadius alone leaves the Inset and card background rounded.
					"--card-border-radius": "0px",
				} as CSSProperties
			}
		>
			<Inset>
				<AudioPlaybackKeyBinding />
				<AuditionKeyBinding />
				<Flex direction="column">
					<div style={{ display: spectrogramVisible ? "flex" : "none" }}>
						{spectrogramVisible && <AudioSpectrogram />}
					</div>
					<Flex
						align="center"
						px="2"
						gapX="2"
						data-guide-target="audio-playback-bar"
					>
						<AudioMenu />
						<Tooltip content={t("audioPanel.playPause", "暂停 / 播放音乐")}>
							<IconButton
								my="2"
								ml="0"
								variant="soft"
								disabled={!audioLoaded}
								onClick={onTogglePlay}
								aria-label={t("audioPanel.playPause", "Play / pause music")}
								aria-pressed={audioPlaying}
							>
								{audioPlaying ? <PauseFilled /> : <PlayFilled />}
							</IconButton>
						</Tooltip>
						<CurrentTimeLabel />
						<AudioSlider />
						<Text size="2" style={timeLabelStyle}>
							{msToTimestamp(currentDuration)}
						</Text>
						<Tooltip
							content={t("audioPanel.expandSpectrogram", "展开 / 收起频谱图")}
						>
							<IconButton
								my="2"
								ml="0"
								variant="soft"
								onClick={() => setSpectrogramVisible(!spectrogramVisible)}
								aria-label={t(
									"audioPanel.expandSpectrogram",
									"Expand / collapse spectrogram",
								)}
								aria-expanded={spectrogramVisible}
							>
								{spectrogramVisible ? (
									<ChevronDownFilled />
								) : (
									<ChevronUpFilled />
								)}
							</IconButton>
						</Tooltip>
					</Flex>
				</Flex>
			</Inset>
		</Card>
	);
});

export default AudioControls;
