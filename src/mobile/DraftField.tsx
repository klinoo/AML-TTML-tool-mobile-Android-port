import { Text, TextField } from "@radix-ui/themes";
import { useEffect, useRef, useState } from "react";

/**
 * A text field that saves when you leave it, so typing is one undo step. It
 * also saves when its sheet closes while the keyboard is still up.
 */
export const DraftField = ({
	label,
	value,
	onCommit,
	inputMode,
}: {
	label: string;
	value: string;
	onCommit: (value: string) => void;
	inputMode?: "text" | "decimal";
}) => {
	const [draft, setDraft] = useState<string | null>(null);
	const latest = useRef({ draft, value, onCommit });
	latest.current = { draft, value, onCommit };

	const commit = () => {
		const { draft, value, onCommit } = latest.current;
		latest.current.draft = null;
		setDraft(null);
		if (draft !== null && draft !== value) onCommit(draft);
	};
	useEffect(
		() => () => {
			const { draft, value, onCommit } = latest.current;
			if (draft !== null && draft !== value) onCommit(draft);
		},
		[],
	);

	return (
		<Text as="label" size="2" color="gray" className="m-field">
			{label}
			<TextField.Root
				size="3"
				value={draft ?? value}
				inputMode={inputMode}
				autoCapitalize="off"
				autoComplete="off"
				onChange={(event) => setDraft(event.target.value)}
				onBlur={commit}
				onKeyDown={(event) => {
					if (event.key === "Enter" && !event.nativeEvent.isComposing)
						event.currentTarget.blur();
				}}
			/>
		</Text>
	);
};
