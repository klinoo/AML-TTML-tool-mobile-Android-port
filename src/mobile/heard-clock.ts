/** A gap this long means the audio clock stalled, not that it moves in steps. */
const STALL_SECONDS = 0.25;
/** Lets the estimate follow an audio clock that runs slower than the system's. */
const DRIFT_PER_SECOND = 0.005;

/**
 * Works out which moment of the audio clock is being heard. The phone's own
 * report is used unless it claims a longer delay than `longest`. All times are
 * in seconds.
 */
export function createHeardClock() {
	// The audio clock moves in steps, one per block. The furthest it has been
	// ahead of the system clock gives a smooth line through them.
	let ahead = Number.NEGATIVE_INFINITY;
	let last = 0;
	return (
		reported: number,
		audioTime: number,
		now: number,
		running: boolean,
		longest: number,
	) => {
		const sample = audioTime - now;
		ahead -= Math.max(0, now - last) * DRIFT_PER_SECOND;
		last = now;
		if (!running || sample > ahead || ahead - sample > STALL_SECONDS)
			ahead = sample;
		return Math.max(reported, now + ahead - longest);
	};
}
