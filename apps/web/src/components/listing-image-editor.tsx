"use client";

import { Button, Input, Label } from "@hostel/ui";
import { useLocale } from "@/lib/locale";

export function ListingImageEditor({
  value,
  onChange,
  max = 6,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  max?: number;
}) {
  const { t } = useLocale();

  function update(index: number, url: string) {
    onChange(value.map((row, current) => (current === index ? url : row)));
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label>{t("imgEditor.label")}</Label>
        <Button
          type="button"
          className="nb-btn--secondary nb-btn--sm"
          disabled={value.length >= max}
          onClick={() => onChange([...value, ""])}
        >
          {t("imgEditor.add")}
        </Button>
      </div>
      {value.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("imgEditor.none")}</p>
      ) : null}
      {value.map((url, index) => (
        <div key={index} className="flex gap-2">
          <Input
            value={url}
            onChange={(event) => update(index, event.target.value)}
            placeholder={t("imgEditor.placeholder")}
            aria-label={t("imgEditor.aria", { index: index + 1 })}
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
