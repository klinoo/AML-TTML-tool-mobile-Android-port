/** True only in the Android build (`pnpm build:mobile`); website and desktop are unaffected. */
export const IS_MOBILE = import.meta.env.VITE_MOBILE === "1";
