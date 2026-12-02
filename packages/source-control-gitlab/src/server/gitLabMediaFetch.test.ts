import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { HttpClient, HttpClientResponse } from "effect/http";

import * as GitLabCli from "./GitLabCli.ts";
import * as GitLabMediaFetch from "./gitLabMediaFetch.ts";

it.effect("streams ranges from the GitLab upload's own project with the host credential", () =>
  Effect.gen(function* () {
    const fetchMedia = yield* GitLabMediaFetch.make;
    const path = "/uploads/0123456789abcdef0123456789abcdef/clip.mp4";
    const media = yield* fetchMedia({
      url: "https://gitlab.com/group/subgroup/project" + path,
      repository: "other/project",
      headers: { range: "bytes=2-4", "if-range": '"etag"' },
    });
    expect(media?.status).toBe(206);
    expect(media?.headers["content-range"]).toBe("bytes 2-4/10");
    expect(yield* media!.text).toBe("cde");
    expect(
      yield* fetchMedia({ url: "https://other.test/group/project" + path, headers: {} }),
    ).toBeNull();
  }).pipe(
    Effect.scoped,
    Effect.provideService(
      HttpClient.HttpClient,
      HttpClient.make((request) =>
        Effect.sync(() => {
          expect(request.url).toBe(
            "https://gitlab.com/api/v4/projects/group%2Fsubgroup%2Fproject/uploads/0123456789abcdef0123456789abcdef/clip.mp4",
          );
          expect(request.headers.authorization).toBe("Bearer example-token");
          expect(request.headers.range).toBe("bytes=2-4");
          expect(request.headers["if-range"]).toBe('"etag"');
          return HttpClientResponse.fromWeb(
            request,
            new Response("cde", { status: 206, headers: { "content-range": "bytes 2-4/10" } }),
          );
        }),
      ),
    ),
    Effect.provide(
      Layer.mock(GitLabCli.GitLabCli)({
        execute: ({ args, host }) => {
          expect(host).toBe("gitlab.com");
          expect(args).toEqual(["config", "get", "token", "--host", "gitlab.com"]);
          return Effect.succeed({
            exitCode: ChildProcessSpawner.ExitCode(0),
            stdout: "example-token\n",
            stderr: "",
            stdoutTruncated: false,
            stderrTruncated: false,
          });
        },
      }),
    ),
  ),
);
