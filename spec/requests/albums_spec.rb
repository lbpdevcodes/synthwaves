require "rails_helper"

RSpec.describe "Albums", type: :request do
  let(:user) { create(:user) }

  before { login_user(user) }

  describe "GET /albums" do
    it "puts an edit pencil on each album card that opens the modal" do
      album = create(:album, user: user)
      get albums_path
      link = Nokogiri::HTML(response.body).at_css("a[href='#{edit_album_path(album)}']")
      expect(link["data-turbo-frame"]).to eq("modal")
    end

    it "returns success" do
      create(:album, artist: create(:artist, user: user))
      get albums_path
      expect(response).to have_http_status(:ok)
    end

    describe "an album card" do
      let!(:album) { create(:album, title: "OutRun", artist: create(:artist, name: "Kavinsky", user: user)) }
      let(:card) { page_content.at_css("[data-album-card]") }

      before { get albums_path }

      it "names the album and its artist under the cover" do
        expect(card.at_css("[data-album-card-title]").text.strip).to eq("OutRun")
        expect(card.at_css("[data-album-card-subtitle]").text.strip).to eq("Kavinsky")
      end

      it "draws no box around them, as Apple Music doesn't" do
        boxed = card.css("[class]").select { |node| (node["class"].split & %w[border bg-surface]).any? }

        expect(boxed).to be_empty
      end

      it "keeps the hooks the list view lays out" do
        expect(card.at_css("a.collection-card .collection-card-inner .collection-card-image")).to be_present
        expect(card.at_css(".collection-card-body")).to be_present
      end
    end

    it "filters albums by search query" do
      create(:album, title: "Abbey Road", artist: create(:artist, user: user))
      create(:album, title: "Dark Side of the Moon", artist: create(:artist, user: user))

      get albums_path, params: {q: "Abbey"}

      expect(response.body).to include("Abbey Road")
      expect(response.body).not_to include("Dark Side of the Moon")
    end

    it "shows no albums found message when search has no results" do
      create(:album, title: "Abbey Road", artist: create(:artist, user: user))

      get albums_path, params: {q: "Nonexistent"}

      expect(response.body).to include("No albums found")
      expect(response.body).to include("Nonexistent")
    end

    it "sorts albums by recently added (newest first) by default" do
      create(:album, title: "Older Album", artist: create(:artist, user: user), created_at: 2.days.ago)
      create(:album, title: "Newer Album", artist: create(:artist, user: user), created_at: 1.hour.ago)

      get albums_path

      expect(response.body.index("Newer Album")).to be < response.body.index("Older Album")
    end

    it "sorts albums by title descending" do
      create(:album, title: "Zebra Album", artist: create(:artist, user: user))
      create(:album, title: "Alpha Album", artist: create(:artist, user: user))

      get albums_path, params: {sort: "title", direction: "desc"}

      expect(response.body.index("Zebra Album")).to be < response.body.index("Alpha Album")
    end

    it "sorts albums by recently added" do
      create(:album, title: "Older Album", artist: create(:artist, user: user), created_at: 2.days.ago)
      create(:album, title: "Newer Album", artist: create(:artist, user: user), created_at: 1.hour.ago)

      get albums_path, params: {sort: "created_at", direction: "desc"}

      expect(response.body.index("Newer Album")).to be < response.body.index("Older Album")
    end

    it "sorts albums by year" do
      create(:album, title: "Old Album", year: 1970, artist: create(:artist, user: user))
      create(:album, title: "New Album", year: 2020, artist: create(:artist, user: user))

      get albums_path, params: {sort: "year", direction: "desc"}

      expect(response.body.index("New Album")).to be < response.body.index("Old Album")
    end

    it "excludes podcast albums from index" do
      create(:album, title: "Music Album", artist: create(:artist, category: "music", user: user))
      create(:album, title: "Podcast Album", artist: create(:artist, :podcast, user: user))

      get albums_path

      expect(response.body).to include("Music Album")
      expect(response.body).not_to include("Podcast Album")
    end

    it "paginates results" do
      26.times { |i| create(:album, title: "Album #{i.to_s.rjust(2, "0")}", artist: create(:artist, user: user)) }

      get albums_path

      expect(response).to have_http_status(:ok)
    end

    it "renders album links that break out of the turbo frame" do
      create(:album, title: "Turbo Album", artist: create(:artist, user: user))

      get albums_path

      expect(response.body).to include('data-turbo-frame="_top"')
    end
  end

  describe "GET /albums/:id" do
    it "returns success" do
      album = create(:album, artist: create(:artist, user: user))
      get album_path(album)
      expect(response).to have_http_status(:ok)
    end

    it "shows only the library's tracks for an album MusicBrainz knows" do
      artist = create(:artist, user: user)
      album = create(:album, artist: artist, musicbrainz_release_id: "mb-release-1")
      create(:track, album: album, artist: artist, title: "Enjoy the Silence")

      get album_path(album)

      doc = Nokogiri::HTML(response.body)
      expect(doc.text).to include("Enjoy the Silence")
      expect(doc.at_css("turbo-frame#album-tracks-merged")).to be_nil
    end

    context "with songs" do
      let(:album) { create(:album, title: "Nightcall EP", artist: create(:artist, user: user)) }
      let(:hero_title) { "Nightcall EP" }
      let(:song_count) { 2 }

      before do
        create_list(:track, 2, album: album, artist: album.artist)
        get album_path(album)
      end

      it_behaves_like "a page with a collection hero"

      it "names the album's artist under its title, as a link" do
        expect(page_content.at_css("[data-collection-hero] a[href='#{artist_path(album.artist)}']").text.strip).to eq(album.artist.name)
      end

      it "lists the songs without a headings row, as Apple's album page does" do
        expect(page_content.at_css("[data-track-list-headings]")).to be_nil
      end
    end

    it "gives the genre and year in the hero's meta line" do
      album = create(:album, genre: "Synthwave", year: 2013, artist: create(:artist, user: user))
      create(:track, album: album, artist: album.artist)

      get album_path(album)

      expect(page_content.at_css("[data-collection-meta]").text.strip).to eq("Synthwave · 2013")
    end

    it "counts the songs and their length under the list" do
      album = create(:album, year: 2013, artist: create(:artist, user: user))
      create(:track, album: album, artist: album.artist, duration: 30 * 60)
      create(:track, album: album, artist: album.artist, duration: 18 * 60)

      get album_path(album)

      expect(page_content.at_css("[data-album-footer]").text.squish).to eq("2013 2 songs, 48 minutes")
    end

    describe "discs" do
      let(:album) { create(:album, artist: create(:artist, user: user)) }

      def song(title, disc, number) = create(:track, album: album, artist: album.artist, title: title, disc_number: disc, track_number: number)

      def disc_headings = page_content.css("[data-track-list-rows] [data-disc-heading]").map { |heading| heading.text.strip }

      it "opens each disc with its number when the album has more than one" do
        song("Two One", 2, 1)
        song("One One", 1, 1)

        get album_path(album)

        expect(disc_headings).to eq(["Disc 1", "Disc 2"])
        expect(page_content.text.index("Disc 2")).to be > page_content.text.index("One One")
      end

      it "names no disc when there is only one" do
        song("One One", 1, 1)

        get album_path(album)

        expect(disc_headings).to be_empty
      end

      it "names no disc when the songs are sorted some other way" do
        song("Two One", 2, 1)
        song("One One", 1, 1)

        get album_path(album, sort: "title")

        expect(disc_headings).to be_empty
      end
    end

    describe "More by the artist" do
      let(:artist) { create(:artist, name: "Kavinsky", user: user) }
      let(:album) { create(:album, title: "OutRun", artist: artist, year: 2013) }

      def more_by = page_content.at_css("[data-more-by]")

      it "shelves the artist's other albums, newest first, subtitled with the year" do
        create(:album, title: "Nightcall", artist: artist, year: 2010)
        create(:album, title: "Reborn", artist: artist, year: 2022)

        get album_path(album)

        expect(more_by.at_css("h2").text.strip).to eq("More by Kavinsky")
        expect(more_by.css("[data-album-card-title]").map { |title| title.text.strip }).to eq(["Reborn", "Nightcall"])
        expect(more_by.css("[data-album-card-subtitle]").map { |year| year.text.strip }).to eq(["2022", "2010"])
      end

      it "leaves out other artists' albums" do
        create(:album, title: "Someone Else's", artist: create(:artist, user: user))
        create(:album, title: "Nightcall", artist: artist)

        get album_path(album)

        expect(more_by.text).not_to include("Someone Else's")
      end

      it "isn't there when the artist has no other album" do
        get album_path(album)

        expect(more_by).to be_nil
      end
    end

    it "costs the same queries for 1 song as for 3, and for 1 other album as for 3" do
      artist = create(:artist, user: user)
      album = create(:album, artist: artist)
      create(:track, album: album, artist: artist, user: user)
      create(:album, :with_cover_image, artist: artist)
      get album_path(album)
      one = queries_during { get album_path(album) }

      create_list(:track, 2, album: album, artist: artist, user: user)
      create_list(:album, 2, :with_cover_image, artist: artist)
      several = queries_during { get album_path(album) }

      expect(several).to eq(one)
    end

    it "groups management actions in an overflow menu" do
      album = create(:album, youtube_playlist_url: "https://www.youtube.com/playlist?list=PLx", artist: create(:artist, user: user))
      get album_path(album)

      doc = Nokogiri::HTML(response.body)
      menu = doc.css("[data-controller~='dropdown']").find { |d| d.text.include?("Export ZIP") }
      expect(menu).to be_present
      expect(menu.text).to include("Fetch cover", "Refresh from YouTube")
    end

    it "groups Edit and Delete in the overflow menu for the owner" do
      album = create(:album, artist: create(:artist, user: user))
      get album_path(album)

      doc = Nokogiri::HTML(response.body)
      menu = doc.css("[data-controller~='dropdown']").find { |d| d.text.include?("Export ZIP") }
      expect(menu).to be_present
      expect(menu.text).to include("Edit", "Delete")
      expect(menu.at_css("a[href='#{edit_album_path(album)}']")["data-turbo-frame"]).to eq("modal")
    end

    it "offers only the owner's own albums to merge" do
      album = create(:album, title: "Mine", artist: create(:artist, user: user))
      create(:album, title: "Sibling Album", artist: album.artist)
      create(:album, title: "Somebody Elses Album")
      get album_path(album)

      expect(response.body).to include("Sibling Album")
      expect(response.body).not_to include("Somebody Elses Album")
    end

    it "does not render the YouTube playlist URL field" do
      album = create(:album, artist: create(:artist, user: user))
      get album_path(album)

      doc = Nokogiri::HTML(response.body)
      expect(doc.at_css("input[name='album[youtube_playlist_url]']")).not_to be_present
    end

    it "sorts by disc/track number by default" do
      album = create(:album, artist: create(:artist, user: user))
      track_b = create(:track, album: album, disc_number: 1, track_number: 2, title: "Beta")
      track_a = create(:track, album: album, disc_number: 1, track_number: 1, title: "Alpha")
      track_c = create(:track, album: album, disc_number: 2, track_number: 1, title: "Charlie")

      get album_path(album)

      expect(response.body.index(track_a.title)).to be < response.body.index(track_b.title)
      expect(response.body.index(track_b.title)).to be < response.body.index(track_c.title)
    end

    it "sorts by created_at desc (newest first)" do
      album = create(:album, artist: create(:artist, user: user))
      old_track = create(:track, album: album, title: "Old Track", created_at: 2.days.ago)
      new_track = create(:track, album: album, title: "New Track", created_at: 1.hour.ago)

      get album_path(album, sort: "created_at", direction: "desc")

      expect(response.body.index(new_track.title)).to be < response.body.index(old_track.title)
    end

    it "sorts by title asc (alphabetical)" do
      album = create(:album, artist: create(:artist, user: user))
      track_z = create(:track, album: album, title: "Zebra")
      track_a = create(:track, album: album, title: "Apple")

      get album_path(album, sort: "title", direction: "asc")

      expect(response.body.index(track_a.title)).to be < response.body.index(track_z.title)
    end

    it "falls back to disc_number for invalid sort column" do
      album = create(:album, artist: create(:artist, user: user))
      track_b = create(:track, album: album, disc_number: 1, track_number: 2, title: "Beta")
      track_a = create(:track, album: album, disc_number: 1, track_number: 1, title: "Alpha")

      get album_path(album, sort: "nonexistent_column")

      expect(response).to have_http_status(:ok)
      expect(response.body.index(track_a.title)).to be < response.body.index(track_b.title)
    end

    it "shows a 30-song album whole, on one page" do
      album = create(:album, artist: create(:artist, user: user))
      30.times { |i| create(:track, album: album, artist: album.artist, track_number: i + 1) }

      get album_path(album)

      expect(page_content.css("[data-track-list-rows] [data-controller~='song-row']").size).to eq(30)
      expect(response.body).not_to include("page=2")
    end

    it "pages after 100 songs" do
      album = create(:album, artist: create(:artist, user: user))
      101.times { |i| create(:track, album: album, artist: album.artist, track_number: i + 1) }

      get album_path(album)

      expect(response.body).to include("page=2")
    end

    it "does not show pagination nav with 20 or fewer tracks" do
      album = create(:album, artist: create(:artist, user: user))
      5.times { |i| create(:track, album: album, track_number: i + 1) }

      get album_path(album)

      expect(response.body).not_to include("page=2")
    end
  end

  describe "POST /albums/:id/refresh" do
    let(:album) { create(:album, youtube_playlist_url: "https://www.youtube.com/playlist?list=PLtest123", artist: create(:artist, user: user)) }

    it "refreshes episodes and reports new count" do
      create(:track, album: album, youtube_video_id: "vid1")

      allow(YoutubePlaylistImportService).to receive(:call) do
        create(:track, album: album, youtube_video_id: "vid2")
        album
      end

      post refresh_album_path(album)

      expect(YoutubePlaylistImportService).to have_received(:call)
        .with(album.youtube_playlist_url, category: album.artist.category, api_key: user.youtube_api_key, user: user)
      expect(response).to redirect_to(album_path(album))
      follow_redirect!
      expect(response.body).to include("1 new episode added")
    end

    it "counts new videos the import filed into other albums" do
      other_album = create(:album, artist: create(:artist, user: user))
      allow(YoutubePlaylistImportService).to receive(:call) do
        create(:track, album: other_album, artist: other_album.artist, youtube_video_id: "vid3")
        nil
      end

      post refresh_album_path(album)

      follow_redirect!
      expect(response.body).to include("1 new episode added")
    end

    it "reports when no new episodes found" do
      allow(YoutubePlaylistImportService).to receive(:call).and_return(album)

      post refresh_album_path(album)

      expect(response).to redirect_to(album_path(album))
      follow_redirect!
      expect(response.body).to include("No new episodes found")
    end

    it "redirects with error when album has no youtube_playlist_url" do
      album_without_url = create(:album, youtube_playlist_url: nil, artist: create(:artist, user: user))

      post refresh_album_path(album_without_url)

      expect(response).to redirect_to(album_path(album_without_url))
      follow_redirect!
      expect(response.body).to include("no YouTube playlist URL")
    end

    it "redirects with error when youtube import fails" do
      allow(YoutubePlaylistImportService).to receive(:call)
        .and_raise(YoutubePlaylistImportService::Error, "API quota exceeded")

      post refresh_album_path(album)

      expect(response).to redirect_to(album_path(album))
      follow_redirect!
      expect(response.body).to include("Refresh failed: API quota exceeded")
    end
  end

  describe "POST /albums/:id/fetch_cover" do
    it "calls the service and redirects with success notice" do
      album = create(:album, artist: create(:artist, user: user))
      allow(CoverArtSearchService).to receive(:call).with(album).and_return(:itunes)

      post fetch_cover_album_path(album)

      expect(CoverArtSearchService).to have_received(:call).with(album)
      expect(response).to redirect_to(album_path(album))
      follow_redirect!
      expect(response.body).to include("Cover art updated from itunes source")
    end

    it "redirects with alert when no cover found" do
      album = create(:album, artist: create(:artist, user: user))
      allow(CoverArtSearchService).to receive(:call).with(album).and_return(:not_found)

      post fetch_cover_album_path(album)

      expect(response).to redirect_to(album_path(album))
      follow_redirect!
      expect(response.body).to include("No cover art found")
    end

    it "requires authentication" do
      album = create(:album, artist: create(:artist, user: user))
      reset!
      post fetch_cover_album_path(album)
      expect(response).to redirect_to(new_session_path)
    end
  end

  describe "PATCH /albums/:id" do
    it "saves the youtube_playlist_url" do
      album = create(:album, youtube_playlist_url: nil, artist: create(:artist, user: user))

      patch album_path(album), params: {album: {youtube_playlist_url: "https://www.youtube.com/playlist?list=PLnew"}}

      expect(response).to redirect_to(album_path(album))
      expect(album.reload.youtube_playlist_url).to eq("https://www.youtube.com/playlist?list=PLnew")
    end

    it "clears the youtube_playlist_url" do
      album = create(:album, youtube_playlist_url: "https://www.youtube.com/playlist?list=PLold", artist: create(:artist, user: user))

      patch album_path(album), params: {album: {youtube_playlist_url: ""}}

      expect(album.reload.youtube_playlist_url).to eq("")
    end

    it "requires authentication" do
      album = create(:album, artist: create(:artist, user: user))
      reset!
      patch album_path(album), params: {album: {youtube_playlist_url: "https://example.com"}}
      expect(response).to redirect_to(new_session_path)
    end
  end

  describe "POST /albums/:id/download_audio" do
    it "enqueues MediaDownloadJob for YouTube tracks without audio" do
      album = create(:album, artist: create(:artist, user: user))
      yt_track = create(:track, album: album, youtube_video_id: "abc123")
      create(:track, album: album)

      expect {
        post download_audio_album_path(album)
      }.to have_enqueued_job(MediaDownloadJob).with(yt_track.id, "https://www.youtube.com/watch?v=abc123", user_id: user.id)

      expect(response).to redirect_to(album_path(album))
      follow_redirect!
      expect(response.body).to include("1 track")
    end

    it "skips YouTube tracks that already have audio attached" do
      album = create(:album, artist: create(:artist, user: user))
      yt_track = create(:track, album: album, youtube_video_id: "abc123")
      yt_track.audio_file.attach(
        io: File.open(Rails.root.join("spec/fixtures/files/test.mp3")),
        filename: "test.mp3",
        content_type: "audio/mpeg"
      )

      expect {
        post download_audio_album_path(album)
      }.not_to have_enqueued_job(MediaDownloadJob)

      expect(response).to redirect_to(album_path(album))
      follow_redirect!
      expect(response.body).to include("All tracks already have audio")
    end

    it "redirects with alert when no YouTube tracks exist" do
      album = create(:album, artist: create(:artist, user: user))
      create(:track, album: album)

      post download_audio_album_path(album)

      expect(response).to redirect_to(album_path(album))
      follow_redirect!
      expect(response.body).to include("No YouTube tracks to download")
    end
  end

  describe "GET /albums/new" do
    it "renders the form in an open modal when the modal frame asks for it" do
      get new_album_path, headers: {"Turbo-Frame" => "modal"}

      form = Nokogiri::HTML(response.body).at_css("turbo-frame#modal dialog form[action='#{albums_path}']")
      expect(form.at_css("input[name='album[title]']")).to be_present
    end

    it "fills in the artist it was opened from" do
      artist = create(:artist, name: "Prefilled", user: user)
      get new_album_path(artist_id: artist.id)
      expect(Nokogiri::HTML(response.body).at_css("input[name='album[artist_name]']")["value"]).to eq("Prefilled")
    end

    it "returns not found when opened from another user's artist" do
      get new_album_path(artist_id: create(:artist).id)
      expect(response).to have_http_status(:not_found)
    end

    it "is offered from the albums index and the artist page, opening in the modal" do
      artist = create(:artist, user: user)
      get albums_path
      expect(Nokogiri::HTML(response.body).at_css("a[href='#{new_album_path}']")["data-turbo-frame"]).to eq("modal")

      get artist_path(artist)
      expect(Nokogiri::HTML(response.body).at_css("a[href='#{new_album_path(artist_id: artist.id)}']")["data-turbo-frame"]).to eq("modal")
    end
  end

  describe "POST /albums" do
    it "files the album under the owner's artist of that name and visits it" do
      artist = create(:artist, name: "Existing", user: user)
      post albums_path, params: {album: {title: "Fresh", artist_name: "existing", year: 2001}}, headers: {"Turbo-Frame" => "modal"}

      album = user.albums.find_by!(title: "Fresh")
      expect(album.artist).to eq(artist)
      expect(album.year).to eq(2001)
      expect(Nokogiri::HTML(response.body).at_css("turbo-stream[action='visit']")["location"]).to eq(album_path(album))
      expect(flash[:notice]).to eq("Album created.")
    end

    it "creates the artist when the typed name is new" do
      post albums_path, params: {album: {title: "Debut", artist_name: "Newcomer"}}

      album = user.albums.find_by!(title: "Debut")
      expect(album.artist.name).to eq("Newcomer")
      expect(response).to redirect_to(album_path(album))
    end

    it "shows the errors in the modal and creates no artist when the title is blank" do
      expect {
        post albums_path, params: {album: {title: "", artist_name: "Never Saved"}}, headers: {"Turbo-Frame" => "modal"}
      }.not_to change(Artist, :count)

      expect(response).to have_http_status(:unprocessable_content)
      expect(Nokogiri::HTML(response.body).at_css("turbo-frame#modal dialog").text).to include("Title can't be blank")
    end
  end

  describe "GET /albums/:id/edit" do
    it "lets the owner open the form" do
      album = create(:album, artist: create(:artist, user: user))
      get edit_album_path(album)
      expect(response).to have_http_status(:ok)
    end

    it "renders the YouTube playlist URL field" do
      album = create(:album, artist: create(:artist, user: user))
      get edit_album_path(album)

      doc = Nokogiri::HTML(response.body)
      expect(doc.at_css("input[name='album[youtube_playlist_url]']")).to be_present
    end

    it "renders the form in an open modal when the modal frame asks for it" do
      album = create(:album, user: user)
      get edit_album_path(album), headers: {"Turbo-Frame" => "modal"}

      doc = Nokogiri::HTML(response.body)
      expect(doc.at_css("turbo-frame#modal [data-controller='modal']")["data-modal-open-value"]).to eq("true")
      expect(doc.at_css("turbo-frame#modal dialog form[action='#{album_path(album)}'] input[name='album[title]']")).to be_present
    end

    it "takes the artist as a typed name, suggesting the owner's own" do
      album = create(:album, user: user)
      create(:artist, name: "Somebody Elses Artist")
      get edit_album_path(album)

      doc = Nokogiri::HTML(response.body)
      input = doc.at_css("input[name='album[artist_name]']")
      expect(input["value"]).to eq(album.artist.name)
      suggestions = doc.css("datalist##{input["list"]} option").map { |o| o["value"] }
      expect(suggestions).to include(album.artist.name)
      expect(suggestions).not_to include("Somebody Elses Artist")
    end

    it "offers Delete in the modal, confirmed and loaded as a full page" do
      album = create(:album, user: user)
      get edit_album_path(album), headers: {"Turbo-Frame" => "modal"}

      form = Nokogiri::HTML(response.body).at_css("dialog form[action='#{album_path(album)}']:has(input[name='_method'][value='delete'])")
      expect(form["data-turbo-frame"]).to eq("_top")
      expect(form["data-turbo-confirm"]).to include(album.title)
    end

    it "returns not found for another user's album" do
      album = create(:album)
      get edit_album_path(album)
      expect(response).to have_http_status(:not_found)
    end
  end

  describe "PATCH /albums/:id (edit form)" do
    it "updates album title" do
      album = create(:album, title: "Old Title", artist: create(:artist, user: user))
      patch album_path(album), params: {album: {title: "New Title"}}

      expect(album.reload.title).to eq("New Title")
      expect(response).to redirect_to(album_path(album))
    end

    it "updates album artist" do
      old_artist = create(:artist, name: "Old Artist", user: user)
      new_artist = create(:artist, name: "New Artist", user: user)
      album = create(:album, artist: old_artist)
      track = create(:track, album: album, artist: old_artist)

      patch album_path(album), params: {album: {artist_name: "new artist"}}

      album.reload
      expect(album.artist).to eq(new_artist)
      expect(track.reload.artist).to eq(new_artist)
    end

    it "moves the album to a typed new artist, creating it" do
      album = create(:album, user: user)
      patch album_path(album), params: {album: {artist_name: "Never Heard Of"}}

      expect(album.reload.artist.name).to eq("Never Heard Of")
      expect(album.artist.user).to eq(user)
    end

    it "renders edit on validation error" do
      existing = create(:album, title: "Taken", artist: create(:artist, name: "Same", user: user))
      album = create(:album, title: "Other", artist: existing.artist)

      patch album_path(album), params: {album: {title: "Taken"}}

      expect(response).to have_http_status(:unprocessable_content)
    end

    it "refreshes the page under the modal after a save from it" do
      album = create(:album, title: "Old Title", user: user)
      patch album_path(album), params: {album: {title: "New Title"}},
        headers: {"Turbo-Frame" => "modal", "X-Turbo-Request-Id" => "req-1"}

      stream = Nokogiri::HTML(response.body).at_css("turbo-stream[action='refresh']")
      expect(stream).to be_present
      expect(stream["request-id"]).to be_nil
      expect(flash[:notice]).to eq("Album updated.")
    end

    it "shows the errors inside the modal when the save fails" do
      existing = create(:album, title: "Taken", user: user)
      album = create(:album, title: "Other", artist: existing.artist)

      patch album_path(album), params: {album: {title: "Taken"}}, headers: {"Turbo-Frame" => "modal"}

      expect(response).to have_http_status(:unprocessable_content)
      expect(Nokogiri::HTML(response.body).at_css("turbo-frame#modal dialog").text).to include("Title has already been taken")
    end

    it "keeps the album in the owner's library when sent another user's artist id" do
      artist = create(:artist, user: user)
      album = create(:album, artist: artist)

      patch album_path(album), params: {album: {artist_id: create(:artist).id}}

      expect(album.reload.artist).to eq(artist)
    end
  end

  describe "DELETE /albums/:id" do
    it "deletes the album and its tracks" do
      album = create(:album, artist: create(:artist, user: user))
      create(:track, album: album)

      expect {
        delete album_path(album)
      }.to change(Album, :count).by(-1).and change(Track, :count).by(-1)

      expect(response).to redirect_to(artist_path(album.artist))
    end

    it "returns to the page the delete came from" do
      album = create(:album, user: user)
      delete album_path(album), headers: {"Referer" => albums_url(q: "al")}
      expect(response).to redirect_to(albums_url(q: "al"))
    end

    it "goes to the artist when deleted from its own page" do
      album = create(:album, user: user)
      delete album_path(album), headers: {"Referer" => album_url(album)}
      expect(response).to redirect_to(artist_path(album.artist))
    end

    it "keeps another user's album" do
      album = create(:album)
      delete album_path(album)
      expect(response).to have_http_status(:not_found)
      expect(Album.exists?(album.id)).to be true
    end
  end

  describe "POST /albums/:id/merge" do
    it "merges source album into target" do
      target = create(:album, title: "Target", artist: create(:artist, user: user))
      source = create(:album, title: "Source", artist: create(:artist, user: user))
      track = create(:track, album: source, artist: source.artist)

      post merge_album_path(target), params: {source_album_id: source.id}

      expect(track.reload.album).to eq(target)
      expect(Album.exists?(source.id)).to be false
      expect(response).to redirect_to(album_path(target))
    end

    it "rejects self-merge" do
      album = create(:album, artist: create(:artist, user: user))
      post merge_album_path(album), params: {source_album_id: album.id}

      expect(response).to redirect_to(album_path(album))
      follow_redirect!
      expect(response.body).to include("Cannot merge an album into itself")
    end

    it "keeps another user's album out of the merge" do
      album = create(:album, artist: create(:artist, user: user))
      source = create(:album)
      post merge_album_path(album), params: {source_album_id: source.id}
      expect(response).to have_http_status(:not_found)
      expect(Album.exists?(source.id)).to be true
    end
  end

  describe "POST /albums/:id/create_playlist" do
    it "creates a playlist named after the album with all tracks in disc/track order" do
      album = create(:album, title: "Great Album", artist: create(:artist, user: user))
      track3 = create(:track, album: album, disc_number: 2, track_number: 1, title: "Disc 2 Track 1")
      track1 = create(:track, album: album, disc_number: 1, track_number: 1, title: "Disc 1 Track 1")
      track2 = create(:track, album: album, disc_number: 1, track_number: 2, title: "Disc 1 Track 2")

      expect {
        post create_playlist_album_path(album)
      }.to change(Playlist, :count).by(1)

      playlist = user.playlists.last
      expect(playlist.name).to eq("Great Album")
      expect(playlist.playlist_tracks.order(:position).map(&:track)).to eq([track1, track2, track3])
      expect(response).to redirect_to(playlist_path(playlist))
    end

    it "requires authentication" do
      album = create(:album, artist: create(:artist, user: user))
      reset!
      post create_playlist_album_path(album)
      expect(response).to redirect_to(new_session_path)
    end
  end
end
