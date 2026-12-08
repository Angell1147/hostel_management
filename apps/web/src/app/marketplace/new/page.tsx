"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from "@hostel/ui";
import { ListingImageEditor } from "@/components/listing-image-editor";
import { trpc } from "@/lib/trpc";
import { hasStudentRole } from "@/lib/roles";
import { useLocale } from "@/lib/locale";
import { LoadError, isSignedOut } from "@/components/load-error";

const CATEGORIES = ["furniture", "electronics", "books", "other"] as const;
type Category = (typeof CATEGORIES)[number];

export default function NewListingPage() {
  const { t } = useLocale();
  const router = useRouter();
  const me = trpc.auth.me.useQuery(undefined, { retry: false });
  const roles = me.data?.assignments.map((assignment) => assignment.role) ?? [];
  const isStudent = hasStudentRole(roles);

  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<Category>("furniture");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("0");
  const [images, setImages] = useState<string[]>([""]);

  const create = trpc.marketplace.create.useMutation({
    onSuccess: (listing) => {
      router.push(`/marketplace/${listing.id}`);
    },
  });

  function categoryLabel(value: string) {
    if (value === "furniture") return t("market.catFurniture");
    if (value === "electronics") return t("market.catElectronics");
    if (value === "books") return t("market.catBooks");
    return t("market.catOther");
  }

  if (me.isLoading) {
    return <main className="mx-auto max-w-3xl px-6 py-12">{t("shared.checkingAccess")}</main>;
  }

  if (me.error && !isSignedOut(me.error)) {
    return <LoadError onRetry={() => void me.refetch()} />;
  }

  if (me.error || !isStudent) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>
              {me.error ? t("shared.signInRequired") : t("sell.studentRequired")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>{t("sell.studentOnly")}</p>
            <Link className="nb-btn nb-btn--primary" href={me.error ? "/login" : "/marketplace"}>
              {me.error ? t("shared.goToSignIn") : t("sell.backToMarket")}
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  const cleanImages = images.map((url) => url.trim()).filter(Boolean);

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
      <header className="space-y-2">
        <p className="nb-tag nb-tag--yellow">{t("sell.tag")}</p>
        <h1 className="text-3xl font-bold tracking-tight">{t("sell.title")}</h1>
        <p className="text-sm font-medium text-muted-foreground">{t("sell.subtitle")}</p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/marketplace">
            {t("sell.backToMarket")}
          </Link>
          <Link className="nb-link" href="/marketplace/mine">
            {t("market.mineLink")}
          </Link>
        </div>
      </header>

      {create.error ? <p className="nb-alert">{create.error.message}</p> : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("sell.details")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="space-y-1">
            <Label htmlFor="listingTitle">{t("sell.productName")}</Label>
            <Input
              id="listingTitle"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={t("sell.productPlaceholder")}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="listingCategory">{t("market.category")}</Label>
              <select
                id="listingCategory"
                className="nb-input"
                value={category}
                onChange={(event) => setCategory(event.target.value as Category)}
              >
                {CATEGORIES.map((option) => (
                  <option key={option} value={option}>
                    {categoryLabel(option)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="listingPrice">{t("sell.price")}</Label>
              <Input
                id="listingPrice"
                type="number"
                min={0}
                step="0.01"
                value={price}
                onChange={(event) => setPrice(event.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="listingDescription">{t("sell.description")}</Label>
            <textarea
              id="listingDescription"
              className="nb-input min-h-32"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder={t("sell.descriptionPlaceholder")}
            />
          </div>
          <ListingImageEditor value={images} onChange={setImages} />
          <Button
            type="button"
            disabled={
              create.isPending ||
              title.trim().length < 3 ||
              description.trim().length < 3 ||
              cleanImages.length === 0 ||
              price === "" ||
              Number(price) < 0
            }
            onClick={() =>
              create.mutate({
                title,
                category,
                description,
                price: Number(price),
                images: cleanImages,
              })
            }
          >
            {create.isPending ? t("sell.posting") : t("sell.post")}
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
