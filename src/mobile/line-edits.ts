import type { createStore } from "jotai";
import {
	getSynchronizableUnits,
	isSynchronizableLine,
} from "$/modules/lyric-editor/utils/lyric-states";
import { normalizeLineTime } from "$/modules/lyric-editor/utils/normalize-line-time";
import { hasNoTiming } from "$/modules/lyric-editor/utils/timing-status";
import {
	lyricLinesAtom,
	selectedLinesAtom,
	selectedWordsAtom,
} from "$/states/main";
import {
	type LyricLine,
	type LyricWord,
	newLyricLine,
	newLyricWord,
} from "$/types/ttml";
import { msToTimestamp } from "$/utils/timestamp";

type Store = ReturnType<typeof createStore>;

/** Edits one line. Returning the same line adds no undo step. */
export function editLine(
	store: Store,
	lineId: string,
	edit: (line: LyricLine) => LyricLine,
) {
	store.set(lyricLinesAtom, (doc) => {
		const index = doc.lyricLines.findIndex((line) => line.id === lineId);
		const line = doc.lyricLines[index];
		if (!line) return doc;
		const next = edit(line);
		if (next === line) return doc;
		const lyricLines = doc.lyricLines.slice();
		lyricLines[index] = next;
		return { ...doc, lyricLines };
	});
}

export function editSelectedLines(
	store: Store,
	edit: (line: LyricLine) => LyricLine,
) {
	const ids = store.get(selectedLinesAtom);
	store.set(lyricLinesAtom, (doc) => ({
		...doc,
		lyricLines: doc.lyricLines.map((line) =>
			ids.has(line.id) ? edit(line) : line,
		),
	}));
}

export function patchWord(
	line: LyricLine,
	wordId: string,
	patch: Partial<LyricWord>,
): LyricLine {
	const next = {
		...line,
		words: line.words.map((word) =>
			word.id === wordId ? { ...word, ...patch } : word,
		),
	};
	if ("startTime" in patch || "endTime" in patch) normalizeLineTime(next);
	return next;
}

/** "00:01.200 to 00:02.000", or only the start while the end is still to come. */
export function timeRange(item: { startTime: number; endTime: number }) {
	if (hasNoTiming(item)) return "Not timed";
	const start = msToTimestamp(item.startTime);
	return item.endTime > item.startTime
		? `${start} to ${msToTimestamp(item.endTime)}`
		: `${start}, no end yet`;
}

/** Merges a syllable with the one right after it, keeping both their times. */
export function joinWithNext(line: LyricLine, wordId: string): LyricLine {
	const index = line.words.findIndex((word) => word.id === wordId);
	const word = line.words[index];
	const next = line.words[index + 1];
	if (!word || !next || !next.word.trim()) return line;
	const words = line.words.slice();
	words.splice(index, 2, {
		...word,
		word: word.word + next.word,
		romanWord: word.romanWord + next.romanWord,
		startTime: hasNoTiming(word) ? next.startTime : word.startTime,
		endTime: hasNoTiming(next) ? word.endTime : next.endTime,
	});
	return { ...line, words };
}

export const copyOfLine = (line: LyricLine): LyricLine => ({
	...line,
	id: newLyricLine().id,
	words: line.words.map((word) => ({ ...word, id: newLyricWord().id })),
});

export function selectWord(store: Store, lineId: string, wordId: string) {
	store.set(selectedLinesAtom, new Set([lineId]));
	store.set(selectedWordsAtom, new Set([wordId]));
}

/**
 * Makes sure Sync has a word to time: the current one if it's valid, else the
 * first untimed word of the song, else its very first word.
 */
export function ensureSyncCursor(store: Store) {
	const { lyricLines } = store.get(lyricLinesAtom);
	const lineIds = store.get(selectedLinesAtom);
	const wordIds = store.get(selectedWordsAtom);
	const units = lyricLines
		.filter(isSynchronizableLine)
		.flatMap((line) =>
			getSynchronizableUnits(line).map(({ word }) => ({ line, word })),
		);
	if (lineIds.size === 1) {
		const current = units.filter(({ line }) => lineIds.has(line.id));
		if (wordIds.size === 1 && current.some(({ word }) => wordIds.has(word.id)))
			return;
	}
	const target = units.find(({ word }) => hasNoTiming(word)) ?? units[0];
	if (target) selectWord(store, target.line.id, target.word.id);
}
