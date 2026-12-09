require "rails_helper"

# The frame the application layout draws around every page: the sidebar on a
# large screen, the top bar and bottom tab bar on a phone, and the player. The
# native apps draw their own, so they get none of it.
RSpec.describe "App shell", type: :request do
  let(:user) { create(:user) }
  let(:native_agent) { {"User-Agent" => "SynthwavesFM/1.0 Turbo Native iOS"} }

  def page = Nokogiri::HTML(response.body)

  context "when signed in" do
    before { login_user(user) }

    it "draws the sidebar, the tab bar and the player" do
      get library_path

      expect(page.at_css("aside.app-sidebar")).to be_present
      expect(page.at_css("nav.bottom-tab-bar")).to be_present
      expect(page.at_css("#player-bar")).to be_present
    end

    it "sets the page inside the main column beside the sidebar" do
      get library_path

      expect(page.at_css(".app-main > main")).to be_present
    end

    it "lists the user's playlists in the sidebar, by name" do
      create(:playlist, user: user, name: "Road Trip")
      create(:playlist, user: user, name: "Focus")

      get library_path

      expect(page.css("aside.app-sidebar [data-sidebar-playlists] a").map { |a| a.text.strip }).to eq(["Focus", "Road Trip"])
    end

    it "marks the sidebar item for the page, query included" do
      get tv_path(tab: "podcasts")

      expect(page.css("aside.app-sidebar a[aria-current=page]").map { |a| a.text.strip }).to eq(["Podcasts"])
    end

    it "keeps the phone's top bar to the logo and the account menu" do
      get library_path

      top_bar = page.at_css("nav.phone-top-bar")
      expect(top_bar).to be_present
      expect(top_bar.at_css("[data-controller~=global-search]")).to be_nil
    end

    context "in a native app" do
      it "draws no sidebar, top bar, tab bar or player" do
        get library_path, headers: native_agent

        expect(page.at_css("aside.app-sidebar")).to be_nil
        expect(page.at_css("nav.phone-top-bar")).to be_nil
        expect(page.at_css("nav.bottom-tab-bar")).to be_nil
        expect(page.at_css("#player-bar")).to be_nil
      end

      it "still draws the page" do
        get library_path, headers: native_agent

        expect(page.at_css("main")).to be_present
      end
    end
  end

  context "when signed out" do
    it "offers Log in, and no sidebar or tab bar" do
      get new_session_path

      expect(page.css("a").map { |a| a.text.strip }).to include("Log in")
      expect(page.at_css("aside.app-sidebar")).to be_nil
      expect(page.at_css("nav.bottom-tab-bar")).to be_nil
    end
  end
end
