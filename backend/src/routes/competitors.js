
import { Router } from "express";
import prisma from "../lib/prisma.js";

const router = Router();

const FRESHNESS_DAYS = 7;
const MAX_OFFERS_PER_MATCH_TYPE = 3;
const DAY_IN_MS = 24 * 60 * 60 * 1000;

const normalize = (value) =>
  typeof value === "string" ? value.trim().toLowerCase() : null;

const hasSameDimensions = (product, offer) => {
  if (
    !Number.isFinite(product.w) ||
    !Number.isFinite(product.h) ||
    !Number.isFinite(offer.w) ||
    !Number.isFinite(offer.h) ||
    product.w <= 0 ||
    product.h <= 0 ||
    offer.w <= 0 ||
    offer.h <= 0
  ) {
    return false;
  }

  return (
    (product.w === offer.w && product.h === offer.h) ||
    (product.w === offer.h && product.h === offer.w)
  );
};

const isExactMatch = (product, offer) => {
  if (!hasSameDimensions(product, offer)) return false;

  const fields = ["material", "finish", "color", "pattern"];

  return fields.every((field) => {
    const productValue = normalize(product[field]);
    const offerValue = normalize(offer[field]);

    return (
      productValue !== null &&
      offerValue !== null &&
      productValue === offerValue
    );
  });
};

const isSimilarMatch = (product, offer) => {
  if (!hasSameDimensions(product, offer)) return false;

  const productMaterial = normalize(product.material);
  const offerMaterial = normalize(offer.material);

  return (
    productMaterial !== null &&
    offerMaterial !== null &&
    productMaterial === offerMaterial &&
    !isExactMatch(product, offer)
  );
};

const formatOffer = (offer, product) => {
  const offerAreaSqft =
    offer.w && offer.h
      ? (offer.w * offer.h) / (304.8 * 304.8)
      : null;

  const pricePerTile = offerAreaSqft
    ? Number((offer.pricePerSqft * offerAreaSqft).toFixed(2))
    : null;

  const savingsPerSqft = Number(
    (offer.pricePerSqft - product.pricePerSqft).toFixed(2),
  );

  const savingsPercentage = Number(
    (
      (savingsPerSqft / offer.pricePerSqft) *
      100
    ).toFixed(2),
  );

  return {
    id: offer.id,
    retailer: offer.retailer,
    title: offer.title,
    productUrl: offer.productUrl,
    imageUrl: offer.imageUrl,

    w: offer.w,
    h: offer.h,
    material: offer.material,
    finish: offer.finish,
    color: offer.color,
    pattern: offer.pattern,

    pricePerSqft: offer.pricePerSqft,
    pricePerTile,

    savingsPerSqft,
    savingsPercentage,

    verifiedAt: offer.verifiedAt,
  };
};

router.get("/:productId", async (req, res) => {
  try {
    const { productId } = req.params;

    const product = await prisma.product.findUnique({
      where: { id: productId },
      select: {
        id: true,
        name: true,
        w: true,
        h: true,
        material: true,
        finish: true,
        color: true,
        pattern: true,
        pricePerSqft: true,
      },
    });

    if (!product) {
      return res.status(404).json({
        error: "Product not found",
      });
    }

    const now = new Date();
    const freshnessCutoff = new Date(
      now.getTime() - FRESHNESS_DAYS * DAY_IN_MS,
    );

    // Only recently verified offers with a higher comparable price.
    const offers = await prisma.competitorOffer.findMany({
      where: {
        productId,
        retailer: { not: "" },
        title: { not: "" },
        productUrl: { not: "" },
        pricePerSqft: {
          gt: product.pricePerSqft,
        },
        verifiedAt: {
          gte: freshnessCutoff,
          lte: now,
        },
        w: { gt: 0 },
        h: { gt: 0 },
      },
      orderBy: {
        pricePerSqft: "asc",
      },
    });

    const exactMatches = offers
      .filter((offer) => isExactMatch(product, offer))
      .slice(0, MAX_OFFERS_PER_MATCH_TYPE)
      .map((offer) => formatOffer(offer, product));

    const similarMatches = offers
      .filter((offer) => isSimilarMatch(product, offer))
      .slice(0, MAX_OFFERS_PER_MATCH_TYPE)
      .map((offer) => formatOffer(offer, product));

    const productAreaSqft =
      (product.w * product.h) / (304.8 * 304.8);

    const productPricePerTile = Number(
      (product.pricePerSqft * productAreaSqft).toFixed(2),
    );

    return res.json({
      product: {
        id: product.id,
        name: product.name,
        w: product.w,
        h: product.h,
        pricePerSqft: product.pricePerSqft,
        pricePerTile: productPricePerTile,
      },

      exactMatches,
      similarMatches,

      comparisonInfo: {
        comparisonUnit: "SQFT",
        freshnessWindowDays: FRESHNESS_DAYS,
        maxOffersPerMatchType: MAX_OFFERS_PER_MATCH_TYPE,
        totalOffers: exactMatches.length + similarMatches.length,
      },
    });
  } catch (error) {
    console.error("Competitor comparison failed:", error);

    return res.status(500).json({
      error: "Unable to compare competitor prices",
    });
  }
});

export default router;
