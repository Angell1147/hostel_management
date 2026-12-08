"use client";

import { Button, Input, Label } from "@hostel/ui";
import { useLocale } from "@/lib/locale";

export type AttachmentDraft = {
  fileUrl: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
};

const EMPTY: AttachmentDraft = {
  fileUrl: "",
  fileName: "",
  mimeType: "",
  sizeBytes: 0,
};

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  txt: "text/plain",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

function parseUrl(url: string) {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

function nameFromUrl(url: string) {
  const parsed = parseUrl(url);
  if (!parsed) return url.slice(0, 200) || "link";
  const last = parsed.pathname.split("/").filter(Boolean).pop();
  return decodeURIComponent(last ?? parsed.hostname).slice(0, 200) || parsed.hostname;
}

function mimeFromUrl(url: string) {
  const extension = parseUrl(url)?.pathname.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXTENSION[extension] ?? "application/octet-stream";
}

/**
 * Attachments are links to files hosted elsewhere (Google Drive, OneDrive...).
 * People only give the link and, optionally, a name; the API's name, type and
 * size fields are filled here (size is not knowable from a link, so 1 byte
 * stands in, as before).
 */
export function toAttachmentInput(draft: AttachmentDraft) {
  const fileUrl = draft.fileUrl.trim();
  return {
    fileUrl,
    fileName: draft.fileName.trim() || nameFromUrl(fileUrl),
    mimeType: draft.mimeType.trim() || mimeFromUrl(fileUrl),
    sizeBytes: Math.max(1, draft.sizeBytes),
  };
}

export function AttachmentEditor({
  value,
  onChange,
  max = 3,
}: {
  value: AttachmentDraft[];
  onChange: (next: AttachmentDraft[]) => void;
  max?: number;
}) {
  const { t } = useLocale();

  function update(index: number, patch: Partial<AttachmentDraft>) {
    onChange(value.map((row, current) => (current === index ? { ...row, ...patch } : row)));
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label>{t("attach.label")}</Label>
        <Button
          type="button"
          className="nb-btn--secondary nb-btn--sm"
          disabled={value.length >= max}
          onClick={() => onChange([...value, { ...EMPTY }])}
        >
          {t("attach.add")}
        </Button>
      </div>
      {value.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("attach.none")}</p>
      ) : null}
      {value.map((attachment, index) => (
        <div
          key={index}
          className="grid gap-2 border-2 border-nb-black bg-white p-2 sm:grid-cols-[2fr_1fr_auto]"
        >
          <Input
            type="url"
            value={attachment.fileUrl}
            // A new link may point at a different kind of file; re-detect its type.
            onChange={(event) => update(index, { fileUrl: event.target.value, mimeType: "" })}
            placeholder={t("attach.urlPlaceholder")}
            aria-label={t("attach.urlLabel")}
          />
          <Input
            value={attachment.fileName}
            onChange={(event) => update(index, { fileName: event.target.value })}
            placeholder={t("attach.fileNamePlaceholder")}
            aria-label={t("attach.fileNameLabel")}
          />
          <Button
            type="button"
            className="nb-btn--red nb-btn--sm"
            onClick={() => onChange(value.filter((_, current) => current !== index))}
          >
            {t("shared.remove")}
          </Button>
        </div>
      ))}
    </div>
  );
}
