/**
 * The Android side of the app (android/.../MainActivity.java). Absent when the
 * mobile build is opened in a normal browser, where the web fallbacks are used.
 */
interface NativeBridge {
	beginFile(name: string, mime: string): number;
	appendFile(id: number, base64: string): void;
	/** Shows the system Save dialog, then calls `ttmlMobile.fileDone`. */
	saveFile(id: number): void;
	/** Opens the share sheet, then calls `ttmlMobile.fileDone`. */
	shareFile(id: number): void;
	readClipboard(): string;
	writeClipboard(text: string): void;
	keepScreenOn(on: boolean): void;
	/** Switches between portrait and landscape, even with rotation locked. */
	rotate(): void;
	/** Whether sound goes to a Bluetooth device. */
	bluetoothAudio(): boolean;
	/** JSON list of `{ url, name }` opened or shared into the app since the last call. */
	takeIncoming(): string;
}

declare global {
	interface Window {
		TTMLAndroid?: NativeBridge;
		ttmlMobile?: {
			fileDone(id: number, savedName: string | null): void;
			incoming(): void;
			back(): boolean;
		};
	}
}

export const nativeBridge = () => window.TTMLAndroid;

const pending = new Map<number, (name: string | null) => void>();
export const settleFile = (id: number, name: string | null) => {
	pending.get(id)?.(name);
	pending.delete(id);
};

// A multiple of 3, so every chunk but the last encodes without padding.
const CHUNK = 3 * 64 * 1024;

export async function sendFile(
	content: Blob | string,
	name: string,
	action: "saveFile" | "shareFile",
): Promise<string | null> {
	const bridge = nativeBridge();
	if (!bridge) return null;
	const blob = typeof content === "string" ? new Blob([content]) : content;
	const mime = name.endsWith(".ttml")
		? "application/ttml+xml"
		: blob.type || "application/octet-stream";
	const bytes = new Uint8Array(await blob.arrayBuffer());
	const id = bridge.beginFile(name, mime);
	for (let i = 0; i < bytes.length; i += CHUNK) {
		let binary = "";
		const part = bytes.subarray(i, i + CHUNK);
		for (let j = 0; j < part.length; j += 8192)
			binary += String.fromCharCode(...part.subarray(j, j + 8192));
		bridge.appendFile(id, btoa(binary));
	}
	return new Promise((resolve) => {
		pending.set(id, resolve);
		bridge[action](id);
	});
}

/** WebView refuses clipboard reads, so the Android clipboard stands in. */
export function installClipboard() {
	const bridge = nativeBridge();
	if (!bridge || !navigator.clipboard) return;
	Object.defineProperties(navigator.clipboard, {
		readText: { value: async () => bridge.readClipboard() },
		writeText: { value: async (text: string) => bridge.writeClipboard(text) },
	});
}
