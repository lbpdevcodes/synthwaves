import { describe, expect, it } from "vitest";
import { deploySite, type Ran } from "../../scripts/deploy/deploy-site.ts";

const ok = (stdout: unknown = ""): Ran => ({
  status: 0,
  stdout: typeof stdout === "string" ? stdout : JSON.stringify(stdout),
  stderr: "",
});
const failed = (stderr: string): Ran => ({ status: 1, stdout: "", stderr });
const NO_WORKER = failed("This Worker does not exist on your account. [code: 10007]");
const DATABASE = { name: "DB", type: "d1", database_id: "db-1" };
const secret = (name: string) => ({ name, type: "secret_text" });
const SECRETS = [secret("SECRET_KEY_BASE"), secret("FIELD_ENCRYPTION_KEY")];

// Plays Wrangler against one account: the bindings its Worker has now, and those a deploy leaves it with.
function account({ now, after = [DATABASE], fails }: { now: object[] | null; after?: object[]; fails?: string }) {
  let bindings = now;
  const steps: string[] = [];
  const wrangler = (args: string[]): Ran => {
    const step = args.slice(0, 2).join(" ");
    if (fails && step.startsWith(fails)) return failed("Authentication error [code: 10000]");
    if (step === "deployments status") return bindings ? ok({ versions: [{ version_id: "v1" }] }) : NO_WORKER;
    if (step === "versions view") return ok({ resources: { bindings } });
    steps.push(args.join(" "));
    return ok();
  };
  const deploy = (bucket: string | null): Ran => {
    steps.push(bucket ? `deploy with ${bucket}` : "deploy");
    bindings = after;
    return ok();
  };
  const added: Record<string, string> = {};
  const addSecrets = (secrets: Record<string, string>): Ran => {
    if (fails === "secrets") return failed("Authentication error [code: 10000]");
    steps.push(`add ${Object.keys(secrets).join(" ")}`);
    Object.assign(added, secrets);
    return ok();
  };
  const migrate = (id: string) => wrangler(["migrate", id]);
  return { steps, added, site: { worker: "library", wrangler, deploy, migrate, addSecrets } };
}

describe("deploying a site", () => {
  it("migrates the site's own database before its new code goes live", () => {
    const { steps, site } = account({ now: [...SECRETS, DATABASE] });

    deploySite(site);

    expect(steps).toEqual(["migrate db-1", "deploy"]);
  });

  it("deploys a new site first, which makes its database, then migrates that", () => {
    const { steps, site } = account({ now: null });

    deploySite(site);

    expect(steps.slice(0, 2)).toEqual(["deploy", "migrate db-1"]);
  });

  // Before SYN-204 a site named its bucket in a variable. A new bucket in its place would look like an
  // empty library.
  it("keeps the bucket a site already stores its files in", () => {
    const named = { name: "STORAGE_BUCKET", type: "plain_text", text: "music" };
    const { steps, site } = account({ now: [...SECRETS, DATABASE, named] });

    deploySite(site);

    expect(steps).toEqual(["migrate db-1", "deploy with music"]);
  });

  it("leaves the bucket alone once the site has it bound", () => {
    const named = { name: "STORAGE_BUCKET", type: "plain_text", text: "music" };
    const bound = { name: "MEDIA", type: "r2_bucket", bucket_name: "films" };
    const { steps, site } = account({ now: [...SECRETS, DATABASE, named, bound] });

    deploySite(site);

    expect(steps).toEqual(["migrate db-1", "deploy"]);
  });

  it("treats a Worker with no database yet as a new site", () => {
    const { steps, site } = account({ now: [] });

    deploySite(site);

    expect(steps.slice(0, 2)).toEqual(["deploy", "migrate db-1"]);
  });

  it("stops before touching anything when it can't tell whether the site exists", () => {
    const { steps, site } = account({ now: [...SECRETS, DATABASE], fails: "deployments" });

    expect(() => deploySite(site)).toThrow("Authentication error");
    expect(steps).toEqual([]);
  });

  it("doesn't deploy when a migration fails", () => {
    const { steps, site } = account({ now: [...SECRETS, DATABASE], fails: "migrate" });

    expect(() => deploySite(site)).toThrow("migrations");
    expect(steps).toEqual([]);
  });

  it("says so when a deploy leaves the site without a database", () => {
    const { site } = account({ now: null, after: [] });

    expect(() => deploySite(site)).toThrow("no database");
  });

  it("gives a new site its secrets and a setup code, and answers the code", () => {
    const { steps, added, site } = account({ now: null });

    const { setupCode } = deploySite(site);

    expect(steps.at(-1)).toBe("add SECRET_KEY_BASE FIELD_ENCRYPTION_KEY SETUP_CODE");
    expect(added.SETUP_CODE).toBe(setupCode);
    expect(setupCode).toMatch(/^[0-9a-f]{20}$/);
    expect(added.SECRET_KEY_BASE).toMatch(/^[0-9a-f]{128}$/);
    expect(Buffer.from(added.FIELD_ENCRYPTION_KEY!, "base64")).toHaveLength(32);
  });

  // New ones would sign everyone out and lock what the old ones encrypted.
  it("never replaces a secret the site has", () => {
    const { steps, site } = account({ now: [...SECRETS, DATABASE] });

    expect(deploySite(site)).toEqual({ setupCode: null });
    expect(steps).toEqual(["migrate db-1", "deploy"]);
  });

  it("adds only the secret that is missing, and no setup code to a site that is running", () => {
    const { steps, site } = account({ now: [secret("SECRET_KEY_BASE"), DATABASE] });

    expect(deploySite(site)).toEqual({ setupCode: null });
    expect(steps.at(-1)).toBe("add FIELD_ENCRYPTION_KEY");
  });

  it("finishes a first deploy that stopped before its secrets were made", () => {
    const { site } = account({ now: [DATABASE] });

    expect(deploySite(site).setupCode).toMatch(/^[0-9a-f]{20}$/);
  });

  it("keeps a setup code its owner chose", () => {
    const { steps, site } = account({ now: [DATABASE, secret("SETUP_CODE")] });

    expect(deploySite(site)).toEqual({ setupCode: null });
    expect(steps.at(-1)).toBe("add SECRET_KEY_BASE FIELD_ENCRYPTION_KEY");
  });

  it("says so when the secrets can't be added", () => {
    const { site } = account({ now: null, fails: "secrets" });

    expect(() => deploySite(site)).toThrow("secrets");
  });
});
