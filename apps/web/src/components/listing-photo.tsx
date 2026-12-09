"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useLocale } from "@/lib/locale";
import { toImageSrc } from "@/lib/images";

/**
 * An external photo that shows a labelled placeholder instead of a broken
 * image when the link isn't an image (e.g. a web page or a private file).
 */
export function ListingPhoto({
  src,
  alt,
  className,
  fallback,
  onStatus,
}: {
  src: string;
  alt: string;
  className?: string;
  fallback?: ReactNode;
  onStatus?: (ok: boolean) => void;
}) {
  const { t } = useLocale();
  const [failed, setFailed] = useState(false);
  const resolved = toImageSrc(src);

  // A new link gets a fresh attempt (the seller may be fixing it).
  useEffect(() => setFailed(false), [resolved]);

  if (failed) {
    return (
      fallback ?? (
        <div
          role="img"
          aria-label={alt}
          className={`flex min-h-24 items-center justify-center bg-nb-yellow/40 p-2 text-center text-sm font-bold ${className ?? ""}`}
        >
          {t("market.photoUnavailable")}
        </div>
      )
    );
  }

  return (
    <img
      key={resolved}
      src={resolved}
      alt={alt}
      className={className}
      loading="lazy"
      referrerPolicy="no-referrer"
      onLoad={() => onStatus?.(true)}
      onError={() => {
        setFailed(true);
        onStatus?.(false);
      }}
    />
  );
}
