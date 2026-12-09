require "rails_helper"

RSpec.describe Sidebar::Component, type: :component do
  include ViewComponent::TestHelpers

  let(:user) { create(:user, name: "Leo") }

  def render_sidebar(current_path: "/library", playlists: [], as: user)
    render_inline(described_class.new(current_path: current_path, user: as, playlists: playlists))
  end

  def link_named(html, text) = html.css("a").find { |a| a.text.strip == text }

  it "is the app's main navigation landmark" do
    expect(render_sidebar.at_css("aside.app-sidebar nav[aria-label='Main']")).to be_present
  end

  {
    "Home" => "/library",
    "Radio" => "/internet-radio",
    "Recently Added" => "/smart-playlists/recently_added",
    "Artists" => "/artists",
    "Albums" => "/albums",
    "Songs" => "/tracks",
    "Podcasts" => "/tv?tab=podcasts",
    "Favorites" => "/smart-playlists/favorites",
    "Smart Playlists" => "/smart-playlists",
    "All Playlists" => "/playlists",
    "Videos" => "/tv",
    "Stats" => "/stats"
  }.each do |label, path|
    it "links #{label} to #{path}" do
      expect(link_named(render_sidebar, label)&.[]("href")).to eq(path)
    end
  end

  it "links the Library heading to the library overview" do
    expect(link_named(render_sidebar, "Library")&.[]("href")).to eq("/music")
  end

  it "lists the user's playlists in the order given" do
    road_trip = create(:playlist, user: user, name: "Road Trip")
    focus = create(:playlist, user: user, name: "Focus")

    html = render_sidebar(playlists: [focus, road_trip])

    links = html.css("[data-sidebar-playlists] a")
    expect(links.map { |a| a.text.strip }).to eq(["Focus", "Road Trip"])
    expect(links.map { |a| a["href"] }).to eq(["/playlists/#{focus.id}", "/playlists/#{road_trip.id}"])
  end

  it "marks the current page's item, and only that one" do
    current = render_sidebar(current_path: "/albums/3").css("a[aria-current=page]")

    expect(current.map { |a| a.text.strip }).to eq(["Albums"])
    expect(current.first["class"]).to include("text-primary-strong")
  end

  it "leaves the other items unmarked" do
    expect(link_named(render_sidebar(current_path: "/albums/3"), "Artists")["class"]).to include("text-muted")
  end

  it "marks a playlist, not All Playlists, on that playlist's page" do
    road_trip = create(:playlist, user: user, name: "Road Trip")

    html = render_sidebar(current_path: "/playlists/#{road_trip.id}", playlists: [road_trip])

    expect(html.css("a[aria-current=page]").map { |a| a.text.strip }).to eq(["Road Trip"])
  end

  it "marks the Library heading on the library overview" do
    expect(render_sidebar(current_path: "/music").css("a[aria-current=page]").map { |a| a.text.strip }).to eq(["Library"])
  end

  it "makes a new playlist in the modal" do
    link = render_sidebar.at_css("a[href='/playlists/new']")

    expect(link["data-turbo-frame"]).to eq("modal")
    expect(link["aria-label"]).to eq("New playlist")
  end

  describe "search" do
    it "searches as the user types, into the navbar's results frame" do
      search = render_sidebar.at_css("[data-controller='global-search']")

      expect(search["data-global-search-url-value"]).to eq("/search/dropdown")
      expect(search.at_css("input[data-global-search-target='input']")).to be_present
      expect(search.at_css("turbo-frame#navbar-search-results")).to be_present
    end
  end

  describe "account menu" do
    def menu(html) = html.at_css("[data-sidebar-account] [data-dropdown-target='menu']")

    it "names the user" do
      expect(render_sidebar.at_css("[data-sidebar-account]").text).to include("Leo")
    end

    it "opens upward, from the foot of the sidebar" do
      expect(menu(render_sidebar)["class"].split).to include("bottom-full")
    end

    it "holds Profile and Downloads" do
      hrefs = menu(render_sidebar).css("a").map { |a| a["href"] }

      expect(hrefs).to include("/profile", "/downloads")
    end

    it "signs out" do
      form = menu(render_sidebar).at_css("form[action='/session']")

      expect(form.at_css("input[name='_method'][value='delete']")).to be_present
      expect(form.text).to include("Sign out")
    end

    it "keeps the admin links from everyone but admins" do
      expect(menu(render_sidebar).css("a").map { |a| a["href"] }).not_to include("/admin")
    end

    it "gives admins their links" do
      admin = create(:user, admin: true)

      hrefs = menu(render_sidebar(as: admin)).css("a").map { |a| a["href"] }

      expect(hrefs).to include("/admin", "/admin/jobs", "/admin/flipper", "/admin/maintenance_tasks")
    end
  end
end
