# Draws an ErrorPage in the error layout, as HTML whatever format the request
# asked for: an error answers in HTML (ExceptionsApp sends JSON and XML
# elsewhere).
module RendersErrorPage
  private

  def render_error_page(page)
    render "errors/show", layout: "error", locals: {page:}, status: page.status, formats: [:html], content_type: "text/html"
  end
end
