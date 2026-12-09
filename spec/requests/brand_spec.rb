require "rails_helper"

# Every page wears the one color scheme (app/assets/tailwind/scheme.css): no
# theme to switch, the scheme's fonts, and its chrome color for the browser.
RSpec.describe "Brand", type: :request do
  shared_examples "a page in the one palette" do
    let(:page) { Nokogiri::HTML(response.body) }

    it "names no theme" do
      expect(page.at("html")["data-theme"]).to be_nil
    end

    it "loads the scheme's fonts, and no others" do
      fonts = page.css("link[rel=stylesheet]").map { |link| link["href"] }.grep(/fonts\.googleapis\.com/)
      expect(fonts).to contain_exactly(BrandHelper::FONT_URL)
    end

    it "colors the browser chrome with the scheme's --brand-chrome" do
      chrome = DesignSystem::SchemeTokens.load.value("--brand-chrome")
      expect(page.at("meta[name=theme-color]")["content"]).to eq(chrome)
    end

    it "sets ink copy on the canvas" do
      expect(page.at("body")["class"].split).to include("bg-canvas", "text-ink")
    end

    it "lays the scheme's backdrop behind the page" do
      expect(page.at("body")["class"].split).to include("app-backdrop")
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
