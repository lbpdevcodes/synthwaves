# What an error page says (ErrorsController). 400, 404, 422 and 500 keep the
# stock Rails words; any other status gets its reason phrase and the 500
# page's words. links_home is false where the home page would only send the
# visitor back here (a browser allow_browser turns away).
ErrorPage = Data.define(:status, :title, :message, :links_home)

class ErrorPage
  OWNER_HINT = "If you run this server, its log has the details.".freeze

  WORDS = {
    400 => ["Bad request", "The server cannot process the request due to a client error. Please check the request and try again."],
    404 => ["Page not found", "The page you were looking for doesn't exist. You may have mistyped the address or the page may have moved."],
    422 => ["Change rejected", "The change you wanted was rejected. Maybe you tried to change something you didn't have access to."],
    500 => ["Something went wrong", "We're sorry, but something went wrong."]
  }.freeze

  UNSUPPORTED_BROWSER = new(status: 406, title: "Your browser is not supported", message: "Please upgrade your browser to continue.", links_home: false)

  def self.for(status)
    title, message = WORDS.fetch(status) { [Rack::Utils::HTTP_STATUS_CODES.fetch(status), WORDS[500].last] }
    new(status:, title:, message: "#{message} #{OWNER_HINT}", links_home: true)
  end
end
