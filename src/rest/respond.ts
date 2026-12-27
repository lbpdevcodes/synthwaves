// render json: as this app's Rails answers. Under load_defaults 8.1+ it escapes neither HTML
// characters nor U+2028/U+2029, so JSON.stringify writes the same text.
export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8" } });

export const unauthorized = () => json({ error: "Unauthorized" }, 401);
