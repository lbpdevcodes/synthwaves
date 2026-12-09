require "rails_helper"

RSpec.describe CollectionHero::Component, type: :component do
  include ViewComponent::TestHelpers

  def render_hero(**options, &block)
    block ||= ->(hero) { hero.with_art { "<img id='cover'>".html_safe } }
    render_inline(described_class.new(title: "OutRun", eyebrow: "Album", **options), &block)
  end

  def button(html, action) = html.at_css("button[data-action='#{action}']")

  it "titles the page under its eyebrow" do
    html = render_hero

    expect(html.at_css("h1").text.strip).to eq("OutRun")
    expect(html.at_css("[data-collection-eyebrow]").text.strip).to eq("Album")
  end

  it "shows the collection's art" do
    expect(render_hero.at_css("[data-collection-art] #cover")).to be_present
  end

  it "frames the art in a circle when asked, as for an artist" do
    expect(render_hero(round: true).at_css("[data-collection-art]")["class"].split).to include("rounded-full")
  end

  it "frames the art square otherwise" do
    expect(render_hero.at_css("[data-collection-art]")["class"].split).not_to include("rounded-full")
  end

  it "joins the meta line with middots" do
    expect(render_hero(meta: ["Kavinsky", "2013", "13 songs"]).at_css("[data-collection-meta]").text.strip).to eq("Kavinsky · 2013 · 13 songs")
  end

  it "leaves the meta line out when there is none" do
    expect(render_hero.at_css("[data-collection-meta]")).to be_nil
  end

  it "plays the page's songs as its main action" do
    play = button(render_hero, "play-all#playAll")

    expect(play["aria-label"]).to eq("Play OutRun")
    expect(play["class"].split).to include("bg-primary", "text-on-primary")
  end

  it "shuffles the page's songs as a secondary action" do
    shuffle = button(render_hero, "play-all#shufflePlay")

    expect(shuffle["aria-label"]).to eq("Shuffle OutRun")
    expect(shuffle["class"].split).not_to include("bg-primary")
  end

  it "is never a song row itself, so Play queues only the songs" do
    expect(render_hero.at_css("[data-controller~='song-row']")).to be_nil
  end

  it "puts the page's own actions after Play and Shuffle" do
    html = render_hero do |hero|
      hero.with_art { "" }
      hero.with_actions { "<button id='favorite'></button>".html_safe }
    end

    ids = html.css("[data-collection-actions] button").map { |b| b["id"] || b["data-action"] }
    expect(ids).to eq(["play-all#playAll", "play-all#shufflePlay", "favorite"])
  end

  it "gathers the page's other actions in a More menu named for the collection" do
    html = render_hero do |hero|
      hero.with_art { "" }
      hero.with_menu { "<a id='edit' href='/edit'>Edit</a>".html_safe }
    end

    menu = html.at_css("[data-controller~='dropdown']")
    expect(menu.at_css("button[aria-label='More options for OutRun']")).to be_present
    expect(menu.at_css("[data-dropdown-target='menu'] #edit")).to be_present
  end

  it "has no More menu unless given one" do
    expect(render_hero.at_css("[data-controller~='dropdown']")).to be_nil
  end
end
