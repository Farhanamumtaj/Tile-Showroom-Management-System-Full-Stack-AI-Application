
import {
  normalizeCompetitorPrice,
  classifyCompetitorMatch,
  processRetailerOffers,
  extractProductSpecifications,
  extractRetailerOffers,
} from "./src/services/competitorProcessor.js";


// ==========================================
// 1. PRODUCT SPECIFICATION EXTRACTION TESTS
// ==========================================

console.log("\nSpecification extraction tests:");

const specificationTests = [
  {
    title: "300x300mm Cotto Terracotta Floor Tiles",
    expectedW: 300,
    expectedH: 300,
  },
  {
    title: "Terracotta Floor Tiles 300 x 600 mm",
    expectedW: 300,
    expectedH: 600,
  },
  {
    title: "Terracotta Floor Tiles",
    expectedW: null,
    expectedH: null,
  },
];

specificationTests.forEach((test) => {
  const result = extractProductSpecifications({
    title: test.title,
  });

  const passed =
    result.w === test.expectedW &&
    result.h === test.expectedH;

  console.log(
    `Dimensions: ${test.title} - ${passed ? "PASS" : "FAIL"}`,
  );
});


// ==========================================
// 2. PRICE NORMALIZATION TESTS
// ==========================================

const priceTests = [
  {
    name: "Price per sqft",
    input: {
      price: 100,
      priceUnit: "PER_SQFT",
    },
    expected: 100,
  },
  {
    name: "Price per tile",
    input: {
      price: 100,
      priceUnit: "PER_TILE",
      w: 300,
      h: 300,
    },
    expected: 103.23,
  },
  {
    name: "Price per box",
    input: {
      price: 800,
      priceUnit: "PER_BOX",
      w: 300,
      h: 300,
      tilesPerBox: 8,
    },
    expected: 103.23,
  },
  {
    name: "Unknown pricing unit",
    input: {
      price: 6000,
      priceUnit: null,
    },
    expected: null,
  },
];

console.log("\nPrice normalization tests:");

for (const test of priceTests) {
  const result = normalizeCompetitorPrice(test.input);

  console.log(
    `${test.name}:`,
    result,
    result === test.expected ? "PASS" : "FAIL",
  );
}


// ==========================================
// 3. COMPLETE OFFER PROCESSING TEST
// ==========================================

const sampleProduct = {
  w: 300,
  h: 600,
  material: "Terracotta",
  finish: "Rustic",
  color: "Brown",
  pattern: "Plain",
};

const sampleOffers = [
  {
    retailer: "Tradeindia.com",
    title: "Terracotta Floor Tiles",
    extractedPrice: 6000,
    priceUnit: null,
    w: 300,
    h: 600,
    material: "Terracotta",
    finish: "Rustic",
    color: "Brown",
    pattern: "Plain",
  },
  {
    retailer: "Example Retailer",
    title: "Ceramic Floor Tiles",
    extractedPrice: 3000,
    priceUnit: "PER_SQFT",
    w: 300,
    h: 600,
    material: "Ceramic",
    finish: "Rustic",
    color: "Brown",
    pattern: "Plain",
  },
];

const processedOffers = processRetailerOffers(
  sampleProduct,
  sampleOffers,
);

console.log(
  "\nComplete processing pipeline:",
  JSON.stringify(processedOffers, null, 2),
);


// ==========================================
// 4. PRODUCT MATCHING TESTS
// ==========================================

const sumanProduct = {
  w: 300,
  h: 600,
  material: "Terracotta",
  finish: "Rustic",
  color: "Brown",
  pattern: "Plain",
};

const matchingTests = [
  {
    name: "Exact match",
    offer: {
      w: 300,
      h: 600,
      material: "Terracotta",
      finish: "Rustic",
      color: "Brown",
      pattern: "Plain",
    },
    expected: "EXACT",
  },
  {
    name: "Similar match - different finish",
    offer: {
      w: 300,
      h: 600,
      material: "Terracotta",
      finish: "Polished",
      color: "Brown",
      pattern: "Plain",
    },
    expected: "SIMILAR",
  },
  {
    name: "Similar match - rotated dimensions",
    offer: {
      w: 600,
      h: 300,
      material: "Terracotta",
      finish: "Matt",
      color: "Brown",
      pattern: "Plain",
    },
    expected: "SIMILAR",
  },
  {
    name: "Rejected - different material",
    offer: {
      w: 300,
      h: 300,
      material: "Ceramic",
      finish: "Rustic",
      color: "Brown",
      pattern: "Plain",
    },
    expected: null,
  },
  {
    name: "Rejected - missing material",
    offer: {
      w: 300,
      h: 300,
      material: null,
      finish: "Rustic",
      color: "Brown",
      pattern: "Plain",
    },
    expected: null,
  },
];

console.log("\nProduct matching tests:");

for (const test of matchingTests) {
  const result = classifyCompetitorMatch(
    sumanProduct,
    test.offer,
  );

  console.log(
    `${test.name}:`,
    result,
    result === test.expected ? "PASS" : "FAIL",
  );
}


// ==========================================
// 5. RETAILER EXTRACTION INTEGRATION TESTS
// ==========================================

console.log("\nRetailer extraction integration tests:");

const mockProductDetails = {
  title: "300x600mm Terracotta Floor Tiles",
  brand: "Example Brand",

  about_the_product: {
    features: [
      "Rustic finish",
      "Brown colour",
    ],
  },

  stores: [
    {
      name: "Example Retailer",
      title: "300x600mm Terracotta Floor Tiles",
      link: "https://example.com/terracotta-tiles",
      price: "₹6,000",
      extracted_price: 6000,
    },
  ],
};

const extractedOffers = extractRetailerOffers(
  mockProductDetails,
);

console.log(
  "Extracted retailer offers:",
  JSON.stringify(extractedOffers, null, 2),
);

const extractedOffer = extractedOffers[0];

const extractionTests = [
  {
    name: "Retailer extraction",
    passed: extractedOffers.length === 1,
  },
  {
    name: "Dimension extraction",
    passed:
      extractedOffer?.w === 300 &&
      extractedOffer?.h === 600,
  },
  {
    name: "Brand extraction",
    passed: extractedOffer?.brand === "Example Brand",
  },
  {
    name: "Unknown price unit",
    passed: extractedOffer?.priceUnit === null,
  },
  {
    name: "Price per sqft remains unknown",
    passed: extractedOffer?.pricePerSqft === null,
  },
  {
    name: "Verification status",
    passed:
      extractedOffer?.verificationStatus === "NEEDS_REVIEW",
  },
];

for (const test of extractionTests) {
  console.log(
    `${test.name}: ${test.passed ? "PASS" : "FAIL"}`,
  );
}
