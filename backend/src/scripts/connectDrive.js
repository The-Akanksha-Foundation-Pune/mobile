/**
 * One-time sign-in so the backend can upload to Google Drive as a real account
 * (e.g. devteam@akanksha.org) instead of the service account.
 * Saves GOOGLE_DRIVE_REFRESH_TOKEN into backend/.env without printing it.
 *
 *   npm run drive:connect                 (redirect: http://localhost:8081)
 *   npm run drive:connect -- --redirect=https://mobile-sand-chi.vercel.app
 *
 * The redirect must be listed under "Authorised redirect URIs" on the web OAuth client.
 */
require("../lib/env");
const fs = require("fs");
const path = require("path");
const readline = require("readline/promises");
const { google } = require("googleapis");

const ENV_PATH = path.join(__dirname, "..", "..", ".env");
const redirectArg = process.argv.find((a) => a.startsWith("--redirect="));
const redirectUri = redirectArg ? redirectArg.slice("--redirect=".length) : "http://localhost:8081";

function saveEnvValue(name, value) {
  let text = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, "utf8") : "";
  const line = `${name}=${value}`;
  const pattern = new RegExp(`^${name}=.*$`, "m");
  text = pattern.test(text) ? text.replace(pattern, line) : `${text.replace(/\n?$/, "\n")}${line}\n`;
  fs.writeFileSync(ENV_PATH, text);
}

async function main() {
  const clientId = process.env.GOOGLE_WEB_CLIENT_ID || process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error("Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend/.env first.");

  const oauth = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
  const url = oauth.generateAuthUrl({
    access_type: "offline",
    prompt: "consent", // always return a refresh token, even if access was granted before
    scope: ["https://www.googleapis.com/auth/drive"],
  });

  console.log("\n1. Open this link and sign in with the account uploads should use (devteam@akanksha.org):\n");
  console.log(url);
  console.log(`\n2. After you allow access, the browser goes to ${redirectUri} (the page may look broken; that's fine).`);
  console.log("   Copy the FULL address from the address bar and paste it here.\n");

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const pasted = (await rl.question("Address: ")).trim();
  rl.close();

  let code = pasted;
  try {
    const parsed = new URL(pasted);
    if (parsed.searchParams.get("error")) throw new Error(`Google returned: ${parsed.searchParams.get("error")}`);
    code = parsed.searchParams.get("code") || "";
  } catch (error) {
    if (error.message.startsWith("Google returned")) throw error;
  }
  if (!code) throw new Error("No code found in what you pasted.");

  const { tokens } = await oauth.getToken(code);
  if (!tokens.refresh_token) throw new Error("Google did not return a refresh token. Run the command again.");
  oauth.setCredentials(tokens);

  const drive = google.drive({ version: "v3", auth: oauth });
  const about = await drive.about.get({ fields: "user(emailAddress)" });
  const email = about.data.user?.emailAddress;
  const folderId = process.env.GOOGLE_DRIVE_FOLDER_ID;
  if (folderId) {
    const folder = await drive.files.get({ fileId: folderId, fields: "name,capabilities(canAddChildren)", supportsAllDrives: true });
    if (!folder.data.capabilities?.canAddChildren) {
      throw new Error(`${email} cannot add files to folder "${folder.data.name}". Nothing saved.`);
    }
    console.log(`\nFolder "${folder.data.name}" is writable by ${email}.`);
  }

  saveEnvValue("GOOGLE_DRIVE_REFRESH_TOKEN", tokens.refresh_token);
  console.log(`Saved the Drive login for ${email} to backend/.env. Restart the backend to use it.`);
}

main().catch((error) => {
  console.error(`\nFailed: ${error.message}`);
  process.exit(1);
});
