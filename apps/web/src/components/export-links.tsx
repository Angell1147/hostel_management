import { buttonVariants } from "@hostel/ui";

export type ExportLink = {
  type: "general" | "mess" | "fees";
  dataset: string;
  label: string;
  month?: string;
  messId?: string;
  hostelId?: string;
  from?: string;
  to?: string;
};

export function ExportLinks({ links }: { links: ExportLink[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {links.map((link) => {
        const params = new URLSearchParams({ type: link.type, dataset: link.dataset });
        if (link.month) params.set("month", link.month);
        if (link.messId) params.set("messId", link.messId);
        if (link.hostelId) params.set("hostelId", link.hostelId);
        if (link.from) params.set("from", link.from);
        if (link.to) params.set("to", link.to);
        return (
          // A plain <a>, not next/link: <Link> prefetches in production, which
          // generated every CSV on each page view before anyone clicked.
          <a
            key={`${link.type}-${link.dataset}`}
            className={buttonVariants({ variant: "secondary", size: "sm" })}
            href={`/api/exports?${params.toString()}`}
            download
          >
            {link.label}
          </a>
        );
      })}
    </div>
  );
}
