// Globals the content scripts share (they're classic scripts, not modules),
// for the type check (npm run check). Not shipped: types only.
interface Window {
  /** The popover's entry point, kept between injections (src/content/popover.js). */
  __betterWords?: { open(): Promise<void>; lastTarget: any };
  /** How the service worker opened the popover ("double-click"), read once (src/background.js). */
  __betterWordsTrigger?: string | null;
  /** The double-click trigger is listening (src/content/double-click.js). */
  __betterWordsDoubleClick?: boolean;
}
/** The results panel and selection helpers (src/ui/results.js). */
declare var BetterWordsUI: any;
