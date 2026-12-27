// Deploys a site to whichever Cloudflare account is signed in. wrangler.jsonc names no database, so that
// anyone can deploy it: the first deploy makes one, and later ones keep it. Wrangler can't migrate a
// database it has no id for, so the id comes from the Worker as it is deployed now.
export interface Ran {
  status: number | null;
  stdout: string;
  stderr: string;
}

export interface Site {
  worker: string;
  wrangler: (args: string[]) => Ran;
  migrate: (databaseId: string) => Ran;
}

// What Cloudflare answers for a Worker that isn't there.
const NO_WORKER = "code: 10007";

export function deploySite(site: Site): void {
  const existing = databaseId(site);
  if (existing) migrate(site, existing);
  succeed(site.wrangler(["deploy"]), "The deploy failed.");
  if (existing) return;

  const made = databaseId(site);
  if (!made) throw new Error(`${site.worker} was deployed with no database bound as DB.`);
  migrate(site, made);
}

// The database the live Worker has bound as DB, or null for a site not deployed yet. Any other trouble
// stops the deploy: an existing site must never be taken for a new one.
function databaseId({ worker, wrangler }: Site): string | null {
  const status = wrangler(["deployments", "status", "--name", worker, "--json"]);
  if (status.status !== 0 && `${status.stdout}${status.stderr}`.includes(NO_WORKER)) return null;
  const { versions } = JSON.parse(succeed(status, `Couldn't look up ${worker}.`)) as {
    versions: { version_id: string }[];
  };
  const version = wrangler(["versions", "view", versions[0]!.version_id, "--name", worker, "--json"]);
  const { resources } = JSON.parse(succeed(version, `Couldn't read ${worker}'s bindings.`)) as {
    resources: { bindings: { name: string; database_id?: string }[] };
  };
  return resources.bindings.find(({ name }) => name === "DB")?.database_id ?? null;
}

const migrate = (site: Site, id: string) => succeed(site.migrate(id), "The database migrations failed.");

function succeed({ status, stdout, stderr }: Ran, trouble: string): string {
  if (status !== 0) throw new Error([trouble, stderr.trim()].filter(Boolean).join("\n"));
  return stdout;
}
