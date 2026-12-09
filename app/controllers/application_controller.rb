class ApplicationController < ActionController::Base
  include Authentication
  include TurboNativeHelper
  include Pagy::Method
  include Orderable
  include RendersErrorPage

  # Only allow modern browsers supporting webp images, web push, badges, import maps, CSS nesting, and CSS :has.
  # Rails' own block renders public/406-unsupported-browser.html, which is gone.
  allow_browser versions: :modern, block: -> { render_error_page(ErrorPage::UNSUPPORTED_BROWSER) }

  # Changes to the importmap will invalidate the etag for HTML responses
  stale_when_importmap_changes
end
