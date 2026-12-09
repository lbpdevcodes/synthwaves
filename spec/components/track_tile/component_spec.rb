require "rails_helper"

RSpec.describe TrackTile::Component, type: :component do
  include ViewComponent::TestHelpers
  include Rails.application.routes.url_helpers

  let(:album) { create(:album, :with_cover_image, title: "OutRun", year: 2013) }
  let(:track) { create(:track, title: "Nightcall", album: album, artist: album.artist, duration: 258) }

  def render_tile(&block) = render_inline(described_class.new(track: track), &block || proc {})

  def tile(html) = html.at_css("[data-controller~='song-row']")

  it "plays from itself when tapped" do
    expect(tile(render_tile)["data-action"]).to include("click->song-row#playFromRow")
  end

  it "carries what the player shows: title, album, duration and cover" do
    data = tile(render_tile)

    expect(data["data-song-row-title-value"]).to eq("Nightcall")
    expect(data["data-song-row-album-title-value"]).to eq("OutRun")
    expect(data["data-song-row-duration-value"]).to eq("258")
    expect(data["data-song-row-cover-url-value"]).to be_present
  end

  it "shows the album's cover by the title" do
    expect(render_tile.at_css("[data-track-art] img")).to be_present
  end

  it "links the title to the song" do
    expect(render_tile.at_css("a[href='#{track_path(track)}']").text.strip).to eq("Nightcall")
  end

  it "names the album and its year under the title, as Apple's Top Songs do" do
    expect(render_tile.at_css("[data-track-subtitle]").text.squish).to eq("OutRun · 2013")
  end

  it "ends with the page's actions" do
    html = render_tile { |tile| tile.with_trailing { "<button id='more'></button>".html_safe } }

    expect(html.at_css("[data-controller~='song-row'] #more")).to be_present
  end
end
