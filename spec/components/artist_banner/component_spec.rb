require "rails_helper"

RSpec.describe ArtistBanner::Component, type: :component do
  include ViewComponent::TestHelpers

  let(:artist) { create(:artist, name: "Kavinsky") }

  def render_banner(cover: nil, &block)
    render_inline(described_class.new(artist: artist, cover: cover), &block || proc {})
  end

  def banner(html) = html.at_css("[data-artist-banner]")

  it "names the artist" do
    expect(render_banner.at_css("[data-artist-banner] h1").text.strip).to eq("Kavinsky")
  end

  it "plays and shuffles the artist's songs from the pills" do
    html = render_banner

    expect(html.at_css("button[data-action='play-all#playAll']")["aria-label"]).to eq("Play Kavinsky")
    expect(html.at_css("button[data-action='play-all#shufflePlay']").text.strip).to eq("Shuffle")
  end

  it "spreads the artist's cover behind the name, blurred and faded into night" do
    album = create(:album, :with_cover_image, artist: artist)
    html = render_banner(cover: album.cover_image)

    expect(html.at_css("[data-banner-art] img")["class"].split).to include("blur-2xl", "object-cover")
    expect(html.at_css("[data-banner-art] .hero-fade")).to be_present
  end

  it "is a plain band when the artist has no cover" do
    html = render_banner

    expect(html.at_css("[data-banner-art] img")).to be_nil
    expect(banner(html)["class"].split).to include("bg-raised")
  end

  it "leads back to Artists on a scrim, since it sits over the picture" do
    back = render_banner.at_css("a[href='/artists']")

    expect(back.text.strip).to eq("Artists")
    expect(back["class"].split).to include("bg-media/60", "text-on-media")
  end

  it "puts the page's actions, then a More menu named for the artist, after the pills" do
    html = render_banner do |banner|
      banner.with_actions { "<button id='favorite'></button>".html_safe }
      banner.with_menu { "<a id='edit' href='/edit'>Edit</a>".html_safe }
    end

    expect(html.css("[data-banner-actions] button").map { |b| b["id"] || b["data-action"] }.first(3)).to eq(["play-all#playAll", "play-all#shufflePlay", "favorite"])
    expect(html.at_css("button[aria-label='More options for Kavinsky']")).to be_present
    expect(html.at_css("[data-dropdown-target='menu'] #edit")).to be_present
  end
end
