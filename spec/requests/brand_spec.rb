require "rails_helper"

# Every page wears the one Vice City palette: no theme to switch, one pair
# of fonts, and the night color for the browser's own chrome.
RSpec.describe "Brand", type: :request do
  shared_examples "a page in the one palette" do
    let(:page) { Nokogiri::HTML(response.body) }

    it "names no theme" do
      expect(page.at("html")["data-theme"]).to be_nil
    end

    it "loads Orbitron and Inter" do
      fonts = page.css("link[rel=stylesheet]").map { |link| link["href"] }.grep(/fonts\.googleapis\.com/)
      expect(fonts).to contain_exactly(a_string_including("family=Orbitron", "family=Inter"))
    end

    it "colors the browser chrome night" do
      expect(page.at("meta[name=theme-color]")["content"]).to eq("#1a1033")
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
