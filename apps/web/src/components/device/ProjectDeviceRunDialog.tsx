import type {
  DeviceRunProjectInput,
  DeviceRunProjectResult,
  DeviceServiceState,
} from "@t3tools/contracts/device";
import type { AtomCommandResult } from "@t3tools/client-runtime/state/runtime";
import { useGT } from "gt-react";
import { useAtomValue, useAtomMount } from "@effect/atom-react";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  deviceRunPort,
  localRunDevices,
  type ProjectDeviceRunScript,
} from "@t3tools/shared/projectDeviceRun";
import { useRef, useState, useEffect } from "react";
import {
  deviceEnvironment,
  deviceHostProbeAtom,
  NO_DEVICE_PROBE_ATOM,
  useDeviceState,
} from "../../state/device";
import { useAtomCommand } from "../../state/use-atom-command";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import {
  Dialog,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogPanel,
  DialogFooter,
} from "../ui/dialog";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectTrigger, SelectValue, SelectPopup, SelectItem } from "../ui/select";

type DialogProps = {
  threadRef: ScopedThreadRef;
  script: ProjectDeviceRunScript;
  onStarted: (terminalId: string) => void;
  onClose: () => void;
};
export function ProjectDeviceRunDialog(props: DialogProps) {
  const { environmentId } = props.threadRef;
  const { state, loaded, error: stateError } = useDeviceState(environmentId);
  useAtomMount(
    loaded && state.hostStatus !== "disabled"
      ? deviceHostProbeAtom(environmentId)
      : NO_DEVICE_PROBE_ATOM,
  );
  const runProject = useAtomCommand(deviceEnvironment.runProject, { reportFailure: false });
  const canRun = useAtomValue(deviceEnvironment.runProject.permissionAtom(environmentId));
  return (
    <DeviceRunPicker
      {...props}
      state={state}
      loaded={loaded}
      stateError={stateError}
      canRun={canRun}
      runProject={runProject}
    />
  );
}

export function DeviceRunPicker(
  props: DialogProps & {
    state: DeviceServiceState;
    loaded: boolean;
    stateError: string | null;
    canRun: boolean;
    runProject: (request: {
      environmentId: ScopedThreadRef["environmentId"];
      input: DeviceRunProjectInput;
    }) => Promise<AtomCommandResult<Pick<DeviceRunProjectResult, "terminalId">, unknown>>;
  },
) {
  const gt = useGT();
  const { environmentId, threadId } = props.threadRef;
  const { state, loaded, stateError, canRun, runProject } = props;
  const devices = localRunDevices(state.devices, props.script.devicePlatform);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [port, setPort] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = useRef(true);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- ignore a launch result after the picker unmounts
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const selected = devices.find((device) => device.id === selectedId);
  const resolvedPort = deviceRunPort(port);
  const run = async () => {
    if (!selected || resolvedPort === null || pending || !canRun) return;
    setPending(true);
    setError(null);
    const result = await runProject({
      environmentId,
      input: {
        threadId,
        deviceId: selected.id,
        platform: selected.platform,
        port: Number(resolvedPort),
      },
    });
    if (!active.current) return;
    if (result._tag === "Failure") {
      const cause = squashAtomCommandFailure(result);
      setError(cause instanceof Error ? cause.message : gt`Could not start device.`);
      setPending(false);
      return;
    }
    props.onStarted(result.value.terminalId);
    props.onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !pending) props.onClose();
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{props.script.name}</DialogTitle>
          <DialogDescription>
            {gt`Choose a device on this thread's environment. Stopped devices start automatically.`}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <form
            id="project-device-run"
            onSubmit={(event) => {
              event.preventDefault();
              void run();
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="run-device">{gt`Device`}</Label>
              <Select
                value={selectedId}
                onValueChange={setSelectedId}
                disabled={pending || !canRun}
                items={devices.map((device) => ({
                  value: device.id,
                  label: `${device.name} · ${device.version} · ${device.booted ? gt`Running` : gt`Stopped`}`,
                }))}
              >
                <SelectTrigger id="run-device">
                  <SelectValue placeholder={gt`Select a device`} />
                </SelectTrigger>
                <SelectPopup>
                  {devices.map((device) => (
                    <SelectItem key={device.id} value={device.id}>
                      {device.name} · {device.version} · {device.booted ? gt`Running` : gt`Stopped`}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="run-device-port">{gt`Port (optional)`}</Label>
              <Input
                id="run-device-port"
                inputMode="numeric"
                placeholder="8081"
                value={port}
                disabled={pending}
                onChange={(event) => setPort(event.target.value)}
              />
            </div>
            {resolvedPort === null && <p role="alert">{gt`Enter a port from 1 to 65535.`}</p>}
            {state.hostStatus === "disabled" ? (
              <p>{gt`Enable Use devices in Settings → Devices first.`}</p>
            ) : loaded && devices.length === 0 ? (
              <p>
                {props.script.devicePlatform === "ios"
                  ? gt`No local iOS simulators available.`
                  : gt`No local Android emulators available.`}
              </p>
            ) : null}
            {(error || stateError) && <p role="alert">{error || stateError}</p>}
          </form>
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={props.onClose}>
            {gt`Cancel`}
          </Button>
          <Button
            type="submit"
            form="project-device-run"
            disabled={pending || !selected || resolvedPort === null || !canRun}
          >
            {pending ? gt`Starting device…` : gt`Run`}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
