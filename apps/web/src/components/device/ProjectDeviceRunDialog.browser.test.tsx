import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Cause from "effect/Cause";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { DeviceServiceState } from "@t3tools/contracts/device";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render, act } from "../../../test/render";
import { DeviceRunPicker } from "./ProjectDeviceRunDialog";
import "~/index.css";

const threadRef = {
  environmentId: EnvironmentId.make("studio"),
  threadId: ThreadId.make("thread"),
};
const script = {
  id: "run-device-android",
  name: "Run on Android",
  command: 'build "$SELECTED_DEVICE_ID" "$SELECTED_PORT"',
  icon: "play",
  runOnWorktreeCreate: false,
  devicePlatform: "android",
} as const;
const state: DeviceServiceState = {
  hosts: [],
  hostStatus: "ready",
  hostStatuses: {},
  sessions: [],
  onboardingCompleted: true,
  agentAccessEnabled: false,
  hubBasePath: "/api/device-hub",
  revision: 1,
  devices: [
    {
      hostId: "local",
      id: "avd",
      name: "Resizable",
      platform: "android",
      version: "17",
      booted: false,
      physical: false,
    },
  ],
};
async function chooseDevice() {
  await userEvent.click(page.getByRole("combobox", { name: "Device", exact: true }));
  await userEvent.click(page.getByRole("option", { name: /Resizable/ }));
}

describe("Run on device picker", () => {
  it("opens the returned build terminal after launching with the default port", async () => {
    const launch = vi.fn();
    let finish!: (value: unknown) => void;
    launch.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const started = vi.fn();
    const close = vi.fn();
    await using _screen = await render(
      <DeviceRunPicker
        state={state}
        loaded
        stateError={null}
        canRun
        runProject={launch}
        threadRef={threadRef}
        script={script}
        onStarted={started}
        onClose={close}
      />,
    );
    await chooseDevice();
    await userEvent.click(page.getByRole("button", { name: "Run", exact: true }));
    expect(started).not.toHaveBeenCalled();
    expect(launch).toHaveBeenCalledWith({
      environmentId: threadRef.environmentId,
      input: {
        threadId: threadRef.threadId,
        deviceId: "avd",
        platform: "android",
        port: 8081,
      },
    });
    await act(() => finish(AsyncResult.success({ terminalId: "device-terminal" })));
    await vi.waitFor(() => expect(started).toHaveBeenCalledWith("device-terminal"));
    expect(close).toHaveBeenCalled();
  });
  it("validates a custom port and keeps a boot failure visible without running the command", async () => {
    const launch = vi.fn();
    launch.mockResolvedValue(AsyncResult.failure(Cause.fail(new Error("Boot failed"))));
    const run = vi.fn();
    await using _screen = await render(
      <DeviceRunPicker
        state={state}
        loaded
        stateError={null}
        canRun
        runProject={launch}
        threadRef={threadRef}
        script={script}
        onStarted={run}
        onClose={vi.fn()}
      />,
    );
    await chooseDevice();
    await userEvent.fill(page.getByRole("textbox", { name: "Port (optional)" }), "65536");
    await expect.element(page.getByRole("button", { name: "Run", exact: true })).toBeDisabled();
    await userEvent.fill(page.getByRole("textbox", { name: "Port (optional)" }), "8090");
    await userEvent.click(page.getByRole("button", { name: "Run", exact: true }));
    await expect.element(page.getByRole("alert")).toHaveTextContent("Boot failed");
    expect(run).not.toHaveBeenCalled();
  });
  it("discards a launch result after switching away from the thread", async () => {
    const launch = vi.fn();
    let finish!: (value: unknown) => void;
    launch.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const run = vi.fn();
    await using screen = await render(
      <DeviceRunPicker
        state={state}
        loaded
        stateError={null}
        canRun
        runProject={launch}
        threadRef={threadRef}
        script={script}
        onStarted={run}
        onClose={vi.fn()}
      />,
    );
    await chooseDevice();
    await userEvent.click(page.getByRole("button", { name: "Run", exact: true }));
    await screen.unmount();
    await act(() => finish(AsyncResult.success({ terminalId: "device-terminal" })));
    expect(run).not.toHaveBeenCalled();
  });
});
