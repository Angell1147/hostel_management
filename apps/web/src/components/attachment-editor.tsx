"use client";

import { Button, Input, Label } from "@hostel/ui";

export type AttachmentDraft = {
  fileUrl: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
};

const EMPTY: AttachmentDraft = {
  fileUrl: "",
  fileName: "",
  mimeType: "application/pdf",
  sizeBytes: 0,
};

export function AttachmentEditor({
  value,
  onChange,
  max = 3,
}: {
  value: AttachmentDraft[];
  onChange: (next: AttachmentDraft[]) => void;
  max?: number;
}) {
  function update(index: number, patch: Partial<AttachmentDraft>) {
    onChange(value.map((row, current) => (current === index ? { ...row, ...patch } : row)));
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label>Attachments (external URLs, max 5 MB each)</Label>
        <Button
          type="button"
          className="nb-btn--secondary nb-btn--sm"
          disabled={value.length >= max}
          onClick={() => onChange([...value, { ...EMPTY }])}
        >
          Add file
        </Button>
      </div>
      {value.length === 0 ? (
        <p className="text-xs text-muted-foreground">No attachments.</p>
      ) : null}
      {value.map((attachment, index) => (
        <div key={index} className="grid gap-2 border-2 border-nb-black bg-white p-2 sm:grid-cols-2">
          <Input
            value={attachment.fileUrl}
            onChange={(event) => update(index, { fileUrl: event.target.value })}
            placeholder="https://drive.google.com/..."
            aria-label="Attachment URL"
          />
          <Input
            value={attachment.fileName}
            onChange={(event) => update(index, { fileName: event.target.value })}
            placeholder="File name"
            aria-label="Attachment file name"
          />
          <Input
            value={attachment.mimeType}
            onChange={(event) => update(index, { mimeType: event.target.value })}
            placeholder="application/pdf"
            aria-label="Attachment MIME type"
          />
          <div className="flex gap-2">
            <Input
              type="number"
              min={1}
              max={5 * 1024 * 1024}
              value={attachment.sizeBytes || ""}
              onChange={(event) => update(index, { sizeBytes: Number(event.target.value) })}
              placeholder="Size in bytes"
              aria-label="Attachment size in bytes"
            />
            <Button
              type="button"
              className="nb-btn--red nb-btn--sm"
              onClick={() => onChange(value.filter((_, current) => current !== index))}
            >
              Remove
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
