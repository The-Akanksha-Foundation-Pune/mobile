// Safety: tests must NEVER reach the production RDS from backend/.env. dotenv does not override
// variables that are already set, so pinning them here wins over .env.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || "mysql://root@127.0.0.1:3306/capture_qa_mine";
if (!/capture_qa_mine|_test\b/.test(process.env.DATABASE_URL) || /amazonaws/.test(process.env.DATABASE_URL)) {
  throw new Error("Refusing to run tests against a non-test database.");
}
process.env.DB_HOST = "";
process.env.DB_SSL = "";
process.env.DB_SSL_CA = "";
process.env.JWT_SECRET = "qa-test-secret-qa-test-secret-qa-test-secret";
process.env.ALLOWED_EMAIL_DOMAIN = "akanksha.org";
process.env.SUPER_ADMIN_EMAILS = "boss@akanksha.org";
process.env.MEDIA_STORAGE = "local";
process.env.PUBLIC_API_BASE_URL = "http://test.local";
process.env.NODE_ENV = "test";
process.env.GOOGLE_CLIENT_ID = "test-client-id";
// Don't let cost-center sync read the developer's local AFDW/Finance schemas during tests.
process.env.COSTCENTER_SOURCE = "none";
process.env.FINANCE_COSTCENTER_REQUIRED = "false";
