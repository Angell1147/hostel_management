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

const CATEGORIES = ["furniture", "electronics", "books", "other"] as const;
type Category = (typeof CATEGORIES)[number];

const CATEGORY_LABEL: Record<string, string> = {
  furniture: "Furniture",
  electronics: "Electronics & appliances",
  books: "Books",
  other: "Other",
};

export default function NewListingPage() {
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

  if (me.isLoading) {
    return <main className="mx-auto max-w-3xl px-6 py-12">Checking access...</main>;
  }

  if (me.error || !isStudent) {
    return (
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <Card>
          <CardHeader>
            <CardTitle>{me.error ? "Sign in required" : "Student account required"}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>The marketplace is student-only.</p>
            <Link className="nb-btn nb-btn--primary" href={me.error ? "/login" : "/marketplace"}>
              {me.error ? "Go to sign in" : "Back to marketplace"}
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
        <p className="nb-tag nb-tag--yellow">M6 - Marketplace</p>
        <h1 className="text-3xl font-bold tracking-tight">Sell an item</h1>
        <p className="text-sm font-medium text-muted-foreground">
          Your hostel block is attached automatically. Listings expire after 30 days.
        </p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="nb-link" href="/marketplace">
            Back to marketplace
          </Link>
          <Link className="nb-link" href="/marketplace/mine">
            My listings
          </Link>
        </div>
      </header>

      {create.error ? <p className="nb-alert">{create.error.message}</p> : null}

      <Card>
        <CardHeader>
          <CardTitle>Listing details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="space-y-1">
            <Label htmlFor="listingTitle">Product name</Label>
            <Input
              id="listingTitle"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Study table, cycle, textbook set..."
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="listingCategory">Category</Label>
              <select
                id="listingCategory"
                className="nb-input"
                value={category}
                onChange={(event) => setCategory(event.target.value as Category)}
              >
                {CATEGORIES.map((option) => (
                  <option key={option} value={option}>
                    {CATEGORY_LABEL[option]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="listingPrice">Price (₹, 0 allowed)</Label>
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
            <Label htmlFor="listingDescription">Description</Label>
            <textarea
              id="listingDescription"
              className="nb-input min-h-32"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Condition, size, pickup details..."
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
            {create.isPending ? "Posting..." : "Post listing"}
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
