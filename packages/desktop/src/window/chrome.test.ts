import { describe, expect, it } from "vitest";
import {
  isLinuxTilingWindowManager,
  isLinuxWaylandSession,
  resolveDesktopWindowChromeMode,
  windowChromeModeArgument,
} from "./chrome";

describe("desktop window chrome", () => {
  it("maps each operating system to its shipped chrome", () => {
    expect(
      resolveDesktopWindowChromeMode({ platform: "darwin", override: undefined, isPackaged: true }),
    ).toBe("native-mac");
    expect(
      resolveDesktopWindowChromeMode({ platform: "win32", override: undefined, isPackaged: true }),
    ).toBe("custom-windows");
    expect(
      resolveDesktopWindowChromeMode({ platform: "linux", override: undefined, isPackaged: true }),
    ).toBe("custom-linux");
  });

  it("uses native-linux chrome on Linux tiling window managers", () => {
    expect(isLinuxTilingWindowManager({ XDG_CURRENT_DESKTOP: "Hyprland" })).toBe(true);
    expect(isLinuxTilingWindowManager({ HYPRLAND_INSTANCE_SIGNATURE: "sig" })).toBe(true);
    expect(isLinuxTilingWindowManager({ SWAYSOCK: "/run/user/1000/sway.sock" })).toBe(true);
    expect(isLinuxTilingWindowManager({ XDG_CURRENT_DESKTOP: "GNOME" })).toBe(false);
    expect(isLinuxWaylandSession({ WAYLAND_DISPLAY: "wayland-1" })).toBe(true);
    expect(isLinuxWaylandSession({ XDG_SESSION_TYPE: "x11" })).toBe(false);
    expect(
      resolveDesktopWindowChromeMode({
        platform: "linux",
        override: undefined,
        isPackaged: true,
        env: { XDG_CURRENT_DESKTOP: "Hyprland" },
      }),
    ).toBe("native-linux");
  });

  it("allows packaged Linux overrides and development overrides on macOS", () => {
    expect(
      resolveDesktopWindowChromeMode({
        platform: "linux",
        override: "native",
        isPackaged: true,
      }),
    ).toBe("native-linux");
    expect(
      resolveDesktopWindowChromeMode({
        platform: "linux",
        override: "linux",
        isPackaged: true,
        env: { XDG_CURRENT_DESKTOP: "Hyprland" },
      }),
    ).toBe("custom-linux");
    expect(
      resolveDesktopWindowChromeMode({
        platform: "darwin",
        override: "windows",
        isPackaged: false,
      }),
    ).toBe("custom-windows");
    expect(
      resolveDesktopWindowChromeMode({ platform: "darwin", override: "linux", isPackaged: false }),
    ).toBe("custom-linux");
  });

  it("rejects invalid and packaged overrides", () => {
    expect(() =>
      resolveDesktopWindowChromeMode({ platform: "darwin", override: "mac", isPackaged: false }),
    ).toThrow("Use windows or linux");
    expect(() =>
      resolveDesktopWindowChromeMode({
        platform: "darwin",
        override: "windows",
        isPackaged: true,
      }),
    ).toThrow("only available in development builds");
  });

  it("serializes the validated mode for preload", () => {
    expect(windowChromeModeArgument("custom-windows")).toBe(
      "--paseo-window-chrome-mode=custom-windows",
    );
    expect(windowChromeModeArgument("native-linux")).toBe(
      "--paseo-window-chrome-mode=native-linux",
    );
  });
});
