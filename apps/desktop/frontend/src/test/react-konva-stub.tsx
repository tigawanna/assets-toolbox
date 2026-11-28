/** jsdom-only stand-in: router tests import Studio but never render its canvas. */
const CanvasNode = (_props: Record<string, unknown>) => null;

export const Circle = CanvasNode;
export const Ellipse = CanvasNode;
export const Group = CanvasNode;
export const Image = CanvasNode;
export const Layer = CanvasNode;
export const Line = CanvasNode;
export const Rect = CanvasNode;
export const Star = CanvasNode;
export const Stage = CanvasNode;
export const Text = CanvasNode;
export const Transformer = CanvasNode;
