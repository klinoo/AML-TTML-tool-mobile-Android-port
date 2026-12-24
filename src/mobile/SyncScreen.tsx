import {
	ChevronLeft24Filled,
	ChevronRight24Filled,
	DeviceEq24Regular,
	Edit24Regular,
	PlayCircle24Regular,
} from "@fluentui/react-icons";
import { Button, IconButton, Text } from "@radix-ui/themes";
import { useAtom, useAtomValue, useStore } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { memo, type PointerEvent, useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { audioEngine } from "$/modules/audio/audio-engine";
import { activeLineIdsAtom, loadedAudioAtom } from "$/modules/audio/states";
import { hasNoTiming } from "$/modules/lyric-editor/utils/timing-status";
import { selectedWordTargetAtom } from "$/modules/time-mode-editing/word-actions";
import {
	keyMoveNextWordAtom,
	keyMovePrevWordAtom,
	keySyncEndAtom,
	keySyncNextAtom,
	keySyncStartAtom,
} from "$/states/keybindings";
import {
	lyricLinesAtom,
	selectedLinesAtom,
	selectedWordsAtom,
} from "$/states/main";
import type { LyricLine } from "$/types/ttml";
import { forceInvokeKeyBindingAtom } from "$/utils/keybindings";
import { ensureSyncCursor, selectWord, timeRange } from "./line-edits";
import { Timeline } from "./Timeline";

/** How far before a word playback starts, to hear it coming. */
const LEAD_IN_MS = 1500;

const showSpectrogramAtom = atomWithStorage("mobile_showSpectrogram", true);

const SyncLine = memo(
	({
		line,
		cursor,
		active,
		onPick,
	}: {
		line: LyricLine;
		/** The current word's id, only on the line that holds it. */
		cursor?: string;
		active: boolean;
		onPick: (lineId: string, wordId: string) => void;
	}) => (
		<div
			className="m-sync-line"
			data-line-id={line.id}
			data-current={cursor !== undefined || undefined}
			data-active={active || undefined}
			data-duet={line.isDuet || undefined}
			data-bg={line.isBG || undefined}
			data-skipped={line.ignoreSync || undefined}
		>
			{line.words.map((word) =>
				word.word.trim() ? (
					<button
						type="button"
						key={word.id}
						className="m-sync-word"
						data-timed={!hasNoTiming(word) || undefined}
						aria-current={word.id === cursor || undefined}
						onClick={() => onPick(line.id, word.id)}
					>
						{word.word}
					</button>
				) : (
					<span key={word.id} className="m-space" />
				),
			)}
		</div>
	),
);

const CurrentWord = () => {
	const target = useAtomValue(selectedWordTargetAtom);
	const { lyricLines } = useAtomValue(lyricLinesAtom);
	const word = target && lyricLines[target.lineIndex]?.words[target.wordIndex];
	if (!word) return null;
	return (
		<Text size="1" color="gray" className="m-current">
			<b>{word.word}</b> {timeRange(word)}
		</Text>
	);
};

export const SyncScreen = ({
	onEditWord,
}: {
	onEditWord: (lineId: string, wordId: string) => void;
}) => {
	const store = useStore();
	const { t } = useTranslation();
	const { lyricLines } = useAtomValue(lyricLinesAtom);
	const activeIds = useAtomValue(activeLineIdsAtom);
	const [lineId] = useAtomValue(selectedLinesAtom);
	const [wordId] = useAtomValue(selectedWordsAtom);
	const [showSpectrogram, setShowSpectrogram] = useAtom(showSpectrogramAtom);
	const hasAudio = useAtomValue(loadedAudioAtom).size > 0;
	const listRef = useRef<HTMLDivElement>(null);
	const hasLines = lyricLines.length > 0;
	const timeline = hasAudio && showSpectrogram;

	useEffect(() => {
		if (hasLines) ensureSyncCursor(store);
	}, [store, hasLines]);

	const first = useRef(true);
	useEffect(() => {
		if (!lineId) return;
		listRef.current
			?.querySelector(`[data-line-id="${CSS.escape(lineId)}"]`)
			?.scrollIntoView({
				block: "center",
				behavior: first.current ? "instant" : "smooth",
			});
		first.current = false;
	}, [lineId]);

	// In landscape the lyrics are one row, which scrolls sideways instead.
	useEffect(() => {
		const list = listRef.current;
		if (!wordId || !list || getComputedStyle(list).flexDirection !== "row")
			return;
		list
			.querySelector("[aria-current]")
			?.scrollIntoView({ inline: "center", block: "nearest" });
	}, [wordId]);

	const onPick = useCallback(
		(line: string, word: string) => selectWord(store, line, word),
		[store],
	);

	// The timestamp comes from the press itself, not from when it's handled.
	const pad = (action: typeof keySyncNextAtom) => ({
		onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
			event.preventDefault();
			forceInvokeKeyBindingAtom(store, action, event.nativeEvent);
		},
		onClick: (event: React.MouseEvent) => {
			// Screen readers and keyboards click without a pointer press.
			if (event.detail === 0)
				forceInvokeKeyBindingAtom(store, action, event.nativeEvent);
		},
		onContextMenu: (event: React.MouseEvent) => event.preventDefault(),
	});

	const playFromWord = () => {
		const line = lyricLines.find((item) => item.id === lineId);
		const index = line?.words.findIndex((item) => item.id === wordId) ?? -1;
		// An untimed word starts from the last timed one before it.
		const before = lyricLines
			.slice(0, line ? lyricLines.indexOf(line) : 0)
			.flatMap((item) => item.words)
			.concat(line?.words.slice(0, index + 1) ?? []);
		const from = before
			.filter((word) => word.word.trim() && !hasNoTiming(word))
			.pop();
		void audioEngine.resumeOrSeekMusic(
			Math.max(0, (from?.startTime ?? 0) - LEAD_IN_MS) / 1000,
		);
	};

	if (!hasLines)
		return (
			<div className="m-empty">
				<Text size="5" weight="bold">
					{t("app.empty.title", "No lyric lines")}
				</Text>
				<Text size="3" color="gray">
					Add lyrics in the Edit tab first.
				</Text>
			</div>
		);

	return (
		<div className="m-screen m-sync" data-timeline={timeline || undefined}>
			<div className="m-list m-sync-list" ref={listRef}>
				{lyricLines.map((line) => (
					<SyncLine
						key={line.id}
						line={line}
						cursor={line.id === lineId ? (wordId ?? "") : undefined}
						active={activeIds.includes(line.id)}
						onPick={onPick}
					/>
				))}
			</div>
			{timeline && <Timeline />}
			<div className="m-pads">
				<div className="m-pad-tools">
					<IconButton
						size="3"
						variant="soft"
						color={timeline ? undefined : "gray"}
						disabled={!hasAudio}
						onClick={() => setShowSpectrogram((value) => !value)}
						aria-pressed={timeline}
						aria-label={t(
							"audioPanel.expandSpectrogram",
							"Expand / collapse spectrogram",
						)}
					>
						<DeviceEq24Regular />
					</IconButton>
					<IconButton
						size="3"
						variant="soft"
						color="gray"
						disabled={!hasAudio}
						onClick={playFromWord}
						aria-label="Play from this word"
					>
						<PlayCircle24Regular />
					</IconButton>
					<CurrentWord />
					<IconButton
						size="3"
						variant="soft"
						color="gray"
						disabled={!lineId || !wordId}
						onClick={() => lineId && wordId && onEditWord(lineId, wordId)}
						aria-label="Edit this word"
					>
						<Edit24Regular />
					</IconButton>
					<IconButton
						size="3"
						variant="soft"
						color="gray"
						{...pad(keyMovePrevWordAtom)}
						aria-label={t("touchSyncPanel.prevWord", "Previous word")}
					>
						<ChevronLeft24Filled />
					</IconButton>
					<IconButton
						size="3"
						variant="soft"
						color="gray"
						{...pad(keyMoveNextWordAtom)}
						aria-label={t("touchSyncPanel.nextWord", "Next word")}
					>
						<ChevronRight24Filled />
					</IconButton>
				</div>
				<div className="m-pad-row">
					<Button
						className="m-pad"
						variant="soft"
						disabled={!hasAudio}
						{...pad(keySyncStartAtom)}
					>
						{t("ribbonBar.syncMode.startSync", "Start")}
					</Button>
					<Button
						className="m-pad m-pad-main"
						disabled={!hasAudio}
						{...pad(keySyncNextAtom)}
					>
						{t("ribbonBar.syncMode.continuousSync", "Next")}
					</Button>
					<Button
						className="m-pad"
						variant="soft"
						disabled={!hasAudio}
						{...pad(keySyncEndAtom)}
					>
						{t("ribbonBar.syncMode.endSync", "End")}
					</Button>
				</div>
			</div>
		</div>
	);
};
