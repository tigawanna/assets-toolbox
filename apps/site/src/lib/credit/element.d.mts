import { a as CREDIT_ELEMENT_TAG, i as CreditSurface, n as CreditProps, r as CreditRenderProps, t as CreditPosition } from "./types-BC83pgnr.mjs";
//#region src/element.d.ts
/**
 * Light-DOM custom element. Keeping children in the light DOM means the published
 * StyleX `styles.css` and host CSS variables cascade exactly as they do for React.
 */
declare class TigawannaCreditElement extends HTMLElement {
  #private;
  static readonly observedAttributes: readonly string[];
  /**
   * Solid sets DOM properties (not attributes) on custom elements, so these
   * accessors reflect property writes back to the attributes the core reads.
   */
  get position(): string | null;
  set position(value: string | null | undefined);
  get label(): string | null;
  set label(value: string | null | undefined);
  get surface(): string | null;
  set surface(value: string | null | undefined);
  get defaultOpen(): boolean;
  set defaultOpen(value: boolean | string | null | undefined);
  connectedCallback(): void;
  disconnectedCallback(): void;
  attributeChangedCallback(): void;
  /** Programmatic open, also available to framework adapters via a ref. */
  open(): void;
  /** Programmatic close. */
  close(): void;
}
/** Register the element once. Safe to call repeatedly (including from every adapter). */
declare function defineCreditElement(tagName?: string): void;
//#endregion
export { CREDIT_ELEMENT_TAG, type CreditPosition, type CreditProps, type CreditRenderProps, type CreditSurface, TigawannaCreditElement, defineCreditElement };
