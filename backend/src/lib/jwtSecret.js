const PLACEHOLDER = "replace_with_long_random_secret";

/** The JWT signing secret. Throws (so requests fail closed) when it is missing or still the example value. */
function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret === PLACEHOLDER) {
    throw new Error("JWT_SECRET is not configured.");
  }
  return secret;
}

module.exports = { getJwtSecret };
