import { describe, expect, it, vi } from "vitest";
import {
  createRaceEngineAudio,
  isSoundMuted,
  playAirHockeyGoal,
  playAirHockeyHit,
  playAirHockeyServe,
  playAirHockeyWall,
  playBadmintonHit,
  playBadmintonNet,
  playBadmintonPoint,
  playCaptureSound,
  playCastleSound,
  playCheckSound,
  playCheckersCapture,
  playCheckersGrab,
  playCheckersKing,
  playCheckersMove,
  playConnectSound,
  playGameDrawSound,
  playGameLoseSound,
  playGameWinSound,
  playIllegalMoveSound,
  playMoveSound,
  playPingPongBounce,
  playPingPongNet,
  playPingPongPaddle,
  playPingPongPoint,
  playPromotionSound,
  playPuzzleCorrectSound,
  playPuzzleWrongSound,
  playRaceCarBump,
  playRaceCountdown,
  playRaceFinish,
  playRaceLap,
  playRaceWallScrape,
  playUiBack,
  playUiClick,
  playUiConfirm,
  playUiError,
  playUiHover,
  playWandCast,
  playWandDrawSparkle,
  playWandFizzle,
  playWandImpact,
  setSoundMuted,
  subscribeSoundMuted,
  toggleSoundMuted,
} from "./audio";

describe("unified SFX audio module", () => {
  it("tracks mute state and notifies subscribers", () => {
    const listener = vi.fn();
    const unsub = subscribeSoundMuted(listener);

    setSoundMuted(true);
    expect(isSoundMuted()).toBe(true);
    expect(listener).toHaveBeenLastCalledWith(true);

    const toggled = toggleSoundMuted();
    expect(toggled).toBe(false);
    expect(isSoundMuted()).toBe(false);
    expect(listener).toHaveBeenLastCalledWith(false);

    unsub();
  });

  it("safely executes all SFX helpers in headless/Node environments without throwing", () => {
    setSoundMuted(false);
    expect(() => {
      playUiClick();
      playUiHover();
      playUiConfirm();
      playUiBack();
      playUiError();
      playConnectSound();

      playMoveSound();
      playCaptureSound();
      playCheckSound();
      playCastleSound();
      playPromotionSound();
      playIllegalMoveSound();
      playPuzzleCorrectSound();
      playPuzzleWrongSound();
      playGameWinSound();
      playGameLoseSound();
      playGameDrawSound();

      playAirHockeyServe();
      playAirHockeyHit(0.8);
      playAirHockeyWall(0.5);
      playAirHockeyGoal(true);
      playAirHockeyGoal(false);

      playPingPongPaddle(0.7);
      playPingPongBounce(0.6);
      playPingPongNet();
      playPingPongPoint(true);

      playBadmintonHit(false);
      playBadmintonHit(true);
      playBadmintonNet();
      playBadmintonPoint(false);

      playCheckersGrab();
      playCheckersMove();
      playCheckersCapture(2);
      playCheckersKing();

      playWandDrawSparkle(0.6);
      playWandCast("shield");
      playWandCast("bolt");
      playWandCast("frost");
      playWandCast("lightning");
      playWandCast("heal");
      playWandCast("meteor");
      playWandImpact("frost", true);
      playWandImpact("meteor", false);
      playWandFizzle();

      playRaceCountdown(3);
      playRaceCountdown(2);
      playRaceCountdown(1);
      playRaceCountdown("go");
      playRaceLap(false);
      playRaceLap(true);
      playRaceWallScrape(0.6);
      playRaceCarBump(0.7);
      playRaceFinish(true);

      const engine = createRaceEngineAudio();
      engine.update(0.5, false, true);
      engine.update(0.2, true, true);
      engine.update(0, false, false);
      engine.dispose();
    }).not.toThrow();
  });
});
