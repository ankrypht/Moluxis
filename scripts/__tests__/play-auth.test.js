const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const {
  DEFAULT_PACKAGE_NAME,
  OAUTH_TOKEN_URI,
  REPORTING_API_BASE,
  SCOPE,
  KEY_FILE_CANDIDATES,
  findKeyFile,
  loadServiceAccountCredentials,
  getAccessToken,
} = require("../play-auth");

describe("play-auth", () => {
  let tmpDir;
  let keyPair;

  beforeAll(() => {
    keyPair = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });
  });

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "moluxis-play-auth-"));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("exports expected constants including google-play-key.json candidate", () => {
    expect(DEFAULT_PACKAGE_NAME).toBe("com.ankushsarkar.moluxis");
    expect(OAUTH_TOKEN_URI).toBe("https://oauth2.googleapis.com/token");
    expect(REPORTING_API_BASE).toContain("playdeveloperreporting");
    expect(SCOPE).toContain("playdeveloperreporting");
    expect(KEY_FILE_CANDIDATES).toContain("google-play-key.json");
  });

  describe("findKeyFile", () => {
    it("prefers explicitPath, then GOOGLE_APPLICATION_CREDENTIALS, then candidate files", () => {
      const explicitPath = path.join(tmpDir, "explicit.json");
      const envPath = path.join(tmpDir, "env.json");
      const candidatePath = path.join(tmpDir, "google-play-key.json");
      fs.writeFileSync(explicitPath, "{}");
      fs.writeFileSync(envPath, "{}");
      fs.writeFileSync(candidatePath, "{}");

      expect(
        findKeyFile(explicitPath, {
          cwd: tmpDir,
          env: { GOOGLE_APPLICATION_CREDENTIALS: envPath },
        }),
      ).toBe(explicitPath);

      expect(
        findKeyFile(null, {
          cwd: tmpDir,
          env: { GOOGLE_APPLICATION_CREDENTIALS: envPath },
        }),
      ).toBe(envPath);

      expect(findKeyFile(null, { cwd: tmpDir, env: {} })).toBe(candidatePath);
      expect(
        findKeyFile(path.join(tmpDir, "missing.json"), {
          cwd: os.tmpdir(),
          env: {},
        }),
      ).toBeNull();
    });
  });

  describe("loadServiceAccountCredentials", () => {
    it("parses valid service account credentials", () => {
      const keyPath = path.join(tmpDir, "valid.json");
      const creds = {
        client_email: "ci@moluxis.iam.gserviceaccount.com",
        private_key: keyPair.privateKey,
      };
      fs.writeFileSync(keyPath, JSON.stringify(creds));

      expect(loadServiceAccountCredentials(keyPath)).toEqual(creds);
    });

    it("throws on malformed JSON or missing required fields", () => {
      const badJsonPath = path.join(tmpDir, "bad.json");
      fs.writeFileSync(badJsonPath, "{not-json");
      expect(() => loadServiceAccountCredentials(badJsonPath)).toThrow(
        /Invalid Service Account JSON key/,
      );

      const missingFieldPath = path.join(tmpDir, "missing.json");
      fs.writeFileSync(
        missingFieldPath,
        JSON.stringify({ client_email: "only-email@example.com" }),
      );
      expect(() => loadServiceAccountCredentials(missingFieldPath)).toThrow(
        /missing client_email or private_key/,
      );
    });
  });

  describe("getAccessToken", () => {
    it("exchanges a signed RS256 JWT assertion for an access token", async () => {
      const keyPath = path.join(tmpDir, "sa.json");
      fs.writeFileSync(
        keyPath,
        JSON.stringify({
          client_email: "ci@moluxis.iam.gserviceaccount.com",
          private_key: keyPair.privateKey,
          token_uri: "https://oauth2.example.test/token",
        }),
      );

      const fetchImpl = jest.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ access_token: "ya29.mock-token" }),
      });

      const token = await getAccessToken(keyPath, {
        fetchImpl,
        nowSeconds: 1700000000,
      });

      expect(token).toBe("ya29.mock-token");
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      const [url, options] = fetchImpl.mock.calls[0];
      expect(url).toBe("https://oauth2.example.test/token");
      expect(options.method).toBe("POST");
      const assertion = options.body.get("assertion");
      expect(typeof assertion).toBe("string");
      const [headerB64, payloadB64, sigB64] = assertion.split(".");
      const payload = JSON.parse(
        Buffer.from(payloadB64, "base64url").toString("utf8"),
      );
      expect(payload).toEqual({
        iss: "ci@moluxis.iam.gserviceaccount.com",
        scope: SCOPE,
        aud: "https://oauth2.example.test/token",
        iat: 1700000000,
        exp: 1700003600,
      });

      const verifier = crypto.createVerify("RSA-SHA256");
      verifier.update(`${headerB64}.${payloadB64}`);
      verifier.end();
      expect(verifier.verify(keyPair.publicKey, sigB64, "base64url")).toBe(
        true,
      );
    });

    it("throws on non-OK HTTP responses and missing access_token", async () => {
      const keyPath = path.join(tmpDir, "sa.json");
      fs.writeFileSync(
        keyPath,
        JSON.stringify({
          client_email: "ci@moluxis.iam.gserviceaccount.com",
          private_key: keyPair.privateKey,
        }),
      );

      await expect(
        getAccessToken(keyPath, {
          fetchImpl: jest.fn().mockResolvedValueOnce({
            ok: false,
            status: 401,
            text: async () => "invalid_grant",
          }),
        }),
      ).rejects.toThrow(/401.*invalid_grant/);

      await expect(
        getAccessToken(keyPath, {
          fetchImpl: jest.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: async () => ({}),
          }),
        }),
      ).rejects.toThrow(/missing access_token/);
    });
  });
});
