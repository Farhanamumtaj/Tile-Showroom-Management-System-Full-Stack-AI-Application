
"use client";

import { useState } from "react";
import TileSwatch from "./TileSwatch";
import { useApp } from "../app/providers";
import { inr } from "../lib/api";
import Link from "next/link";

export default function TileCard({ p }) {
  const { addToCart } = useApp();

  const [added, setAdded] = useState(false);

  function handleAddToCart() {
    addToCart(p.id, 1);
    setAdded(true);
    setTimeout(() => setAdded(false), 1200);
  }

  return (
    <article className="card">
      <TileSwatch
        color={p.color}
        pattern={p.pattern}
        ratio="4 / 3"
      />

      <div className="card-b">
        <div className="row">
          <h3>{p.name}</h3>
          {p.cool >= 4 && <span className="tag">Stays cool</span>}
        </div>

        <p className="muted sm">
          {p.category}, {p.finish}
        </p>

        <dl className="specs">
          <div>
            <dt>Size</dt>
            <dd>{p.sizeLabel}</dd>
          </div>

          <div>
            <dt>Per box</dt>
            <dd>
              {p.pcsPerBox} pcs, {p.sqftPerBox} sq ft
            </dd>
          </div>

          <div>
            <dt>Best for</dt>
            <dd>{p.use.join(", ")}</dd>
          </div>
        </dl>

        <div className="row end">
          <div>
            <div className="price">
              {inr(p.pricePerSqft)}
              <span> / sq ft</span>
            </div>

            <div className="muted sm">
              {inr(p.pricePerBox)} per box
            </div>
          </div>

          <Link className="btn line sm" href={`/visualize?product=${encodeURIComponent(p.id)}`}>Visualise</Link>
          <button className="btn sm" onClick={handleAddToCart}>
            {added ? "Added" : "Add 1 box"}
          </button>
        </div>
      </div>
    </article>
  );
}
