import { describe, expect, it } from "vitest";
import {
  GYRO_SENSITIVITY_DEFAULT,
  GYRO_SENSITIVITY_MAX,
  GYRO_SENSITIVITY_MIN,
  clampGyroSensitivity,
  getGyroSensitivity,
  getResolutionPreset,
  gyroSensitivityToDegrees,
  nextResolutionPreset,
  setGyroSensitivity,
  setResolutionPreset,
  subscribeGyroSensitivity,
  subscribeResolutionPreset,
} from "./racingSettings";
import { getRenderQuality } from "./renderQuality";

describe("racingSettings", () => {
  it("clamps gyro sensitivity and maps higher sensitivity to smaller lock angles", () => {
    expect(clampGyroSensitivity(0.1)).toBe(GYRO_SENSITIVITY_MIN);
    expect(clampGyroSensitivity(4.5)).toBe(GYRO_SENSITIVITY_MAX);
    expect(clampGyroSensitivity(Number.NaN)).toBe(GYRO_SENSITIVITY_DEFAULT);
    expect(gyroSensitivityToDegrees(1.0)).toBe(30);
    expect(gyroSensitivityToDegrees(2.0)).toBe(15);
    expect(gyroSensitivityToDegrees(0.5)).toBe(60);
  });

  it("cycles resolution presets and notifies subscribers safely in Node", () => {
    expect(nextResolutionPreset("auto")).toBe("low");
    expect(nextResolutionPreset("low")).toBe("medium");
    expect(nextResolutionPreset("medium")).toBe("high");
    expect(nextResolutionPreset("high")).toBe("ultra");
    expect(nextResolutionPreset("ultra")).toBe("auto");

    let seenPreset = "";
    const unsubRes = subscribeResolutionPreset((p) => {
      seenPreset = p;
    });
    setResolutionPreset("high");
    expect(seenPreset).toBe("high");
    unsubRes();

    let seenGyro = 0;
    const unsubGyro = subscribeGyroSensitivity((v) => {
      seenGyro = v;
    });
    expect(setGyroSensitivity(1.4)).toBe(1.4);
    expect(seenGyro).toBe(1.4);
    unsubGyro();

    expect(getResolutionPreset()).toBe("auto");
    expect(getGyroSensitivity()).toBe(GYRO_SENSITIVITY_DEFAULT);
    expect(getRenderQuality(1.5, "low").pixelRatio).toBeGreaterThan(0);
  });
});
