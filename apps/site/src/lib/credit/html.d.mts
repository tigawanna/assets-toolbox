import { a as CREDIT_ELEMENT_TAG, c as DEFAULT_CREDIT_LABEL, i as CreditSurface, l as createCreditId, n as CreditProps, o as CREDIT_ROOT_ATTR, r as CreditRenderProps, s as CREDIT_TITLE_ID_ATTR, t as CreditPosition } from "./types-BC83pgnr.mjs";
import { n as CreditProfile, r as creditProfile, t as CreditLinkKey } from "./profile-Dzx2IKPe.mjs";
//#region src/core/template.d.ts
/** Shared class names, used by the HTML string renderer and by DOM adapters. */
type CreditClassKey = "root" | "anchor" | "inline" | "trigger" | "backdrop" | "panel" | "panelDialog" | "panelSheet" | "header" | "headerMain" | "avatar" | "headerText" | "title" | "subtitle" | "close" | "brand" | "body" | "meta" | "socialRow" | "socialLink" | "cta";
declare const creditClass: Record<CreditClassKey, string>;
/** Class for the trigger wrapper, kept separate so behavior can re-position it. */
declare function getAnchorClass(position: CreditPosition): string;
/** Fill in defaults so every renderer sees the same values. */
declare function resolveProps(props: CreditProps): Required<CreditProps>;
/** Escape text interpolated into HTML attributes or text nodes. */
declare function escapeHtml(value: string): string;
/** Attributes applied to the root element by every adapter. */
declare function getCreditRootAttributes(props: CreditRenderProps): Record<string, string>;
/** Apply root attributes to an existing DOM node (light DOM, no encapsulation). */
declare function applyCreditRoot(root: HTMLElement, props: CreditRenderProps): void;
/** Trigger + wrapper only. Kept separate so the panel can be toggled without re-rendering. */
declare function renderCreditShellHTML(props: CreditRenderProps): string;
/** Static profile body shown inside the dialog / sheet. */
declare function renderCreditBodyHTML(): string;
/** Backdrop + panel. `sheet` selects the mobile bottom-sheet styles. */
declare function renderCreditPanelHTML(props: CreditRenderProps, sheet: boolean): string;
/**
 * Full SSR-safe markup for the badge root's *children*.
 * The root element itself is rendered by the adapter (div / custom element).
 */
declare function renderCreditHTML(props?: CreditProps & {
  titleId?: string;
}): string;
//#endregion
//#region src/core/upgrade.d.ts
type CreditController = {
  /** Current open state, derived from the root's `data-credit-open` attribute. */
  getOpen(): boolean;
  /** Open or close the profile surface. */
  setOpen(next: boolean): void;
  /** Re-apply props to the existing DOM without replacing it. */
  sync(): void;
  /** Remove listeners. Safe to call more than once. */
  destroy(): void;
};
type UpgradeOptions = {
  /** Read fresh props on every interaction (adapters can keep these in a ref/signal). */
  getProps: () => CreditProps;
  /** Must match the id rendered into the SSR markup. */
  titleId: string;
};
/**
 * Attach interactivity to markup produced by `renderCreditHTML`.
 * Works with plain DOM, the `<tigawanna-credit>` element, and framework wrappers.
 */
declare function upgradeCredit(root: HTMLElement, options: UpgradeOptions): CreditController;
//#endregion
export { CREDIT_ELEMENT_TAG, CREDIT_ROOT_ATTR, CREDIT_TITLE_ID_ATTR, type CreditController, type CreditLinkKey, type CreditPosition, type CreditProfile, type CreditProps, type CreditRenderProps, type CreditSurface, DEFAULT_CREDIT_LABEL, type UpgradeOptions, applyCreditRoot, createCreditId, creditClass, creditProfile, escapeHtml, getAnchorClass, getCreditRootAttributes, renderCreditBodyHTML, renderCreditHTML, renderCreditPanelHTML, renderCreditShellHTML, resolveProps, upgradeCredit };
