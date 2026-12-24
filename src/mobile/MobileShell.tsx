import {
	ArrowRedo24Regular,
	ArrowUndo24Regular,
	Eye24Regular,
	Navigation24Regular,
	Orientation24Regular,
	TextT24Regular,
	Timer24Regular,
} from "@fluentui/react-icons";
import { IconButton, Text } from "@radix-ui/themes";
import { useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import PreviewModeSwitcher from "$/components/PreviewModeSwitcher";
import { useFileOpener } from "$/hooks/useFileOpener";
import { PreviewModeControl } from "$/modules/settings/components/WorkflowControls";
import {
	canRedoLyricLinesAtom,
	canUndoLyricLinesAtom,
	isDirtyAtom,
	lyricLinesAtom,
	redoLyricLinesAtom,
	saveFileNameAtom,
	selectedLinesAtom,
	selectedWordsAtom,
	ToolMode,
	toolModeAtom,
	undoLyricLinesAtom,
} from "$/states/main";
import { error as logError } from "$/utils/logging";
import { installClipboard, nativeBridge, settleFile } from "./bridge";
import { LineSheet } from "./LineSheet";
import { LinesScreen } from "./LinesScreen";
import { MenuSheet } from "./MenuSheet";
import { installSoundDelay } from "./sound-delay";
import "./mobile.css";
import { Player } from "./Player";
import { SyncScreen } from "./SyncScreen";

installClipboard();
installSoundDelay();
// Lets shared dialogs style themselves for a phone, portals included.
document.documentElement.dataset.mobile = "";

const TABS = [
	{ mode: ToolMode.Edit, Icon: TextT24Regular },
	{ mode: ToolMode.Sync, Icon: Timer24Regular },
	{ mode: ToolMode.Preview, Icon: Eye24Regular },
] as const;

const OPEN_LAYER =
	'[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"]';

const MobileShell = () => {
	const store = useStore();
	const { t } = useTranslation();
	const [mode, setMode] = useAtom(toolModeAtom);
	const fileName = useAtomValue(saveFileNameAtom);
	const dirty = useAtomValue(isDirtyAtom);
	const hasLines = useAtomValue(lyricLinesAtom).lyricLines.length > 0;
	const canUndo = useAtomValue(canUndoLyricLinesAtom);
	const canRedo = useAtomValue(canRedoLyricLinesAtom);
	const undo = useSetAtom(undoLyricLinesAtom);
	const redo = useSetAtom(redoLyricLinesAtom);
	const { openFiles } = useFileOpener();
	const [menuOpen, setMenuOpen] = useState(false);
	const [selecting, setSelecting] = useState(false);
	const [editing, setEditing] = useState<{
		lineId: string;
		wordId?: string;
	} | null>(null);

	const stopSelecting = useCallback(() => {
		store.set(selectedLinesAtom, new Set());
		store.set(selectedWordsAtom, new Set());
		setSelecting(false);
	}, [store]);
	const switchTo = (next: ToolMode) => {
		if (selecting) stopSelecting();
		setMode(next);
	};

	const openLine = useCallback((lineId: string) => setEditing({ lineId }), []);
	const closeLine = useCallback(() => setEditing(null), []);

	/** Android's Back: close what's on top, then return to the first tab. */
	const back = () => {
		if (document.querySelector(OPEN_LAYER)) {
			(document.activeElement ?? document.body).dispatchEvent(
				new KeyboardEvent("keydown", {
					key: "Escape",
					code: "Escape",
					bubbles: true,
					cancelable: true,
				}),
			);
			return true;
		}
		if (selecting) {
			stopSelecting();
			return true;
		}
		if (store.get(toolModeAtom) !== ToolMode.Edit) {
			setMode(ToolMode.Edit);
			return true;
		}
		return false;
	};

	const incoming = async () => {
		const list: { url: string; name: string }[] = JSON.parse(
			nativeBridge()?.takeIncoming() ?? "[]",
		);
		if (list.length === 0) return;
		try {
			const files = await Promise.all(
				list.map(async ({ url, name }) => {
					const response = await fetch(url);
					if (!response.ok) throw new Error(`Could not read ${name}`);
					return new File([await response.blob()], name);
				}),
			);
			openFiles(files);
		} catch (error) {
			logError("Failed to open a shared file", error);
		}
	};

	const handlers = useRef({ back, incoming });
	handlers.current = { back, incoming };
	useEffect(() => {
		window.ttmlMobile = {
			fileDone: settleFile,
			back: () => handlers.current.back(),
			incoming: () => void handlers.current.incoming(),
		};
		void handlers.current.incoming();
	}, []);

	return (
		<div className="m-app">
			<header className="m-top">
				<IconButton
					size="3"
					variant="ghost"
					color="gray"
					onClick={() => setMenuOpen(true)}
					aria-label="Menu"
				>
					<Navigation24Regular />
				</IconButton>
				<Text size="3" weight="medium" truncate className="m-title">
					{fileName}
					{dirty && (
						<Text size="1" color="gray">
							{" "}
							Not saved
						</Text>
					)}
				</Text>
				<IconButton
					size="3"
					variant="ghost"
					color="gray"
					disabled={!canUndo}
					onClick={() => undo()}
					aria-label={t("topBar.menu.undo", "Undo")}
				>
					<ArrowUndo24Regular />
				</IconButton>
				<IconButton
					size="3"
					variant="ghost"
					color="gray"
					disabled={!canRedo}
					onClick={() => redo()}
					aria-label={t("topBar.menu.redo", "Redo")}
				>
					<ArrowRedo24Regular />
				</IconButton>
				{nativeBridge() && (
					<IconButton
						size="3"
						variant="ghost"
						color="gray"
						onClick={() => nativeBridge()?.rotate()}
						aria-label="Rotate the screen"
					>
						<Orientation24Regular />
					</IconButton>
				)}
			</header>
			<main className="m-main">
				{mode === ToolMode.Sync ? (
					<SyncScreen
						onEditWord={(lineId, wordId) => setEditing({ lineId, wordId })}
					/>
				) : mode === ToolMode.Preview && hasLines ? (
					<div className="m-screen">
						<div className="m-preview-bar">
							<PreviewModeControl />
						</div>
						<div className="m-preview">
							<PreviewModeSwitcher />
						</div>
					</div>
				) : mode === ToolMode.Preview ? (
					<div className="m-empty">
						<Text size="5" weight="bold">
							{t("app.empty.title", "No lyric lines")}
						</Text>
					</div>
				) : (
					<LinesScreen
						selecting={selecting}
						setSelecting={setSelecting}
						onOpenLine={openLine}
					/>
				)}
			</main>
			<Player quiet={!hasLines} />
			<nav className="m-tabs">
				{TABS.map(({ mode: tab, Icon }) => (
					<button
						type="button"
						key={tab}
						aria-current={mode === tab ? "page" : undefined}
						onClick={() => switchTo(tab)}
					>
						<Icon />
						{t(`topBar.modeBtns.${tab}`, tab)}
					</button>
				))}
			</nav>
			<MenuSheet open={menuOpen} onClose={() => setMenuOpen(false)} />
			<LineSheet target={editing} onClose={closeLine} onOpenLine={openLine} />
		</div>
	);
};

export default MobileShell;
