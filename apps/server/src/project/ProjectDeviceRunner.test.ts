import { expect, it } from "vite-plus/test";
import { DeviceId } from "@t3tools/contracts/device";
import { deviceBuildEnv } from "./ProjectDeviceRunner.ts";

it("keeps the AVD name for Expo and the booted serial for adb in a worktree build", () => {
  expect(
    deviceBuildEnv(
      { project: { cwd: "/repo/main" }, worktreePath: "/repo/feature" },
      DeviceId.make("emulator-5554"),
      "Resizable",
      8090,
    ),
  ).toEqual({
    T3CODE_PROJECT_ROOT: "/repo/main",
    T3CODE_WORKTREE_PATH: "/repo/feature",
    SELECTED_DEVICE_ID: "emulator-5554",
    SELECTED_DEVICE_NAME: "Resizable",
    SELECTED_PORT: "8090",
  });
});
