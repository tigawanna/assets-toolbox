interface EditableElement {
  tagName: string;
  isContentEditable?: boolean | undefined;
  closest: (selector: string) => unknown;
}

/** Inputs, textareas, selects and contenteditable descendants keep the `/` key. */
export function isEditableElement(element: EditableElement | null): boolean {
  if (!element) return false;
  if (element.isContentEditable) return true;
  if (["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName.toUpperCase())) return true;
  return element.closest('[contenteditable]:not([contenteditable="false"])') !== null;
}
