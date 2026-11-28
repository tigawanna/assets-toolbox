// Compatibility entry point for existing package tests/consumers. New hosts
// inject these operations through SvgComposeCapabilities instead.
export { completeDesktopFlush, getWorkspaceId, onDesktopFlush } from "../host/legacy-bridges";
