import {
	Link24Filled,
	LinkDismiss24Regular,
	Options24Regular,
	Speaker224Regular,
} from "@fluentui/react-icons";
import { IconButton, Popover, Slider, Text } from "@radix-ui/themes";
import { useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { OptionPicker } from "$/components/OptionPicker";
import { audioEngine } from "$/modules/audio/audio-engine";
import { audioPlayingAtom } from "$/modules/audio/states";
import { lineDisplayNumbersAtom } from "$/modules/lyric-editor/states/document-structure";
import {
	type ProcessedLyricLine,
	processedLyricLinesAtom,
} from "$/modules/segmentation/utils/segment-processing";
import spectrogramStyles from "$/modules/spectrogram/components/AudioSpectrogram.module.css";
import {
	PlayheadCursor,
	ScrubHandle,
} from "$/modules/spectrogram/components/Playhead";
import { TileComponent } from "$/modules/spectrogram/components/TileComponent";
import { TimelineRuler } from "$/modules/spectrogram/components/TimelineRuler";
import { useAudioSpectrogram } from "$/modules/spectrogram/hooks/useAudioSpectrogram";
import { useFollowPlayhead } from "$/modules/spectrogram/hooks/useFollowPlayhead";
import { useScrollTransform } from "$/modules/spectrogram/hooks/useScrollTransform";
import {
	spectrogramHeightAtom,
	spectrogramScrollLeftAtom,
	spectrogramZoomAtom,
} from "$/modules/spectrogram/states";
import { previewLineAtom } from "$/modules/spectrogram/states/dnd";
import {
	FREQUENCY_SCALES,
	isFrequencyScale,
	isTopFrequency,
	TOP_FREQUENCIES,
} from "$/modules/spectrogram/utils/frequency-scale";
import { WORD_DETAIL_MIN_ZOOM } from "$/modules/spectrogram/utils/zoom";
import { selectedLinesAtom, selectedWordsAtom } from "$/states/main";
import { msToTimestamp } from "$/utils/timestamp";
import { soundDelayAtom } from "./sound-delay";
import { type LineRow, layoutRows } from "./timeline-edit";
import { useTimelineGestures } from "./useTimelineGestures";

/** Lines this close to the view are drawn too, so scrolling has them ready. */
const DRAW_AHEAD_PX = 400;
/** Splits closer than this would leave no room to swipe. */
const MIN_SPLIT_PX = 22;
const MAX_SPLIT_PX = 32;
const noop = () => {};

/**
 * A word's text. One that's too long for its box goes small, and every other
 * one a row lower, so it can run on over the next word.
 */
const WordLabel = ({
	text,
	width,
	room,
	index,
}: {
	text: string;
	width: number;
	/** Up to the end of the next word. */
	room: number;
	index: number;
}) => {
	if (width >= text.length * 9 + 6) return <span>{text}</span>;
	if (room < 16) return null;
	return (
		<span
			className="m-tl-small"
			style={{ top: index % 2 ? 18 : 2, maxWidth: room - 4 }}
		>
			{text}
		</span>
	);
};

const TimelineLine = memo(
	({
		line,
		zoom,
		place,
		number,
		selectedWord,
		dragging,
	}: {
		line: ProcessedLyricLine;
		zoom: number;
		place: LineRow;
		number?: number;
		/** Set on the selected line only; "" when none of its words is. */
		selectedWord?: string;
		dragging: boolean;
	}) => {
		const px = (ms: number) => (ms / 1000) * zoom;
		const words = zoom < WORD_DETAIL_MIN_ZOOM ? [] : line.segments;
		const picked = words.find(
			(word) => word.type === "word" && word.id === selectedWord,
		);
		return (
			<div
				className="m-tl-line"
				data-selected={selectedWord !== undefined || undefined}
				style={{
					left: px(line.startTime),
					width: px(line.endTime - line.startTime),
					top: `${(place.row / place.rows) * 100}%`,
					height: `${100 / place.rows}%`,
				}}
			>
				<div className="m-tl-bar" data-part="bar" data-line={line.id}>
					<span>{number}</span>
				</div>
				{words.map(
					(word, index) =>
						word.type === "word" && (
							<div
								key={word.id}
								className="m-tl-word"
								data-part="word"
								data-line={line.id}
								data-word={word.id}
								data-selected={word === picked || undefined}
								data-open={words[index + 1]?.type === "gap" || undefined}
								style={{
									left: px(word.startTime - line.startTime),
									width: px(word.endTime - word.startTime),
								}}
							>
								<WordLabel
									text={word.word}
									width={px(word.endTime - word.startTime)}
									room={px(
										(words[index + 1]?.endTime ?? word.endTime) -
											word.startTime,
									)}
									index={index}
								/>
							</div>
						),
				)}
				{place.rows <= 2 &&
					words.map((word, index) => {
						const width = px(word.endTime - word.startTime);
						if (word.type !== "word" || width < MIN_SPLIT_PX) return null;
						// The split after a word belongs to the next one, if it touches.
						const edges =
							words[index + 1]?.type === "word"
								? (["start"] as const)
								: (["start", "end"] as const);
						return edges.map((edge) => {
							const time = edge === "start" ? word.startTime : word.endTime;
							// The picked word's own handles are there instead.
							if (
								picked &&
								(time === picked.startTime || time === picked.endTime)
							)
								return null;
							const reach = Math.min(MAX_SPLIT_PX, width);
							// Lines often touch, so their outer splits sit inside them.
							const inset =
								time === line.startTime
									? reach / 4
									: time === line.endTime
										? -reach / 4
										: 0;
							return (
								<div
									key={`${word.id}-${edge}`}
									className="m-tl-split"
									data-part={edge}
									data-split=""
									data-line={line.id}
									data-word={word.id}
									style={{
										left: px(time - line.startTime) - reach / 2 + inset,
										width: reach,
									}}
								/>
							);
						});
					})}
				{picked &&
					(["start", "end"] as const).map((edge) => {
						const time = edge === "start" ? picked.startTime : picked.endTime;
						return (
							<div
								key={edge}
								className="m-tl-handle"
								data-part={edge}
								data-line={line.id}
								data-word={picked.id}
								style={{ left: px(time - line.startTime) }}
							>
								{dragging && (
									<span className="m-tl-time">{msToTimestamp(time)}</span>
								)}
							</div>
						);
					})}
			</div>
		);
	},
);

const TimelineLines = ({ width }: { width: number }) => {
	const lines = useAtomValue(processedLyricLinesAtom);
	const numbers = useAtomValue(lineDisplayNumbersAtom);
	const preview = useAtomValue(previewLineAtom);
	const zoom = useAtomValue(spectrogramZoomAtom);
	const scrollLeft = useAtomValue(spectrogramScrollLeftAtom);
	const selectedLines = useAtomValue(selectedLinesAtom);
	const [selectedWord] = useAtomValue(selectedWordsAtom);
	const rows = useMemo(() => layoutRows(lines), [lines]);
	const from = ((scrollLeft - DRAW_AHEAD_PX) / zoom) * 1000;
	const to = ((scrollLeft + width + DRAW_AHEAD_PX) / zoom) * 1000;

	return lines.map((source, index) => {
		const line = preview?.id === source.id ? preview : source;
		const place = rows.get(source.id);
		if (!place || line.endTime < from || line.startTime > to) return null;
		return (
			<TimelineLine
				key={source.id}
				line={line}
				zoom={zoom}
				place={place}
				number={numbers[index]}
				selectedWord={
					selectedLines.has(source.id) ? (selectedWord ?? "") : undefined
				}
				dragging={line === preview}
			/>
		);
	});
};

/** Brings a word picked elsewhere into view while the song is paused. */
function useShowPickedWord(width: number) {
	const store = useStore();
	const [wordId] = useAtomValue(selectedWordsAtom);
	useEffect(() => {
		// A word being dragged is in view already, right under the finger.
		if (store.get(previewLineAtom)) return;
		if (!wordId || width === 0 || store.get(audioPlayingAtom)) return;
		for (const line of store.get(processedLyricLinesAtom)) {
			const word = line.segments.find((segment) => segment.id === wordId);
			if (!word) continue;
			const zoom = store.get(spectrogramZoomAtom);
			const middle = ((word.startTime + word.endTime) / 2000) * zoom;
			const x = middle - store.get(spectrogramScrollLeftAtom);
			if (x < width * 0.1 || x > width * 0.9)
				store.set(spectrogramScrollLeftAtom, Math.max(0, middle - width / 2));
			return;
		}
	}, [store, wordId, width]);
}

const PlayWordButton = () => {
	const lines = useAtomValue(processedLyricLinesAtom);
	const [wordId] = useAtomValue(selectedWordsAtom);
	const word = useMemo(
		() =>
			lines
				.flatMap((line) => line.segments)
				.find((segment) => segment.id === wordId),
		[lines, wordId],
	);
	return (
		<IconButton
			size="3"
			variant="ghost"
			color="gray"
			disabled={!word}
			onClick={() => {
				if (!word) return;
				audioEngine.pauseMusic();
				void audioEngine.auditionRange(
					word.startTime / 1000,
					word.endTime / 1000,
				);
			}}
			aria-label="Play only this word"
		>
			<Speaker224Regular />
		</IconButton>
	);
};

export const Timeline = () => {
	const view = useAudioSpectrogram();
	const {
		audioBuffer,
		zoom,
		scrollLeft,
		containerWidth,
		scrollContainerRef,
		t,
	} = view;
	const contentRef = useRef<HTMLDivElement>(null);
	const rootRef = useRef<HTMLDivElement>(null);
	const setImageHeight = useSetAtom(spectrogramHeightAtom);
	const [linked, setLinked] = useState(true);
	const [soundDelay, setSoundDelay] = useAtom(soundDelayAtom);

	useFollowPlayhead(scrollContainerRef);
	useScrollTransform(contentRef, zoom, scrollLeft, view.isZooming, true);
	useTimelineGestures(rootRef, linked);
	useShowPickedWord(containerWidth);

	// The image is drawn at the height it's shown at.
	useEffect(() => {
		const container = scrollContainerRef.current;
		if (!container) return;
		const observer = new ResizeObserver(([entry]) => {
			const height = Math.round(entry.contentRect.height / 10) * 10;
			if (height > 0) setImageHeight(Math.max(100, height));
		});
		observer.observe(container);
		return () => observer.disconnect();
	}, [scrollContainerRef, setImageHeight]);

	return (
		<div className="m-tl">
			<div
				className="m-tl-view"
				ref={rootRef}
				// Taps also send mouse events, which the desktop parts would act on.
				onMouseDownCapture={(event) => {
					event.preventDefault();
					event.stopPropagation();
				}}
				onContextMenu={(event) => event.preventDefault()}
				role="application"
				aria-label="Spectrogram"
			>
				<TimelineRuler
					ref={view.rulerRef}
					zoom={zoom}
					duration={audioBuffer?.duration ?? 0}
					containerWidth={containerWidth}
					onScrubStart={noop}
				/>
				<ScrubHandle
					scrollContainerRef={scrollContainerRef}
					scrollLeft={scrollLeft}
					zoom={zoom}
					containerWidth={containerWidth}
				/>
				<div
					ref={scrollContainerRef}
					className={spectrogramStyles.virtualScrollContainer}
				>
					<div
						ref={contentRef}
						className={spectrogramStyles.virtualScrollContent}
						style={{ width: Math.ceil(view.totalWidth) }}
					>
						{view.visibleTiles.map((tile) => (
							<TileComponent key={tile.tileId} {...tile} />
						))}
						<TimelineLines width={containerWidth} />
						<PlayheadCursor zoom={zoom} />
					</div>
				</div>
			</div>
			<div className="m-tl-tools">
				<PlayWordButton />
				<IconButton
					size="3"
					variant={linked ? "soft" : "ghost"}
					color={linked ? undefined : "gray"}
					onClick={() => setLinked((value) => !value)}
					aria-pressed={linked}
					aria-label="Move touching words together"
				>
					{linked ? <Link24Filled /> : <LinkDismiss24Regular />}
				</IconButton>
				<Popover.Root>
					<Popover.Trigger>
						<IconButton
							size="3"
							variant="ghost"
							color="gray"
							aria-label={t("spectrogram.settings", "Spectrogram settings")}
						>
							<Options24Regular />
						</IconButton>
					</Popover.Trigger>
					<Popover.Content side="left" className="m-tl-settings">
						<Text size="2">
							Sound delay: {soundDelay > 0 && "+"}
							{soundDelay} ms
						</Text>
						<Slider
							size="3"
							min={-100}
							max={500}
							step={10}
							value={[soundDelay]}
							onValueChange={([value]) => setSoundDelay(value)}
							aria-label="Sound delay"
						/>
						<Text size="1" color="gray">
							Raise it if the playhead runs ahead of what you hear.
						</Text>
						<Text size="2">Brightness</Text>
						<Slider
							size="3"
							min={view.minGain}
							max={view.maxGain}
							step={0.5}
							value={[view.gain]}
							onValueChange={([value]) => view.setGain(value)}
							aria-label="Brightness"
						/>
						<Text size="2">
							{t("spectrogram.topFrequency", "Top frequency")}
						</Text>
						<OptionPicker
							value={view.topFrequency}
							onValueChange={(value) => {
								if (isTopFrequency(value)) view.setTopFrequency(value);
							}}
							label={t("spectrogram.topFrequency", "Top frequency")}
							options={TOP_FREQUENCIES.map((top) => ({
								value: top,
								label: t(`spectrogram.top.${top}`, top),
							}))}
							size="2"
							variant="segmented"
							fullWidth
						/>
						<Text size="2">
							{t("spectrogram.frequencyScale", "Frequency scale")}
						</Text>
						<OptionPicker
							value={view.frequencyScale}
							onValueChange={(value) => {
								if (isFrequencyScale(value)) view.setFrequencyScale(value);
							}}
							label={t("spectrogram.frequencyScale", "Frequency scale")}
							options={FREQUENCY_SCALES.map((scale) => ({
								value: scale,
								label: t(`spectrogram.scale.${scale}`, scale),
							}))}
							size="2"
							variant="segmented"
							fullWidth
						/>
					</Popover.Content>
				</Popover.Root>
			</div>
		</div>
	);
};
