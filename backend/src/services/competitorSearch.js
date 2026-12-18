
const SERPAPI_URL = "https://serpapi.com/search.json";

// Static competitor listings for development and testing.
// These are fictional records, not real retailer offers.
const getMockCompetitors = (product) => {
  const basePrice = Number(product.pricePerSqft || 50);

  const specifications = {
    w: product.w || 300,
    h: product.h || 300,
    material: product.material || "Ceramic",
    finish: product.finish || "Matt",
    color: product.color || "Brown",
    pattern: product.pattern || "Plain",
  };

  return [
    {
      title: `${product.name} - Premium Collection`,
      retailer: "Demo Retailer A (Test Data)",
      displayedPrice: `₹${(basePrice * 1.25).toFixed(2)} / sq.ft`,
      extractedPrice: Number((basePrice * 1.25).toFixed(2)),
      productUrl: "https://example.com/demo-retailer-a",
      imageUrl: null,
      productId: `demo-${product.id}-1`,
      productDetailsApi: null,
      ...specifications,
    },
    {
      title: `${product.name} - Designer Collection`,
      retailer: "Demo Retailer B (Test Data)",
      displayedPrice: `₹${(basePrice * 1.4).toFixed(2)} / sq.ft`,
      extractedPrice: Number((basePrice * 1.4).toFixed(2)),
      productUrl: "https://example.com/demo-retailer-b",
      imageUrl: null,
      productId: `demo-${product.id}-2`,
      productDetailsApi: null,
      ...specifications,
      finish: "Glossy",
    },
    {
      title: `${product.name} - Luxury Collection`,
      retailer: "Demo Retailer C (Test Data)",
      displayedPrice: `₹${(basePrice * 1.15).toFixed(2)} / sq.ft`,
      extractedPrice: Number((basePrice * 1.15).toFixed(2)),
      productUrl: "https://example.com/demo-retailer-c",
      imageUrl: null,
      productId: `demo-${product.id}-3`,
      productDetailsApi: null,
      ...specifications,
      color: "Natural",
    },
  ];
};

export const searchCompetitorProducts = async (product) => {
  // Mock mode is the default. Real SerpApi requests require explicit opt-in.
  if (process.env.COMPETITOR_SEARCH_MODE !== "serpapi") {
    console.log("Using static competitor test data.");
    return getMockCompetitors(product);
  }

  const apiKey = process.env.SERPAPI_KEY;

  if (!apiKey) {
    throw new Error("SERPAPI_KEY is not configured");
  }

  const dimensions = `${product.w} x ${product.h} mm`;

  const queryParts = [
    product.name,
    dimensions,
    product.material,
    product.finish,
    "tiles",
  ].filter(Boolean);

  const params = new URLSearchParams({
    engine: "google_shopping",
    q: queryParts.join(" "),
    gl: "in",
    hl: "en",
    api_key: apiKey,
  });

  const response = await fetch(
    `${SERPAPI_URL}?${params.toString()}`,
    { signal: AbortSignal.timeout(20000) },
  );

  if (!response.ok) {
    throw new Error(
      `SerpApi request failed with status ${response.status}`,
    );
  }

  const data = await response.json();

  if (data.error) {
    throw new Error("SerpApi returned an error");
  }

  const results = data.shopping_results || [];

  return results.map((item) => ({
    title: item.title || null,
    retailer: item.source || null,
    displayedPrice: item.price || null,
    extractedPrice: item.extracted_price ?? null,
    productUrl: item.product_link || null,
    imageUrl: item.thumbnail || null,
    productId: item.product_id || null,
    productDetailsApi: item.serpapi_product_api || null,
  }));
};

export const getCompetitorProductDetails = async (productDetailsApi) => {
  const apiKey = process.env.SERPAPI_KEY;

  if (!apiKey) {
    throw new Error("SERPAPI_KEY is not configured");
  }

  const detailsUrl = new URL(productDetailsApi);

  if (
    detailsUrl.hostname !== "serpapi.com" ||
    detailsUrl.pathname !== "/search.json" ||
    detailsUrl.searchParams.get("engine") !== "google_product"
  ) {
    throw new Error("Invalid SerpApi product details URL");
  }

  const pageToken = detailsUrl.searchParams.get("page_token");

  if (!pageToken) {
    throw new Error("Product page token is missing");
  }

  const params = new URLSearchParams({
    engine: "google_product",
    page_token: pageToken,
    gl: "in",
    hl: "en",
    api_key: apiKey,
  });

  const response = await fetch(
    `${SERPAPI_URL}?${params.toString()}`,
    { signal: AbortSignal.timeout(20000) },
  );

  if (!response.ok) {
    throw new Error(
      `Product details request failed: ${response.status}`,
    );
  }

  const data = await response.json();

  if (data.error) {
    throw new Error("SerpApi product details request failed");
  }

  return data.product_results || null;
};
