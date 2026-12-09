require "rails_helper"

RSpec.describe BottomTabBar::Component, type: :component do
  include ViewComponent::TestHelpers

  let(:user) { create(:user) }

  def render_component(current_path: "/music")
    render_inline(described_class.new(current_path: current_path, user: user))
  end

  def current_tabs(current_path)
    render_component(current_path: current_path).css("a[aria-current=page]").map { |a| a.text.strip }
  end

  describe "tabs" do
    it "offers Home, Search, Library and Watch, in that order" do
      links = render_component.css("a")

      expect(links.map { |a| a.text.strip }).to eq(%w[Home Search Library Watch])
      expect(links.map { |a| a["href"] }).to eq(%w[/library /search /music /tv])
    end
  end

  describe "the current tab" do
    it "is Home on /library" do
      expect(current_tabs("/library")).to eq(["Home"])
    end

    it "is Search on a search" do
      expect(current_tabs("/search?q=neon")).to eq(["Search"])
    end

    %w[/music /artists/1 /albums/5 /tracks /playlists/3 /smart-playlists/favorites /favorites
      /internet-radio /external_streams /podcasts/2 /play_histories /downloads].each do |path|
      it "is Library on #{path}" do
        expect(current_tabs(path)).to eq(["Library"])
      end
    end

    it "is Library on the podcasts, which sit under TV" do
      expect(current_tabs("/tv?tab=podcasts")).to eq(["Library"])
    end

    %w[/tv /videos/4 /folders/9].each do |path|
      it "is Watch on #{path}" do
        expect(current_tabs(path)).to eq(["Watch"])
      end
    end

    it "is none on an unrelated page" do
      expect(current_tabs("/profile")).to be_empty
    end

    it "wears primary-strong, and the others muted" do
      html = render_component(current_path: "/library")

      expect(html.at_css("a[href='/library']")["class"]).to include("text-primary-strong")
      expect(html.at_css("a[href='/tv']")["class"]).to include("text-muted")
    end
  end

  describe "structure" do
    it "sits fixed along the bottom edge, under the mini player" do
      classes = render_component.at_css("nav")["class"].split

      expect(classes).to include("fixed", "bottom-0")
    end

    it "has a bottom-tab-bar hook class, which shows it wherever the sidebar is hidden" do
      expect(render_component.at_css("nav")["class"]).to include("bottom-tab-bar")
    end

    it "names itself for screen readers" do
      expect(render_component.at_css("nav")["aria-label"]).to eq("Tabs")
    end
  end
end
