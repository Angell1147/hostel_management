"use client";

import { useEffect, useState } from "react";

export function QrImage({
  value,
  size = 220,
  label = "QR code",
}: {
  value: string;
  size?: number;
  label?: string;
}) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    import("qrcode")
      .then((module) =>
        module.toDataURL(value, {
          margin: 1,
          width: size,
          color: { dark: "#000000", light: "#FFFBEB" },
        }),
      )
      .then((url) => {
        if (active) setSrc(url);
      })
      .catch(() => setSrc(null));
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!src) {
    return (
      <div
        className="grid place-items-center border-4 border-nb-black bg-nb-paper text-xs"
        style={{ width: size, height: size }}
      >
        Generating QR...
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={label}
      className="border-4 border-nb-black"
      style={{ width: size, height: size }}
    />
  );
}
