
const SPECIFICATION_DICTIONARY = {
  material: [
    ["Terracotta", ["terracotta", "cotto", "clay"]],
    ["Ceramic", ["ceramic"]],
    ["Porcelain", ["porcelain"]],
    ["Vitrified", ["vitrified"]],
    ["Marble", ["marble"]],
    ["Granite", ["granite"]],
    ["Travertine", ["travertine"]],
    ["Slate", ["slate"]],
    ["Limestone", ["limestone"]],
    ["Sandstone", ["sandstone"]],
    ["Natural Stone", ["natural stone"]],
    ["Cement", ["cement", "concrete"]],
  ],

  finish: [
    ["Rustic", ["rustic"]],
    ["Matt", ["matt", "matte"]],
    ["Glossy", ["glossy", "gloss"]],
    ["Polished", ["polished"]],
    ["Honed", ["honed"]],
    ["Satin", ["satin"]],
    ["Textured", ["textured", "texture"]],
    ["Lappato", ["lappato"]],
    ["Antique", ["antique"]],
    ["Natural", ["natural finish"]],
  ],

  color: [
    ["Brown", ["brown"]],
    ["Beige", ["beige"]],
    ["White", ["white"]],
    ["Black", ["black"]],
    ["Grey", ["grey", "gray"]],
    ["Red", ["red"]],
    ["Yellow", ["yellow"]],
    ["Green", ["green"]],
    ["Blue", ["blue"]],
    ["Cream", ["cream"]],
    ["Ivory", ["ivory"]],
    ["Terracotta", ["terracotta"]],
    ["Pink", ["pink"]],
    ["Orange", ["orange"]],
    ["Charcoal", ["charcoal"]],
  ],

  pattern: [
    ["Wood Look", ["wood look", "wooden look"]],
    ["Marble Look", ["marble look"]],
    ["Stone Look", ["stone look"]],
    ["Concrete Look", ["concrete look"]],
    ["Plain", ["plain"]],
    ["Geometric", ["geometric"]],
    ["Floral", ["floral"]],
    ["Mosaic", ["mosaic"]],
    ["Herringbone", ["herringbone"]],
    ["Hexagonal", ["hexagonal", "hexagon"]],
    ["Subway", ["subway"]],
  ],
};


// ==========================================
// SHARED HELPERS
// ==========================================

const normalizeText = (value) =>
  typeof value === "string"
    ? value.trim().toLowerCase()
    : null;


const findSpecification = (text, dictionary) => {
  for (const [value, aliases] of dictionary) {
    for (const alias of aliases) {
      const escaped = alias.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&",
      );

      const pattern = new RegExp(
        `(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`,
        "i",
      );

      if (pattern.test(text)) {
        return value;
      }
    }
  }

  return null;
};


// ==========================================
// 1. PRODUCT SPECIFICATION EXTRACTION
// ==========================================

export const extractProductSpecifications = ({
  title,
  brand,
  features = [],
}) => {
  const safeFeatures = Array.isArray(features)
    ? features.filter(
        (feature) => typeof feature === "string",
      )
    : [];

  const text = [title, ...safeFeatures]
    .filter((value) => typeof value === "string")
    .join(" ")
    .toLowerCase();

  const dimensionMatch = text.match(
    /(\d{2,4})\s*x\s*(\d{2,4})\s*mm/i,
  );

  return {
    brand: brand || null,

    w: dimensionMatch
      ? Number(dimensionMatch[1])
      : null,

    h: dimensionMatch
      ? Number(dimensionMatch[2])
      : null,

    material: findSpecification(
      text,
      SPECIFICATION_DICTIONARY.material,
    ),

    finish: findSpecification(
      text,
      SPECIFICATION_DICTIONARY.finish,
    ),

    color: findSpecification(
      text,
      SPECIFICATION_DICTIONARY.color,
    ),

    pattern: findSpecification(
      text,
      SPECIFICATION_DICTIONARY.pattern,
    ),

    priceUnit: null,
    pricePerSqft: null,
    tilesPerBox: null,
    boxAreaSqft: null,

    specificationSource: "TITLE_OR_FEATURES",
    verificationStatus: "NEEDS_REVIEW",
  };
};


// ==========================================
// 2. RETAILER OFFER EXTRACTION
// ==========================================

export const extractRetailerOffers = (productDetails) => {
  if (
    !productDetails ||
    !Array.isArray(productDetails.stores)
  ) {
    return [];
  }

  return productDetails.stores
    .map((store) => {
      const title =
        store.title || productDetails.title || null;

      const features = Array.isArray(
        productDetails.about_the_product?.features,
      )
        ? productDetails.about_the_product.features
        : [];

      const specifications =
        extractProductSpecifications({
          title,
          brand: productDetails.brand,
          features,
        });

      const price = store.extracted_price;

      const validPrice =
        typeof price === "number" &&
        Number.isFinite(price) &&
        price > 0;

      const validUrl = (() => {
        try {
          const url = new URL(store.link);

          return (
            url.protocol === "https:" ||
            url.protocol === "http:"
          );
        } catch {
          return false;
        }
      })();

      return {
        retailer: store.name || null,
        title,
        productUrl: validUrl ? store.link : null,

        displayedPrice: store.price || null,
        extractedPrice: validPrice ? price : null,

        shipping: store.shipping || null,
        totalPrice: store.extracted_total ?? null,

        availability:
          store.condition || null,

        detailsAndOffers: Array.isArray(
          store.details_and_offers,
        )
          ? store.details_and_offers
          : [],

        productFeatures: features,

        ...specifications,

        verificationStatus: "NEEDS_REVIEW",
      };
    })
    .filter(
      (offer) =>
        offer.retailer &&
        offer.title &&
        offer.productUrl &&
        offer.extractedPrice !== null,
    );
};


// ==========================================
// 3. PRICE NORMALIZATION
// ==========================================

export const normalizeCompetitorPrice = ({
  price,
  priceUnit,
  w,
  h,
  tilesPerBox,
  boxAreaSqft,
}) => {
  if (
    typeof price !== "number" ||
    !Number.isFinite(price) ||
    price <= 0
  ) {
    return null;
  }

  let pricePerSqft;

  switch (priceUnit) {
    case "PER_SQFT":
      pricePerSqft = price;
      break;

    case "PER_TILE": {
      if (
        !Number.isFinite(w) ||
        !Number.isFinite(h) ||
        w <= 0 ||
        h <= 0
      ) {
        return null;
      }

      const tileAreaSqft =
        (w * h) / (304.8 * 304.8);

      pricePerSqft = price / tileAreaSqft;
      break;
    }

    case "PER_BOX": {
      let area = boxAreaSqft;

      if (
        !area &&
        Number.isInteger(tilesPerBox) &&
        tilesPerBox > 0 &&
        Number.isFinite(w) &&
        Number.isFinite(h) &&
        w > 0 &&
        h > 0
      ) {
        const tileAreaSqft =
          (w * h) / (304.8 * 304.8);

        area = tileAreaSqft * tilesPerBox;
      }

      if (
        !Number.isFinite(area) ||
        area <= 0
      ) {
        return null;
      }

      pricePerSqft = price / area;
      break;
    }

    default:
      return null;
  }

  return Number(pricePerSqft.toFixed(2));
};


// ==========================================
// 4. PRODUCT MATCHING
// ==========================================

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
    (product.w === offer.w &&
      product.h === offer.h) ||
    (product.w === offer.h &&
      product.h === offer.w)
  );
};


export const classifyCompetitorMatch = (
  product,
  offer,
) => {
  if (!product || !offer) {
    return null;
  }

  const dimensionsMatch =
    hasSameDimensions(product, offer);

  if (!dimensionsMatch) {
    return null;
  }

  const fields = [
    "material",
    "finish",
    "color",
    "pattern",
  ];

  const specificationsMatch = fields.every(
    (field) => {
      const productValue =
        normalizeText(product[field]);

      const offerValue =
        normalizeText(offer[field]);

      return (
        productValue !== null &&
        offerValue !== null &&
        productValue === offerValue
      );
    },
  );

  if (specificationsMatch) {
    return "EXACT";
  }

  const materialMatches =
    normalizeText(product.material) !== null &&
    normalizeText(product.material) ===
      normalizeText(offer.material);

  if (materialMatches) {
    return "SIMILAR";
  }

  return null;
};


// ==========================================
// 5. COMPLETE OFFER PROCESSING
// ==========================================

export const processRetailerOffers = (
  product,
  offers,
) => {
  if (
    !product ||
    !Array.isArray(offers)
  ) {
    return [];
  }

  return offers
    .map((offer) => {
      const matchType =
        classifyCompetitorMatch(product, offer);

      if (!matchType) {
        return null;
      }

      const pricePerSqft =
        normalizeCompetitorPrice({
          price: offer.extractedPrice,
          priceUnit: offer.priceUnit,
          w: offer.w,
          h: offer.h,
          tilesPerBox: offer.tilesPerBox,
          boxAreaSqft: offer.boxAreaSqft,
        });

      return {
        ...offer,
        matchType,
        pricePerSqft,
        verificationStatus: "NEEDS_REVIEW",
      };
    })
    .filter(Boolean);
};
