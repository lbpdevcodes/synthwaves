require "rails_helper"

# Every page wears the one Vice City palette in daylight: no theme to switch,
# one pair of fonts, the sky for the browser's own chrome, and no night
# devices on the page itself.
RSpec.describe "Brand", type: :request do
  shared_examples "a page in the one palette" do
    let(:page) { Nokogiri::HTML(response.body) }

    it "names no theme" do
      expect(page.at("html")["data-theme"]).to be_nil
    end

    it "loads Big Shoulders Display and Inter" do
      fonts = page.css("link[rel=stylesheet]").map { |link| link["href"] }.grep(/fonts\.googleapis\.com/)
      expect(fonts).to contain_exactly(a_string_including("family=Big+Shoulders+Display", "family=Inter"))
    end

    it "colors the browser chrome the pale sky at the top of the page" do
      expect(page.at("meta[name=theme-color]")["content"]).to eq("#E8F6FF")
    end

    it "sets ink copy on a light page, with no night backdrop or scanlines" do
      body = page.at("body")["class"].split
      expect(body).to include("text-ink")
      expect(body).not_to include("bg-gray-900", "synthwave-bg", "scanlines", "text-white")
    end
  end

  describe "the landing layout" do
    before { get root_path }

    it_behaves_like "a page in the one palette"
  end

  describe "the app layout" do
    before do
      login_user(create(:user))
      get music_path
    end

    it_behaves_like "a page in the one palette"
  end
end
