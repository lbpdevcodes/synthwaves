require "rails_helper"

RSpec.describe "Playlist menus", type: :request do
  let(:user) { create(:user) }
  let(:track) { create(:track, user: user) }

  before { login_user(user) }

  describe "GET /tracks/:track_id/playlist_menu" do
    it "offers each of the user's playlists, by name, to add the track to" do
      road_trip = create(:playlist, user: user, name: "Road Trip")

      get track_playlist_menu_path(track)

      item = menu.at_css("[data-playlist-menu-target='item'][data-playlist-name='Road Trip']")
      form = item.at_css("form[action='#{playlist_tracks_path(road_trip)}']")
      expect(form.at_css("input[name='track_id'][value='#{track.id}']")).to be_present
    end

    it "lists the playlists by name" do
      create(:playlist, user: user, name: "Zydeco")
      create(:playlist, user: user, name: "Ambient")

      get track_playlist_menu_path(track)

      expect(menu.css("[data-playlist-name]").map { it["data-playlist-name"] }).to eq(%w[Ambient Zydeco])
    end

    it "leaves out other users' playlists" do
      create(:playlist, name: "Someone Else's")

      get track_playlist_menu_path(track)

      expect(menu.text).not_to include("Someone Else's")
    end

    it "searches the playlists with a box" do
      create(:playlist, user: user)

      get track_playlist_menu_path(track)

      expect(menu.at_css("input[data-playlist-menu-target='input']")).to be_present
    end

    it "says so when the user has no playlists yet" do
      get track_playlist_menu_path(track)

      expect(menu.text).to include("No playlists yet")
    end

    it "offers to make a new playlist holding the track, even with no playlists yet" do
      get track_playlist_menu_path(track)

      form = menu.at_css("form[action='#{playlists_path}']")
      expect(form.at_css("input[type='hidden'][name='track_ids[]'][value='#{track.id}']")).to be_present
      expect(form.at_css("input[name='playlist[name]'][required]")).to be_present
    end

    it "does not open another user's track" do
      get track_playlist_menu_path(create(:track))

      expect(response).to have_http_status(:not_found)
    end
  end

  def menu
    Nokogiri::HTML(response.body).at_css("turbo-frame##{ActionView::RecordIdentifier.dom_id(track, :playlist_menu)}")
  end
end
