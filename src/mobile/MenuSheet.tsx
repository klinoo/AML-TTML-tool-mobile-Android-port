import { Button, Text } from "@radix-ui/themes";
import { atom, useAtomValue, useStore } from "jotai";
import { useTranslation } from "react-i18next";
import {
	MENU_ACTIONS,
	type MenuAction,
	type MenuActionContext,
} from "$/modules/menu-actions/actions";
import { useMenuActionContext } from "$/modules/menu-actions/MenuActionItem";
import { getTTMLSaveName } from "$/modules/project/logic/ttml-save-name";
import { withTTMLExport } from "$/modules/project/ttml-save";
import { saveFileNameAtom } from "$/states/main";
import { nativeBridge, sendFile } from "./bridge";
import { Sheet } from "./Sheet";

const SOURCE_URL = "https://github.com/spicylyrics/ttml-tool";
const trueAtom = atom(true);

const GROUPS: { title: string; actions: MenuAction[] }[] = [
	{
		title: "File",
		actions: [
			MENU_ACTIONS.saveFile,
			MENU_ACTIONS.openFile,
			MENU_ACTIONS.importLyrics,
			MENU_ACTIONS.newFile,
			MENU_ACTIONS.restoreFromHistory,
			MENU_ACTIONS.openFromClipboard,
			MENU_ACTIONS.saveToClipboard,
			MENU_ACTIONS.copyAsText,
		],
	},
	{
		title: "Edit",
		actions: [
			MENU_ACTIONS.editMetadata,
			MENU_ACTIONS.geniusSearch,
			MENU_ACTIONS.editAsText,
			MENU_ACTIONS.timeShift,
			MENU_ACTIONS.timeStretch,
		],
	},
	{
		title: "Tools",
		actions: [
			MENU_ACTIONS.autoSegment,
			MENU_ACTIONS.romanization,
			MENU_ACTIONS.syncLineTimestamps,
			MENU_ACTIONS.swapDuetAll,
			MENU_ACTIONS.latencyTest,
			MENU_ACTIONS.ttmlChecklist,
			MENU_ACTIONS.preferences,
		],
	},
	{
		title: "Export as",
		actions: [
			MENU_ACTIONS.exportLrc,
			MENU_ACTIONS.exportEslrc,
			MENU_ACTIONS.exportQrc,
			MENU_ACTIONS.exportYrc,
			MENU_ACTIONS.exportLys,
			MENU_ACTIONS.exportAss,
		],
	},
];

const ActionButton = ({
	action,
	context,
	onRun,
}: {
	action: MenuAction;
	context: MenuActionContext;
	onRun: () => void;
}) => {
	const enabled = useAtomValue(action.enabledAtom ?? trueAtom);
	return (
		<Button
			size="3"
			variant="soft"
			color="gray"
			disabled={!enabled}
			onClick={() => {
				onRun();
				void action.run(context);
			}}
		>
			{action.label(context.t)}
		</Button>
	);
};

export const MenuSheet = ({
	open,
	onClose,
}: {
	open: boolean;
	onClose: () => void;
}) => {
	const store = useStore();
	const { t } = useTranslation();
	const context = useMenuActionContext();
	const share = () => {
		onClose();
		void withTTMLExport(
			store,
			(key, fallback, options) => t(key, fallback ?? key, options),
			async ({ text, lyric }) =>
				(await sendFile(
					text,
					getTTMLSaveName(lyric, store.get(saveFileNameAtom)),
					"shareFile",
				)) !== null,
		);
	};
	return (
		<Sheet
			open={open}
			onClose={onClose}
			title={t("topBar.appName", "TTML Tool")}
		>
			{GROUPS.map(({ title, actions }, i) => (
				<section key={title} className="m-menu-group">
					<Text size="2" color="gray">
						{title}
					</Text>
					<div className="m-menu-grid">
						{actions.map((action) => (
							<ActionButton
								key={action.command.id}
								action={action}
								context={context}
								onRun={onClose}
							/>
						))}
						{i === 0 && nativeBridge() && (
							<Button size="3" variant="soft" color="gray" onClick={share}>
								Share TTML file
							</Button>
						)}
					</div>
				</section>
			))}
			<Text as="p" size="1" color="gray" mt="4">
				Unofficial mobile version of Spicy Lyrics TTML Tool, free software under
				the GNU AGPL v3.{" "}
				<a href={SOURCE_URL} target="_blank" rel="noreferrer">
					Original project
				</a>
			</Text>
		</Sheet>
	);
};
