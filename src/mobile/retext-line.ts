import { normalizeLineTime } from "$/modules/lyric-editor/utils/normalize-line-time";
import { hasNoTiming } from "$/modules/lyric-editor/utils/timing-status";
import { typedLineToWords } from "$/modules/lyric-editor/utils/typed-line-words";
import { type LyricLine, type LyricWord, newLyricWord } from "$/types/ttml";

interface Chunk {
	text: string;
	blank: boolean;
	words: LyricWord[];
}

/** Groups syllables into written words, with the spaces between them apart. */
function toChunks(words: LyricWord[]): Chunk[] {
	const chunks: Chunk[] = [];
	for (const word of words) {
		const blank = word.word.trim() === "";
		const last = chunks[chunks.length - 1];
		if (last && last.blank === blank) {
			last.words.push(word);
			last.text += word.word;
		} else chunks.push({ text: word.word, blank, words: [word] });
	}
	return chunks;
}

const fresh = (text: string): LyricWord => ({ ...newLyricWord(), word: text });

/** Puts new text on an already timed word, sharing its time over the pieces. */
function retextChunk(
	old: Chunk,
	text: string,
	rules: ReadonlyMap<string, number[]>,
): LyricWord[] {
	const pieces = typedLineToWords(text, rules);
	if (pieces.length === old.words.length)
		return old.words.map((word, i) =>
			word.word === pieces[i]
				? word
				: { ...word, word: pieces[i], romanWord: "" },
		);
	if (old.words.some(hasNoTiming)) return pieces.map(fresh);
	const start = old.words[0].startTime;
	const span = old.words[old.words.length - 1].endTime - start;
	const total = pieces.reduce((sum, piece) => sum + piece.length, 0);
	let seen = 0;
	return pieces.map((piece) => {
		const from = Math.round(start + (span * seen) / total);
		seen += piece.length;
		return {
			...fresh(piece),
			startTime: from,
			endTime: Math.round(start + (span * seen) / total),
		};
	});
}

/**
 * Replaces a line's text while keeping the timing of every word that didn't
 * change. When words were only respelled, the new spelling takes over the old
 * word's time; where words were added or removed, the changed stretch starts
 * untimed.
 */
export function retextLine(
	line: LyricLine,
	input: string,
	rules: ReadonlyMap<string, number[]>,
): LyricLine {
	const text = input.trim();
	if (
		text ===
		line.words
			.map((word) => word.word)
			.join("")
			.trim()
	)
		return line;
	if (!text) return { ...line, words: [], startTime: 0, endTime: 0 };

	const old = toChunks(line.words).filter((chunk) => !chunk.blank);
	const next = text.split(/\s+/);
	const max = Math.min(old.length, next.length);
	let head = 0;
	while (head < max && old[head].text === next[head]) head++;
	let tail = 0;
	while (
		tail < max - head &&
		old[old.length - 1 - tail].text === next[next.length - 1 - tail]
	)
		tail++;
	const respelled = old.length === next.length;

	const words: LyricWord[] = [];
	next.forEach((chunk, i) => {
		if (i > 0) words.push(fresh(" "));
		if (i < head) words.push(...old[i].words);
		else if (i >= next.length - tail)
			words.push(...old[old.length - (next.length - i)].words);
		else if (respelled) words.push(...retextChunk(old[i], chunk, rules));
		else words.push(...typedLineToWords(chunk, rules).map(fresh));
	});
	const result = { ...line, words };
	normalizeLineTime(result);
	return result;
}
