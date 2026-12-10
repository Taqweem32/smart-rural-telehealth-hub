import { useSyncExternalStore } from "react";
import { readStorage, themeStorageKey, writeStorage } from "../../utils/assistant.js";

// Phase A4: light, dark or "system" (follows the device) for the assistant
// only. The rest of the website keeps its light look. Shared by the page,
// the floating widget and the chat so they always match.
export const assistantThemes = ["system", "light", "dark"];

const stored = () => {
  const value = typeof localStorage === "undefined" ? null : readStorage(localStorage, themeStorageKey);
  return assistantThemes.includes(value) ? value : "system";
};

let choice = stored();
const listeners = new Set();
const darkQuery = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;

export const setAssistantTheme = (next) => {
  choice = assistantThemes.includes(next) ? next : "system";
  writeStorage(localStorage, themeStorageKey, choice === "system" ? null : choice);
  listeners.forEach((listener) => listener());
};

const subscribe = (listener) => {
  listeners.add(listener);
  const media = darkQuery();
  media?.addEventListener?.("change", listener);
  return () => {
    listeners.delete(listener);
    media?.removeEventListener?.("change", listener);
  };
};

const snapshot = () => `${choice}:${darkQuery()?.matches ? "dark" : "light"}`;

export const useAssistantTheme = () => {
  const [current, device] = useSyncExternalStore(subscribe, snapshot, () => "system:light").split(":");
  return { choice: current, resolved: current === "system" ? device : current };
};
