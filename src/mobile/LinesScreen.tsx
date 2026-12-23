import {
	Add24Filled,
	ClockDismiss24Regular,
	Copy24Regular,
	Delete24Regular,
	Dismiss24Regular,
} from "@fluentui/react-icons";
import { Button, IconButton, Text } from "@radix-ui/themes";
import { produce } from "immer";
import { useAtomValue, useSetAtom, useStore } from "jotai";
import { memo, type RefObject, useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useTopMenuActions } from "$/components/TopMenu/useTopMenuActions";
import { useLoadAudio } from "$/hooks/useLoadAudio";
import { activeLineIdsAtom, loadedAudioAtom } from "$/modules/audio/states";
import { clearWordTiming } from "$/modules/lyric-editor/utils/clear-word-timing";
import { duplicateLinesWithSections } from "$/modules/lyric-editor/utils/section-system";
import { hasNoTiming } from "$/modules/lyric-editor/utils/timing-status";
import { importLyricsDialogAtom } from "$/states/dialogs";
import {
	lyricLinesAtom,
	selectedLinesAtom,
	selectedWordsAtom,
} from "$/states/main";
import { type LyricLine, newLyricLine } from "$/types/ttml";
import { editSelectedLines, timeRange } from "./line-edits";

const LONG_PRESS_MS = 450;
const MOVE_TOLERANCE_PX = 10;

const LineRow = memo(
	({
		line,
		index,
		section,
		active,
		selected,
		onTap,
		onHold,
		held,
	}: {
		line: LyricLine;
		index: number;
		section?: string;
		active: boolean;
		selected: boolean;
		onTap: (id: string) => void;
		onHold: (id: string) => void;
		/** Shared by all rows: whether the press going on was a long one. */
		held: RefObject<boolean>;
	}) => {
		const { t } = useTranslation();
		const press = useRef<{ timer: number; x: number; y: number } | null>(null);
		const cancel = () => {
			if (press.current) window.clearTimeout(press.current.timer);
			press.current = null;
		};
		const sung = line.words.filter((word) => word.word.trim());
		const untimed = sung.filter(hasNoTiming).length;
		return (
			<>
				{section !== undefined && <div className="m-section">{section}</div>}
				<button
					type="button"
					className="m-line"
					data-line-id={line.id}
					data-active={active || undefined}
					data-selected={selected || undefined}
					data-duet={line.isDuet || undefined}
					data-bg={line.isBG || undefined}
					onPointerDown={(event) => {
						held.current = false;
						cancel();
						press.current = {
							x: event.clientX,
							y: event.clientY,
							timer: window.setTimeout(() => {
								held.current = true;
								onHold(line.id);
							}, LONG_PRESS_MS),
						};
					}}
					onPointerMove={(event) => {
						const at = press.current;
						if (
							at &&
							Math.hypot(event.clientX - at.x, event.clientY - at.y) >
								MOVE_TOLERANCE_PX
						)
							cancel();
					}}
					onPointerUp={cancel}
					onPointerCancel={cancel}
					onPointerLeave={cancel}
					onContextMenu={(event) => event.preventDefault()}
					onClick={() => {
						// The tap that ends a long press isn't a tap.
						if (!held.current) onTap(line.id);
						held.current = false;
					}}
				>
					<span className="m-line-no">{index + 1}</span>
					<span className="m-line-main">
						<span className="m-line-text">
							{line.words.map((word) => word.word).join("") || "(empty line)"}
						</span>
						{line.translatedLyric && (
							<span className="m-line-sub">{line.translatedLyric}</span>
						)}
						<span className="m-line-meta">
							{timeRange(line)}
							{untimed > 0 && untimed < sung.length && `, ${untimed} left`}
							{line.isBG && (
								<em>{t("contextMenu.bgLyric", "Background line")}</em>
							)}
							{line.isDuet && (
								<em>{t("contextMenu.duetLyric", "Duet line")}</em>
							)}
						</span>
					</span>
				</button>
			</>
		);
	},
);

const EmptyState = ({ onAdd }: { onAdd: () => void }) => {
	const { t } = useTranslation();
	const { onOpenFile } = useTopMenuActions();
	const { loadAudio } = useLoadAudio();
	const openImport = useSetAtom(importLyricsDialogAtom);
	const audio = useAtomValue(loadedAudioAtom);
	return (
		<div className="m-empty">
			<Text size="5" weight="bold">
				{t("app.empty.title", "No lyric lines")}
			</Text>
			<Text size="3" color="gray">
				Add a song and its lyrics, then time them in the Time tab.
			</Text>
			<Button
				size="4"
				variant={audio.size > 0 ? "soft" : "solid"}
				onClick={loadAudio}
			>
				{audio.size > 0
					? t("audioPanel.replaceAudio", "Replace")
					: t("spectrogram.loadAudio", "Load audio file")}
				{audio.size > 0 && audio instanceof File && ` (${audio.name})`}
			</Button>
			<Button
				size="4"
				variant={audio.size > 0 ? "solid" : "soft"}
				onClick={() => openImport(true)}
			>
				{t("beginnerGuide.empty.import", "Import lyrics")}
			</Button>
			<Button size="4" variant="soft" onClick={onOpenFile}>
				{t("beginnerGuide.empty.open", "Open lyrics file")}
			</Button>
			<Button size="3" variant="ghost" onClick={onAdd}>
				Type lines by hand
			</Button>
		</div>
	);
};

export const LinesScreen = ({
	selecting,
	setSelecting,
	onOpenLine,
}: {
	selecting: boolean;
	setSelecting: (on: boolean) => void;
	onOpenLine: (lineId: string) => void;
}) => {
	const store = useStore();
	const { t } = useTranslation();
	const { lyricLines, sections } = useAtomValue(lyricLinesAtom);
	const activeIds = useAtomValue(activeLineIdsAtom);
	const selectedIds = useAtomValue(selectedLinesAtom);
	const listRef = useRef<HTMLDivElement>(null);
	const labels = new Map(sections?.map(({ id, label }) => [id, label]));

	// Come back to the line that was being timed.
	useEffect(() => {
		const [id] = store.get(selectedLinesAtom);
		if (id)
			listRef.current
				?.querySelector(`[data-line-id="${CSS.escape(id)}"]`)
				?.scrollIntoView({ block: "center" });
	}, [store]);

	const held = useRef(false);
	const latest = useRef(selecting);
	latest.current = selecting;
	const toggle = useCallback(
		(id: string) => {
			const next = new Set(store.get(selectedLinesAtom));
			if (!next.delete(id)) next.add(id);
			store.set(selectedLinesAtom, next);
			store.set(selectedWordsAtom, new Set());
			if (next.size === 0) setSelecting(false);
		},
		[store, setSelecting],
	);
	const onTap = useCallback(
		(id: string) => (latest.current ? toggle(id) : onOpenLine(id)),
		[toggle, onOpenLine],
	);
	const onHold = useCallback(
		(id: string) => {
			if (latest.current) return toggle(id);
			store.set(selectedLinesAtom, new Set([id]));
			store.set(selectedWordsAtom, new Set());
			setSelecting(true);
		},
		[store, toggle, setSelecting],
	);

	const addLine = () => {
		const line = newLyricLine();
		store.set(lyricLinesAtom, (doc) => ({
			...doc,
			lyricLines: [...doc.lyricLines, line],
		}));
		onOpenLine(line.id);
	};
	const endSelection = () => {
		store.set(selectedLinesAtom, new Set());
		store.set(selectedWordsAtom, new Set());
		setSelecting(false);
	};

	if (lyricLines.length === 0) return <EmptyState onAdd={addLine} />;

	const chosen = lyricLines.filter((line) => selectedIds.has(line.id));
	const allBg = chosen.every((line) => line.isBG);
	const allDuet = chosen.every((line) => line.isDuet);

	return (
		<div className="m-screen">
			{selecting && (
				<div className="m-selection">
					<IconButton
						size="3"
						variant="ghost"
						color="gray"
						onClick={endSelection}
						aria-label={t("common.close", "Close")}
					>
						<Dismiss24Regular />
					</IconButton>
					<Text size="3" weight="medium">
						{chosen.length}
					</Text>
					<div className="m-selection-tools">
						<Button
							size="2"
							variant="soft"
							color="gray"
							onClick={() =>
								store.set(
									selectedLinesAtom,
									new Set(lyricLines.map((line) => line.id)),
								)
							}
						>
							All
						</Button>
						<Button
							size="2"
							aria-label="Background"
							variant={allBg ? "solid" : "soft"}
							onClick={() =>
								editSelectedLines(store, (l) => ({ ...l, isBG: !allBg }))
							}
						>
							BG
						</Button>
						<Button
							size="2"
							variant={allDuet ? "solid" : "soft"}
							onClick={() =>
								editSelectedLines(store, (l) => ({ ...l, isDuet: !allDuet }))
							}
						>
							Duet
						</Button>
					</div>
					<IconButton
						size="3"
						variant="ghost"
						aria-label="Clear timing"
						onClick={() =>
							store.set(lyricLinesAtom, (doc) =>
								clearWordTiming(doc, new Set(), selectedIds),
							)
						}
					>
						<ClockDismiss24Regular />
					</IconButton>
					<IconButton
						size="3"
						variant="ghost"
						aria-label="Duplicate"
						onClick={() => {
							store.set(lyricLinesAtom, (doc) =>
								produce(doc, (draft) => {
									const last = draft.lyricLines.reduce(
										(found, line, i) => (selectedIds.has(line.id) ? i : found),
										-1,
									);
									draft.lyricLines.splice(
										last + 1,
										0,
										...duplicateLinesWithSections(
											draft,
											selectedIds,
											draft.lyricLines[last]?.sectionId,
										),
									);
								}),
							);
							endSelection();
						}}
					>
						<Copy24Regular />
					</IconButton>
					<IconButton
						size="3"
						variant="ghost"
						color="red"
						aria-label="Delete lines"
						onClick={() => {
							store.set(lyricLinesAtom, (doc) => ({
								...doc,
								lyricLines: doc.lyricLines.filter(
									(line) => !selectedIds.has(line.id),
								),
							}));
							endSelection();
						}}
					>
						<Delete24Regular />
					</IconButton>
				</div>
			)}
			<div className="m-list" ref={listRef}>
				{lyricLines.map((line, index) => (
					<LineRow
						key={line.id}
						line={line}
						index={index}
						section={
							line.sectionId &&
							line.sectionId !== lyricLines[index - 1]?.sectionId
								? labels.get(line.sectionId)
								: undefined
						}
						active={activeIds.includes(line.id)}
						selected={selecting && selectedIds.has(line.id)}
						onTap={onTap}
						onHold={onHold}
						held={held}
					/>
				))}
				<Button size="3" variant="soft" onClick={addLine} mt="2">
					<Add24Filled /> Add line
				</Button>
			</div>
		</div>
	);
};
