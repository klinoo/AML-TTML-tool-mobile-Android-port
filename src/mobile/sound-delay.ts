import { atomWithStorage } from "jotai/utils";
import { audioEngine } from "$/modules/audio/audio-engine";
import { globalStore } from "$/states/store";
import { nativeBridge } from "./bridge";
import { createHeardClock } from "./heard-clock";

/** The longest delay to believe, in seconds. Bluetooth adds a real one. */
const LONGEST_DELAY = 0.1;
const LONGEST_BLUETOOTH_DELAY = 0.3;

/** The user's correction in ms, for a phone or headset that's still off. */
export const soundDelayAtom = atomWithStorage(
	"mobile_soundDelay",
	0,
	undefined,
	{ getOnInit: true },
);

/**
 * Some phones claim their sound comes out over half a second late when it
 * takes about a tenth. The playhead, pausing and every timed word relied on
 * that claim, so all of them ran behind the song.
 */
export function installSoundDelay() {
	const heard = createHeardClock();
	let longest = LONGEST_DELAY;
	const check = () => {
		longest = nativeBridge()?.bluetoothAudio()
			? LONGEST_BLUETOOTH_DELAY
			: LONGEST_DELAY;
	};
	check();
	audioEngine.addEventListener("music-resume", check);
	document.addEventListener("visibilitychange", check);
	audioEngine.correctAudibleTime = (reported, context) =>
		heard(
			reported,
			context.currentTime,
			performance.now() / 1000,
			context.state === "running",
			longest,
		) -
		globalStore.get(soundDelayAtom) / 1000;
}
