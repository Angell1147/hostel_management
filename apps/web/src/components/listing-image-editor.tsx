"use client";

import { Button, Input, Label } from "@hostel/ui";

export function ListingImageEditor({
  value,
  onChange,
  max = 6,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  max?: number;
}) {
  function update(index: number, url: string) {
    onChange(value.map((row, current) => (current === index ? url : row)));
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label>Photo URLs (external links, max 6)</Label>
        <Button
          type="button"
          className="nb-btn--secondary nb-btn--sm"
          disabled={value.length >= max}
          onClick={() => onChange([...value, ""])}
        >
          Add photo
        </Button>
      </div>
      {value.length === 0 ? (
        <p className="text-xs text-muted-foreground">Add at least one photo URL.</p>
      ) : null}
      {value.map((url, index) => (
        <div key={index} className="flex gap-2">
          <Input
            value={url}
            onChange={(event) => update(index, event.target.value)}
            placeholder="https://example.com/photo.jpg"
            aria-label={`Photo URL ${index + 1}`}
          />
          <Button
            type="button"
            className="nb-btn--red nb-btn--sm"
            onClick={() => onChange(value.filter((_, current) => current !== index))}
          >
            Remove
          </Button>
        </div>
      ))}
    </div>
  );
}
