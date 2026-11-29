"use client";

import { useState } from "react";
import { StarIcon } from "./HostProfileIcons";

export type ReviewItem = {
  id: string;
  score: number;
  reviewText: string;
  reviewerName: string;
};

const VISIBLE_COUNT = 3;

function FilledStars({ score }: { score: number }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <StarIcon key={n} className={`w-4 h-4 ${n <= score ? "text-amber-400" : "text-gray-200"}`} />
      ))}
    </div>
  );
}

// Shows up to 3 reviews inline, with a "See all reviews" toggle to expand the
// rest in place — this page is otherwise a plain server component, so this
// small bit of interactivity is split out into its own client component.
export default function ReviewsList({ reviews, seeAllLabel = "See all reviews" }: { reviews: ReviewItem[]; seeAllLabel?: string }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? reviews : reviews.slice(0, VISIBLE_COUNT);
  const remaining = reviews.length - VISIBLE_COUNT;

  return (
    <div className="flex flex-col">
      {shown.map((r, i) => (
        <div key={r.id} className={`flex flex-col gap-1 py-3 ${i > 0 ? "border-t border-gray-200" : "pt-0"}`}>
          <div className="flex items-center gap-2">
            {r.reviewerName && <p className="text-[14.5px] font-bold text-gray-900"><bdi>{r.reviewerName}</bdi></p>}
            <FilledStars score={r.score} />
          </div>
          <p className="text-[15px] text-gray-700">{r.reviewText}</p>
        </div>
      ))}
      {!expanded && remaining > 0 && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="mt-2 text-sm font-semibold text-blue-600 hover:text-blue-700 text-center"
        >
          {seeAllLabel} ({reviews.length}) →
        </button>
      )}
    </div>
  );
}
