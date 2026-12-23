import { describe, expect, it } from "vitest";
import { newLyricLine, newLyricWord } from "$/types/ttml";
import { retextLine } from "./retext-line";

const line = (...words: [string, number, number][]) => ({
	...newLyricLine(),
	startTime: words[0][1],
	endTime: words[words.length - 1][2],
	words: words.map(([word, startTime, endTime]) => ({
		...newLyricWord(),
		word,
		startTime,
		endTime,
	})),
});
const show = (l: ReturnType<typeof line>) =>
	l.words
		.filter((w) => w.word.trim())
		.map((w) => [w.word, w.startTime, w.endTime]);
const none = new Map<string, number[]>();
const song = () =>
	line(
		["hel", 100, 200],
		["lo", 200, 300],
		[" ", 0, 0],
		["big", 300, 400],
		[" ", 0, 0],
		["world", 400, 600],
	);

describe("retextLine", () => {
	it("returns the same line when the text didn't change", () => {
		const before = song();
		expect(retextLine(before, " hello big world ", none)).toBe(before);
	});
	it("keeps syllables and timing around a respelled word", () => {
		expect(show(retextLine(song(), "hello pig world", none))).toEqual([
			["hel", 100, 200],
			["lo", 200, 300],
			["pig", 300, 400],
			["world", 400, 600],
		]);
	});
	it("leaves an added word untimed and keeps the rest", () => {
		const after = retextLine(song(), "hello big bad world", none);
		expect(show(after)).toEqual([
			["hel", 100, 200],
			["lo", 200, 300],
			["big", 300, 400],
			["bad", 0, 0],
			["world", 400, 600],
		]);
		expect(after.words.map((w) => w.word).join("")).toBe("hello big bad world");
	});
	it("shares a word's time when a backslash splits it", () => {
		expect(
			show(retextLine(song(), "hello big wor\\ld", none)).slice(-2),
		).toEqual([
			["wor", 400, 520],
			["ld", 520, 600],
		]);
	});
	it("moves the line's end back when its last word goes", () => {
		expect(retextLine(song(), "hello big", none).endTime).toBe(400);
	});
	it("handles repeated words without reusing one twice", () => {
		const after = retextLine(
			line(["la", 1, 2], [" ", 0, 0], ["la", 2, 3]),
			"la la la",
			none,
		);
		expect(new Set(after.words.map((w) => w.id)).size).toBe(after.words.length);
	});
	it("clears an emptied line", () => {
		expect(retextLine(song(), "  ", none)).toMatchObject({
			words: [],
			startTime: 0,
			endTime: 0,
		});
	});
});
