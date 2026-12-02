import type { SourceControlMediaUrl } from "@t3tools/source-control-core/shared/definition";

const UPLOAD_PATH =
  /^\/(?<project>[\w.-]+(?:\/[\w.-]+)+)\/uploads\/(?<secret>[a-f0-9]{32})\/(?<filename>[^/]+)$/iu;

export function parseGitLabUpload(url: URL) {
  if (url.origin !== "https://gitlab.com" || url.username || url.password) return null;
  const match = UPLOAD_PATH.exec(url.pathname)?.groups;
  if (!match) return null;
  const project = match.project!;
  const id = /^-\/project\/(\d+)$/.exec(project)?.[1] ?? project;
  if (id === project && project.startsWith("-/")) return null;
  try {
    const fileName = decodeURIComponent(match.filename!);
    if (!fileName || /[/\\\u0000-\u001f\u007f]/u.test(fileName) || /^\.{1,2}$/u.test(fileName)) {
      return null;
    }
    return { project: id, secret: match.secret!, fileName };
  } catch {
    return null;
  }
}

export function gitLabMediaUrl(url: URL): SourceControlMediaUrl | null {
  const upload = parseGitLabUpload(url);
  if (!upload) return null;
  const kind = /\.(?:mp4|webm|mov|m4v|ogg|ogv)$/iu.test(upload.fileName) ? "video" : "image";
  if (kind === "image" && !/\.(?:png|jpe?g|gif|webp|svg|avif|bmp|ico)$/iu.test(upload.fileName)) {
    return null;
  }
  return { fetchUrl: url.origin + url.pathname, fileName: upload.fileName, kind };
}
