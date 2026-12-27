// Deploys a site to whichever Cloudflare account is signed in. wrangler.jsonc names no database or
// bucket, so that anyone can deploy it: the first deploy makes them, and later ones keep them. Wrangler
// can't migrate a database it has no id for, so the id comes from the Worker as it is deployed now.
import { missingSecrets } from "./secrets.ts";

export interface Ran {
  status: number | null;
  stdout: string;
  stderr: string;
}

export interface Site {
  worker: string;
  wrangler: (args: string[]) => Ran;
  migrate: (databaseId: string) => Ran;
  // With the name of a bucket to bind as MEDIA, or null to keep or make the site's own.
  deploy: (bucket: string | null) => Ran;
  addSecrets: (secrets: Record<string, string>) => Ran;
}

interface Binding {
  name: string;
  database_id?: string;
  text?: string;
}

// What Cloudflare answers for a Worker that isn't there.
const NO_WORKER = "code: 10007";

// Answers a new site's setup code, which its owner makes the account with, or null.
export function deploySite(site: Site): { setupCode: string | null } {
  const live = bindings(site);
  const existing = databaseIn(live);
  if (existing) migrate(site, existing);
  succeed(site.deploy(unboundBucket(live)), "The deploy failed.");
  if (!existing) migrate(site, newDatabase(site));
  return addMissingSecrets(site, live);
}

function newDatabase(site: Site): string {
  const made = databaseIn(bindings(site));
  if (!made) throw new Error(`${site.worker} was deployed with no database bound as DB.`);
  return made;
}

function addMissingSecrets(site: Site, live: Binding[]): { setupCode: string | null } {
  const secrets = missingSecrets((name) => named(live, name) !== undefined);
  if (Object.keys(secrets).length) succeed(site.addSecrets(secrets), "Adding the site's secrets failed.");
  return { setupCode: secrets.SETUP_CODE ?? null };
}

// What the live Worker has bound: nothing, for a site not deployed yet. Any other trouble stops the
// deploy: an existing site must never be taken for a new one.
function bindings({ worker, wrangler }: Site): Binding[] {
  const status = wrangler(["deployments", "status", "--name", worker, "--json"]);
  if (status.status !== 0 && `${status.stdout}${status.stderr}`.includes(NO_WORKER)) return [];
  const { versions } = JSON.parse(succeed(status, `Couldn't look up ${worker}.`)) as {
    versions: { version_id: string }[];
  };
  const version = wrangler(["versions", "view", versions[0]!.version_id, "--name", worker, "--json"]);
  const { resources } = JSON.parse(succeed(version, `Couldn't read ${worker}'s bindings.`)) as {
    resources: { bindings: Binding[] };
  };
  return resources.bindings;
}

const named = (live: Binding[], name: string) => live.find((binding) => binding.name === name);

const databaseIn = (live: Binding[]) => named(live, "DB")?.database_id ?? null;

// A site from before SYN-204 names its bucket in a variable and has none bound. Left to itself, a deploy
// would bind a new, empty one.
const unboundBucket = (live: Binding[]) =>
  named(live, "MEDIA") ? null : (named(live, "STORAGE_BUCKET")?.text ?? null);

const migrate = (site: Site, id: string) => succeed(site.migrate(id), "The database migrations failed.");

function succeed({ status, stdout, stderr }: Ran, trouble: string): string {
  if (status !== 0) throw new Error([trouble, stderr.trim()].filter(Boolean).join("\n"));
  return stdout;
}
