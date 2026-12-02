import * as NodeOS from "node:os";
import type { SourceControlMediaRequest } from "@t3tools/source-control-core/server/driver";
import * as Effect from "effect/Effect";
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http";

import { parseGitLabUpload } from "../shared/gitLabMedia.ts";
import * as GitLabCli from "./GitLabCli.ts";

export const make = Effect.gen(function* () {
  const cli = yield* GitLabCli.GitLabCli;
  const http = HttpClient.withScope(yield* HttpClient.HttpClient);

  return Effect.fn("GitLabMediaFetch.fetchMedia")(function* (request: SourceControlMediaRequest) {
    const url = URL.parse(request.url);
    const upload = url && parseGitLabUpload(url);
    if (!upload) return null;

    const credential = yield* cli
      .execute({
        cwd: NodeOS.homedir(),
        host: "gitlab.com",
        args: ["config", "get", "token", "--host", "gitlab.com"],
        maxOutputBytes: 4096,
        timeoutMs: 5000,
      })
      .pipe(
        Effect.map(({ stdout }) => stdout.trim()),
        Effect.orElseSucceed(() => ""),
      );
    const { project, secret, fileName } = upload;
    const path = [project, secret, fileName].map(encodeURIComponent);
    const response = yield* http
      .execute(
        HttpClientRequest.get(
          `https://gitlab.com/api/v4/projects/${path[0]}/uploads/${path[1]}/${path[2]}`,
        ).pipe(
          HttpClientRequest.setHeaders({
            ...request.headers,
            "accept-encoding": "identity",
            ...(credential ? { authorization: `Bearer ${credential}` } : {}),
          }),
        ),
      )
      .pipe(
        // Keep both the upload secret and the CLI credential confined to GitLab.
        Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
        Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
      );
    return response.status >= 300 && response.status < 400 ? null : response;
  });
});
