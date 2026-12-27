import type { Context } from "hono";
import { literal } from "../db/literal";
import { iso8601Millis, railsTimestamp } from "../lib/rails-time";
import { castText } from "./active-model";
import { permitScalars, railsParams } from "./rails-params";
import type { SignedIn } from "./authentication";
import { json } from "./respond";

// The app's single color scheme. The iOS and Mac apps still read a theme (User::API_THEME).
export const API_THEME = "synthwave";

// ProfileController#show, through ProfileSerializer: the identifier, then the fields by name.
export async function showProfile(c: Context<SignedIn>): Promise<Response> {
  const user = c.get("user");
  const owned = (table: string) => `(SELECT COUNT(*) FROM "${table}" WHERE "${table}"."user_id" = ${literal(user.id)})`;
  const stats = await c.env.DB.prepare(
    `SELECT ${owned("artists")} AS artists_count, ${owned("albums")} AS albums_count,
            ${owned("tracks")} AS tracks_count, ${owned("playlists")} AS playlists_count`,
  ).first();

  return json({
    id: user.id,
    created_at: iso8601Millis(user.createdAt),
    email_address: user.emailAddress,
    name: user.name,
    stats,
    theme: API_THEME,
  });
}

// ProfileController#update: current_user.update(params.permit(:name)), then the profile. A name that
// is no scalar is dropped, and an unchanged one writes nothing. The user has no validation a name can
// fail.
export async function updateProfile(c: Context<SignedIn>): Promise<Response> {
  const { name } = permitScalars(await railsParams(c), ["name"]);
  const user = c.get("user");
  const value = name === undefined ? user.name : castText(name);
  if (value !== user.name) {
    await c.env.DB.prepare(`UPDATE "users" SET "name" = ?, "updated_at" = ? WHERE "users"."id" = ?`)
      .bind(value, railsTimestamp(new Date()), user.id)
      .run();
    c.set("user", { ...user, name: value });
  }
  return showProfile(c);
}
