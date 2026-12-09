# The error page for ExceptionsApp, which hands over the status as the path
# ("/404"). It inherits ActionController::Base, not ApplicationController:
# an error page asks for no sign-in, and it runs above the cookie and session
# middleware, so it reads neither.
class ErrorsController < ActionController::Base
  include RendersErrorPage

  def show
    render_error_page ErrorPage.for(request.path_info.delete_prefix("/").to_i)
  end
end
