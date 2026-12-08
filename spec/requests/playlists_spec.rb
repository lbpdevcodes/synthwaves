require "rails_helper"

RSpec.describe "Playlists", type: :request do
  let(:user) { create(:user) }

  before { login_user(user) }

  describe "GET /playlists" do
    it "returns success" do
      get playlists_path
      expect(response).to have_http_status(:ok)
    end

    it "filters playlists by search query" do
      create(:playlist, user: user, name: "Chill Vibes")
      create(:playlist, user: user, name: "Rock Anthems")

      get playlists_path, params: {q: "Chill"}

      expect(response.body).to include("Chill Vibes")
      expect(response.body).not_to include("Rock Anthems")
    end

    it "sorts playlists by recently added (newest first) by default" do
      create(:playlist, user: user, name: "Older Playlist", created_at: 2.days.ago)
      create(:playlist, user: user, name: "Newer Playlist", created_at: 1.hour.ago)

      get playlists_path

      expect(response.body.index("Newer Playlist")).to be < response.body.index("Older Playlist")
    end

    it "sorts playlists by specified column and direction" do
      create(:playlist, user: user, name: "Old", created_at: 1.week.ago)
      create(:playlist, user: user, name: "New", created_at: 1.hour.ago)

      get playlists_path, params: {sort: "created_at", direction: "desc"}

      expect(response.body.index("New")).to be < response.body.index("Old")
    end

    it "paginates results" do
      get playlists_path
      expect(response).to have_http_status(:ok)
    end

    it "pins a Favorites card linking to the favorites playlist" do
      create_list(:track, 2, user: user).each { |track| create(:favorite, user: user, favorable: track) }

      get playlists_path

      card = Nokogiri::HTML(response.body).at_css("a[href='#{smart_playlist_path(:favorites)}']")
      expect(card).to be_present
      expect(card.text.squish).to include("Favorites 2 tracks")
    end

    it "renders playlists in a grid layout" do
      create(:playlist, user: user, name: "My Playlist")
      get playlists_path

      doc = Nokogiri::HTML(response.body)
      expect(doc.at_css(".collection-grid")).to be_present
    end

    it "does not show edit or delete buttons" do
      playlist = create(:playlist, user: user, name: "My Playlist")
      get playlists_path

      doc = Nokogiri::HTML(response.body)
      delete_form = doc.at_css("form[action='#{playlist_path(playlist)}'] input[name='_method'][value='delete']")
      expect(delete_form).not_to be_present
      expect(response.body).not_to include(edit_playlist_path(playlist))
    end

    it "renders album cover images for playlists with covers" do
      playlist = create(:playlist, user: user, name: "With Covers")
      album = create(:album)
      album.cover_image.attach(io: StringIO.new("fake"), filename: "cover.jpg", content_type: "image/jpeg")
      track = create(:track, album: album, artist: album.artist)
      create(:playlist_track, playlist: playlist, track: track, position: 1)

      get playlists_path

      doc = Nokogiri::HTML(response.body)
      card = doc.at_css(".collection-card")
      expect(card.at_css("img")).to be_present
    end

    it "renders placeholder for playlists without covers" do
      create(:playlist, user: user, name: "Empty")
      get playlists_path

      doc = Nokogiri::HTML(response.body)
      card = doc.at_css(".collection-card")
      expect(card.at_css("svg")).to be_present
      expect(card.at_css("img")).not_to be_present
    end

    it "displays track count from counter cache" do
      playlist = create(:playlist, user: user, name: "My Playlist")
      create(:playlist_track, playlist: playlist, track: create(:track), position: 1)
      playlist.reload

      get playlists_path

      expect(response.body).to include("1 track")
    end
  end

  describe "POST /playlists" do
    it "creates a playlist" do
      expect {
        post playlists_path, params: {playlist: {name: "My Playlist"}}
      }.to change(Playlist, :count).by(1)
      expect(response).to redirect_to(playlist_path(Playlist.last))
    end

    it "rejects blank name" do
      post playlists_path, params: {playlist: {name: ""}}
      expect(response).to have_http_status(:unprocessable_content)
    end

    it "creates a playlist and populates with tracks when track_ids present" do
      track1 = create(:track, user: user)
      track2 = create(:track, user: user)

      expect {
        post playlists_path, params: {playlist: {name: "Bulk Playlist"}, track_ids: [track1.id, track2.id]}
      }.to change(Playlist, :count).by(1)

      playlist = Playlist.last
      expect(playlist.name).to eq("Bulk Playlist")
      expect(playlist.tracks).to eq([track1, track2])
      expect(playlist.playlist_tracks.order(:position).pluck(:position)).to eq([1, 2])
    end

    it "leaves another user's tracks out of the new playlist" do
      mine = create(:track, user: user)
      theirs = create(:track)

      post playlists_path, params: {playlist: {name: "Mixed"}, track_ids: [mine.id, theirs.id]}

      expect(Playlist.last.tracks).to eq([mine])
    end

    it "creates a playlist without tracks when track_ids absent" do
      expect {
        post playlists_path, params: {playlist: {name: "Empty Playlist"}}
      }.to change(Playlist, :count).by(1)

      expect(Playlist.last.tracks).to be_empty
    end
  end

  describe "PATCH /playlists/:id" do
    let(:playlist) { create(:playlist, user: user) }

    it "updates the playlist" do
      patch playlist_path(playlist), params: {playlist: {name: "Updated"}}
      expect(playlist.reload.name).to eq("Updated")
    end
  end

  describe "GET /playlists/:id" do
    let(:playlist) { create(:playlist, user: user) }
    let(:track) { create(:track) }

    before do
      create(:playlist_track, playlist: playlist, track: track, position: 1)
      get playlist_path(playlist)
    end

    it "renders song-row controller on each track" do
      expect(response.body).to include('data-controller="song-row now-playing"')
    end

    it "renders play button with correct data-action" do
      expect(response.body).to include('data-action="song-row#play"')
    end

    it "offers to add each track to another playlist" do
      row = Nokogiri::HTML(response.body).at_css("[data-controller~=song-row]")
      expect(row.at_css("button[title='Add to playlist']")).to be_present
    end

    it "renders stream URL value" do
      expect(response.body).to include("data-song-row-stream-url-value")
    end

    it "renders track id value" do
      expect(response.body).to include("data-song-row-track-id-value=\"#{track.id}\"")
    end

    it "does not nest the play button inside a form" do
      doc = Nokogiri::HTML(response.body)
      play_button = doc.at_css('button[data-action="song-row#play"]')
      expect(play_button).to be_present
      expect(play_button.ancestors("form")).to be_empty
    end

    it "renders a copy track list button" do
      expect(response.body).to include("Copy track list")
    end

    it "keeps Play All as the single primary action" do
      doc = Nokogiri::HTML(response.body)
      expect(doc.at_css("[data-action='play-all#playAll']")).to be_present
      expect(doc.at_css("[data-action='play-all#shuffleAll']")).not_to be_present
    end

    it "offers Shuffle as a secondary button that saves a new order" do
      button = Nokogiri::HTML(response.body).at_css("form[action='#{shuffle_playlist_path(playlist)}'] button")

      expect(button.text.strip).to eq("Shuffle")
      expect(button["class"].split).to include("bg-raised")
      expect(button["class"].split).not_to include("bg-primary")
    end

    it "applies touch layout hooks" do
      doc = Nokogiri::HTML(response.body)
      expect(doc.at_css("meta[name='viewport']")["content"]).to include("viewport-fit=cover")
      expect(doc.at_css("body")["class"]).to include("page-pad")
      expect(doc.at_css("nav.bottom-tab-bar")).to be_present
    end

    it "groups management actions in an overflow menu" do
      doc = Nokogiri::HTML(response.body)
      menu = doc.css("[data-controller~='dropdown']").find { |d| d.text.include?("Rename") }
      expect(menu).to be_present
      expect(menu.text).to include("Download", "Copy track list", "Delete")
    end

    it "includes track info in clipboard data attribute" do
      doc = Nokogiri::HTML(response.body)
      clipboard_div = doc.at_css('[data-controller="clipboard"]')
      content = clipboard_div["data-clipboard-content-value"]

      expect(content).to include("#{track.artist.name} - #{track.title}")
    end

    it "displays track count and total duration" do
      track_with_duration = create(:track, duration: 245)
      create(:playlist_track, playlist: playlist, track: track_with_duration, position: 2)
      get playlist_path(playlist)

      expect(response.body).to include("2 tracks")
      expect(response.body).to include("7:05")
    end

    it "includes YouTube URL for YouTube tracks" do
      youtube_track = create(:track, youtube_video_id: "abc123")
      create(:playlist_track, playlist: playlist, track: youtube_track, position: 2)
      get playlist_path(playlist)

      doc = Nokogiri::HTML(response.body)
      clipboard_div = doc.at_css('[data-controller="clipboard"]')
      content = clipboard_div["data-clipboard-content-value"]

      expect(content).to include("https://youtube.com/watch?v=abc123")
    end

    it "renders search input inside a turbo frame" do
      doc = Nokogiri::HTML(response.body)
      frame = doc.at_css("turbo-frame#playlist-tracks")
      expect(frame).to be_present
      expect(frame.at_css('input[name="q"]')).to be_present
    end

    it "filters tracks by search query" do
      matching_track = create(:track, title: "Neon Sunset")
      other_track = create(:track, title: "Ocean Waves")
      create(:playlist_track, playlist: playlist, track: matching_track, position: 2)
      create(:playlist_track, playlist: playlist, track: other_track, position: 3)

      get playlist_path(playlist), params: {q: "Neon"}

      doc = Nokogiri::HTML(response.body)
      frame = doc.at_css("turbo-frame#playlist-tracks")
      expect(frame.text).to include("Neon Sunset")
      expect(frame.text).not_to include("Ocean Waves")
    end

    it "shows total track count in header regardless of search filter" do
      matching_track = create(:track, title: "Neon Sunset")
      other_track = create(:track, title: "Ocean Waves")
      create(:playlist_track, playlist: playlist, track: matching_track, position: 2)
      create(:playlist_track, playlist: playlist, track: other_track, position: 3)

      get playlist_path(playlist), params: {q: "Neon"}

      doc = Nokogiri::HTML(response.body)
      header = doc.at_css("h1").parent
      expect(header.text).to include("3 tracks")
    end

    it "paginates tracks when over 50" do
      52.times do |i|
        t = create(:track)
        create(:playlist_track, playlist: playlist, track: t, position: i + 2)
      end

      get playlist_path(playlist)

      doc = Nokogiri::HTML(response.body)
      track_rows = doc.css('[data-controller~="song-row"]')
      expect(track_rows.size).to eq(50)
      expect(doc.at_css(".pagy")).to be_present
    end

    it "shows empty state when search matches nothing" do
      get playlist_path(playlist), params: {q: "zzzznonexistent"}

      expect(response.body).to include("No tracks found")
    end
  end

  describe "POST /playlists/:id/merge" do
    let(:target) { create(:playlist, user: user) }
    let(:source) { create(:playlist, user: user) }

    before do
      create(:playlist_track, playlist: source, track: create(:track), position: 1)
    end

    it "merges source into target and redirects with notice" do
      post merge_playlist_path(target), params: {source_playlist_id: source.id}

      expect(response).to redirect_to(playlist_path(target))
      follow_redirect!
      expect(response.body).to include("Merged")
    end

    it "redirects with alert when source belongs to another user" do
      other_user = create(:user)
      other_playlist = create(:playlist, user: other_user)

      post merge_playlist_path(target), params: {source_playlist_id: other_playlist.id}

      expect(response).to redirect_to(playlist_path(target))
      follow_redirect!
      expect(response.body).to include("Source playlist not found")
    end

    it "redirects with alert when merging into itself" do
      post merge_playlist_path(target), params: {source_playlist_id: target.id}

      expect(response).to redirect_to(playlist_path(target))
      follow_redirect!
      expect(response.body).to include("Cannot merge a playlist into itself")
    end
    it "redirects with alert when source playlist does not exist" do
      post merge_playlist_path(target), params: {source_playlist_id: 0}

      expect(response).to redirect_to(playlist_path(target))
      follow_redirect!
      expect(response.body).to include("Source playlist not found")
    end
  end

  describe "POST /playlists/:id/shuffle" do
    let(:playlist) { create(:playlist, name: "Mix", user: user) }
    let(:tracks) { create_list(:track, 4, user: user) }
    let(:turbo) { {"Accept" => "text/vnd.turbo-stream.html, text/html"} }

    before { playlist.add_tracks(tracks) }

    def refresh_stream
      Nokogiri::HTML(response.body).at_css("turbo-stream[action='refresh']:not([request-id])")
    end

    it "saves a new order of the same tracks, numbered 1..N" do
      before_order = playlist.playlist_tracks.map(&:track)

      post shuffle_playlist_path(playlist), headers: turbo

      after = playlist.playlist_tracks.reload
      expect(after.map(&:track)).to match_array(tracks)
      expect(after.map(&:track)).not_to eq(before_order)
      expect(after.map(&:position)).to eq([1, 2, 3, 4])
    end

    it "refreshes the page in place and says it shuffled" do
      post shuffle_playlist_path(playlist), headers: turbo

      expect(refresh_stream).to be_present
      expect(flash[:notice]).to eq("Shuffled Mix.")
    end

    it "goes back to the playlist for a plain form post" do
      post shuffle_playlist_path(playlist)

      expect(response).to redirect_to(playlist_path(playlist))
      expect(flash[:notice]).to eq("Shuffled Mix.")
    end

    it "returns not found for another user's playlist" do
      foreign = create(:playlist)

      post shuffle_playlist_path(foreign), headers: turbo

      expect(response).to have_http_status(:not_found)
    end
  end

  describe "DELETE /playlists/:id" do
    let!(:playlist) { create(:playlist, user: user) }

    it "deletes the playlist" do
      expect {
        delete playlist_path(playlist)
      }.to change(Playlist, :count).by(-1)
    end
  end

  describe "reading a playlist page" do
    let(:playlist) { create(:playlist, user: user) }

    it "takes the same number of queries however many tracks the page shows" do
      add_track_with_cover
      one_track = queries_during { get playlist_path(playlist) }
      2.times { add_track_with_cover }
      three_tracks = queries_during { get playlist_path(playlist) }

      expect(three_tracks).to eq(one_track)
    end

    # A favorite on an album of its own with a cover, so each row has its own artist, album, cover and star to read.
    def add_track_with_cover
      album = create(:album, :with_cover_image, user: user)
      track = create(:track, user: user, album: album, artist: album.artist)
      create(:favorite, user: user, favorable: track)
      playlist.add_track(track)
    end

    def queries_during(&request)
      queries = 0
      counter = ->(*, payload) { queries += 1 unless payload[:cached] || payload[:name] == "SCHEMA" }
      ActiveSupport::Notifications.subscribed(counter, "sql.active_record", &request)
      queries
    end
  end
end

RSpec.describe "Playlists in the modal", type: :request do
  let(:user) { create(:user) }
  let(:playlist) { create(:playlist, name: "Mix", user: user) }
  let(:modal) { {"Turbo-Frame" => "modal"} }

  before { login_user(user) }

  it "opens New Playlist from the index in the modal" do
    get playlists_path
    expect(Nokogiri::HTML(response.body).at_css("a[href='#{new_playlist_path}']")["data-turbo-frame"]).to eq("modal")

    get new_playlist_path, headers: modal
    expect(Nokogiri::HTML(response.body).at_css("turbo-frame#modal dialog form[action='#{playlists_path}'] input[name='playlist[name]']")).to be_present
  end

  it "visits a playlist created from the modal" do
    post playlists_path, params: {playlist: {name: "Road Trip"}}, headers: modal

    created = user.playlists.find_by!(name: "Road Trip")
    expect(Nokogiri::HTML(response.body).at_css("turbo-stream[action='visit']")["location"]).to eq(playlist_path(created))
  end

  it "opens rename from the playlist page in the modal, with Delete" do
    get playlist_path(playlist)
    expect(Nokogiri::HTML(response.body).at_css("a[href='#{edit_playlist_path(playlist)}']")["data-turbo-frame"]).to eq("modal")

    get edit_playlist_path(playlist), headers: modal
    dialog = Nokogiri::HTML(response.body).at_css("turbo-frame#modal dialog")
    expect(dialog.at_css("input[name='playlist[name]']")["value"]).to eq("Mix")
    expect(dialog.at_css("form[action='#{playlist_path(playlist)}'][data-turbo-frame='_top']:has(input[value='delete'])")["data-turbo-confirm"]).to include("Mix")
  end

  it "refreshes the playlist page after a rename from the modal" do
    patch playlist_path(playlist), params: {playlist: {name: "Renamed"}}, headers: modal

    expect(Nokogiri::HTML(response.body).at_css("turbo-stream[action='refresh']:not([request-id])")).to be_present
    expect(playlist.reload.name).to eq("Renamed")
  end

  it "goes to the playlists index when deleted from its own page" do
    delete playlist_path(playlist), headers: {"Referer" => playlist_url(playlist)}
    expect(response).to redirect_to(playlists_path)
  end

  it "creates a playlist from a track row and stays on the page" do
    track = create(:track, user: user)
    post playlists_path, params: {playlist: {name: "Road Trip"}, track_ids: [track.id]},
      headers: {"Accept" => "text/vnd.turbo-stream.html, text/html"}

    expect(user.playlists.find_by!(name: "Road Trip").tracks).to eq([track])
    expect(Nokogiri::HTML(response.body).at_css("turbo-stream[action='refresh']:not([request-id])")).to be_present
    expect(flash[:notice]).to eq("Created Road Trip with 1 track.")
  end

  it "offers New playlist in a track's add menu, even with no playlists yet" do
    track = create(:track, user: user)
    get album_path(track.album)

    form = Nokogiri::HTML(response.body).at_css("[title='Add to playlist'] ~ div form[action='#{playlists_path}']")
    expect(form.at_css("input[type='hidden'][name='track_ids[]']")["value"]).to eq(track.id.to_s)
    expect(form.at_css("input[name='playlist[name]'][required]")).to be_present
  end
end

RSpec.describe "Playlist reordering controls", type: :request do
  let(:user) { create(:user) }
  let(:playlist) { create(:playlist, user: user) }
  let(:tracks) { create_list(:track, 2, user: user) }

  before do
    login_user(user)
    playlist.add_tracks(tracks)
  end

  it "lets each row be dragged by a handle or stepped with Move up and Move down" do
    get playlist_path(playlist)

    doc = Nokogiri::HTML(response.body)
    list = doc.at_css("[data-controller~='sortable']")
    first = playlist.playlist_tracks.first
    row = list.at_css("[data-sortable-url='#{playlist_track_path(playlist, first)}']")
    expect(row["data-position"]).to eq("1")
    expect(row.at_css("button[data-sortable-handle]")).to be_present
    directions = row.css("form[action='#{playlist_track_path(playlist, first)}']:has(input[name='_method'][value='patch']) input[name='direction']").map { |i| i["value"] }
    expect(directions).to contain_exactly("up", "down")
  end

  it "offers no reordering while the list is filtered by a search" do
    get playlist_path(playlist, q: tracks.first.title)

    doc = Nokogiri::HTML(response.body)
    expect(doc.at_css("[data-controller~='sortable']")).to be_nil
    expect(doc.at_css("button[data-sortable-handle]")).to be_nil
    expect(doc.at_css("input[name='direction']")).to be_nil
  end
end
