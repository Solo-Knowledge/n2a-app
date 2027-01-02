// "Cài đặt chung" (spec 2027-01-02-cai-dat-chung): what the app does at Windows login and when its window is closed.
// Free of Electron so it can be tested; index.ts supplies the real `LoginItem`.
import { readUserConfig, updateUserConfig } from "../core/user-config";

type Env = Record<string, string | undefined>;

/** The app was started by Windows at login: stay in the tray. */
export const HIDDEN_ARG = "--hidden";

/** The Windows startup entry of this exe. `get` is false too when the user turned it off in Task Manager. */
export type LoginItem = { get(): boolean; set(on: boolean): void };

/** `openAtLogin` null = this build cannot start with the system. */
export type GeneralSettings = { openAtLogin: boolean | null; closeToTray: boolean };

/** On unless turned off. A config file that cannot be read counts as on: closing the window must not stop the queue by surprise. */
export const readCloseToTray = (env?: Env): boolean => readUserConfig(env).closeToTray !== false;

export const saveCloseToTray = (on: boolean, env?: Env): Promise<void> => updateUserConfig((cur) => ({ ...cur, closeToTray: on }), env);
