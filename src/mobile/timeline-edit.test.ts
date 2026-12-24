import { describe, expect, it } from "vitest";
import { processSingleLine } from "$/modules/segmentation/utils/segment-processing";
import { newLyricLine, newLyricWord } from "$/types/ttml";
import {
	layoutRows,
	moveLine,
	moveWord,
	moveWordEdge,
	snapTime,
} from "./timeline-edit";

const line = (
	times: [number, number][],
	range: [number, number] = [times[0][0], times[times.length - 1][1]],
) =>
	processSingleLine({
		...newLyricLine(),
		id: "line",
		startTime: range[0],
		endTime: range[1],
		words: times.map(([startTime, endTime], index) => ({
			...newLyricWord(),
			id: `w${index}`,
			word: `w${index}`,
			startTime,
			endTime,
		})),
	});

const times = (value: ReturnType<typeof line>) => ({
	line: [value.startTime, value.endTime],
	words: value.segments
		.filter((segment) => segment.type === "word")
		.map((segment) => [segment.startTime, segment.endTime]),
});

const touching: [number, number][] = [
	[1000, 1500],
	[1500, 2000],
	[2000, 2500],
];

describe("moveWordEdge", () => {
	it("carries a touching neighbour along when linked", () => {
		expect(
			times(moveWordEdge(line(touching), "w1", "start", 1400, true)).words,
		).toEqual([
			[1000, 1400],
			[1400, 2000],
			[2000, 2500],
		]);
	});

	it("leaves the neighbour alone when unlinked", () => {
		expect(
			times(moveWordEdge(line(touching), "w1", "end", 1800, false)).words[1],
		).toEqual([1500, 1800]);
		expect(
			times(moveWordEdge(line(touching), "w1", "start", 1700, false)).words,
		).toEqual([
			[1000, 1500],
			[1700, 2000],
			[2000, 2500],
		]);
	});

	it("doesn't push into the neighbour when unlinked", () => {
		expect(
			times(moveWordEdge(line(touching), "w1", "end", 2300, false)).words,
		).toEqual(touching);
	});

	it("moves the line's own edges with its first and last word", () => {
		expect(
			times(moveWordEdge(line(touching), "w0", "start", 800, true)).line,
		).toEqual([800, 2500]);
		expect(
			times(moveWordEdge(line(touching), "w2", "end", 2900, true)).line,
		).toEqual([1000, 2900]);
	});

	it("grows a line that had silence around its words", () => {
		const padded = line([[1000, 1500]], [900, 1600]);
		expect(times(moveWordEdge(padded, "w0", "start", 700, true))).toEqual({
			line: [700, 1600],
			words: [[700, 1500]],
		});
		expect(times(moveWordEdge(padded, "w0", "end", 1900, true))).toEqual({
			line: [900, 1900],
			words: [[1000, 1900]],
		});
	});

	it("never turns a word inside out", () => {
		const [start, end] = times(
			moveWordEdge(line(touching), "w1", "end", 0, true),
		).words[1];
		expect(end).toBeGreaterThan(start);
	});
});

describe("moveWord", () => {
	it("keeps the length and stretches the neighbours", () => {
		expect(times(moveWord(line(touching), "w1", 1600)).words).toEqual([
			[1000, 1600],
			[1600, 2100],
			[2100, 2500],
		]);
	});

	it("lets the first word start earlier and the last end later", () => {
		expect(times(moveWord(line(touching), "w0", 900))).toEqual({
			line: [900, 2500],
			words: [
				[900, 1400],
				[1400, 2000],
				[2000, 2500],
			],
		});
		expect(times(moveWord(line(touching), "w2", 2200)).line).toEqual([
			1000, 2700,
		]);
	});

	it("moves a line's only word", () => {
		expect(times(moveWord(line([[1000, 1500]]), "w0", 3000))).toEqual({
			line: [3000, 3500],
			words: [[3000, 3500]],
		});
	});
});

it("moves a whole line, never before the song", () => {
	expect(times(moveLine(line(touching), 500)).line).toEqual([500, 2000]);
	expect(times(moveLine(line(touching), -50)).line).toEqual([0, 1500]);
});

it("snaps only within reach", () => {
	expect(snapTime(1005, [990, 1010], 20)).toBe(1010);
	expect(snapTime(1050, [990, 1010], 20)).toBe(1050);
});

describe("layoutRows", () => {
	const item = (
		id: string,
		startTime: number,
		endTime: number,
		isBG = false,
	) => ({ id, startTime, endTime, isBG });

	it("splits only lines that overlap, with main vocals on top", () => {
		const rows = layoutRows([
			item("a", 0, 100),
			item("bg", 150, 260, true),
			item("b", 200, 300),
			item("c", 300, 400),
		]);
		expect(rows.get("a")).toEqual({ row: 0, rows: 1 });
		expect(rows.get("b")).toEqual({ row: 0, rows: 2 });
		expect(rows.get("bg")).toEqual({ row: 1, rows: 2 });
		expect(rows.get("c")).toEqual({ row: 0, rows: 1 });
	});

	it("gives overlapping duet lines a row each", () => {
		const rows = layoutRows([item("a", 0, 100), item("b", 50, 150)]);
		expect(rows.get("a")).toEqual({ row: 0, rows: 2 });
		expect(rows.get("b")).toEqual({ row: 1, rows: 2 });
	});
});
