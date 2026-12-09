// Photos are external links (no file storage, D-71). Sellers often paste a share
// link that opens a viewer page instead of the image itself, which an <img>
// can't show. Rewrite the common ones to their direct image address.

const DRIVE_HOSTS = new Set(["drive.google.com", "docs.google.com"]);

function driveFileId(url: URL): string | null {
  // https://drive.google.com/file/d/<id>/view?usp=sharing
  const path = url.pathname.match(/\/file\/d\/([\w-]{10,})/);
  if (path) return path[1]!;
  // https://drive.google.com/open?id=<id>, /uc?id=<id>&export=view
  const id = url.searchParams.get("id");
  return id && /^[\w-]{10,}$/.test(id) ? id : null;
}

/** Returns a URL an <img> can load, or the input unchanged. */
export function toImageSrc(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return raw;
  }

  // Works for files shared as "Anyone with the link".
  if (DRIVE_HOSTS.has(url.hostname)) {
    const id = driveFileId(url);
    if (id) return `https://drive.google.com/thumbnail?id=${id}&sz=w1600`;
  }

  // Dropbox share links end in ?dl=0 (a preview page); raw=1 serves the file.
  if (url.hostname === "www.dropbox.com" || url.hostname === "dropbox.com") {
    url.searchParams.delete("dl");
    url.searchParams.set("raw", "1");
    return url.toString();
  }

  return raw;
}

/** True when the text is a complete http(s) URL worth trying to preview. */
export function isPreviewableUrl(raw: string): boolean {
  try {
    const url = new URL(raw.trim());
    return (url.protocol === "https:" || url.protocol === "http:") && url.hostname.includes(".");
  } catch {
    return false;
  }
}
