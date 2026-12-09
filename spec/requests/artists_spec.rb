require "rails_helper"

RSpec.describe "Artists", type: :request do
  let(:user) { create(:user) }

  before { login_user(user) }

  describe "GET /artists" do
    it "returns success" do
      create(:artist, user: user)
      get artists_path
      expect(response).to have_http_status(:ok)
    end

    it "puts an edit pencil on each artist row that opens the modal" do
      artist = create(:artist, user: user)
      get artists_path
      link = Nokogiri::HTML(response.body).at_css("a[href='#{edit_artist_path(artist)}']")
      expect(link["data-turbo-frame"]).to eq("modal")
    end

    it "carries an empty modal frame for edit forms to open in" do
      get artists_path
      frame = Nokogiri::HTML(response.body).at_css("turbo-frame#modal")
      expect(frame).to be_present
      expect(frame.children.to_s.strip).to be_empty
    end

    it "displays album cover image as artist thumbnail" do
      artist = create(:artist, name: "Cover Artist", user: user)
      album = create(:album, artist: artist)
      album.cover_image.attach(
        io: StringIO.new("fake image data"),
        filename: "cover.jpg",
        content_type: "image/jpeg"
      )

      get artists_path

      expect(response.body).to include("Cover Artist")
      expect(response.body).not_to include("M10 9a3 3 0 100-6 3 3 0 000 6z")
    end

    it "shows fallback icon when artist has no album cover" do
      create(:artist, name: "No Cover Artist", user: user)

      get artists_path

      expect(response.body).to include("No Cover Artist")
      expect(response.body).to include("M10 9a3 3 0 100-6 3 3 0 000 6z")
    end

    it "excludes podcast artists from index" do
      create(:artist, name: "Music Band", user: user)
      create(:artist, :podcast, name: "Podcast Show", user: user)

      get artists_path

      expect(response.body).to include("Music Band")
      expect(response.body).not_to include("Podcast Show")
    end

    it "filters artists by search query" do
      create(:artist, name: "The Beatles", user: user)
      create(:artist, name: "Led Zeppelin", user: user)

      get artists_path, params: {q: "Beatles"}

      expect(response.body).to include("The Beatles")
      expect(response.body).not_to include("Led Zeppelin")
    end

    it "shows no artists found message when search has no results" do
      create(:artist, name: "The Beatles", user: user)

      get artists_path, params: {q: "Nonexistent"}

      expect(response.body).to include("No artists found")
      expect(response.body).to include("Nonexistent")
    end

    describe "A to Z" do
      def names = page_content.css("[data-artist-name]").map { |name| name.text.strip }

      def groups
        page_content.css("[data-letter-group]").to_h do |group|
          [group.at_css("[data-letter-header]").text.strip, group.css("[data-artist-name]").map { |name| name.text.strip }]
        end
      end

      it "lists artists by name by default, whatever their case" do
        %w[beta Charlie Alpha].each { |name| create(:artist, name: name, user: user) }

        get artists_path

        expect(names).to eq(%w[Alpha beta Charlie])
      end

      it "files them under letter headers" do
        %w[beta Bravo Alpha].each { |name| create(:artist, name: name, user: user) }

        get artists_path

        expect(groups).to eq("A" => ["Alpha"], "B" => ["beta", "Bravo"])
      end

      it "files a name that opens with no letter under #, and an accented letter under its own" do
        ["2Pac", "Édith Piaf", "Eagles"].each { |name| create(:artist, name: name, user: user) }

        get artists_path

        expect(groups).to include("#" => ["2Pac"], "E" => ["Eagles", "Édith Piaf"])
      end

      it "drops the headers when sorted some other way" do
        create(:artist, name: "Alpha", user: user)

        get artists_path, params: {sort: "created_at"}

        expect(page_content.at_css("[data-letter-header]")).to be_nil
        expect(names).to eq(["Alpha"])
      end

      it "shows 100 artists a page" do
        101.times { |i| create(:artist, name: "Artist #{i.to_s.rjust(3, "0")}", user: user) }

        get artists_path

        expect(names.size).to eq(100)
        expect(response.body).to include("page=2")
      end
    end

    it "shows an artist's picture even when their newest album has no cover" do
      artist = create(:artist, name: "Cover Artist", user: user)
      create(:album, :with_cover_image, artist: artist, created_at: 2.days.ago)
      create(:album, artist: artist, created_at: 1.day.ago)

      get artists_path

      expect(page_content.at_css("[data-artist-row] img")).to be_present
    end

    it "costs the same queries for 1 artist as for 3" do
      create(:album, :with_cover_image, artist: create(:artist, user: user))
      get artists_path
      one = queries_during { get artists_path }

      2.times { create(:album, :with_cover_image, artist: create(:artist, user: user)) }
      several = queries_during { get artists_path }

      expect(several).to eq(one)
    end

    it "sorts artists by name descending" do
      create(:artist, name: "Zebra", user: user)
      create(:artist, name: "Alpha", user: user)

      get artists_path, params: {sort: "name", direction: "desc"}

      expect(response.body.index("Zebra")).to be < response.body.index("Alpha")
    end

    it "sorts artists by recently added" do
      create(:artist, name: "Older Artist", user: user, created_at: 2.days.ago)
      create(:artist, name: "Newer Artist", user: user, created_at: 1.hour.ago)

      get artists_path, params: {sort: "created_at", direction: "desc"}

      expect(response.body.index("Newer Artist")).to be < response.body.index("Older Artist")
    end

    it "renders artist links that break out of the turbo frame" do
      create(:artist, name: "Turbo Artist", user: user)

      get artists_path

      expect(response.body).to include('data-turbo-frame="_top"')
    end
  end

  describe "GET /artists/:id" do
    context "with songs" do
      let(:artist) { create(:artist, name: "Kavinsky", user: user) }
      let(:album) { create(:album, artist: artist) }
      let(:hero_title) { "Kavinsky" }
      let(:song_count) { 3 }

      before do
        create_list(:track, 3, artist: artist, album: album, user: user)
        get artist_path(artist)
      end

      it "opens with a banner naming the artist" do
        expect(page_content.at_css("[data-artist-banner] h1").text.strip).to eq("Kavinsky")
      end

      it "plays and shuffles the top songs from the banner's pills" do
        player = page_content.at_css("[data-controller~='play-all']")

        expect(player.at_css("[data-artist-banner] button[data-action='play-all#playAll']")).to be_present
        expect(player.at_css("[data-artist-banner] button[data-action='play-all#shufflePlay']")).to be_present
        expect(player.css("[data-top-songs] [data-controller~='song-row']").size).to eq(3)
      end

      it "keeps the top songs in one container, so a tap on any queues them all" do
        tiles = page_content.css("[data-top-songs] [data-controller~='song-row']")

        expect(tiles.map(&:parent).uniq.size).to eq(1)
      end

      it "leads with the artist's top songs, above the albums" do
        headings = page_content.css("h2").map { |h| h.text.strip }

        expect(headings.index("Top Songs")).to be < headings.index("Albums")
      end
    end

    it "ranks the top songs by plays" do
      artist = create(:artist, user: user)
      album = create(:album, artist: artist)
      quiet = create(:track, title: "Quiet", artist: artist, album: album, user: user, track_number: 1)
      hit = create(:track, title: "Hit", artist: artist, album: album, user: user, track_number: 2)
      create_list(:play_history, 2, user: user, track: hit)
      create(:play_history, user: user, track: quiet)

      get artist_path(artist)

      expect(page_content.css("[data-top-songs] [data-controller~='song-row']").map { |tile| tile["data-song-row-title-value"] }).to eq(["Hit", "Quiet"])
    end

    it "shelves the albums, newest first" do
      artist = create(:artist, user: user)
      create(:album, title: "Debut", year: 2010, artist: artist)
      create(:album, title: "Latest", year: 2022, artist: artist)

      get artist_path(artist)

      expect(page_content.css("[data-artist-albums] [data-album-card-title]").map { |title| title.text.strip }).to eq(["Latest", "Debut"])
    end

    it "costs the same queries for one album as for several" do
      artist = create(:artist, user: user)
      create(:album, :with_cover_image, artist: artist)
      get artist_path(artist)
      one = queries_during { get artist_path(artist) }

      create_list(:album, 2, :with_cover_image, artist: artist)
      several = queries_during { get artist_path(artist) }

      expect(several).to eq(one)
    end

    it "costs the same queries for one top song as for several" do
      artist = create(:artist, user: user)
      album = create(:album, artist: artist)
      create(:track, artist: artist, album: album, user: user)
      get artist_path(artist)
      one = queries_during { get artist_path(artist) }

      create_list(:track, 3, artist: artist, album: album, user: user)
      several = queries_during { get artist_path(artist) }

      expect(several).to eq(one)
    end

    it "returns success" do
      artist = create(:artist, user: user)
      get artist_path(artist)
      expect(response).to have_http_status(:ok)
    end

    it "offers Edit and Delete to the owner" do
      artist = create(:artist, user: user)
      get artist_path(artist)

      doc = Nokogiri::HTML(response.body)
      expect(doc.at_css("a[href='#{edit_artist_path(artist)}']")["data-turbo-frame"]).to eq("modal")
      expect(doc.at_css("form[action='#{artist_path(artist)}'] input[name='_method'][value='delete']")).to be_present
    end

    it "puts an edit pencil on each album card that opens the modal" do
      artist = create(:artist, user: user)
      album = create(:album, artist: artist)
      get artist_path(artist)
      link = Nokogiri::HTML(response.body).at_css("a[href='#{edit_album_path(album)}']")
      expect(link["data-turbo-frame"]).to eq("modal")
    end

    it "shows only the library's albums for an artist MusicBrainz knows" do
      artist = create(:artist, user: user, musicbrainz_artist_id: "mb-artist-1")
      create(:album, artist: artist, title: "Violator")

      get artist_path(artist)

      doc = Nokogiri::HTML(response.body)
      expect(doc.text).to include("Violator")
      expect(doc.at_css("turbo-frame#discography")).to be_nil
    end
  end

  describe "GET /artists/new" do
    it "renders the form in an open modal when the modal frame asks for it" do
      get new_artist_path, headers: {"Turbo-Frame" => "modal"}

      form = Nokogiri::HTML(response.body).at_css("turbo-frame#modal dialog form[action='#{artists_path}']")
      expect(form.at_css("input[name='artist[name]']")).to be_present
    end

    it "is offered from the artists index, opening in the modal" do
      get artists_path
      link = Nokogiri::HTML(response.body).at_css("a[href='#{new_artist_path}']")
      expect(link["data-turbo-frame"]).to eq("modal")
    end
  end

  describe "POST /artists" do
    it "creates the artist in the owner's library and visits it" do
      post artists_path, params: {artist: {name: "Brand New", category: "music"}}, headers: {"Turbo-Frame" => "modal"}

      artist = user.artists.find_by!(name: "Brand New")
      stream = Nokogiri::HTML(response.body).at_css("turbo-stream[action='visit']")
      expect(stream["location"]).to eq(artist_path(artist))
      expect(flash[:notice]).to eq("Artist created.")
    end

    it "redirects to the new artist when posted as a full page" do
      post artists_path, params: {artist: {name: "Brand New"}}
      expect(response).to redirect_to(artist_path(user.artists.find_by!(name: "Brand New")))
    end

    it "shows the errors inside the modal when the name is taken" do
      create(:artist, name: "Taken", user: user)
      post artists_path, params: {artist: {name: "Taken"}}, headers: {"Turbo-Frame" => "modal"}

      expect(response).to have_http_status(:unprocessable_content)
      expect(Nokogiri::HTML(response.body).at_css("turbo-frame#modal dialog").text).to include("Name has already been taken")
    end
  end

  describe "GET /artists/:id/edit" do
    it "lets the owner open the form" do
      artist = create(:artist, user: user)
      get edit_artist_path(artist)
      expect(response).to have_http_status(:ok)
    end

    it "renders the form in an open modal when the modal frame asks for it" do
      artist = create(:artist, user: user)
      get edit_artist_path(artist), headers: {"Turbo-Frame" => "modal"}

      dialog = Nokogiri::HTML(response.body).at_css("turbo-frame#modal [data-controller='modal'] dialog")
      modal = dialog.ancestors("[data-controller='modal']").first
      expect(modal["data-modal-open-value"]).to eq("true")
      expect(modal["data-modal-remove-on-close-value"]).to eq("true")
      expect(dialog.at_css("form[action='#{artist_path(artist)}'] input[name='artist[name]']")).to be_present
    end

    it "closes the modal on Cancel instead of navigating away" do
      artist = create(:artist, user: user)
      get edit_artist_path(artist), headers: {"Turbo-Frame" => "modal"}

      closers = Nokogiri::HTML(response.body).css("dialog button[data-action~='modal#close']")
      expect(closers.map { |b| b.text.strip }).to include("Cancel")
    end

    it "offers Delete in the modal, confirmed and loaded as a full page" do
      artist = create(:artist, user: user)
      get edit_artist_path(artist), headers: {"Turbo-Frame" => "modal"}

      form = Nokogiri::HTML(response.body).at_css("dialog form[action='#{artist_path(artist)}']:has(input[name='_method'][value='delete'])")
      expect(form["data-turbo-frame"]).to eq("_top")
      expect(form["data-turbo-confirm"]).to include(artist.name)
    end

    it "returns not found for another user's artist" do
      artist = create(:artist)
      get edit_artist_path(artist)
      expect(response).to have_http_status(:not_found)
    end
  end

  describe "PATCH /artists/:id" do
    it "updates artist name" do
      artist = create(:artist, name: "Old Name", user: user)
      patch artist_path(artist), params: {artist: {name: "New Name"}}

      expect(artist.reload.name).to eq("New Name")
      expect(response).to redirect_to(artist_path(artist))
    end

    it "updates artist category" do
      artist = create(:artist, category: "music", user: user)
      patch artist_path(artist), params: {artist: {category: "podcast"}}

      expect(artist.reload.category).to eq("podcast")
    end

    it "renders edit on validation error" do
      create(:artist, name: "Taken", user: user)
      artist = create(:artist, name: "Other", user: user)

      patch artist_path(artist), params: {artist: {name: "Taken"}}

      expect(response).to have_http_status(:unprocessable_content)
    end

    it "refreshes the page under the modal after a save from it" do
      artist = create(:artist, name: "Old Name", user: user)
      patch artist_path(artist), params: {artist: {name: "New Name"}},
        headers: {"Turbo-Frame" => "modal", "X-Turbo-Request-Id" => "req-1"}

      stream = Nokogiri::HTML(response.body).at_css("turbo-stream[action='refresh']")
      expect(stream).to be_present
      expect(stream["request-id"]).to be_nil
      expect(flash[:notice]).to eq("Artist updated.")
    end

    it "shows the errors inside the modal when the save fails" do
      create(:artist, name: "Taken", user: user)
      artist = create(:artist, name: "Other", user: user)

      patch artist_path(artist), params: {artist: {name: "Taken"}}, headers: {"Turbo-Frame" => "modal"}

      expect(response).to have_http_status(:unprocessable_content)
      expect(Nokogiri::HTML(response.body).at_css("turbo-frame#modal dialog").text).to include("Name has already been taken")
    end

    it "leaves another user's artist unchanged" do
      artist = create(:artist, name: "Original")
      patch artist_path(artist), params: {artist: {name: "Hacked"}}
      expect(response).to have_http_status(:not_found)
      expect(artist.reload.name).to eq("Original")
    end
  end

  describe "DELETE /artists/:id" do
    it "deletes the artist and cascades to albums and tracks" do
      artist = create(:artist, user: user)
      album = create(:album, artist: artist)
      create(:track, album: album, artist: artist)

      expect {
        delete artist_path(artist)
      }.to change(Artist, :count).by(-1)
        .and change(Album, :count).by(-1)
        .and change(Track, :count).by(-1)

      expect(response).to redirect_to(artists_path)
    end

    it "returns to the page the delete came from" do
      artist = create(:artist, user: user)
      delete artist_path(artist), headers: {"Referer" => artists_url(q: "art")}
      expect(response).to redirect_to(artists_url(q: "art"))
    end

    it "goes to the artists index when deleted from its own page" do
      artist = create(:artist, user: user)
      delete artist_path(artist), headers: {"Referer" => artist_url(artist)}
      expect(response).to redirect_to(artists_path)
    end

    it "keeps another user's artist" do
      artist = create(:artist)
      delete artist_path(artist)
      expect(response).to have_http_status(:not_found)
      expect(Artist.exists?(artist.id)).to be true
    end
  end
end
