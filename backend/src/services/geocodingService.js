
const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";

const REQUEST_INTERVAL_MS = 1100;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const geocodeCache = new Map();

let lastRequestTime = 0;
let requestQueue = Promise.resolve();

export class GeocodingError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = "GeocodingError";
    this.statusCode = statusCode;
  }
}

const normalizePincode = (value) =>
  String(value || "").replace(/\D/g, "");

const buildAddress = (address) => {
  return [
    address.line,
    address.city,
    address.pincode,
    address.state || "Tamil Nadu",
    address.country || "India",
  ]
    .filter(Boolean)
    .join(", ");
};

// Keep requests at least 1.1 seconds apart.
const waitForRequestSlot = async () => {
  const currentTask = requestQueue.then(async () => {
    const elapsed = Date.now() - lastRequestTime;
    const waitTime = Math.max(0, REQUEST_INTERVAL_MS - elapsed);

    if (waitTime > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitTime));
    }

    lastRequestTime = Date.now();
  });

  requestQueue = currentTask.catch(() => {});

  await currentTask;
};

// Search an address using Nominatim.
const searchAddress = async (query) => {
  const params = new URLSearchParams({
    q: query,
    format: "jsonv2",
    addressdetails: "1",
    limit: "5",
    countrycodes: "in",
  });

  await waitForRequestSlot();

  let response;

  try {
    response = await fetch(
      `${NOMINATIM_URL}?${params.toString()}`,
      {
        method: "GET",
        headers: {
          "User-Agent":
            process.env.NOMINATIM_USER_AGENT ||
            "TileShowroom/1.0 (delivery branch assignment)",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(10000),
      }
    );
  } catch (error) {
    console.error("Nominatim network error:", error.message);

    throw new GeocodingError(
      "Delivery location service is temporarily unavailable.",
      503
    );
  }

  if (response.status === 403 || response.status === 429) {
    console.error("Nominatim access restricted:", response.status);

    throw new GeocodingError(
      "Location service access is temporarily restricted. Please try again later.",
      503
    );
  }

  if (!response.ok) {
    console.error("Nominatim HTTP error:", response.status);

    throw new GeocodingError(
      "Unable to process the delivery location right now.",
      502
    );
  }

  try {
    const data = await response.json();

    return Array.isArray(data) ? data : [];
  } catch {
    throw new GeocodingError(
      "Invalid response from delivery location service.",
      502
    );
  }
};

// Validate an Indian PIN independently of OpenStreetMap. Nominatim often
// omits postcode metadata even when the address coordinates are usable.
const lookupIndianPincode = async (pincode) => {
  try {
    const response = await fetch(
      `https://api.postalpincode.in/pincode/${encodeURIComponent(pincode)}`,
      { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000) }
    );
    if (!response.ok) return null;
    const payload = await response.json();
    const record = Array.isArray(payload) ? payload[0] : null;
    if (record?.Status !== "Success" || !Array.isArray(record.PostOffice) || !record.PostOffice.length) return null;
    return record.PostOffice;
  } catch (error) {
    console.warn("India Post PIN lookup unavailable:", error.message);
    return null;
  }
};

const normalizePlace = (value) => String(value || "")
  .toLowerCase()
  .replace(/[^a-z0-9]/g, "");

// Prefer exact OSM postcode matches. If OSM omitted postcode metadata, accept
// a location only when India Post independently validates the PIN and the
// returned city/district and state agree with the geocoded result.
const findPincodeMatch = (results, requestedPincode, postalOffices, requestedCity, requestedState) => {
  const exact = results.find((result) =>
    normalizePincode(result.address?.postcode) === requestedPincode
  );
  if (exact) return exact;
  if (!postalOffices?.length) return null;

  const city = normalizePlace(requestedCity);
  const state = normalizePlace(requestedState);
  return results.find((result) => {
    const a = result.address || {};
    const resultState = normalizePlace(a.state);
    const resultPlaces = [a.city, a.town, a.village, a.municipality, a.county, a.state_district]
      .map(normalizePlace).filter(Boolean);
    const postalPlaces = postalOffices.flatMap((office) =>
      [office.District, office.Block, office.Name, office.Division]
        .map(normalizePlace).filter(Boolean)
    );
    const stateMatches = !state || !resultState || resultState === state || state.includes(resultState) || resultState.includes(state);
    const cityMatches = !city || resultPlaces.some((place) => place === city || place.includes(city) || city.includes(place)) ||
      postalOffices.some((office) => {
        const district = normalizePlace(office.District);
        const block = normalizePlace(office.Block);
        return district === city || block === city || district.includes(city) || city.includes(district) || block.includes(city) || city.includes(block);
      });
    const resultAgreesWithPostalArea = resultPlaces.some((place) => postalPlaces.some((postal) =>
      place === postal || place.includes(postal) || postal.includes(place)
    ));
    return stateMatches && cityMatches && resultAgreesWithPostalArea;
  });
};

// Main geocoding function.
export const geocodeDeliveryAddress = async (address) => {
  // 1. Validate address.
  if (!address?.line || !address?.city || !address?.pincode) {
    throw new GeocodingError(
      "Delivery address, city and pincode are required."
    );
  }

  const requestedPincode = normalizePincode(address.pincode);

  if (requestedPincode.length !== 6) {
    throw new GeocodingError(
      "Please enter a valid 6-digit Indian pincode."
    );
  }

  // 2. Prepare search variations.
  const state = address.state || "Tamil Nadu";

  const fullAddress = buildAddress(address);

  const searchQueries = [
    fullAddress,
    `${address.line}, ${address.city}, ${state}, India`,
    `${address.city}, ${requestedPincode}, ${state}, India`,
  ];

  // 3. Independently validate the PIN with India Post. This avoids treating
  // missing OSM postcode metadata as proof that a valid PIN is incorrect.
  const postalOffices = await lookupIndianPincode(requestedPincode);

  // 4. Check cache.
  const cacheKey = fullAddress
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

  const cached = geocodeCache.get(cacheKey);

  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    console.log("Using cached delivery coordinates.");

    return cached.result;
  }

  let matchingResult = null;
  let foundAnyResults = false;

  // 5. Search each address variation.
  for (const query of searchQueries) {
    console.log("Searching delivery address using Nominatim.");

    // IMPORTANT: Declare and initialize results BEFORE logging it.
    const results = await searchAddress(query);

    console.log("Nominatim result count:", results.length);

    // Debug information to inspect OpenStreetMap results.
    console.log(
      "Nominatim returned locations:",
      results.map((result) => ({
        display_name: result.display_name,
        postcode: result.address?.postcode,
        city: result.address?.city,
        town: result.address?.town,
        suburb: result.address?.suburb,
        road: result.address?.road,
        latitude: result.lat,
        longitude: result.lon,
      }))
    );

    if (results.length === 0) {
      continue;
    }

    foundAnyResults = true;

    // Require the requested PIN code to match.
    matchingResult = findPincodeMatch(
      results,
      requestedPincode,
      postalOffices,
      address.city,
      state
    );

    if (matchingResult) {
      break;
    }
  }

  // 6. Handle missing results or PIN mismatch.
  if (!matchingResult) {
    if (!foundAnyResults) {
      throw new GeocodingError(
        "Unable to locate this delivery address. Please check the street address and try again."
      );
    }

    throw new GeocodingError(
      "We found a location, but could not verify its delivery pincode. Please check your address."
    );
  }

  // 7. Validate coordinates.
  const latitude = Number(matchingResult.lat);
  const longitude = Number(matchingResult.lon);

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new GeocodingError(
      "The delivery location returned invalid coordinates.",
      502
    );
  }

  // 8. Prepare result.
  const result = {
    latitude,
    longitude,
    formattedAddress: matchingResult.display_name,
  };

  // 9. Cache successful result.
  geocodeCache.set(cacheKey, {
    result,
    timestamp: Date.now(),
  });

  console.log("Nominatim geocoding successful:", {
    pincode: requestedPincode,
    latitude,
    longitude,
    formattedAddress: matchingResult.display_name,
  });

  return result;
};
