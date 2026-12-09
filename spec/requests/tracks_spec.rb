require "rails_helper"

RSpec.describe "Tracks", type: :request do
  let(:user) { create(:user, admin: true) }

  before { login_user(user) }

  describe "GET /tracks" do
    it "returns success" do
      get tracks_path
      expect(response).to have_http_status(:ok)
    end

    it "calls the list Songs, as the sidebar does" do
      get tracks_path
      expect(page_content.at_css("h1").text.strip).to eq("Songs")
    end

    it "lists songs with their covers, in title and album columns" do
      create(:track, user: user)

      get tracks_path

      expect(page_content.at_css("[data-track-list-rows] [data-track-art]")).to be_present
      expect(page_content.at_css("[data-track-list-rows] [data-track-album]")).to be_present
    end

    it "costs the same queries for one song as for several, covers included" do
      cover = -> { {io: StringIO.new("fake image"), filename: "cover.png", content_type: "image/png"} }
      create(:track, user: user).album.cover_image.attach(cover.call)
      get tracks_path
      one = queries_during { get tracks_path }

      3.times { create(:track, user: user).album.cover_image.attach(cover.call) }
      several = queries_during { get tracks_path }

      expect(several).to eq(one)
    end

    it "offers a download for tracks with audio" do
      track = create(:track, user: user)
      get tracks_path
      expect(Nokogiri::HTML(response.body).at_css("a[href='#{download_track_path(track)}']")).to be_present
    end

    it "shows 50 songs a page" do
      create_list(:track, 51, album: create(:album, artist: create(:artist, user: user)))

      get tracks_path

      expect(page_content.css("[data-track-list-rows] [data-controller~='song-row']").size).to eq(50)
      expect(response.body).to include("series-nav")
    end

    it "respects page parameter" do
      create_list(:track, 51, album: create(:album, artist: create(:artist, user: user)))
      get tracks_path, params: {page: 2}
      expect(page_content.css("[data-track-list-rows] [data-controller~='song-row']").size).to eq(1)
    end

    it "plays and shuffles the page's songs from the pills under the title" do
      create_list(:track, 2, user: user)

      get tracks_path

      player = page_content.at_css("[data-controller~='play-all']")
      expect(player.at_css("button[data-action='play-all#playAll']")["aria-label"]).to eq("Play Songs")
      expect(player.at_css("button[data-action='play-all#shufflePlay']")).to be_present
      expect(player.css("[data-track-list-rows] [data-controller~='song-row']").size).to eq(2)
    end

    it "counts the songs under the title" do
      create_list(:track, 3, user: user)

      get tracks_path

      expect(page_content.at_css("header p").text.strip).to eq("3 songs")
    end

    it "filters tracks by search query" do
      create(:track, title: "Bohemian Rhapsody", album: create(:album, artist: create(:artist, user: user)))
      create(:track, title: "Stairway to Heaven", album: create(:album, artist: create(:artist, user: user)))

      get tracks_path, params: {q: "Bohemian"}

      expect(response.body).to include("Bohemian Rhapsody")
      expect(response.body).not_to include("Stairway to Heaven")
    end

    it "returns all tracks when query is empty" do
      create(:track, title: "Track Alpha", album: create(:album, artist: create(:artist, user: user)))
      create(:track, title: "Track Beta", album: create(:album, artist: create(:artist, user: user)))

      get tracks_path, params: {q: ""}

      expect(response.body).to include("Track Alpha")
      expect(response.body).to include("Track Beta")
    end

    it "excludes podcast tracks from index" do
      create(:track, title: "Music Song", album: create(:album, artist: create(:artist, user: user)))
      podcast_artist = create(:artist, :podcast, user: user)
      create(:track, title: "Podcast Episode", artist: podcast_artist, album: create(:album, artist: podcast_artist))

      get tracks_path

      expect(response.body).to include("Music Song")
      expect(response.body).not_to include("Podcast Episode")
    end

    it "shows empty state when no tracks match" do
      create(:track, title: "Something Else", album: create(:album, artist: create(:artist, user: user)))

      get tracks_path, params: {q: "xyznonexistent"}

      expect(response.body).to include("No tracks found")
    end

    it "sorts tracks by recently added (newest first) by default" do
      create(:track, title: "Older Track", album: create(:album, artist: create(:artist, user: user)), created_at: 2.days.ago)
      create(:track, title: "Newer Track", album: create(:album, artist: create(:artist, user: user)), created_at: 1.hour.ago)

      get tracks_path

      expect(response.body.index("Newer Track")).to be < response.body.index("Older Track")
    end

    it "sorts tracks by title ascending" do
      create(:track, title: "Zebra Song", album: create(:album, artist: create(:artist, user: user)))
      create(:track, title: "Alpha Song", album: create(:album, artist: create(:artist, user: user)))

      get tracks_path, params: {sort: "title", direction: "asc"}

      expect(response.body.index("Alpha Song")).to be < response.body.index("Zebra Song")
    end
  end

  describe "edit links" do
    let(:track) { create(:track, user: user) }

    it "gives each listed track one edit link, opening the modal" do
      track
      get tracks_path
      links = Nokogiri::HTML(response.body).css("a[href='#{edit_track_path(track)}']")
      expect(links.map { |l| l["data-turbo-frame"] }).to eq(["modal"])
    end

    it "opens Edit from the track page in the modal and confirms Delete by title" do
      get track_path(track)
      doc = Nokogiri::HTML(response.body)
      expect(doc.css("a[href='#{edit_track_path(track)}']").map { |l| l["data-turbo-frame"] }.uniq).to eq(["modal"])
      confirms = doc.css("form[action='#{track_path(track)}']:has(input[name='_method'][value='delete'])").map { |f| f["data-turbo-confirm"] }
      expect(confirms).to all(include(track.title))
    end
  end

  describe "GET /tracks/:id" do
    let(:track) { create(:track, album: create(:album, artist: create(:artist, user: user))) }

    it "returns success" do
      get track_path(track)
      expect(response).to have_http_status(:ok)
    end

    it "renders the add to playlist menu, which fetches the playlists when it opens" do
      get track_path(track)
      expect(response.body).to include("Add to playlist")
      expect(Nokogiri::HTML(response.body).at_css("turbo-frame[data-src='#{track_playlist_menu_path(track)}']")).to be_present
    end

    it "opens with a hero naming the song, its artist and its album" do
      track.album.update!(title: "OutRun", year: 2013)
      track.artist.update!(name: "Kavinsky")

      get track_path(track)

      hero = page_content.at_css("[data-collection-hero]")
      expect(hero.at_css("h1").text.strip).to eq(track.title)
      expect(hero.at_css("a[href='#{artist_path(track.artist)}']").text.strip).to eq("Kavinsky")
      expect(hero.at_css("a[href='#{album_path(track.album)}']").text.squish).to eq("OutRun · 2013")
    end

    it "plays the song from a Play pill that carries what the player shows" do
      track.update!(loudness_gain_db: -3.5, duration: 200)

      get track_path(track)

      play = page_content.at_css("[data-collection-hero] button[data-action='song-row#play']")
      expect(play.text.strip).to eq("Play")
      expect(play["data-controller"]).to eq("song-row")
      expect(play["data-song-row-album-title-value"]).to eq(track.album.title)
      expect(play["data-song-row-duration-value"]).to eq("200")
      expect(play["data-song-row-gain-db-value"]).to eq("-3.5")
      expect(play["data-song-row-stream-url-value"]).to eq(stream_track_path(track))
    end

    it "has no Shuffle, for one song" do
      get track_path(track)

      expect(page_content.at_css("button[data-action='play-all#shufflePlay']")).to be_nil
    end

    it "keeps Edit and Delete in the More menu" do
      get track_path(track)

      menu = page_content.at_css("[data-collection-hero] [data-dropdown-target='menu']")
      expect(menu.at_css("a[href='#{edit_track_path(track)}']")["data-turbo-frame"]).to eq("modal")
      expect(menu.at_css("form[action='#{track_path(track)}'] input[name='_method'][value='delete']")).to be_present
    end

    it "offers Enrich metadata only for a YouTube song" do
      youtube_track = create(:track, :youtube, album: create(:album, artist: create(:artist, user: user)))

      get track_path(youtube_track)
      expect(page_content.at_css("form[action='#{enrich_track_path(youtube_track)}']")).to be_present

      get track_path(track)
      expect(page_content.at_css("form[action='#{enrich_track_path(track)}']")).to be_nil
    end

    it "shows the music video only for a YouTube song" do
      youtube_track = create(:track, :youtube, album: create(:album, artist: create(:artist, user: user)))

      get track_path(youtube_track)
      expect(page_content.at_css("[data-controller='music-video']")).to be_present

      get track_path(track)
      expect(page_content.at_css("[data-controller='music-video']")).to be_nil
    end

    it "sets the lyrics large, as Apple Music does" do
      get track_path(track)

      expect(page_content.at_css("[data-controller='lyrics'] [data-lyrics-target='content']")["class"].split).to include("text-xl", "font-semibold")
    end

    it "lists the file's details under the lyrics" do
      track.update!(track_number: 3, disc_number: 1, bitrate: 320, file_format: "mp3", duration: 245)

      get track_path(track)

      expect(page_content.at_css("[data-track-details]").text.squish).to include("Track 3", "Disc 1", "4:05", "320 kbps", "MP3")
    end

    it "displays playlist names when the track belongs to playlists" do
      playlist_a = create(:playlist, user: user, name: "Chill Vibes")
      playlist_b = create(:playlist, user: user, name: "Workout Mix")
      playlist_a.playlist_tracks.create!(track: track, position: 1)
      playlist_b.playlist_tracks.create!(track: track, position: 1)

      get track_path(track)

      expect(page_html).to include("Chill Vibes")
      expect(page_html).to include("Workout Mix")
    end

    it "does not display playlist memberships section when track is in no playlists" do
      get track_path(track)

      doc = page_content
      memberships_icon = doc.at_css('svg path[d="M4 6h16M4 10h16M4 14h16M4 18h16"]')
      expect(memberships_icon).to be_nil
    end

    it "only shows playlists belonging to the current user" do
      other_user = create(:user)
      my_playlist = create(:playlist, user: user, name: "My Playlist")
      other_playlist = create(:playlist, user: other_user, name: "Other User Playlist")
      my_playlist.playlist_tracks.create!(track: track, position: 1)
      other_playlist.playlist_tracks.create!(track: track, position: 1)

      get track_path(track)

      expect(page_html).to include("My Playlist")
      expect(page_html).not_to include("Other User Playlist")
    end

    it "offers Download only when the song has audio" do
      youtube_track = create(:track, :youtube, album: create(:album, artist: create(:artist, user: user)))
      get track_path(youtube_track)
      expect(page_content.at_css("[data-collection-hero] a[href='#{download_track_path(youtube_track)}']")).to be_nil

      get track_path(track)
      expect(page_content.at_css("[data-collection-hero] a[href='#{download_track_path(track)}']")).to be_present
    end
  end

  describe "GET /tracks/new" do
    it "returns success" do
      get new_track_path
      expect(response).to have_http_status(:ok)
    end
  end

  describe "POST /tracks" do
    it "creates a track from uploaded audio file" do
      file = fixture_file_upload("test.mp3", "audio/mpeg")

      expect {
        post tracks_path, params: {audio_file: file}
      }.to change(Track, :count).by(1)

      track = Track.last
      expect(track.title).to eq("Test Song")
      expect(track.artist.name).to eq("Test Artist")
      expect(track.album.title).to eq("Test Album")
      expect(response).to redirect_to(track_path(track))
    end

    it "returns unprocessable_content without a file" do
      post tracks_path
      expect(response).to have_http_status(:unprocessable_content)
    end

    it "reuses existing artist and album" do
      artist = create(:artist, name: "Test Artist", user: user)
      album = create(:album, title: "Test Album", artist: artist)

      file = fixture_file_upload("test.mp3", "audio/mpeg")
      post tracks_path, params: {audio_file: file}

      track = Track.last
      expect(track.artist).to eq(artist)
      expect(track.album).to eq(album)
    end

    it "does not overwrite existing album cover art" do
      artist = create(:artist, name: "Cover Artist", user: user)
      album = create(:album, title: "Cover Album", artist: artist)
      album.cover_image.attach(
        io: StringIO.new("existing cover"),
        filename: "existing.jpg",
        content_type: "image/jpeg"
      )
      original_blob_id = album.cover_image.blob.id

      allow(MetadataExtractor).to receive(:call).and_return({
        title: "Cover Song", artist: "Cover Artist", album: "Cover Album",
        year: 2024, genre: "Pop", track_number: 1, disc_number: 1,
        duration: 200.0, bitrate: 320,
        cover_art: {data: "new image data", mime_type: "image/jpeg"}
      })

      file = fixture_file_upload("test.mp3", "audio/mpeg")
      post tracks_path, params: {audio_file: file}

      expect(album.reload.cover_image.blob.id).to eq(original_blob_id)
    end

    it "attaches cover art to album when metadata includes it" do
      allow(MetadataExtractor).to receive(:call).and_return({
        title: "Cover Song", artist: "Cover Artist", album: "Cover Album",
        year: 2024, genre: "Pop", track_number: 1, disc_number: 1,
        duration: 200.0, bitrate: 320,
        cover_art: {data: "fake image data", mime_type: "image/jpeg"}
      })

      file = fixture_file_upload("test.mp3", "audio/mpeg")
      post tracks_path, params: {audio_file: file}

      track = Track.last
      expect(track.album.cover_image.attached?).to be true
    end
  end

  describe "GET /tracks/:id/edit" do
    let(:track) { create(:track, user: user) }

    it "renders the form in an open modal when the modal frame asks for it" do
      get edit_track_path(track), headers: {"Turbo-Frame" => "modal"}

      doc = Nokogiri::HTML(response.body)
      expect(doc.at_css("turbo-frame#modal [data-controller='modal']")["data-modal-open-value"]).to eq("true")
      expect(doc.at_css("turbo-frame#modal dialog form[action='#{track_path(track)}'] input[name='track[title]']")).to be_present
    end

    it "takes the artist and album as typed names, suggesting the owner's own" do
      create(:artist, name: "Somebody Elses Artist")
      get edit_track_path(track)

      doc = Nokogiri::HTML(response.body)
      artist_input = doc.at_css("input[name='track[artist_name]']")
      expect(artist_input["value"]).to eq(track.artist.name)
      suggestions = doc.css("datalist##{artist_input["list"]} option").map { |o| o["value"] }
      expect(suggestions).to include(track.artist.name)
      expect(suggestions).not_to include("Somebody Elses Artist")
      expect(doc.at_css("input[name='track[album_title]']")["value"]).to eq(track.album.title)
    end

    it "offers Delete in the modal, confirmed and loaded as a full page" do
      get edit_track_path(track), headers: {"Turbo-Frame" => "modal"}

      form = Nokogiri::HTML(response.body).at_css("dialog form[action='#{track_path(track)}']:has(input[name='_method'][value='delete'])")
      expect(form["data-turbo-frame"]).to eq("_top")
      expect(form["data-turbo-confirm"]).to include(track.title)
    end
  end

  describe "PATCH /tracks/:id" do
    let(:track) { create(:track, user: user) }

    it "updates the track" do
      patch track_path(track), params: {track: {title: "New Title"}}
      expect(track.reload.title).to eq("New Title")
      expect(response).to redirect_to(track_path(track))
    end

    it "rejects blank title" do
      patch track_path(track), params: {track: {title: ""}}
      expect(response).to have_http_status(:unprocessable_content)
    end

    it "refreshes the page under the modal after a save from it" do
      patch track_path(track), params: {track: {title: "New Title"}},
        headers: {"Turbo-Frame" => "modal", "X-Turbo-Request-Id" => "req-1"}

      stream = Nokogiri::HTML(response.body).at_css("turbo-stream[action='refresh']")
      expect(stream).to be_present
      expect(stream["request-id"]).to be_nil
      expect(flash[:notice]).to eq("Track updated.")
    end

    it "shows the errors inside the modal when the save fails" do
      patch track_path(track), params: {track: {title: ""}}, headers: {"Turbo-Frame" => "modal"}

      expect(response).to have_http_status(:unprocessable_content)
      expect(Nokogiri::HTML(response.body).at_css("turbo-frame#modal dialog").text).to include("Title can't be blank")
    end

    it "moves the track to another of the artist's albums by its title" do
      other_album = create(:album, title: "B-Sides", artist: track.artist)
      patch track_path(track), params: {track: {album_title: "B-Sides"}}

      expect(track.reload.album).to eq(other_album)
    end

    it "files the track under a new album when the typed title is new" do
      patch track_path(track), params: {track: {album_title: "Brand New Album"}}

      expect(track.reload.album.title).to eq("Brand New Album")
      expect(track.album.artist).to eq(track.artist)
    end

    it "creates a typed new artist and takes the album along" do
      patch track_path(track), params: {track: {artist_name: "Freshly Typed"}}

      track.reload
      expect(track.artist.name).to eq("Freshly Typed")
      expect(track.artist.user).to eq(user)
      expect(track.album.artist).to eq(track.artist)
    end

    it "keeps the artist and album when their names come back unchanged" do
      album = track.album
      patch track_path(track), params: {track: {title: "Renamed", artist_name: track.artist.name, album_title: album.title}}

      expect(track.reload.album).to eq(album)
      expect(Album.count).to eq(1)
    end
  end

  describe "DELETE /tracks/:id" do
    let!(:track) { create(:track, user: user) }

    it "deletes the track" do
      expect {
        delete track_path(track)
      }.to change(Track, :count).by(-1)
    end

    it "returns to the page the delete came from" do
      delete track_path(track), headers: {"Referer" => tracks_url(q: "tr")}
      expect(response).to redirect_to(tracks_url(q: "tr"))
    end

    it "goes to the album when deleted from its own page" do
      delete track_path(track), headers: {"Referer" => track_url(track)}
      expect(response).to redirect_to(album_path(track.album))
    end
  end

  describe "ownership" do
    let(:owner) { create(:user, admin: false) }
    let(:track) { create(:track, user: owner, title: "Original") }

    before { login_user(owner) }

    it "lets a non-admin owner open the edit form" do
      get edit_track_path(track)
      expect(response).to have_http_status(:ok)
    end

    it "lets a non-admin owner update the track" do
      patch track_path(track), params: {track: {title: "Renamed"}}
      expect(track.reload.title).to eq("Renamed")
    end

    it "lets a non-admin owner delete the track" do
      delete track_path(track)
      expect(Track.exists?(track.id)).to be false
    end

    it "returns not found for another user's track" do
      foreign = create(:track, title: "Foreign")
      patch track_path(foreign), params: {track: {title: "Hacked"}}
      expect(response).to have_http_status(:not_found)
      expect(foreign.reload.title).to eq("Foreign")
    end

    it "keeps the track in the owner's library when sent another user's album id" do
      patch track_path(track), params: {track: {album_id: create(:album).id}}
      expect(track.reload.album.user).to eq(owner)
    end
  end

  describe "player bar layout" do
    it "does not render an <audio> element inside the player bar" do
      get tracks_path

      doc = Nokogiri::HTML(response.body)
      audio_in_player = doc.at_css("#player-bar audio")
      expect(audio_in_player).to be_nil,
        "Expected no <audio> inside #player-bar — it must be created by JS on " \
        "<html> (outside <body>) so Turbo navigation never detaches it"
    end
  end

  describe "GET /tracks/:id/download" do
    let(:track) { create(:track, album: create(:album, artist: create(:artist, user: user))) }

    it "redirects to blob with attachment disposition when audio file is attached" do
      track.audio_file.attach(
        io: File.open(Rails.root.join("spec/fixtures/files/test.mp3")),
        filename: "test.mp3",
        content_type: "audio/mpeg"
      )

      get download_track_path(track)

      expect(response).to have_http_status(:redirect)
      expect(response.location).to include("disposition=attachment")
    end

    it "redirects with alert for YouTube tracks without audio" do
      youtube_track = create(:track, youtube_video_id: "abc123", album: create(:album, artist: create(:artist, user: user)))

      get download_track_path(youtube_track)

      expect(response).to redirect_to(track_path(youtube_track))
      expect(flash[:alert]).to eq("This track is not available for download.")
    end

    it "allows download for YouTube tracks with audio file attached" do
      youtube_track = create(:track, youtube_video_id: "abc123", album: create(:album, artist: create(:artist, user: user)))
      youtube_track.audio_file.attach(
        io: File.open(Rails.root.join("spec/fixtures/files/test.mp3")),
        filename: "test.mp3",
        content_type: "audio/mpeg"
      )

      get download_track_path(youtube_track)

      expect(response).to have_http_status(:redirect)
      expect(response.location).to include("disposition=attachment")
    end

    it "redirects with alert when no audio file is attached" do
      youtube_track = create(:track, :youtube, album: create(:album, artist: create(:artist, user: user)))

      get download_track_path(youtube_track)

      expect(response).to redirect_to(track_path(youtube_track))
      expect(flash[:alert]).to eq("This track is not available for download.")
    end
  end

  describe "GET /tracks/:id/stream" do
    let(:track) { create(:track, album: create(:album, artist: create(:artist, user: user))) }

    it "returns not_found when no audio file is attached" do
      youtube_track = create(:track, :youtube, album: create(:album, artist: create(:artist, user: user)))
      get stream_track_path(youtube_track)
      expect(response).to have_http_status(:not_found)
    end

    it "streams YouTube tracks that have downloaded audio files" do
      youtube_track = create(:track, youtube_video_id: "abc123", album: create(:album, artist: create(:artist, user: user)))
      youtube_track.audio_file.attach(
        io: File.open(Rails.root.join("spec/fixtures/files/test.mp3")),
        filename: "test.mp3",
        content_type: "audio/mpeg"
      )

      get stream_track_path(youtube_track)
      expect(response).to have_http_status(:redirect)
      expect(response.location).to include("rails/active_storage")
    end

    context "when audio file is attached" do
      before do
        track.audio_file.attach(
          io: File.open(Rails.root.join("spec/fixtures/files/test.mp3")),
          filename: "test.mp3",
          content_type: "audio/mpeg"
        )
      end

      it "redirects to proxy URL with disk storage" do
        get stream_track_path(track)
        expect(response).to have_http_status(:redirect)
        expect(response.location).to include("rails/active_storage")
      end

      it "redirects to proxy URL when proxy param is present" do
        get stream_track_path(track, proxy: "1")
        expect(response).to have_http_status(:redirect)
        expect(response.location).to include("rails/active_storage")
      end

      it "redirects to direct URL with cloud storage" do
        s3_url = "https://bucket.s3.amazonaws.com/test.mp3?signed=1"
        allow(ActiveStorage::Blob.service.class).to receive(:name)
          .and_return("ActiveStorage::Service::S3Service")
        allow_any_instance_of(ActiveStorage::Blob).to receive(:url).and_return(s3_url)

        get stream_track_path(track)
        expect(response).to have_http_status(:redirect)
        expect(response.location).to eq(s3_url)
      end

      it "returns direct URL as JSON with resolve param on cloud storage" do
        s3_url = "https://bucket.s3.amazonaws.com/test.mp3?signed=1"
        allow(ActiveStorage::Blob.service.class).to receive(:name)
          .and_return("ActiveStorage::Service::S3Service")
        allow_any_instance_of(ActiveStorage::Blob).to receive(:url).and_return(s3_url)

        get stream_track_path(track, resolve: "1")
        expect(response).to have_http_status(:ok)
        json = JSON.parse(response.body)
        expect(json["url"]).to eq(s3_url)
      end

      it "ignores resolve param with disk storage and redirects to proxy" do
        get stream_track_path(track, resolve: "1")
        expect(response).to have_http_status(:redirect)
        expect(response.location).to include("rails/active_storage")
      end
    end
  end

  describe "GET /tracks/:id/lyrics" do
    it "returns lyrics as JSON when present" do
      track = create(:track, :with_lyrics, album: create(:album, artist: create(:artist, user: user)))
      get lyrics_track_path(track), as: :json
      expect(response).to have_http_status(:ok)
      json = JSON.parse(response.body)
      expect(json["lyrics"]).to include("Verse 1")
    end

    it "returns null lyrics when track has no lyrics and LRCLIB has none" do
      stub_request(:get, /lrclib\.net\/api\/search/)
        .to_return(status: 200, body: "[]", headers: {"Content-Type" => "application/json"})

      track = create(:track, album: create(:album, artist: create(:artist, user: user)))
      get lyrics_track_path(track), as: :json
      expect(response).to have_http_status(:ok)
      json = JSON.parse(response.body)
      expect(json["lyrics"]).to be_nil
    end
  end

  describe "POST /tracks/:id/enrich" do
    it "enriches metadata for YouTube tracks with 'Artist - Song' title" do
      track = create(:track, :youtube, title: "Daft Punk - Around The World (Official Video)", album: create(:album, artist: create(:artist, name: "DaftPunkVEVO", user: user)))

      post enrich_track_path(track)

      track.reload
      expect(track.title).to eq("Around The World")
      expect(track.artist.name).to eq("Daft Punk")
      expect(response).to redirect_to(track_path(track))
      expect(flash[:notice]).to include("Daft Punk")
    end

    it "does not change tracks without 'Artist - Song' pattern" do
      artist = create(:artist, name: "SomeChannel", user: user)
      track = create(:track, :youtube, title: "Just A Song Title", album: create(:album, artist: artist))

      post enrich_track_path(track)

      track.reload
      expect(track.title).to eq("Just A Song Title")
      expect(track.artist.name).to eq("SomeChannel")
      expect(flash[:notice]).to include("No artist/title pattern found")
    end

    it "rejects non-YouTube tracks" do
      track = create(:track, album: create(:album, artist: create(:artist, user: user)))

      post enrich_track_path(track)

      expect(response).to redirect_to(track_path(track))
      expect(flash[:alert]).to include("only available for YouTube")
    end
  end

  describe "PATCH /tracks/:id with lyrics" do
    let(:track) { create(:track, album: create(:album, artist: create(:artist, user: user))) }

    it "updates lyrics" do
      patch track_path(track), params: {track: {lyrics: "New lyrics here"}}
      expect(track.reload.lyrics).to eq("New lyrics here")
    end
  end
end
