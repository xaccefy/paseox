export type DesktopWindowChromeMode =
  | "native-mac"
  | "native-linux"
  | "custom-windows"
  | "custom-linux";

const WINDOW_CHROME_MODE_ARGUMENT_PREFIX = "--paseo-window-chrome-mode=";

const LINUX_TILING_WM_NAMES = new Set([
  "hyprland",
  "sway",
  "niri",
  "river",
  "i3",
  "bspwm",
  "dwm",
  "dwl",
  "qtile",
  "awesome",
  "xmonad",
  "herbstluftwm",
  "leftwm",
  "spectrwm",
  "ratpoison",
  "stumpwm",
  "mangowc",
]);

const LINUX_TILING_WM_ENV_KEYS = [
  "HYPRLAND_INSTANCE_SIGNATURE",
  "SWAYSOCK",
  "I3SOCK",
  "NIRI_SOCKET",
  "BSPWM_SOCKET",
  "RIVER_SOCKET",
] as const;

export function isLinuxWaylandSession(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.WAYLAND_DISPLAY?.trim()) return true;
  return env.XDG_SESSION_TYPE?.trim().toLowerCase() === "wayland";
}

export function isLinuxTilingWindowManager(env: NodeJS.ProcessEnv = process.env): boolean {
  for (const key of LINUX_TILING_WM_ENV_KEYS) {
    if (env[key]?.trim()) {
      return true;
    }
  }

  for (const key of ["XDG_CURRENT_DESKTOP", "XDG_SESSION_DESKTOP", "DESKTOP_SESSION"] as const) {
    const raw = env[key];
    if (!raw) continue;
    for (const token of raw.toLowerCase().split(/[:/\s,]+/)) {
      if (token && LINUX_TILING_WM_NAMES.has(token)) {
        return true;
      }
    }
  }

  return false;
}

function systemWindowChromeMode(
  platform: NodeJS.Platform,
  env?: NodeJS.ProcessEnv,
): DesktopWindowChromeMode {
  if (platform === "darwin") return "native-mac";
  if (platform === "win32") return "custom-windows";
  if (platform === "linux") {
    return env && isLinuxTilingWindowManager(env) ? "native-linux" : "custom-linux";
  }
  throw new Error(`Unsupported desktop window chrome platform: ${platform}`);
}

export function resolveDesktopWindowChromeMode(input: {
  platform: NodeJS.Platform;
  override: string | undefined;
  isPackaged: boolean;
  env?: NodeJS.ProcessEnv;
}): DesktopWindowChromeMode {
  const override = input.override?.trim().toLowerCase();
  if (!override) return systemWindowChromeMode(input.platform, input.env);
  if (input.isPackaged && input.platform !== "linux") {
    throw new Error("PASEO_DESKTOP_WINDOW_CONTROLS is only available in development builds");
  }
  if (override === "windows") return "custom-windows";
  if (override === "linux") return "custom-linux";
  if (input.platform === "linux" && (override === "native" || override === "none")) {
    return "native-linux";
  }
  throw new Error(
    input.platform === "linux"
      ? `Unsupported PASEO_DESKTOP_WINDOW_CONTROLS value: ${input.override}. Use native, none, windows, or linux.`
      : `Unsupported PASEO_DESKTOP_WINDOW_CONTROLS value: ${input.override}. Use windows or linux.`,
  );
}

export function windowChromeModeArgument(mode: DesktopWindowChromeMode): string {
  return `${WINDOW_CHROME_MODE_ARGUMENT_PREFIX}${mode}`;
}
