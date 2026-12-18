
import "dotenv/config";
import prisma from "./src/lib/prisma.js";

import {
  searchCompetitorProducts,
  getCompetitorProductDetails,
} from "./src/services/competitorSearch.js";

import { extractRetailerOffers } from "./src/services/competitorProcessor.js";

try {
  const product = await prisma.product.findFirst();

  if (!product) {
    throw new Error("No products found in the database");
  }

  console.log("Testing with product:", product.name);

  // Step 1: Search for competitor products
  const results = await searchCompetitorProducts(product);

  console.log("Number of candidates:", results.length);

  // Step 2: Select the second candidate
  const secondCandidate = results[1];

  if (!secondCandidate?.productDetailsApi) {
    console.log("No product details reference found.");
  } else {
    // Step 3: Retrieve detailed product information
    const details = await getCompetitorProductDetails(
      secondCandidate.productDetailsApi,
    );

    console.log(
      "Detailed product information:",
      JSON.stringify(
        {
          title: details?.title,
          brand: details?.brand,
          priceRange: details?.price_range,
          stores: details?.stores?.slice(0, 5),
          aboutTheProduct: details?.about_the_product,
        },
        null,
        2,
      ),
    );

    // Step 4: Extract retailer offers
    const retailerOffers = extractRetailerOffers(details);

    console.log(
      "Extracted retailer offers:",
      JSON.stringify(retailerOffers, null, 2),
    );
  }
} catch (error) {
  console.error("SerpApi test failed:", error.message);
} finally {
  await prisma.$disconnect();
}
