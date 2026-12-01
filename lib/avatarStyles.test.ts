import { describe, expect, it } from "vitest";
import {
  DEFAULT_AVATAR_STYLES,
  HUMAN_AVATAR_OPTIONS,
  HUMAN_AVATAR_PALETTES,
  ROBOT_AVATAR_OPTIONS,
  ROBOT_AVATAR_PALETTES,
  isHumanAvatarStyle,
  isRobotAvatarStyle,
  parseAvatarStyles,
} from "./avatarStyles";

describe("avatarStyles", () => {
  it("exposes a unique, complete catalogue", () => {
    expect(HUMAN_AVATAR_OPTIONS).toHaveLength(4);
    expect(ROBOT_AVATAR_OPTIONS).toHaveLength(4);
    expect(new Set(HUMAN_AVATAR_OPTIONS.map((option) => option.id)).size).toBe(4);
    expect(new Set(ROBOT_AVATAR_OPTIONS.map((option) => option.id)).size).toBe(4);
    for (const option of HUMAN_AVATAR_OPTIONS) {
      expect(HUMAN_AVATAR_PALETTES[option.id]).toBeDefined();
      expect(option.swatches.length).toBeGreaterThanOrEqual(2);
    }
    for (const option of ROBOT_AVATAR_OPTIONS) {
      expect(ROBOT_AVATAR_PALETTES[option.id]).toBeDefined();
      expect(option.swatches.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("parses stored styles without ever throwing", () => {
    expect(parseAvatarStyles(null)).toEqual(DEFAULT_AVATAR_STYLES);
    expect(parseAvatarStyles("not json")).toEqual(DEFAULT_AVATAR_STYLES);
    expect(parseAvatarStyles({})).toEqual(DEFAULT_AVATAR_STYLES);
    expect(parseAvatarStyles({ player: "nope", opponent: 42 })).toEqual(
      DEFAULT_AVATAR_STYLES,
    );
    expect(
      parseAvatarStyles({ player: "jade", opponent: "nova" }),
    ).toEqual({ player: "jade", opponent: "nova" });
    expect(
      parseAvatarStyles(JSON.stringify({ player: "crimson", opponent: "ember" })),
    ).toEqual({ player: "crimson", opponent: "ember" });
    // A partial payload keeps the valid half and defaults the other.
    expect(parseAvatarStyles({ player: "midnight" })).toEqual({
      player: "midnight",
      opponent: "sentio",
    });
  });

  it("guards style IDs", () => {
    expect(isHumanAvatarStyle("classic")).toBe(true);
    expect(isHumanAvatarStyle("sentio")).toBe(false);
    expect(isRobotAvatarStyle("chrome")).toBe(true);
    expect(isRobotAvatarStyle("jade")).toBe(false);
    expect(isRobotAvatarStyle(null)).toBe(false);
  });
});
