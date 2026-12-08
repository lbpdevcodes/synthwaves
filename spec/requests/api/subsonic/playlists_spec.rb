require "rails_helper"

RSpec.describe "Subsonic Playlists API", type: :request do
  let(:user) { create(:user, subsonic_password: "testpass") }
  let(:auth_params) { {u: user.email_address, p: "testpass", v: "1.16.1", c: "test", f: "json"} }

  describe "GET /api/rest/getPlaylists.view" do
    it "returns user playlists" do
      create(:playlist, user: user, name: "My Playlist")
      get "/api/rest/getPlaylists.view", params: auth_params
      json = JSON.parse(response.body)
      playlists = json["subsonic-response"]["playlists"]["playlist"]
      expect(playlists.last["name"]).to eq("My Playlist")
    end

    it "includes All Tracks virtual playlist first" do
      create_list(:track, 3, user: user)
      get "/api/rest/getPlaylists.view", params: auth_params
      json = JSON.parse(response.body)
      playlists = json["subsonic-response"]["playlists"]["playlist"]
      all_tracks = playlists.first
      expect(all_tracks["id"]).to eq("all")
      expect(all_tracks["name"]).to eq("All Tracks")
      expect(all_tracks["songCount"]).to eq(3)
    end

    it "includes Podcasts virtual playlist second" do
      podcast_artist = create(:artist, :podcast, user: user)
      podcast_album = create(:album, artist: podcast_artist, user: user)
      create_list(:track, 2, album: podcast_album, artist: podcast_artist, user: user)
      create_list(:track, 3, user: user)

      get "/api/rest/getPlaylists.view", params: auth_params
      json = JSON.parse(response.body)
      playlists = json["subsonic-response"]["playlists"]["playlist"]
      expect(playlists[0]["id"]).to eq("all")
      expect(playlists[0]["songCount"]).to eq(3)
      expect(playlists[1]["id"]).to eq("podcasts")
      expect(playlists[1]["name"]).to eq("Podcasts")
      expect(playlists[1]["songCount"]).to eq(2)
    end

    it "does not return other users playlists" do
      other = create(:user)
      create(:playlist, user: other)
      get "/api/rest/getPlaylists.view", params: auth_params
      json = JSON.parse(response.body)
      playlists = json["subsonic-response"]["playlists"]["playlist"]
      # Only the virtual playlists should be present
      expect(playlists.map { |p| p["id"] }).to eq(%w[all podcasts favorites])
    end

    it "includes a Favorites virtual playlist counting the user's favorited tracks" do
      create_list(:track, 3, user: user).first(2).each { |t| create(:favorite, user: user, favorable: t) }

      get "/api/rest/getPlaylists.view", params: auth_params
      playlists = JSON.parse(response.body)["subsonic-response"]["playlists"]["playlist"]
      favorites = playlists.find { |p| p["id"] == "favorites" }
      expect(favorites).to include("name" => "Favorites", "songCount" => 2)
    end

    describe "a stored playlist's song count and duration" do
      let(:playlist) { create(:playlist, user: user) }

      it "counts only the tracks that have audio" do
        list(create(:track, user: user, duration: 180.0), on: playlist)
        list(create(:track, :youtube, user: user, duration: 240.0), on: playlist)

        expect(listed(playlist)).to include("songCount" => 1, "duration" => 180)
      end

      it "reads 0 songs and 0 seconds for an empty playlist" do
        playlist

        expect(listed(playlist)).to include("songCount" => 0, "duration" => 0)
      end

      it "reads 0 songs and 0 seconds when no track has audio" do
        list(create(:track, :youtube, user: user, duration: 240.0), on: playlist)

        expect(listed(playlist)).to include("songCount" => 0, "duration" => 0)
      end

      it "counts a track listed twice as two songs" do
        track = create(:track, user: user, duration: 100.0)
        2.times { list(track, on: playlist) }

        expect(listed(playlist)).to include("songCount" => 2, "duration" => 200)
      end

      it "adds up the lengths before dropping the fraction" do
        list(create(:track, user: user, duration: 180.6), on: playlist)
        list(create(:track, user: user, duration: 120.6), on: playlist)

        expect(listed(playlist)["duration"]).to eq(301)
      end

      it "gives each playlist its own totals" do
        other = create(:playlist, user: user)
        list(create(:track, user: user, duration: 100.0), on: playlist)
        2.times { list(create(:track, user: user, duration: 50.0), on: other) }

        expect([listed(playlist), listed(other)].map { it.values_at("songCount", "duration") }).to eq([[1, 100], [2, 100]])
      end

      # The apps call getPlaylists on launch and after every change, so its cost must not grow with the library.
      it "reads every playlist's totals in the same number of queries however many playlists there are" do
        track = create(:track, user: user)
        list(track, on: playlist)
        one_playlist = queries_during { get "/api/rest/getPlaylists.view", params: auth_params }
        19.times { list(track, on: create(:playlist, user: user)) }
        twenty_playlists = queries_during { get "/api/rest/getPlaylists.view", params: auth_params }

        expect(twenty_playlists).to eq(one_playlist)
      end

      def list(track, on:)
        create(:playlist_track, playlist: on, track: track)
      end

      def listed(playlist)
        get "/api/rest/getPlaylists.view", params: auth_params
        JSON.parse(response.body)["subsonic-response"]["playlists"]["playlist"].find { it["id"] == playlist.id.to_s }
      end
    end

    describe "a built-in playlist's song count and duration" do
      it "counts only each podcast's five newest episodes" do
        show = create(:artist, :podcast, user: user)
        5.times { |i| create(:track, user: user, artist: show, duration: 100.0, created_at: i.days.ago) }
        2.times { |i| create(:track, user: user, artist: show, duration: 1000.0, created_at: (10 + i).days.ago) }

        expect(built_in("podcasts")).to include("songCount" => 5, "duration" => 500)
      end

      it "gives a podcast episode with no audio no place among the five" do
        show = create(:artist, :podcast, user: user)
        create(:track, :youtube, user: user, artist: show, duration: 1000.0, created_at: 1.hour.ago)
        6.times { |i| create(:track, user: user, artist: show, duration: 100.0, created_at: (i + 1).days.ago) }

        expect(built_in("podcasts")).to include("songCount" => 5, "duration" => 500)
      end

      it "adds up the lengths before dropping the fraction" do
        show = create(:artist, :podcast, user: user)
        [180.6, 120.6].each do |duration|
          create(:favorite, user: user, favorable: create(:track, user: user, duration: duration))
          create(:track, user: user, artist: show, duration: duration)
        end

        expect(%w[all podcasts favorites].map { built_in(it)["duration"] }).to eq([301, 301, 301])
      end

      it "reads 0 songs and 0 seconds when the library is empty" do
        expect(%w[all podcasts favorites].map { built_in(it).values_at("songCount", "duration") }).to eq([[0, 0]] * 3)
      end

      it "reads Podcasts in the same number of queries however many shows there are" do
        add_podcast_show = -> { create(:track, user: user, artist: create(:artist, :podcast, user: user)) }
        add_podcast_show.call
        one_show = queries_during { get "/api/rest/getPlaylists.view", params: auth_params }
        3.times { add_podcast_show.call }
        four_shows = queries_during { get "/api/rest/getPlaylists.view", params: auth_params }

        expect(four_shows).to eq(one_show)
      end

      def built_in(id)
        get "/api/rest/getPlaylists.view", params: auth_params
        JSON.parse(response.body)["subsonic-response"]["playlists"]["playlist"].find { it["id"] == id }
      end
    end
  end

  describe "GET /api/rest/getPlaylist.view" do
    it "returns playlist with entries" do
      playlist = create(:playlist, user: user)
      track = create(:track, user: user)
      create(:playlist_track, playlist: playlist, track: track, position: 1)

      get "/api/rest/getPlaylist.view", params: auth_params.merge(id: playlist.id)
      json = JSON.parse(response.body)
      expect(json["subsonic-response"]["playlist"]["entry"]).to be_present
    end

    it "returns all tracks when id is 'all' excluding podcasts" do
      podcast_artist = create(:artist, :podcast, user: user)
      podcast_album = create(:album, artist: podcast_artist, user: user)
      create_list(:track, 2, album: podcast_album, artist: podcast_artist, user: user)
      create_list(:track, 3, user: user)

      get "/api/rest/getPlaylist.view", params: auth_params.merge(id: "all")
      json = JSON.parse(response.body)
      playlist = json["subsonic-response"]["playlist"]
      expect(playlist["id"]).to eq("all")
      expect(playlist["name"]).to eq("All Tracks")
      expect(playlist["entry"].size).to eq(3)
    end

    it "returns only podcast tracks when id is 'podcasts'" do
      podcast_artist = create(:artist, :podcast, user: user)
      podcast_album = create(:album, artist: podcast_artist, user: user)
      create_list(:track, 2, album: podcast_album, artist: podcast_artist, user: user)
      create_list(:track, 3, user: user)

      get "/api/rest/getPlaylist.view", params: auth_params.merge(id: "podcasts")
      json = JSON.parse(response.body)
      playlist = json["subsonic-response"]["playlist"]
      expect(playlist["id"]).to eq("podcasts")
      expect(playlist["name"]).to eq("Podcasts")
      expect(playlist["entry"].size).to eq(2)
    end

    it "returns at most 5 recent episodes per podcast" do
      podcast_artist = create(:artist, :podcast, user: user)
      podcast_album = create(:album, artist: podcast_artist, user: user)
      (1..7).map do |i|
        create(:track, title: "Episode #{i}", album: podcast_album, artist: podcast_artist, user: user,
          created_at: i.days.ago)
      end

      get "/api/rest/getPlaylist.view", params: auth_params.merge(id: "podcasts")
      json = JSON.parse(response.body)
      entries = json["subsonic-response"]["playlist"]["entry"]
      expect(entries.size).to eq(5)
      expect(entries.map { |e| e["title"] }).to eq(["Episode 1", "Episode 2", "Episode 3", "Episode 4", "Episode 5"])
    end

    it "returns 5 recent episodes per podcast across multiple podcasts" do
      podcast1 = create(:artist, :podcast, name: "Podcast One", user: user)
      album1 = create(:album, artist: podcast1, user: user)
      6.times { |i| create(:track, title: "P1 Ep #{i + 1}", album: album1, artist: podcast1, user: user, created_at: i.days.ago) }

      podcast2 = create(:artist, :podcast, name: "Podcast Two", user: user)
      album2 = create(:album, artist: podcast2, user: user)
      3.times { |i| create(:track, title: "P2 Ep #{i + 1}", album: album2, artist: podcast2, user: user, created_at: i.days.ago) }

      get "/api/rest/getPlaylist.view", params: auth_params.merge(id: "podcasts")
      json = JSON.parse(response.body)
      entries = json["subsonic-response"]["playlist"]["entry"]
      # 5 from podcast1 + 3 from podcast2
      expect(entries.size).to eq(8)
      p1_entries = entries.select { |e| e["title"].start_with?("P1") }
      p2_entries = entries.select { |e| e["title"].start_with?("P2") }
      expect(p1_entries.size).to eq(5)
      expect(p2_entries.size).to eq(3)
    end

    it "excludes YouTube tracks from virtual 'all' playlist" do
      create_list(:track, 3, user: user)
      create(:track, :youtube, user: user)

      get "/api/rest/getPlaylist.view", params: auth_params.merge(id: "all")
      json = JSON.parse(response.body)
      playlist = json["subsonic-response"]["playlist"]
      expect(playlist["entry"].size).to eq(3)
      expect(playlist["songCount"]).to eq(3)
    end

    it "returns favorited tracks with the newest favorite first when id is 'favorites'" do
      older = create(:track, title: "Older Favorite", user: user)
      newer = create(:track, title: "Newer Favorite", user: user)
      create(:track, title: "Not a Favorite", user: user)
      create(:favorite, user: user, favorable: older, created_at: 2.days.ago)
      create(:favorite, user: user, favorable: newer, created_at: 1.day.ago)

      get "/api/rest/getPlaylist.view", params: auth_params.merge(id: "favorites")
      playlist = JSON.parse(response.body)["subsonic-response"]["playlist"]
      expect(playlist["id"]).to eq("favorites")
      expect(playlist["entry"].map { |e| e["title"] }).to eq(["Newer Favorite", "Older Favorite"])
    end

    it "marks each entry of the 'favorites' playlist as starred when it was favorited" do
      favorite = create(:favorite, user: user, favorable: create(:track, user: user), created_at: 3.days.ago)

      get "/api/rest/getPlaylist.view", params: auth_params.merge(id: "favorites")
      entry = JSON.parse(response.body)["subsonic-response"]["playlist"]["entry"].sole
      expect(entry["starred"]).to eq(favorite.created_at.iso8601)
    end

    it "excludes favorited tracks without audio files from the 'favorites' playlist" do
      create(:favorite, user: user, favorable: create(:track, title: "Streamable", user: user))
      create(:favorite, user: user, favorable: create(:track, :youtube, title: "No Audio", user: user))

      get "/api/rest/getPlaylist.view", params: auth_params.merge(id: "favorites")
      playlist = JSON.parse(response.body)["subsonic-response"]["playlist"]
      expect(playlist["entry"].map { |e| e["title"] }).to eq(["Streamable"])
    end

    it "excludes tracks without audio files from user playlists" do
      playlist = create(:playlist, user: user)
      streamable = create(:track, title: "Streamable", user: user)
      youtube = create(:track, :youtube, title: "No Audio", user: user)
      create(:playlist_track, playlist: playlist, track: streamable, position: 1)
      create(:playlist_track, playlist: playlist, track: youtube, position: 2)

      get "/api/rest/getPlaylist.view", params: auth_params.merge(id: playlist.id)
      json = JSON.parse(response.body)
      entries = json["subsonic-response"]["playlist"]["entry"]
      expect(entries.size).to eq(1)
      expect(entries.first["title"]).to eq("Streamable")
      expect(json["subsonic-response"]["playlist"]["songCount"]).to eq(1)
    end

    it "includes downloaded YouTube tracks in user playlists" do
      playlist = create(:playlist, user: user)
      downloaded_youtube = create(:track, :youtube, title: "Downloaded YouTube", user: user)
      downloaded_youtube.audio_file.attach(
        io: StringIO.new("fake audio data"),
        filename: "track.mp3",
        content_type: "audio/mpeg"
      )
      create(:playlist_track, playlist: playlist, track: downloaded_youtube, position: 1)

      get "/api/rest/getPlaylist.view", params: auth_params.merge(id: playlist.id)
      json = JSON.parse(response.body)
      entries = json["subsonic-response"]["playlist"]["entry"]
      expect(entries.size).to eq(1)
      expect(entries.first["title"]).to eq("Downloaded YouTube")
    end

    it "returns error for nonexistent playlist" do
      get "/api/rest/getPlaylist.view", params: auth_params.merge(id: 99999)
      json = JSON.parse(response.body)
      expect(json["subsonic-response"]["status"]).to eq("failed")
    end
  end

  describe "GET /api/rest/createPlaylist.view" do
    it "creates a new playlist" do
      expect {
        get "/api/rest/createPlaylist.view", params: auth_params.merge(name: "New One")
      }.to change(Playlist, :count).by(1)

      json = JSON.parse(response.body)
      expect(json["subsonic-response"]["playlist"]["name"]).to eq("New One")
    end

    it "updates an existing playlist name" do
      playlist = create(:playlist, user: user, name: "Old Name")
      get "/api/rest/createPlaylist.view", params: auth_params.merge(playlistId: playlist.id, name: "New Name")
      expect(playlist.reload.name).to eq("New Name")
    end

    it "sets songs on playlist" do
      playlist = create(:playlist, user: user)
      track = create(:track, user: user)
      get "/api/rest/createPlaylist.view", params: auth_params.merge(playlistId: playlist.id, songId: [track.id])
      expect(playlist.reload.tracks).to include(track)
    end

    it "returns error for another user's playlist" do
      other = create(:user)
      playlist = create(:playlist, user: other)
      get "/api/rest/createPlaylist.view", params: auth_params.merge(playlistId: playlist.id, name: "Hijack")
      json = JSON.parse(response.body)
      expect(json["subsonic-response"]["status"]).to eq("failed")
    end
  end

  describe "GET /api/rest/createPlaylist.view" do
    # ... existing tests above ...

    it "returns error when trying to modify the All Tracks playlist" do
      get "/api/rest/createPlaylist.view", params: auth_params.merge(playlistId: "all", name: "Renamed")
      json = JSON.parse(response.body)
      expect(json["subsonic-response"]["status"]).to eq("failed")
      expect(json["subsonic-response"]["error"]["code"]).to eq(70)
    end

    it "returns error when trying to modify the Podcasts playlist" do
      get "/api/rest/createPlaylist.view", params: auth_params.merge(playlistId: "podcasts", name: "Renamed")
      json = JSON.parse(response.body)
      expect(json["subsonic-response"]["status"]).to eq("failed")
      expect(json["subsonic-response"]["error"]["code"]).to eq(70)
    end

    it "refuses to modify the Favorites playlist" do
      get "/api/rest/createPlaylist.view", params: auth_params.merge(playlistId: "favorites", name: "Renamed")
      error = JSON.parse(response.body)["subsonic-response"]["error"]
      expect(error).to eq("code" => 70, "message" => "Cannot modify a virtual playlist")
    end
  end

  describe "GET /api/rest/deletePlaylist.view" do
    it "deletes user's playlist" do
      playlist = create(:playlist, user: user)
      expect {
        get "/api/rest/deletePlaylist.view", params: auth_params.merge(id: playlist.id)
      }.to change(Playlist, :count).by(-1)
    end

    it "returns error when trying to delete the All Tracks playlist" do
      get "/api/rest/deletePlaylist.view", params: auth_params.merge(id: "all")
      json = JSON.parse(response.body)
      expect(json["subsonic-response"]["status"]).to eq("failed")
      expect(json["subsonic-response"]["error"]["code"]).to eq(70)
    end

    it "refuses to delete the Favorites playlist" do
      get "/api/rest/deletePlaylist.view", params: auth_params.merge(id: "favorites")
      error = JSON.parse(response.body)["subsonic-response"]["error"]
      expect(error).to eq("code" => 70, "message" => "Cannot delete a virtual playlist")
    end

    it "returns error when trying to delete the Podcasts playlist" do
      get "/api/rest/deletePlaylist.view", params: auth_params.merge(id: "podcasts")
      json = JSON.parse(response.body)
      expect(json["subsonic-response"]["status"]).to eq("failed")
      expect(json["subsonic-response"]["error"]["code"]).to eq(70)
    end

    it "returns error for nonexistent playlist" do
      get "/api/rest/deletePlaylist.view", params: auth_params.merge(id: 99999)
      json = JSON.parse(response.body)
      expect(json["subsonic-response"]["status"]).to eq("failed")
    end
  end

  describe "GET /rest/shufflePlaylist" do
    let(:playlist) { create(:playlist, user: user) }
    let(:tracks) { create_list(:track, 4, user: user) }

    before { playlist.add_tracks(tracks) }

    def subsonic = JSON.parse(response.body)["subsonic-response"]

    it "saves a new order and answers with the entries in that order" do
      before_ids = tracks.map { |t| t.id.to_s }

      get "/rest/shufflePlaylist", params: auth_params.merge(id: playlist.id)

      saved_ids = playlist.playlist_tracks.reload.map { |pt| pt.track_id.to_s }
      expect(subsonic["playlist"]["entry"].map { |e| e["id"] }).to eq(saved_ids)
      expect(saved_ids).to match_array(before_ids)
      expect(saved_ids).not_to eq(before_ids)
      expect(playlist.playlist_tracks.map(&:position)).to eq([1, 2, 3, 4])
    end

    it "answers error 10 without an id" do
      get "/rest/shufflePlaylist", params: auth_params

      expect(subsonic["error"]["code"]).to eq(10)
    end

    it "answers error 70 for another user's playlist" do
      get "/rest/shufflePlaylist", params: auth_params.merge(id: create(:playlist).id)

      expect(subsonic["error"]).to eq("code" => 70, "message" => "Playlist not found")
    end
  end

  describe "shuffling a virtual playlist" do
    let(:favorites) { Array.new(5) { |i| create(:track, user: user, title: "Fave #{i}") } }

    before { favorites.each { |t| create(:favorite, user: user, favorable: t) } }

    def subsonic = JSON.parse(response.body)["subsonic-response"]

    def entry_ids = subsonic["playlist"]["entry"].map { it["id"].to_i }

    def saved_order(list, ids) = user.smart_playlist_shuffles.find_by!(list: list).arrange(ids)

    it "saves Favorites in a new order and answers with its songs in that order" do
      get "/rest/shufflePlaylist", params: auth_params.merge(id: "favorites")

      expect(subsonic["playlist"]["id"]).to eq("favorites")
      expect(entry_ids).to eq(saved_order("favorites", favorites.map(&:id)))
      expect(entry_ids).to match_array(favorites.map(&:id))
    end

    it "changes the order Favorites had" do
      get "/rest/getPlaylist", params: auth_params.merge(id: "favorites")
      before = entry_ids

      get "/rest/shufflePlaylist", params: auth_params.merge(id: "favorites")

      expect(entry_ids).not_to eq(before)
    end

    it "keeps the new order when the playlist is read again" do
      get "/rest/shufflePlaylist", params: auth_params.merge(id: "all")
      shuffled = entry_ids

      get "/rest/getPlaylist", params: auth_params.merge(id: "all")

      expect(entry_ids).to eq(shuffled)
    end

    it "shares the web's Shuffle of Favorites" do
      web = user.smart_playlist_shuffles.create!(list: "favorites", seed: 7)

      get "/rest/getPlaylist", params: auth_params.merge(id: "favorites")

      expect(entry_ids).to eq(web.arrange(favorites.map(&:id)))
    end

    it "shuffles Podcasts too" do
      show = create(:artist, user: user, category: "podcast")
      episodes = Array.new(3) { create(:track, user: user, artist: show, album: create(:album, user: user, artist: show)) }

      get "/rest/shufflePlaylist", params: auth_params.merge(id: "podcasts")

      expect(entry_ids).to eq(saved_order("podcasts", episodes.reverse.map(&:id)))
    end
  end
end
