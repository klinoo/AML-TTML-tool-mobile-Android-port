import { expect, it } from "vitest";
import { createHeardClock } from "./heard-clock";

/** An audio clock that moves in 40 ms steps. */
const stepped = (now: number) => Math.floor(now / 0.04) * 0.04;

it("believes a plausible delay", () => {
	const heard = createHeardClock();
	expect(heard(9.95, 10, 100, true, 0.1)).toBe(9.95);
});

it("limits a delay that's too long, and runs smoothly", () => {
	const heard = createHeardClock();
	let previous = 0;
	for (let i = 0; i < 300; i++) {
		const now = 5 + i / 60;
		const time = heard(stepped(now) - 0.6, stepped(now), now, true, 0.1);
		if (i > 10) {
			expect(time - previous).toBeGreaterThan(0.01);
			expect(time - previous).toBeLessThan(0.024);
			expect(Math.abs(now - 0.1 - time)).toBeLessThan(0.02);
		}
		previous = time;
	}
});

it("doesn't run on while the audio is stopped or stalled", () => {
	const heard = createHeardClock();
	heard(9.4, 10, 100, true, 0.1);
	expect(heard(9.4, 10, 101, false, 0.1)).toBeCloseTo(9.9);
	expect(heard(9.4, 10, 103, true, 0.1)).toBeCloseTo(9.9);
});
