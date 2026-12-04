import { describe, expect, it } from "vitest";
import {
  buildRaceWheelUrl,
  inferRaceRoomKind,
  isValidRaceRoomCode,
  isValidTwoPlayerCode,
  normalizeRaceRoomCode,
} from "./raceRooms";

describe("race room codes", () => {
  it("normalizes typed codes and pasted links", () => {
    expect(normalizeRaceRoomCode(" ab-cd 23 ")).toBe("ABCD23");
    expect(
      normalizeRaceRoomCode(
        "https://sentio.example/minigames?game=racing&mp=ABC234",
      ),
    ).toBe("ABC234");
    expect(
      normalizeRaceRoomCode("https://sentio.example/race/wheel?room=AB234&six=1"),
    ).toBe("AB234");
    expect(normalizeRaceRoomCode("?room=AB234&six=1")).toBe("AB234");
  });

  it("distinguishes two-player and six-player rooms", () => {
    expect(inferRaceRoomKind("ABC234")).toBe("two");
    expect(inferRaceRoomKind("AB234")).toBe("six");
    expect(inferRaceRoomKind("")).toBe("six");
  });

  it("validates generated codes", () => {
    expect(isValidRaceRoomCode("AB234")).toBe(true);
    expect(isValidRaceRoomCode("AB23456789")).toBe(false);
    expect(isValidTwoPlayerCode("ABC234")).toBe(true);
    expect(isValidTwoPlayerCode("ABC23I")).toBe(false);
  });

  it("builds the six-player phone-wheel URL", () => {
    const url = new URL(
      buildRaceWheelUrl("https://sentio.example/", "AB234", {
        six: true,
        local: true,
      }),
    );
    expect(url.pathname).toBe("/race/wheel");
    expect(url.searchParams.get("room")).toBe("AB234");
    expect(url.searchParams.get("six")).toBe("1");
    expect(url.searchParams.get("local")).toBe("1");
  });
});
