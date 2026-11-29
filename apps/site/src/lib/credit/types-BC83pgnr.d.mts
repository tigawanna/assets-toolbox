//#region src/core/constants.d.ts
/** Default floating trigger copy. */
declare const DEFAULT_CREDIT_LABEL: string;
/** Custom element tag name. */
declare const CREDIT_ELEMENT_TAG = "tigawanna-credit";
/** Attribute that marks the host root (also used by the CSS dark-mode bridge). */
declare const CREDIT_ROOT_ATTR = "data-tigawanna-credit";
/** Attribute holding the id used by `aria-labelledby`. */
declare const CREDIT_TITLE_ID_ATTR = "data-credit-title-id";
/** Create a collision-resistant id for the dialog title. */
declare function createCreditId(): string;
//#endregion
//#region src/core/types.d.ts
/** Where the trigger lives. Corners are viewport-fixed; `inline` is document flow. */
type CreditPosition = "bottom-right" | "bottom-left" | "top-right" | "top-left" | "inline";
/** Overlay mode for the profile surface. */
type CreditSurface = "auto" | "dialog" | "sheet";
/** Public props shared by every framework adapter. */
type CreditProps = {
  position?: CreditPosition;
  label?: string;
  defaultOpen?: boolean;
  surface?: CreditSurface;
};
/** Props after defaults have been applied, with an SSR-stable dialog id. */
type CreditRenderProps = Required<CreditProps> & {
  titleId?: string;
};
//#endregion
export { CREDIT_ELEMENT_TAG as a, DEFAULT_CREDIT_LABEL as c, CreditSurface as i, createCreditId as l, CreditProps as n, CREDIT_ROOT_ATTR as o, CreditRenderProps as r, CREDIT_TITLE_ID_ATTR as s, CreditPosition as t };
