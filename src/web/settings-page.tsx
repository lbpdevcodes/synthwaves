import type { ApiKey } from "./api-keys";
import { Layout, NewPassword } from "./pages";
import type { SessionUser } from "./sessions";

// What the last form did: a reason it was refused, or a new key, whose secret is shown this once.
export interface SettingsNews {
  alert?: string;
  newKey?: { clientId: string; secret: string };
}

interface Props extends SettingsNews {
  user: SessionUser;
  server: string;
  keys: ApiKey[];
}

export function SettingsPage({ user, server, keys, alert, newKey }: Props) {
  return (
    <Layout title="Settings">
      <a href="/">Back to your library</a>
      <h1>Settings</h1>
      {alert && <p role="alert">{alert}</p>}
      <SubsonicApps user={user} server={server} />
      <ApiKeys keys={keys} newKey={newKey} />
      <Account email={user.email_address} />
    </Layout>
  );
}

const SubsonicApps = ({ user, server }: { user: SessionUser; server: string }) => (
  <section>
    <h2>Subsonic apps</h2>
    <p>Any Subsonic app can play your library. Give it these:</p>
    <dl>
      <dt>Server</dt>
      <dd>{server}</dd>
      <dt>Username</dt>
      <dd>{user.email_address}</dd>
      <dt>Password</dt>
      <dd>
        {user.subsonic_password ? (
          <details>
            <summary>Show</summary>
            <code>{user.subsonic_password}</code>
          </details>
        ) : (
          "None yet"
        )}
      </dd>
    </dl>
    <form method="post" action="/settings/subsonic_password">
      <input
        type="text"
        name="subsonic_password"
        aria-label="New Subsonic password"
        placeholder="New password, or empty for a random one"
        autocomplete="off"
      />
      <button type="submit">Change Subsonic password</button>
      <small>Apps that use the old one have to sign in again.</small>
    </form>
  </section>
);

const ApiKeys = ({ keys, newKey }: { keys: ApiKey[]; newKey: SettingsNews["newKey"] }) => (
  <section>
    <h2>API keys</h2>
    <p>The import commands and AI assistants sign in with one.</p>
    {newKey && (
      <div role="status" class="news">
        <strong>Copy the secret key now. It isn't shown again.</strong>
        <dl>
          <dt>Client ID</dt>
          <dd>
            <code id="client-id">{newKey.clientId}</code>
          </dd>
          <dt>Secret key</dt>
          <dd>
            <code id="secret-key">{newKey.secret}</code>
          </dd>
        </dl>
      </div>
    )}
    {keys.map((key) => (
      <form method="post" action={`/settings/api_keys/${key.id}/revoke`} class="key">
        <span>
          <strong>{key.name}</strong>
          <br />
          <code>{key.client_id}</code>
          <br />
          <small>{key.last_used_at ? `Last used ${key.last_used_at.slice(0, 10)}` : "Never used"}</small>
        </span>
        <button type="submit" aria-label={`Revoke ${key.name}`}>
          Revoke
        </button>
      </form>
    ))}
    {keys.length > 0 && (
      <small>A revoked key can't sign in again. What is signed in with it stops within an hour.</small>
    )}
    <form method="post" action="/settings/api_keys">
      <input type="text" name="name" aria-label="Key name" placeholder="Name, such as Laptop" required />
      <button type="submit">Make an API key</button>
    </form>
  </section>
);

const Account = ({ email }: { email: string }) => (
  <section>
    <h2>Account</h2>
    <p>Signed in as {email}</p>
    <form method="post" action="/settings/password">
      <input
        type="password"
        name="current_password"
        aria-label="Current password"
        placeholder="Current password"
        autocomplete="current-password"
        required
      />
      <NewPassword label="New password" />
      <button type="submit">Change password</button>
      <small>This signs out every other browser and the desktop app.</small>
    </form>
    <form method="post" action="/session">
      <input type="hidden" name="_method" value="delete" />
      <button type="submit">Sign out</button>
    </form>
  </section>
);
