import { useStore } from "jotai";
import { type RefObject, useEffect, useRef } from "react";
import { audioEngine } from "$/modules/audio/audio-engine";
import { audioBufferAtom, currentTimeAtom } from "$/modules/audio/states";
import { processedLyricLinesAtom } from "$/modules/segmentation/utils/segment-processing";
import { RULER_HEIGHT } from "$/modules/spectrogram/components/TimelineRuler";
import {
	spectrogramContainerWidthAtom,
	spectrogramScrollLeftAtom,
	spectrogramZoomAtom,
} from "$/modules/spectrogram/states";
import { previewLineAtom } from "$/modules/spectrogram/states/dnd";
import { commitUpdatedLine } from "$/modules/spectrogram/utils/timeline-mutations";
import { clampZoom } from "$/modules/spectrogram/utils/zoom";
import { selectedLinesAtom, selectedWordsAtom } from "$/states/main";
import { selectWord } from "./line-edits";
import {
	moveLine,
	moveWord,
	moveWordEdge,
	snapTime,
	type WordEdge,
} from "./timeline-edit";

const MAX_ZOOM = 4000;
/** How far a finger may wobble and still count as a tap. */
const SLOP_PX = 8;
const SNAP_PX = 8;
/** The scrub handle hangs a little below the ruler. */
const SCRUB_ZONE_PX = RULER_HEIGHT + 4;

type Edit = {
	lineId: string;
	/** Time under the finger, minus the time of what it holds. */
	grabbed: number;
	apply: (time: number) => void;
};
type Gesture =
	| { type: "press"; x: number; y: number; target: Element }
	| { type: "scrub" }
	| { type: "pan"; x: number; speed: number; at: number }
	| { type: "edit"; edit: Edit }
	| { type: "pinch"; distance: number; zoom: number; time: number }
	| { type: "idle" };

const part = (target: Element | null | undefined) =>
	target?.closest<HTMLElement>("[data-part]") ?? null;

/**
 * Touch control of the spectrogram: one finger scrolls, two zoom, a tap picks
 * a word, and what's picked can be dragged by its edges, its middle or (for
 * the whole line) its title bar. The ruler scrubs the song.
 */
export function useTimelineGestures(
	rootRef: RefObject<HTMLElement | null>,
	linked: boolean,
) {
	const store = useStore();
	const linkedRef = useRef(linked);
	linkedRef.current = linked;

	useEffect(() => {
		const root = rootRef.current;
		if (!root) return;
		const fingers = new Map<number, { x: number; y: number }>();
		let gesture: Gesture = { type: "idle" };
		let glide = 0;

		const left = () => root.getBoundingClientRect().left;
		const duration = () => store.get(audioBufferAtom)?.duration ?? 0;
		const timeAt = (clientX: number) =>
			((store.get(spectrogramScrollLeftAtom) + clientX - left()) /
				store.get(spectrogramZoomAtom)) *
			1000;
		const scrollTo = (x: number, zoom = store.get(spectrogramZoomAtom)) => {
			const max = Math.max(
				0,
				duration() * zoom - store.get(spectrogramContainerWidthAtom),
			);
			store.set(spectrogramScrollLeftAtom, Math.min(max, Math.max(0, x)));
		};
		const scrub = (clientX: number) => {
			const seconds = Math.min(duration(), Math.max(0, timeAt(clientX) / 1000));
			audioEngine.scrubTo(seconds);
			store.set(currentTimeAtom, seconds * 1000);
		};

		const startEdit = (target: Element, clientX: number): Edit | null => {
			const held = part(target);
			const lineId = held?.dataset.line;
			if (!held || !lineId) return null;
			const lines = store.get(processedLyricLinesAtom);
			const line = lines.find((item) => item.id === lineId);
			if (!line) return null;
			// A split can be grabbed straight away; its word gets picked with it.
			const isSplit = held.dataset.split !== undefined;
			if (isSplit && held.dataset.word) {
				store.set(previewLineAtom, line);
				selectWord(store, lineId, held.dataset.word);
			}
			if (!store.get(selectedLinesAtom).has(lineId)) return null;
			const [selectedWord] = store.get(selectedWordsAtom);
			const preview = (next: typeof line) => store.set(previewLineAtom, next);
			const finger = timeAt(clientX);
			// Lines often start where another ends, or right at the playhead.
			const targets = [
				store.get(currentTimeAtom),
				...lines
					.filter((item) => item.id !== lineId && item.endTime > item.startTime)
					.flatMap((item) => [item.startTime, item.endTime]),
			];
			const snap = (time: number) =>
				snapTime(
					time,
					targets,
					(SNAP_PX / store.get(spectrogramZoomAtom)) * 1000,
				);

			if (held.dataset.part === "bar") {
				// Only finished words would move, leaving the one being timed behind.
				if (line.syncInProgress) return null;
				return {
					lineId,
					grabbed: finger - line.startTime,
					apply: (time) => preview(moveLine(line, snap(time))),
				};
			}
			const wordId = held.dataset.word;
			const word = line.segments.find((item) => item.id === wordId);
			if (!wordId || !word || wordId !== selectedWord) return null;
			if (held.dataset.part === "word")
				return {
					lineId,
					grabbed: finger - word.startTime,
					apply: (time) => preview(moveWord(line, wordId, snap(time))),
				};
			const edge = held.dataset.part as WordEdge;
			return {
				lineId,
				grabbed: finger - (edge === "start" ? word.startTime : word.endTime),
				apply: (time) =>
					preview(
						moveWordEdge(line, wordId, edge, snap(time), linkedRef.current),
					),
			};
		};

		const drop = (commit: boolean) => {
			const line = store.get(previewLineAtom);
			if (commit && line) commitUpdatedLine(line);
			store.set(previewLineAtom, null);
		};

		const tap = (x: number, y: number) => {
			// The picked word's wide handles may cover the word being tapped.
			const hits = document.elementsFromPoint(x, y).map(part);
			const word = hits.find((item) => item?.dataset.part === "word");
			const bar = hits.find((item) => item?.dataset.part === "bar");
			if (word?.dataset.line && word.dataset.word)
				selectWord(store, word.dataset.line, word.dataset.word);
			else if (bar?.dataset.line) {
				const lineId = bar.dataset.line;
				if (store.get(selectedLinesAtom).has(lineId)) return;
				const first = store
					.get(processedLyricLinesAtom)
					.find((item) => item.id === lineId)
					?.segments.find((item) => item.type === "word");
				if (first) selectWord(store, lineId, first.id);
			} else audioEngine.seekMusic(Math.max(0, timeAt(x) / 1000));
		};

		const startPinch = () => {
			const [a, b] = [...fingers.values()];
			gesture = {
				type: "pinch",
				distance: Math.max(24, Math.abs(a.x - b.x)),
				zoom: store.get(spectrogramZoomAtom),
				time: timeAt((a.x + b.x) / 2),
			};
		};

		const end = (commit: boolean) => {
			if (gesture.type === "edit") drop(commit);
			if (gesture.type === "scrub") audioEngine.endScrub();
		};

		const onDown = (event: PointerEvent) => {
			if (event.button !== 0 || !(event.target instanceof Element)) return;
			event.preventDefault();
			cancelAnimationFrame(glide);
			fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
			root.setPointerCapture(event.pointerId);
			if (fingers.size === 2) {
				// A second finger means zooming, so nothing half-dragged is kept.
				end(false);
				startPinch();
				return;
			}
			if (fingers.size > 2) return;
			if (event.clientY - root.getBoundingClientRect().top < SCRUB_ZONE_PX) {
				gesture = { type: "scrub" };
				audioEngine.beginScrub();
				scrub(event.clientX);
				return;
			}
			gesture = {
				type: "press",
				x: event.clientX,
				y: event.clientY,
				target: event.target,
			};
		};

		const onMove = (event: PointerEvent) => {
			const finger = fingers.get(event.pointerId);
			if (!finger) return;
			finger.x = event.clientX;
			finger.y = event.clientY;
			switch (gesture.type) {
				case "press": {
					if (
						Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) <
						SLOP_PX
					)
						return;
					const edit = startEdit(gesture.target, event.clientX);
					gesture = edit
						? { type: "edit", edit }
						: {
								type: "pan",
								x: event.clientX,
								speed: 0,
								at: event.timeStamp,
							};
					return;
				}
				case "edit":
					gesture.edit.apply(timeAt(event.clientX) - gesture.edit.grabbed);
					return;
				case "scrub":
					scrub(event.clientX);
					return;
				case "pan": {
					const moved = gesture.x - event.clientX;
					const elapsed = Math.max(1, event.timeStamp - gesture.at);
					scrollTo(store.get(spectrogramScrollLeftAtom) + moved);
					gesture = {
						type: "pan",
						x: event.clientX,
						speed: gesture.speed * 0.6 + (moved / elapsed) * 0.4,
						at: event.timeStamp,
					};
					return;
				}
				case "pinch": {
					const [a, b] = [...fingers.values()];
					if (!a || !b) return;
					const zoom = clampZoom(
						(gesture.zoom * Math.max(24, Math.abs(a.x - b.x))) /
							gesture.distance,
						duration(),
						store.get(spectrogramContainerWidthAtom),
						MAX_ZOOM,
					);
					// Zoom first: the content follows the scroll at the new zoom.
					store.set(spectrogramZoomAtom, zoom);
					scrollTo(
						(gesture.time / 1000) * zoom - ((a.x + b.x) / 2 - left()),
						zoom,
					);
				}
			}
		};

		const onUp = (event: PointerEvent) => {
			if (!fingers.delete(event.pointerId)) return;
			const done = gesture;
			if (done.type === "pinch") {
				const [rest] = fingers.values();
				gesture = rest
					? { type: "pan", x: rest.x, speed: 0, at: event.timeStamp }
					: { type: "idle" };
				if (fingers.size > 1) startPinch();
				return;
			}
			const canceled = event.type === "pointercancel";
			end(!canceled);
			gesture = { type: "idle" };
			if (canceled) return;
			if (done.type === "press") tap(done.x, done.y);
			if (done.type === "pan" && event.timeStamp - done.at < 60) {
				let { speed } = done;
				let last = performance.now();
				const step = (now: number) => {
					const elapsed = Math.min(50, now - last);
					last = now;
					scrollTo(store.get(spectrogramScrollLeftAtom) + speed * elapsed);
					speed *= 0.996 ** elapsed;
					if (Math.abs(speed) > 0.03) glide = requestAnimationFrame(step);
				};
				glide = requestAnimationFrame(step);
			}
		};

		root.addEventListener("pointerdown", onDown);
		root.addEventListener("pointermove", onMove);
		root.addEventListener("pointerup", onUp);
		root.addEventListener("pointercancel", onUp);
		return () => {
			cancelAnimationFrame(glide);
			end(false);
			root.removeEventListener("pointerdown", onDown);
			root.removeEventListener("pointermove", onMove);
			root.removeEventListener("pointerup", onUp);
			root.removeEventListener("pointercancel", onUp);
		};
	}, [rootRef, store]);
}
