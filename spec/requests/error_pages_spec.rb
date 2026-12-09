require "rails_helper"

RSpec.describe "Error pages", type: :request do
  # Production's settings: no debug page, and every exception reaches the
  # exceptions app, not only the ones Rails maps to a status.
  around do |example|
    env_config = Rails.application.env_config
    saved = env_config.slice("action_dispatch.show_detailed_exceptions", "action_dispatch.show_exceptions")
    env_config["action_dispatch.show_detailed_exceptions"] = false
    env_config["action_dispatch.show_exceptions"] = :all
    example.run
  ensure
    env_config.merge!(saved)
  end

  # The error page as ExceptionsApp draws it, for a status ShowExceptions
  # hands over as the path
  def error_page_for(status)
    env = Rails.application.env_config.merge(Rack::MockRequest.env_for("/#{status}", "HTTP_ACCEPT" => "text/html", "HTTP_USER_AGENT" => current_chrome))
    status, headers, body = ExceptionsApp.new.call(env)
    [status, headers, body.each.to_a.join]
  end

  def current_chrome = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

  it "answers a missing page with the scheme's 404 page, without asking for a sign-in" do
    get "/no-such-page"

    expect(response).to have_http_status(:not_found)
    expect(response.body).to include("Page not found", "bg-surface", "text-on-primary")
  end

  it "answers a JSON request with Rails' own error body" do
    get "/no-such-page", headers: {"Accept" => "application/json"}

    expect(response).to have_http_status(:not_found)
    expect(response.media_type).to eq("application/json")
    expect(response.body).to eq({status: 404, error: "Not Found"}.to_json)
  end

  it "answers a request for another format with the 404 page" do
    get "/no-such-page", headers: {"Accept" => "audio/mpeg"}

    expect(response).to have_http_status(:not_found)
    expect(response.media_type).to eq("text/html")
    expect(response.body).to include("Page not found")
  end

  it "draws a 500 in the scheme" do
    status, headers, body = error_page_for(500)

    expect(status).to eq(500)
    expect(headers[Rack::CONTENT_TYPE]).to start_with("text/html")
    expect(body).to include("Something went wrong", "bg-surface")
  end

  it "answers an exception in a page with the 500 page" do
    allow_any_instance_of(Static::LandingController).to receive(:resume_session).and_raise(RuntimeError, "the landing page broke")

    get "/", headers: {"User-Agent" => current_chrome}

    expect(response).to have_http_status(:internal_server_error)
    expect(response.body).to include("Something went wrong", "bg-surface")
  end

  it "draws the page without touching the database, so a database outage can't break it" do
    expect(queries_during { error_page_for(500) }).to eq(0)
  end

  it "draws a 422 in the scheme" do
    status, _headers, body = error_page_for(422)

    expect(status).to eq(422)
    expect(body).to include("The change you wanted was rejected", "bg-surface")
  end

  it "names a status without words of its own by its reason phrase" do
    status, _headers, body = error_page_for(405)

    expect(status).to eq(405)
    expect(body).to include("Method Not Allowed", "bg-surface")
  end

  it "turns an old browser away with the scheme's page" do
    get "/", headers: {"User-Agent" => "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/100.0.4896.127 Safari/537.36"}

    expect(response).to have_http_status(:not_acceptable)
    expect(response.body).to include("Your browser is not supported", "bg-surface")
  end

  it "offers an old browser no way back to a page that would turn it away again" do
    get "/", headers: {"User-Agent" => "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/100.0.4896.127 Safari/537.36"}

    expect(response.body).not_to include('href="/"')
  end

  it "still answers 500 when the error page itself breaks" do
    allow(ErrorPage).to receive(:for).and_raise(RuntimeError, "the error page broke")

    expect { get "/no-such-page" }.to output(/the error page broke/).to_stderr
    expect(response).to have_http_status(:internal_server_error)
    expect(response.body).to start_with("500 Internal Server Error")
  end
end
