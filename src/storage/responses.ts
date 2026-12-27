// As Rails answers them: a redirect with an empty body typed as HTML, and head :not_found.
export const redirect = (location: string, headers: Record<string, string> = {}) =>
  new Response(null, {
    status: 302,
    headers: { location, "content-type": "text/html; charset=utf-8", ...headers },
  });

export const notFound = () => new Response(null, { status: 404, headers: { "content-type": "text/html" } });
