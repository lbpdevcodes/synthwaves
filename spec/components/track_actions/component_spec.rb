require "rails_helper"

RSpec.describe TrackActions::Component, type: :component do
  include ViewComponent::TestHelpers
  include Rails.application.routes.url_helpers

  let(:user) { create(:user) }
  let(:track) { create(:track, user: user) }

  before { Current.session = user.sessions.create!(user_agent: "rspec", ip_address: "127.0.0.1") }
  after { Current.reset }

  def render_actions(favorited: false, for_track: track)
    render_inline(described_class.new(track: for_track, favorited: favorited))
  end

  it "links to the download when the track has audio" do
    expect(render_actions.at_css("a[href='#{download_track_path(track)}']")).to be_present
  end

  it "omits the download when the track has no audio" do
    youtube_track = create(:track, :youtube, user: user)
    expect(render_actions(for_track: youtube_track).at_css("a[href='#{download_track_path(youtube_track)}']")).to be_nil
  end

  it "offers to un-favorite a favorited track" do
    favorite = create(:favorite, user: user, favorable: track)
    form = render_actions(favorited: true).at_css("form[action='#{favorite_path(favorite)}']")
    expect(form.at_css("input[name='_method'][value='delete']")).to be_present
  end

  it "offers to favorite a track that is not a favorite" do
    form = render_actions.at_css("form[method='post'][action^='#{favorites_path}?']")
    expect(form["action"]).to include("favorable_type=Track", "favorable_id=#{track.id}")
  end

  it "opens the track's edit form in the modal" do
    link = render_actions.at_css("a[href='#{edit_track_path(track)}']")
    expect(link["data-turbo-frame"]).to eq("modal")
  end

  it "offers to add the track to a playlist" do
    expect(render_actions.at_css("button[title='Add to playlist']")).to be_present
  end

  it "leaves the playlists out of the row until its menu opens" do
    playlist = create(:playlist, user: user)
    actions = render_actions

    expect(actions.at_css("form[action='#{playlist_tracks_path(playlist)}']")).to be_nil
    expect(actions.at_css("turbo-frame[data-src='#{track_playlist_menu_path(track)}']:not([src])")).to be_present
  end

  it "sends a choice from the menu to the whole page" do
    expect(render_actions.at_css("turbo-frame[data-src]")["target"]).to eq("_top")
  end

  describe "the More menu" do
    def menu = render_actions.css("[data-controller~='dropdown']").find { |d| d.at_css("button[aria-label='More options for #{track.title}']") }

    it "names the track it acts on" do
      expect(menu).to be_present
    end

    it "adds the track to the queue, through the row it sits in" do
      button = menu.css("button").find { |b| b.text.strip == "Add to queue" }

      expect(button["data-action"].split).to include("song-row#addToQueue", "dropdown#hide")
    end

    it "goes to the track's album and artist, out of any frame" do
      links = menu.css("a[data-turbo-frame='_top']").to_h { |a| [a.text.strip, a["href"]] }

      expect(links).to include("Go to album" => album_path(track.album), "Go to artist" => artist_path(track.artist))
    end

    it "holds the download and the edit" do
      hrefs = menu.css("a").map { |a| a["href"] }

      expect(hrefs).to include(download_track_path(track), edit_track_path(track))
    end

    it "takes the page's own items, such as removing the track from a playlist" do
      html = render_inline(described_class.new(track: track, favorited: false)) do |actions|
        actions.with_menu_item { "<button id='remove'>Remove from this playlist</button>".html_safe }
      end

      expect(html.at_css("[data-dropdown-target='menu'] #remove")).to be_present
    end
  end
end
