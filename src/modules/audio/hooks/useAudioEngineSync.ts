import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useEffect, useState } from "react";
import { audioEngine } from "$/modules/audio/audio-engine";
import {
	audioPlayingAtom,
	playbackRateAtom,
	preservesPitchAtom,
	scrubAudioAtom,
	volumeAtom,
} from "$/modules/audio/states";

/**
 * Keeps the audio engine and the playback atoms in step. The mounted audio bar
 * calls it once; returns whether a song is loaded.
 */
export function useAudioEngineSync(): boolean {
	const [audioLoaded, setAudioLoaded] = useState(false);
	const playbackRate = useAtomValue(playbackRateAtom);
	const preservesPitch = useAtomValue(preservesPitchAtom);
	const scrubAudio = useAtomValue(scrubAudioAtom);
	const setAudioPlaying = useSetAtom(audioPlayingAtom);
	const [volume, setVolume] = useAtom(volumeAtom);

	useEffect(() => {
		const onMusicLoad = () => {
			setAudioLoaded(true);
			setAudioPlaying(false);
		};
		const onMusicUnload = () => {
			setAudioLoaded(false);
			setAudioPlaying(false);
		};
		const onMusicPause = () => {
			setAudioPlaying(false);
		};
		const onMusicResume = () => {
			setAudioPlaying(true);
		};
		const onVolumeChange = () => {
			setVolume(audioEngine.volume);
		};
		setAudioLoaded(audioEngine.musicLoaded);
		setAudioPlaying(audioEngine.musicPlaying);
		audioEngine.addEventListener("music-load", onMusicLoad);
		audioEngine.addEventListener("music-unload", onMusicUnload);
		audioEngine.addEventListener("music-pause", onMusicPause);
		audioEngine.addEventListener("music-resume", onMusicResume);
		audioEngine.addEventListener("volume-change", onVolumeChange);
		return () => {
			audioEngine.removeEventListener("music-load", onMusicLoad);
			audioEngine.removeEventListener("music-unload", onMusicUnload);
			audioEngine.removeEventListener("music-pause", onMusicPause);
			audioEngine.removeEventListener("music-resume", onMusicResume);
			audioEngine.removeEventListener("volume-change", onVolumeChange);
		};
	}, [setAudioPlaying, setVolume]);

	useEffect(() => {
		audioEngine.volume = volume;
	}, [volume]);

	useEffect(() => {
		audioEngine.musicPlayBackRate = playbackRate;
	}, [playbackRate]);

	useEffect(() => {
		audioEngine.preservesPitch = preservesPitch;
	}, [preservesPitch]);

	useEffect(() => {
		audioEngine.scrubAudio = scrubAudio;
	}, [scrubAudio]);

	return audioLoaded;
}
