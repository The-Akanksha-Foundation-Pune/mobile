const express = require("express");
const { ALLOWED_CITY_NAMES } = require("../constants/allowedCities");
const { requireAuth, requirePermission } = require("../middleware/auth");
const prisma = require("../lib/prisma");

const allowedCityFilter = { name: { in: ALLOWED_CITY_NAMES } };

const router = express.Router();

router.get("/", requireAuth, async (_req, res) => {
  const cities = await prisma.city.findMany({
    where: { isActive: true, ...allowedCityFilter },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  return res.json(cities);
});

router.get("/all", requireAuth, requirePermission("manage_settings"), async (_req, res) => {
  const cities = await prisma.city.findMany({
    where: allowedCityFilter,
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  return res.json(cities);
});

module.exports = router;
