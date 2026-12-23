import { Dismiss24Regular } from "@fluentui/react-icons";
import { Dialog, IconButton } from "@radix-ui/themes";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** A panel that rises from the bottom edge. Back and a tap outside close it. */
export const Sheet = ({
	open,
	onClose,
	title,
	children,
}: {
	open: boolean;
	onClose: () => void;
	title: string;
	children: ReactNode;
}) => {
	const { t } = useTranslation();
	return (
		<Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
			<Dialog.Content
				className="m-sheet"
				aria-describedby={undefined}
				// Focusing the first field would bring the keyboard up at once.
				onOpenAutoFocus={(event) => event.preventDefault()}
			>
				<div className="m-sheet-head">
					<Dialog.Title size="4" mb="0" truncate>
						{title}
					</Dialog.Title>
					<Dialog.Close>
						<IconButton
							size="3"
							variant="ghost"
							color="gray"
							aria-label={t("common.close", "Close")}
						>
							<Dismiss24Regular />
						</IconButton>
					</Dialog.Close>
				</div>
				<div className="m-sheet-body">{children}</div>
			</Dialog.Content>
		</Dialog.Root>
	);
};
