import { Button, Text } from "@radix-ui/themes";
import { produce } from "immer";
import { useAtomValue, useStore } from "jotai";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { audioEngine } from "$/modules/audio/audio-engine";
import { loadedAudioAtom } from "$/modules/audio/states";
import { deleteWordsFromLines } from "$/modules/lyric-editor/utils/normalize-line-time";
import {
	nudgeWordEnd,
	nudgeWordStart,
} from "$/modules/lyric-editor/utils/nudge-timing";
import { insertLinesInSection } from "$/modules/lyric-editor/utils/section-system";
import { hasNoTiming } from "$/modules/lyric-editor/utils/timing-status";
import { segmentationLearnedRulesAtom } from "$/modules/segmentation/states";
import { openSplitSelectedWord } from "$/modules/time-mode-editing/word-actions";
import { lyricLinesAtom } from "$/states/main";
import { type LyricLine, type LyricWord, newLyricLine } from "$/types/ttml";
import { msToTimestamp, parseTimespan } from "$/utils/timestamp";
import { DraftField } from "./DraftField";
import {
	copyOfLine,
	editLine,
	joinWithNext,
	patchWord,
	selectWord,
} from "./line-edits";
import { retextLine } from "./retext-line";
import { Sheet } from "./Sheet";

const STEPS = [-100, -10, 10, 100];

const TimeRow = ({
	label,
	line,
	word,
	edge,
}: {
	label: string;
	line: LyricLine;
	word: LyricWord;
	edge: "startTime" | "endTime";
}) => {
	const store = useStore();
	const hasAudio = useAtomValue(loadedAudioAtom).size > 0;
	const nudge = edge === "startTime" ? nudgeWordStart : nudgeWordEnd;
	const set = (ms: number) =>
		editLine(store, line.id, (l) => patchWord(l, word.id, { [edge]: ms }));
	return (
		<div className="m-time">
			<div className="m-time-field">
				<DraftField
					label={label}
					value={msToTimestamp(word[edge])}
					onCommit={(text) => {
						try {
							set(parseTimespan(text.trim()));
						} catch {
							// Not a time; the field goes back to the saved one.
						}
					}}
				/>
				<Button
					size="3"
					variant="soft"
					disabled={!hasAudio}
					onClick={() => set(Math.round(audioEngine.musicCurrentTime * 1000))}
				>
					Playhead
				</Button>
			</div>
			<div className="m-steps">
				{STEPS.map((step) => (
					<Button
						key={step}
						size="3"
						variant="soft"
						color="gray"
						disabled={hasNoTiming(word)}
						aria-label={`${label} ${step} ms`}
						onClick={() =>
							editLine(store, line.id, (l) => nudge(l, word.id, step))
						}
					>
						{step > 0 ? `+${step}` : `−${-step}`}
					</Button>
				))}
			</div>
		</div>
	);
};

const WordEditor = ({
	line,
	word,
	onDone,
}: {
	line: LyricLine;
	word: LyricWord;
	onDone: () => void;
}) => {
	const store = useStore();
	const { t } = useTranslation();
	const hasAudio = useAtomValue(loadedAudioAtom).size > 0;
	const next = line.words[line.words.indexOf(word) + 1];
	return (
		<section className="m-word-editor">
			<div className="m-two">
				<DraftField
					label={t("ribbonBar.editMode.wordContent", "Word content")}
					value={word.word}
					onCommit={(text) => {
						if (text.trim())
							editLine(store, line.id, (l) =>
								patchWord(l, word.id, { word: text }),
							);
					}}
				/>
				<DraftField
					label={t("ribbonBar.editMode.romanWord", "Word romanization")}
					value={word.romanWord}
					onCommit={(romanWord) =>
						editLine(store, line.id, (l) =>
							patchWord(l, word.id, { romanWord }),
						)
					}
				/>
			</div>
			<TimeRow
				label={t("ribbonBar.editMode.startTime", "Start time")}
				line={line}
				word={word}
				edge="startTime"
			/>
			<TimeRow
				label={t("ribbonBar.editMode.endTime", "End time")}
				line={line}
				word={word}
				edge="endTime"
			/>
			<div className="m-actions">
				<Button
					size="3"
					variant="soft"
					disabled={!hasAudio || word.endTime <= word.startTime}
					onClick={() =>
						void audioEngine.auditionRange(
							word.startTime / 1000,
							word.endTime / 1000,
						)
					}
				>
					Play word
				</Button>
				<Button
					size="3"
					variant="soft"
					onClick={() => {
						selectWord(store, line.id, word.id);
						onDone();
						openSplitSelectedWord(store);
					}}
				>
					{t("contextMenu.splitWord", "Split word...")}
				</Button>
				<Button
					size="3"
					variant="soft"
					disabled={!next?.word.trim()}
					onClick={() =>
						editLine(store, line.id, (l) => joinWithNext(l, word.id))
					}
				>
					Join next syllable
				</Button>
				<Button
					size="3"
					variant="soft"
					disabled={hasNoTiming(word)}
					onClick={() =>
						editLine(store, line.id, (l) =>
							patchWord(l, word.id, { startTime: 0, endTime: 0 }),
						)
					}
				>
					Clear timing
				</Button>
				<Button
					size="3"
					variant="soft"
					color="red"
					onClick={() =>
						editLine(store, line.id, (l) => {
							const copy = { ...l };
							deleteWordsFromLines([copy], new Set([word.id]));
							return copy;
						})
					}
				>
					Delete word
				</Button>
			</div>
		</section>
	);
};

export const LineSheet = ({
	target,
	onClose,
	onOpenLine,
}: {
	target: { lineId: string; wordId?: string } | null;
	onClose: () => void;
	onOpenLine: (lineId: string) => void;
}) => {
	const store = useStore();
	const { t } = useTranslation();
	const { lyricLines } = useAtomValue(lyricLinesAtom);
	const rules = useAtomValue(segmentationLearnedRulesAtom);
	const [wordId, setWordId] = useState<string | undefined>();
	useEffect(() => setWordId(target?.wordId), [target]);

	const index = lyricLines.findIndex((line) => line.id === target?.lineId);
	const line = lyricLines[index];
	const word = line?.words.find((item) => item.id === wordId);
	// The line can go away under the sheet, e.g. by undo.
	useEffect(() => {
		if (target && !line) onClose();
	}, [target, line, onClose]);

	const insert = (at: number, added: LyricLine) => {
		store.set(lyricLinesAtom, (doc) =>
			produce(doc, (draft) => {
				insertLinesInSection(draft, at, [added], line?.sectionId);
			}),
		);
		onOpenLine(added.id);
	};

	return (
		<Sheet
			open={!!line}
			onClose={onClose}
			title={`${t("ribbonBar.editMode.lyricLine", "Lyric line")} ${index + 1}`}
		>
			{line && (
				// Fields save when they unmount, so each line needs its own set.
				<div key={line.id} className="m-stack">
					<DraftField
						label="Lyrics (use \ to split a word)"
						value={line.words.map((item) => item.word).join("")}
						onCommit={(text) =>
							editLine(store, line.id, (l) => retextLine(l, text, rules))
						}
					/>
					{line.words.length > 0 && (
						<div className="m-chips">
							{line.words
								.filter((item) => item.word.trim())
								.map((item) => (
									<button
										type="button"
										key={item.id}
										className="m-chip"
										data-timed={!hasNoTiming(item) || undefined}
										aria-pressed={item.id === wordId}
										onClick={() =>
											setWordId(item.id === wordId ? undefined : item.id)
										}
									>
										{item.word}
									</button>
								))}
						</div>
					)}
					{word ? (
						<WordEditor
							key={word.id}
							line={line}
							word={word}
							onDone={onClose}
						/>
					) : (
						<>
							{line.words.length > 0 && (
								<Text size="2" color="gray">
									Tap a word to change its spelling or timing.
								</Text>
							)}
							<div className="m-actions">
								<Button
									size="3"
									variant={line.isBG ? "solid" : "soft"}
									aria-pressed={line.isBG}
									onClick={() =>
										editLine(store, line.id, (l) => ({ ...l, isBG: !l.isBG }))
									}
								>
									{t("contextMenu.bgLyric", "Background line")}
								</Button>
								<Button
									size="3"
									variant={line.isDuet ? "solid" : "soft"}
									aria-pressed={line.isDuet}
									onClick={() =>
										editLine(store, line.id, (l) => ({
											...l,
											isDuet: !l.isDuet,
										}))
									}
								>
									{t("contextMenu.duetLyric", "Duet line")}
								</Button>
							</div>
							<DraftField
								label={t("ribbonBar.editMode.translatedLyric", "Translation")}
								value={line.translatedLyric}
								onCommit={(translatedLyric) =>
									editLine(store, line.id, (l) => ({ ...l, translatedLyric }))
								}
							/>
							<DraftField
								label={t("ribbonBar.editMode.romanLyric", "Romanization")}
								value={line.romanLyric}
								onCommit={(romanLyric) =>
									editLine(store, line.id, (l) => ({ ...l, romanLyric }))
								}
							/>
							<div className="m-actions">
								<Button
									size="3"
									variant="soft"
									onClick={() => insert(index, newLyricLine())}
								>
									Add line above
								</Button>
								<Button
									size="3"
									variant="soft"
									onClick={() => insert(index + 1, newLyricLine())}
								>
									Add line below
								</Button>
								<Button
									size="3"
									variant="soft"
									onClick={() => insert(index + 1, copyOfLine(line))}
								>
									Duplicate
								</Button>
								<Button
									size="3"
									variant="soft"
									color="red"
									onClick={() => {
										store.set(lyricLinesAtom, (doc) => ({
											...doc,
											lyricLines: doc.lyricLines.filter(
												(item) => item.id !== line.id,
											),
										}));
										onClose();
									}}
								>
									Delete line
								</Button>
							</div>
						</>
					)}
				</div>
			)}
		</Sheet>
	);
};
