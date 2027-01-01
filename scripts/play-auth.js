const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { Buffer } = require("node:buffer");

const DEFAULT_PACKAGE_NAME = "com.ankushsarkar.moluxis";
const OAUTH_TOKEN_URI = "https://oauth2.googleapis.com/token";
const REPORTING_API_BASE =
  "https://playdeveloperreporting.googleapis.com/v1beta1";
const SCOPE = "https://www.googleapis.com/auth/playdeveloperreporting";

const KEY_FILE_CANDIDATES = [
  "play-service-account.json",
  "play-reports/play-service-account.json",
  "scripts/play-service-account.json",
  "service-account.json",
  "play-key.json",
  "google-play-key.json",
];

function findKeyFile(
  explicitPath = null,
  { cwd = process.cwd(), env = process.env } = {},
) {
  if (explicitPath && fs.existsSync(explicitPath)) {
    return explicitPath;
  }

  const envPath = env.GOOGLE_APPLICATION_CREDENTIALS;
  if (envPath && fs.existsSync(envPath)) {
    return envPath;
  }

  for (const candidate of KEY_FILE_CANDIDATES) {
    const fullPath = path.resolve(cwd, candidate);
    if (fs.existsSync(fullPath)) {
      return fullPath;
    }
  }

  return null;
}

function loadServiceAccountCredentials(keyPath) {
  const fileContent = fs.readFileSync(keyPath, "utf8");
  let creds;
  try {
    creds = JSON.parse(fileContent);
  } catch (err) {
    throw new Error(
      `Invalid Service Account JSON key (${keyPath}): ${err.message}`,
    );
  }

  if (
    !creds ||
    typeof creds !== "object" ||
    typeof creds.client_email !== "string" ||
    creds.client_email.trim().length === 0 ||
    typeof creds.private_key !== "string" ||
    creds.private_key.trim().length === 0
  ) {
    throw new Error(
      "Invalid Service Account JSON key: missing client_email or private_key.",
    );
  }

  return creds;
}

async function getAccessToken(
  keyPath,
  {
    fetchImpl = globalThis.fetch,
    nowSeconds = Math.floor(Date.now() / 1000),
    scope = SCOPE,
  } = {},
) {
  const creds = loadServiceAccountCredentials(keyPath);
  const tokenUri = creds.token_uri || OAUTH_TOKEN_URI;

  const header = {
    alg: "RS256",
    typ: "JWT",
  };

  const claimSet = {
    iss: creds.client_email,
    scope,
    aud: tokenUri,
    exp: nowSeconds + 3600,
    iat: nowSeconds,
  };

  const base64UrlEncode = (obj) =>
    Buffer.from(JSON.stringify(obj)).toString("base64url");

  const unsignedToken = `${base64UrlEncode(header)}.${base64UrlEncode(claimSet)}`;

  const signer = crypto.createSign("RSA-SHA256");
  signer.update(unsignedToken);
  signer.end();
  const signature = signer.sign(creds.private_key, "base64url");

  const jwt = `${unsignedToken}.${signature}`;

  const tokenResponse = await fetchImpl(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });

  if (!tokenResponse.ok) {
    const errorBody = await tokenResponse.text();
    throw new Error(
      `Failed to get Google OAuth token (${tokenResponse.status}): ${errorBody}`,
    );
  }

  const tokenData = await tokenResponse.json();
  if (
    !tokenData ||
    typeof tokenData.access_token !== "string" ||
    tokenData.access_token.length === 0
  ) {
    throw new Error(
      "Failed to get Google OAuth token: response missing access_token.",
    );
  }

  return tokenData.access_token;
}

module.exports = {
  DEFAULT_PACKAGE_NAME,
  OAUTH_TOKEN_URI,
  REPORTING_API_BASE,
  SCOPE,
  KEY_FILE_CANDIDATES,
  findKeyFile,
  loadServiceAccountCredentials,
  getAccessToken,
};
