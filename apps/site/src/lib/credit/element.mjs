import { c as renderCreditHTML, d as resolveProps, f as CREDIT_ELEMENT_TAG, g as createCreditId, n as applyCreditRoot, t as upgradeCredit } from "./upgrade-BLNSRnqM.mjs";
//#region src/element.ts
const isPosition = (value) => value === "bottom-right" || value === "bottom-left" || value === "top-right" || value === "top-left" || value === "inline";
const isSurface = (value) => value === "auto" || value === "dialog" || value === "sheet";
/** Reflect a property assignment to an attribute, removing it for nullish values. */
function reflectAttribute(element, name, value) {
	if (value === null || value === void 0) element.removeAttribute(name);
	else element.setAttribute(name, String(value));
}
/**
* Light-DOM custom element. Keeping children in the light DOM means the published
* StyleX `styles.css` and host CSS variables cascade exactly as they do for React.
*/
var TigawannaCreditElement = class extends HTMLElement {
	static observedAttributes = [
		"position",
		"label",
		"default-open",
		"open",
		"surface"
	];
	#controller = null;
	#titleId = createCreditId();
	#mounted = false;
	/**
	* Solid sets DOM properties (not attributes) on custom elements, so these
	* accessors reflect property writes back to the attributes the core reads.
	*/
	get position() {
		return this.getAttribute("position");
	}
	set position(value) {
		reflectAttribute(this, "position", value);
	}
	get label() {
		return this.getAttribute("label");
	}
	set label(value) {
		reflectAttribute(this, "label", value);
	}
	get surface() {
		return this.getAttribute("surface");
	}
	set surface(value) {
		reflectAttribute(this, "surface", value);
	}
	get defaultOpen() {
		return this.hasAttribute("default-open");
	}
	set defaultOpen(value) {
		if (value === true || typeof value === "string" && value !== "false") this.setAttribute("default-open", "");
		else this.removeAttribute("default-open");
	}
	connectedCallback() {
		if (this.#mounted) return;
		this.#mounted = true;
		this.#titleId = this.getAttribute("data-credit-title-id") ?? this.#titleId;
		const props = this.#props();
		applyCreditRoot(this, {
			...props,
			titleId: this.#titleId
		});
		if (!this.childElementCount) this.innerHTML = renderCreditHTML({
			...props,
			titleId: this.#titleId
		});
		this.#bind();
	}
	disconnectedCallback() {
		this.#controller?.destroy();
		this.#controller = null;
		this.#mounted = false;
	}
	attributeChangedCallback() {
		if (!this.#mounted) return;
		const wasOpen = this.hasAttribute("data-credit-open");
		this.#controller?.destroy();
		const props = this.#props();
		this.innerHTML = renderCreditHTML({
			...props,
			defaultOpen: wasOpen,
			titleId: this.#titleId
		});
		if (wasOpen) this.setAttribute("data-credit-open", "");
		applyCreditRoot(this, {
			...props,
			titleId: this.#titleId
		});
		this.#bind();
	}
	/** Programmatic open, also available to framework adapters via a ref. */
	open() {
		this.#controller?.setOpen(true);
	}
	/** Programmatic close. */
	close() {
		this.#controller?.setOpen(false);
	}
	#props() {
		const raw = {
			position: isPosition(this.getAttribute("position")) ? this.getAttribute("position") : void 0,
			label: this.getAttribute("label") ?? void 0,
			defaultOpen: this.hasAttribute("default-open") || this.hasAttribute("open"),
			surface: isSurface(this.getAttribute("surface")) ? this.getAttribute("surface") : void 0
		};
		return resolveProps(raw);
	}
	#bind() {
		this.#controller = upgradeCredit(this, {
			getProps: () => this.#props(),
			titleId: this.#titleId
		});
	}
};
/** Register the element once. Safe to call repeatedly (including from every adapter). */
function defineCreditElement(tagName = CREDIT_ELEMENT_TAG) {
	if (typeof customElements === "undefined") return;
	if (!customElements.get(tagName)) customElements.define(tagName, TigawannaCreditElement);
}
defineCreditElement();
//#endregion
export { CREDIT_ELEMENT_TAG, TigawannaCreditElement, defineCreditElement };

