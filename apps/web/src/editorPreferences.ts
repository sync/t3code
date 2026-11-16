import {
  AuthOrchestrationOperateScope,
  EnvironmentAuthorizationError,
} from "@t3tools/contracts/auth";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { EDITORS, EditorId } from "@t3tools/contracts/editor";
import {
  mapAtomCommandResult,
  type AtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { parseFileUrlHref, splitFilePathPosition } from "@t3tools/shared/fileLinks";
import { safeDecodeURIComponent } from "@t3tools/shared/markdownLinks";
import * as Cause from "effect/Cause";
import * as Schema from "effect/Schema";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useMessages, msg } from "gt-react";
import { getLocalStorageItem, setLocalStorageItem, useLocalStorage } from "./hooks/useLocalStorage";
import { markedTextEnglish, type MarkedText } from "@t3tools/client-runtime/errors";
import { shellEnvironment } from "./state/shell";
import { useAtomCommand } from "./state/use-atom-command";
import { readEnvironmentScope } from "./state/session";

const LAST_EDITOR_KEY = "t3code:last-editor";
const LAST_PROJECT_OPENER_KEY = "t3code:last-project-opener";

export function isHostProjectOpener(editor: EditorId | null): boolean {
  return editor === "ghostty" || editor === "tower";
}

export function availableFileEditors(
  availableEditors: ReadonlyArray<EditorId>,
): ReadonlyArray<EditorId> {
  const availableEditorIds = new Set(availableEditors);
  return EDITORS.filter((editor) => editor.canOpenFiles && availableEditorIds.has(editor.id)).map(
    (editor) => editor.id,
  );
}

export function availableProjectOpeners(
  availableEditors: ReadonlyArray<EditorId>,
): ReadonlyArray<EditorId> {
  const availableEditorIds = new Set(availableEditors);
  return EDITORS.filter(
    (editor) =>
      editor.canOpenDirectories && editor.showInProjectPicker && availableEditorIds.has(editor.id),
  ).map((editor) => editor.id);
}

export function resolvePreferredEditor(
  availableEditors: ReadonlyArray<EditorId>,
  storedEditor: EditorId | null,
): EditorId | null {
  const fileEditors = availableFileEditors(availableEditors);
  if (storedEditor && fileEditors.includes(storedEditor)) return storedEditor;
  return fileEditors[0] ?? null;
}

export function resolvePreferredProjectOpener(
  availableEditors: ReadonlyArray<EditorId>,
  storedProjectOpener: EditorId | null,
  storedEditor: EditorId | null,
): EditorId | null {
  const projectOpeners = availableProjectOpeners(availableEditors);
  if (storedProjectOpener && projectOpeners.includes(storedProjectOpener)) {
    return storedProjectOpener;
  }
  if (storedEditor && projectOpeners.includes(storedEditor)) return storedEditor;
  return projectOpeners[0] ?? null;
}

export class PreferredEditorEnvironmentRequiredError extends Schema.TaggedError<PreferredEditorEnvironmentRequiredError>()(
  "PreferredEditorEnvironmentRequiredError",
  {
    targetPath: Schema.String,
  },
) {
  override get message(): string {
    return markedTextEnglish(this.i18nMessage);
  }

  get i18nMessage(): MarkedText {
    return [
      msg`Cannot open ${{ targetPath: this.targetPath }} because no environment is selected.`,
    ];
  }
}

export class PreferredEditorUnavailableError extends Schema.TaggedError<PreferredEditorUnavailableError>()(
  "PreferredEditorUnavailableError",
  {
    environmentId: EnvironmentId,
    targetPath: Schema.String,
    availableEditorIds: Schema.Array(EditorId),
  },
) {
  override get message(): string {
    return markedTextEnglish(this.i18nMessage);
  }

  get i18nMessage(): MarkedText {
    return [
      msg`No available editor can open ${{ targetPath: this.targetPath }} in environment ${{ environmentId: this.environmentId }}.`,
    ];
  }
}

export function usePreferredEditor(availableEditors: ReadonlyArray<EditorId>) {
  const [lastEditor, setLastEditor] = useLocalStorage(LAST_EDITOR_KEY, null, EditorId);
  const effectiveEditor = resolvePreferredEditor(availableEditors, lastEditor);

  return [effectiveEditor, setLastEditor] as const;
}

export function usePreferredProjectOpener(availableEditors: ReadonlyArray<EditorId>) {
  const [lastEditor] = useLocalStorage(LAST_EDITOR_KEY, null, EditorId);
  const [lastProjectOpener, setLastProjectOpener] = useLocalStorage(
    LAST_PROJECT_OPENER_KEY,
    null,
    EditorId,
  );
  const effectiveProjectOpener = resolvePreferredProjectOpener(
    availableEditors,
    lastProjectOpener,
    lastEditor,
  );

  return [effectiveProjectOpener, setLastProjectOpener] as const;
}

export function resolveAndPersistPreferredEditor(
  availableEditors: readonly EditorId[],
): EditorId | null {
  let stored: EditorId | null = null;
  try {
    stored = getLocalStorageItem(LAST_EDITOR_KEY, EditorId);
  } catch (error) {
    console.warn("Could not read the preferred editor.", error);
  }
  const editor = resolvePreferredEditor(availableEditors, stored);
  if (editor === stored) return editor;
  if (editor) {
    try {
      setLocalStorageItem(LAST_EDITOR_KEY, editor, EditorId);
    } catch (error) {
      console.warn("Could not save the preferred editor.", error);
    }
  }
  return editor ?? null;
}

export function useOpenInPreferredEditor(
  environmentId: EnvironmentId | null,
  availableEditors: readonly EditorId[],
  projectRoot?: string,
) {
  const m = useMessages();
  const openInEditor = useAtomCommand(shellEnvironment.openInEditor, {
    reportFailure: false,
  });
  type OpenInEditorError = AtomCommandFailure<Awaited<ReturnType<typeof openInEditor>>>;

  return async (
    targetPath: string,
    options?: { readonly exactPath?: boolean },
  ): Promise<
    AtomCommandResult<
      EditorId,
      | OpenInEditorError
      | PreferredEditorEnvironmentRequiredError
      | PreferredEditorUnavailableError
      | EnvironmentAuthorizationError
    >
  > => {
    if (environmentId === null) {
      return AsyncResult.failure(
        Cause.fail(
          new PreferredEditorEnvironmentRequiredError({
            targetPath,
          }),
        ),
      );
    }
    if (!readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) {
      return AsyncResult.failure(
        Cause.fail(
          new EnvironmentAuthorizationError({
            requiredScope: AuthOrchestrationOperateScope,
            message: m(msg("This connection cannot open an editor on this environment.")),
          }),
        ),
      );
    }
    const editor = resolveAndPersistPreferredEditor(availableEditors);
    if (!editor) {
      return AsyncResult.failure(
        Cause.fail(
          new PreferredEditorUnavailableError({
            environmentId,
            targetPath,
            availableEditorIds: availableEditors,
          }),
        ),
      );
    }
    const uri = /^file:\/\//iu.test(targetPath) ? parseFileUrlHref(targetPath) : null;
    const { line, column } = uri ? splitFilePathPosition("", uri.hash) : {};
    const result = await openInEditor({
      environmentId,
      input: {
        cwd: uri ? safeDecodeURIComponent(uri.path) : targetPath,
        ...(uri ? { position: { line, column } } : options?.exactPath ? { position: {} } : {}),
        editor,
        ...(projectRoot ? { projectRoot } : {}),
      },
    });
    return mapAtomCommandResult(result, () => editor);
  };
}
