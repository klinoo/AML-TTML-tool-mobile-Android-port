import type { ProcessedLyricLine } from "$/modules/segmentation/utils/segment-processing";
import {
	getDividerEdge,
	getUpdatedLineForDivider,
	getUpdatedLineForLinePan,
	getUpdatedLineForWordPan,
	hasOverlappedStart,
} from "$/modules/spectrogram/utils/timeline-mutations";

export type WordEdge = "start" | "end";

/** Drops the silence before the first word, so the line starts with it. */
function trimStart(line: ProcessedLyricLine): ProcessedLyricLine {
	const [first, ...segments] = line.segments;
	if (first?.type !== "gap" || segments.length === 0) return line;
	return { ...line, startTime: segments[0].startTime, segments };
}

/** Drops the silence after the last word, so the line ends with it. */
function trimEnd(line: ProcessedLyricLine): ProcessedLyricLine {
	const segments = line.segments.slice(0, -1);
	const last = segments[segments.length - 1];
	if (line.segments[segments.length]?.type !== "gap" || !last) return line;
	return { ...line, endTime: last.endTime, segments };
}

/**
 * Moves one edge of a word. `linked` carries a touching neighbour's edge along;
 * without it the neighbour stays put and a gap opens between them.
 */
export function moveWordEdge(
	source: ProcessedLyricLine,
	wordId: string,
	edge: WordEdge,
	time: number,
	linked: boolean,
): ProcessedLyricLine {
	// Past the line's own edge there's nothing to stop at, so the line grows.
	const line =
		edge === "start" && time < source.startTime
			? trimStart(source)
			: edge === "end" && time > source.endTime
				? trimEnd(source)
				: source;
	const { segments } = line;
	const index = segments.findIndex((segment) => segment.id === wordId);
	if (index === -1) return source;
	const target = Math.max(0, Math.round(time));

	if (edge === "end") {
		const kind = getDividerEdge(segments, index, line.endTime);
		const apart = !linked && segments[index + 1]?.type === "word";
		return getUpdatedLineForDivider(
			line,
			index,
			target,
			apart,
			undefined,
			"left",
			kind,
		);
	}
	if (hasOverlappedStart(segments, index))
		return getUpdatedLineForDivider(
			line,
			index - 1,
			target,
			false,
			undefined,
			null,
			"start",
		);
	return getUpdatedLineForDivider(
		line,
		index - 1,
		target,
		!linked && segments[index - 1]?.type === "word",
		undefined,
		"right",
	);
}

/** Moves a word, keeping its length. The first and last word take the line's edge along. */
export function moveWord(
	line: ProcessedLyricLine,
	wordId: string,
	startTime: number,
): ProcessedLyricLine {
	const { segments } = line;
	const isFirst = segments[0]?.id === wordId;
	const isLast = segments[segments.length - 1]?.id === wordId;
	const room = {
		...line,
		segments: [
			...(isFirst
				? [
						{
							type: "gap" as const,
							id: "room-before",
							startTime: 0,
							endTime: line.startTime,
						},
					]
				: []),
			...segments,
			...(isLast
				? [
						{
							type: "gap" as const,
							id: "room-after",
							startTime: line.endTime,
							endTime: Number.POSITIVE_INFINITY,
						},
					]
				: []),
		],
	};
	const moved = getUpdatedLineForWordPan(room, wordId, Math.round(startTime));
	const kept = moved.segments.slice(
		isFirst ? 1 : 0,
		isLast ? -1 : moved.segments.length,
	);
	return {
		...moved,
		segments: kept,
		startTime: isFirst ? kept[0].startTime : line.startTime,
		endTime: isLast
			? Math.max(...kept.map((segment) => segment.endTime))
			: line.endTime,
	};
}

export const moveLine = (line: ProcessedLyricLine, startTime: number) =>
	getUpdatedLineForLinePan(line, Math.round(startTime));

/** The closest target within reach, else the time itself. */
export function snapTime(time: number, targets: number[], reachMs: number) {
	let best = time;
	let distance = reachMs;
	for (const target of targets) {
		const away = Math.abs(target - time);
		if (away < distance) {
			distance = away;
			best = target;
		}
	}
	return best;
}

export type LineRow = { row: number; rows: number };

/**
 * Gives lines that sound together their own rows, so each can be touched.
 * A line that overlaps nothing gets the full height. Main vocals go on top.
 */
export function layoutRows(
	lines: Pick<ProcessedLyricLine, "id" | "startTime" | "endTime" | "isBG">[],
): Map<string, LineRow> {
	const result = new Map<string, LineRow>();
	const timed = lines
		.filter((line) => line.endTime > line.startTime)
		.sort((a, b) => a.startTime - b.startTime);
	let group: typeof timed = [];
	let groupEnd = Number.NEGATIVE_INFINITY;
	const close = () => {
		const ends: number[] = [];
		const placed: [string, number][] = [];
		for (const line of [
			...group.filter((item) => !item.isBG),
			...group.filter((item) => item.isBG),
		]) {
			// Backing vocals start below every main line of the group.
			const from = line.isBG
				? placed.filter(([id]) => !group.find((item) => item.id === id)?.isBG)
						.length > 0
					? 1
					: 0
				: 0;
			let row = from;
			while ((ends[row] ?? Number.NEGATIVE_INFINITY) > line.startTime) row++;
			ends[row] = line.endTime;
			placed.push([line.id, row]);
		}
		for (const [id, row] of placed) result.set(id, { row, rows: ends.length });
	};
	for (const line of timed) {
		if (line.startTime >= groupEnd) {
			close();
			group = [];
		}
		group.push(line);
		groupEnd = Math.max(groupEnd, line.endTime);
	}
	close();
	return result;
}
