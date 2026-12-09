# config.exceptions_app. Rails' own PublicExceptions still answers a JSON or
# XML request with its {status, error} body. With no static page in public/
# it passes every other request on, and those get the error page drawn in
# the color scheme (ErrorsController). If that page raises, Rails answers
# with its plain-text 500.
class ExceptionsApp
  def initialize(formats: ActionDispatch::PublicExceptions.new(Rails.public_path), page: ErrorsController.action(:show))
    @formats = formats
    @page = page
  end

  def call(env)
    response = formats.call(env)
    passed_on?(response) ? page.call(env) : response
  end

  private

  attr_reader :formats, :page

  def passed_on?(response) = response[1][ActionDispatch::Constants::X_CASCADE] == "pass"
end
