"use client";

import { useState } from "react";
import { Button, Input, Label } from "@hostel/ui";
import { useLocale } from "@/lib/locale";
import { isPreviewableUrl } from "@/lib/images";
import { ListingPhoto } from "@/components/listing-photo";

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
  // Which links failed to load as an image, keyed by the link itself.
  const [broken, setBroken] = useState<Record<string, boolean>>({});

  function update(index: number, url: string) {
    onChange(value.map((row, current) => (current === index ? url : row)));
  }

  function setStatus(url: string, ok: boolean) {
    setBroken((current) => (current[url] === !ok ? current : { ...current, [url]: !ok }));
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
      <p className="text-xs text-muted-foreground">{t("imgEditor.hint")}</p>
      {value.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("imgEditor.none")}</p>
      ) : null}
      {value.map((url, index) => {
        const trimmed = url.trim();
        const previewable = isPreviewableUrl(trimmed);
        return (
          <div key={index} className="space-y-1">
            <div className="flex items-center gap-2">
              {previewable ? (
                <ListingPhoto
                  src={trimmed}
                  alt={t("imgEditor.aria", { index: index + 1 })}
                  className="h-10 w-10 shrink-0 border-2 border-nb-black object-cover"
                  onStatus={(ok) => setStatus(trimmed, ok)}
                  fallback={
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center border-2 border-nb-black bg-nb-red font-bold text-white">
                      !
                    </div>
                  }
                />
              ) : (
                <div className="h-10 w-10 shrink-0 border-2 border-dashed border-nb-black" />
              )}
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
            {previewable && broken[trimmed] ? (
              <p className="text-xs font-bold text-red-700" role="alert">
                {t("imgEditor.notImage")}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
