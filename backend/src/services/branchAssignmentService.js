
const DISTANCE_TIE_THRESHOLD_KM = 1;

export class BranchAssignmentError extends Error {
  constructor(message, statusCode = 409) {
    super(message);
    this.name = "BranchAssignmentError";
    this.statusCode = statusCode;
  }
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const earthRadiusKm = 6371;

  const dLat = radians(lat2 - lat1);
  const dLon = radians(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(lat1)) *
      Math.cos(radians(lat2)) *
      Math.sin(dLon / 2) ** 2;

  return (
    earthRadiusKm *
    2 *
    Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  );
}

function normalizeItems(items) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new BranchAssignmentError(
      "Order must contain at least one product.",
      400
    );
  }

  const quantities = new Map();

  for (const item of items) {
    const productId = item.productId;
    const quantity = Number(item.quantity);

    if (
      !productId ||
      !Number.isSafeInteger(quantity) ||
      quantity <= 0
    ) {
      throw new BranchAssignmentError(
        "Invalid product or quantity in order.",
        400
      );
    }

    quantities.set(
      productId,
      (quantities.get(productId) || 0) + quantity
    );
  }

  return quantities;
}

function validateCoordinates(latitude, longitude) {
  const hasLatitude =
    latitude !== undefined && latitude !== null;

  const hasLongitude =
    longitude !== undefined && longitude !== null;

  // Both coordinates must be provided together.
  if (hasLatitude !== hasLongitude) {
    throw new BranchAssignmentError(
      "Both delivery latitude and longitude are required.",
      400
    );
  }

  // Coordinates are optional if branch selection is unambiguous.
  if (!hasLatitude && !hasLongitude) {
    return false;
  }

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new BranchAssignmentError(
      "Invalid delivery coordinates.",
      400
    );
  }

  return true;
}

/**
 * Selects a branch and reserves the complete order.
 *
 * IMPORTANT:
 * Call this inside a Prisma Serializable transaction.
 * The order must already exist because reservations reference orderId.
 *
 * Coordinates are optional when only one branch can fulfil the order.
 * If multiple branches can fulfil it, coordinates are required.
 */
export async function assignAndReserveBranch(
  tx,
  {
    orderId,
    pincode,
    latitude,
    longitude,
    items,
  }
) {
  const normalizedPincode = String(pincode ?? "").trim();

  if (!/^[1-9]\d{5}$/.test(normalizedPincode)) {
    throw new BranchAssignmentError(
      "A valid 6-digit delivery pincode is required.",
      400
    );
  }

  const hasCoordinates = validateCoordinates(
    latitude,
    longitude
  );

  if (!orderId) {
    throw new BranchAssignmentError(
      "Order ID is required to reserve stock.",
      400
    );
  }

  const requiredStock = normalizeItems(items);
  const productIds = [...requiredStock.keys()];

  // Find active branches serving this PIN.
  // Do not exclude branches with missing coordinates:
  // a single eligible branch does not need distance calculation.
  const branches = await tx.branch.findMany({
    where: {
      isActive: true,
      servicePincodes: {
        has: normalizedPincode,
      },
    },
    include: {
      inventories: {
        where: {
          productId: {
            in: productIds,
          },
        },
        select: {
          productId: true,
          onHand: true,
          reserved: true,
        },
      },
    },
  });

  if (branches.length === 0) {
    throw new BranchAssignmentError(
      "No configured branch serves this delivery pincode."
    );
  }

  // Check whether each branch can fulfil the entire order.
  const eligible = [];

  for (const branch of branches) {
    const inventoryByProduct = new Map(
      branch.inventories.map((inventory) => [
        inventory.productId,
        inventory,
      ])
    );

    let canFulfil = true;
    let totalSurplus = 0;

    for (const [productId, requiredQuantity] of requiredStock) {
      const inventory = inventoryByProduct.get(productId);

      if (!inventory) {
        canFulfil = false;
        break;
      }

      const available =
        inventory.onHand - inventory.reserved;

      if (available < requiredQuantity) {
        canFulfil = false;
        break;
      }

      totalSurplus += available - requiredQuantity;
    }

    if (!canFulfil) {
      continue;
    }

    eligible.push({
      branch,
      totalSurplus,
      distanceKm: null,
    });
  }

  if (eligible.length === 0) {
    throw new BranchAssignmentError(
      "No single branch has enough available stock to fulfil your complete order."
    );
  }

  let selected;

  // CASE 1: Exactly one branch can fulfil the order.
  // No geocoding or distance calculation is necessary.
  if (eligible.length === 1) {
    selected = eligible[0];
  } else {
    // CASE 2: Multiple branches can fulfil the order.
    // Accurate delivery coordinates are required.
    if (!hasCoordinates) {
      throw new BranchAssignmentError(
        "Multiple branches can fulfil this order. Delivery location coordinates are required to select the nearest branch."
      );
    }

    for (const candidate of eligible) {
      const branch = candidate.branch;

      if (
        !Number.isFinite(branch.latitude) ||
        !Number.isFinite(branch.longitude)
      ) {
        throw new BranchAssignmentError(
          `Branch ${branch.code} is missing valid coordinates. Please configure its location before accepting orders.`,
          503
        );
      }

      candidate.distanceKm = haversineKm(
        latitude,
        longitude,
        branch.latitude,
        branch.longitude
      );
    }

    // First, sort by nearest distance.
    eligible.sort(
      (a, b) =>
        a.distanceKm - b.distanceKm ||
        a.branch.code.localeCompare(b.branch.code)
    );

    const nearestDistance = eligible[0].distanceKm;

    // Consider branches within 1 km of the nearest branch.
    const nearbyCandidates = eligible.filter(
      (candidate) =>
        candidate.distanceKm <=
        nearestDistance + DISTANCE_TIE_THRESHOLD_KM
    );

    // Within the 1 km band, prefer higher stock surplus.
    nearbyCandidates.sort(
      (a, b) =>
        b.totalSurplus - a.totalSurplus ||
        a.distanceKm - b.distanceKm ||
        a.branch.code.localeCompare(b.branch.code)
    );

    selected = nearbyCandidates[0];
  }

  // Reserve every product for the selected branch.
  // The surrounding Serializable transaction protects
  // availability checks against concurrent checkout transactions.
  for (const [productId, quantity] of requiredStock) {
    const inventoryUpdate = await tx.branchInventory.updateMany({
      where: {
        branchId: selected.branch.id,
        productId,
      },
      data: {
        reserved: {
          increment: quantity,
        },
      },
    });

    if (inventoryUpdate.count !== 1) {
      throw new BranchAssignmentError(
        "Stock changed while your order was being placed. Please try again."
      );
    }

    await tx.stockReservation.create({
      data: {
        orderId,
        branchId: selected.branch.id,
        productId,
        quantity,
        status: "ACTIVE",
      },
    });

    await tx.stockMovement.create({
      data: {
        branchId: selected.branch.id,
        productId,
        movementType: "RESERVED",
        quantity,
        referenceType: "ORDER",
        referenceId: orderId,
        notes: "Stock reserved for customer checkout.",
      },
    });
  }

  return {
    branchId: selected.branch.id,
    branchName: selected.branch.name,
    branchCode: selected.branch.code,
    distanceKm:
      selected.distanceKm === null
        ? null
        : Number(selected.distanceKm.toFixed(2)),
  };
}
