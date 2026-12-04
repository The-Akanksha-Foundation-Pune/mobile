const express = require("express");
const { requireAuth, requirePermission } = require("../middleware/auth");
const prisma = require("../lib/prisma");
const {
  syncCostCentersFromFinance,
  serializeCostCenter,
} = require("../services/financeCostCenter");
const { syncCostCentersFromEmployees } = require("../services/employeeCostCenter");

const router = express.Router();

// COSTCENTER_SOURCE=employees builds cost centres from AFDW.employees; otherwise the Finance table.
const useEmployeeSource = () => process.env.COSTCENTER_SOURCE === "employees";
const syncCostCenters = () =>
  useEmployeeSource() ? syncCostCentersFromEmployees() : syncCostCentersFromFinance();

// Listing triggers the sync, so throttle it: the source changes rarely and each run writes every row.
const SYNC_INTERVAL_MS = 10 * 60 * 1000;
let lastSyncAt = 0;

async function listCostCentersWithCityOnly() {
  const useFinance = process.env.FINANCE_COSTCENTER_SYNC !== "false";
  if (useFinance && Date.now() - lastSyncAt > SYNC_INTERVAL_MS) {
    try {
      await syncCostCenters();
      lastSyncAt = Date.now();
    } catch (error) {
      console.error("Cost center sync failed:", error.message);
      if (process.env.FINANCE_COSTCENTER_REQUIRED === "true") {
        throw error;
      }
    }
  }

  const centers = await prisma.costCenter.findMany({
    where: {
      isActive: true,
      cityId: { not: null },
    },
    include: { city: true, _count: { select: { donors: true } } },
    orderBy: [{ city: { sortOrder: "asc" } }, { sortOrder: "asc" }, { name: "asc" }],
  });

  return centers.map(serializeCostCenter);
}

router.get("/", requireAuth, async (_req, res) => {
  try {
    const centers = await listCostCentersWithCityOnly();
    return res.json(centers);
  } catch (error) {
    return res.status(503).json({
      message: error.message || "Failed to load cost centers from Finance.",
    });
  }
});

router.get("/sync-status", requireAuth, requirePermission("manage_settings"), async (_req, res) => {
  try {
    const result = await syncCostCenters();
    lastSyncAt = Date.now();
    return res.json({
      source: useEmployeeSource() ? "employees" : "finance",
      syncedCount: result.synced.length,
      skippedCount: result.skipped.length,
      deactivatedCount: result.deactivated ?? 0,
      citiesAdded: result.citiesAdded ?? 0,
      columnMap: result.columnMap,
      skipped: result.skipped.slice(0, 50),
    });
  } catch (error) {
    return res.status(503).json({ message: error.message || "Finance sync failed." });
  }
});

router.get("/all", requireAuth, requirePermission("manage_settings"), async (_req, res) => {
  try {
    await listCostCentersWithCityOnly();
  } catch (_error) {
    // Admin list still returns DB state even if finance sync fails.
  }

  const centers = await prisma.costCenter.findMany({
    where: { cityId: { not: null } },
    include: { city: true, _count: { select: { donors: true } } },
    orderBy: [{ city: { sortOrder: "asc" } }, { sortOrder: "asc" }, { name: "asc" }],
  });
  return res.json(centers.map(serializeCostCenter));
});

module.exports = router;
