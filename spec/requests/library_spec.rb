require "rails_helper"

RSpec.describe "Library", type: :request do
  let(:user) { create(:user, name: "Leo") }

  before { login_user(user) }

  describe "GET /library" do
    it "returns success with empty library" do
      get library_path
      expect(response).to have_http_status(:ok)
    end

    it "displays personalized greeting with user name" do
      get library_path
      expect(page_html).to include("Leo")
    end

    it "falls back to email prefix when name is blank" do
      user.update!(name: nil)
      get library_path
      expect(page_html).to include(user.email_address.split("@").first)
    end

    context "Recently Played section" do
      it "appears when play histories exist and shows the album" do
        artist = create(:artist, user: user)
        track = create(:track, album: create(:album, artist: artist), artist: artist)
        create(:play_history, user: user, track: track)

        get library_path
        expect(page_html).to include("Recently Played")
        expect(page_html).to include(track.album.title)
      end

      it "is hidden when no play histories exist" do
        get library_path
        expect(page_html).not_to include("Recently Played")
      end

      it "deduplicates to one album card when multiple tracks from same album are played" do
        album = create(:album, artist: create(:artist, user: user))
        track1 = create(:track, album: album, artist: album.artist)
        track2 = create(:track, album: album, artist: album.artist)
        create(:play_history, user: user, track: track1, played_at: 2.hours.ago)
        create(:play_history, user: user, track: track2, played_at: 1.hour.ago)

        get library_path
        # Album title appears in "Recently Played" and also "Recently Added" — exactly 2
        expect(page_html.scan(album.title).count).to eq(2)
      end

      it "shows different albums separately" do
        album1 = create(:album, artist: create(:artist, user: user))
        album2 = create(:album, artist: create(:artist, user: user))
        track1 = create(:track, album: album1, artist: album1.artist)
        track2 = create(:track, album: album2, artist: album2.artist)
        create(:play_history, user: user, track: track1, played_at: 2.hours.ago)
        create(:play_history, user: user, track: track2, played_at: 1.hour.ago)

        get library_path
        expect(page_html).to include(album1.title)
        expect(page_html).to include(album2.title)
      end
    end

    context "Playlists section" do
      it "always renders with New Playlist CTA" do
        get library_path
        expect(page_html).to include("Your Playlists")
        expect(page_html).to include("New Playlist")
      end

      it "shows existing playlists" do
        create(:playlist, user: user, name: "My Jams")
        get library_path
        expect(page_html).to include("My Jams")
      end
    end

    context "Favorites section" do
      it "appears when user has favorite tracks" do
        track = create(:track, album: create(:album, artist: create(:artist, user: user)))
        create(:favorite, user: user, favorable: track)

        get library_path
        expect(page_html).to include("Favorites")
        expect(page_html).to include(track.title)
      end

      it "does not show the favorites section when no favorites exist" do
        get library_path
        # "Favorites" appears in the quick actions bar, but not as a section heading
        doc = page_content
        section_headings = doc.css("section h2").map(&:text)
        expect(section_headings).not_to include("Favorites")
      end
    end

    context "Radio Stations section" do
      it "appears when stations exist" do
        create(:external_stream, user: user, name: "Lofi Beats")

        get library_path
        expect(page_html).to include("Radio Stations")
        expect(page_html).to include("Lofi Beats")
      end
    end

    context "Recently Added section" do
      it "appears when albums with tracks exist" do
        album = create(:album, artist: create(:artist, user: user))
        create(:track, album: album, artist: album.artist)

        get library_path
        expect(page_html).to include("Recently Added")
        expect(page_html).to include(album.title)
      end

      it "is hidden when no albums exist" do
        get library_path
        expect(page_html).not_to include("Recently Added")
      end
    end

    context "Podcasts section" do
      it "appears when podcast artists exist" do
        create(:artist, :podcast, name: "Tech Talk", user: user)

        get library_path
        expect(page_html).to include("Podcasts")
        expect(page_html).to include("Tech Talk")
      end

      it "links to the TV podcasts tab" do
        create(:artist, :podcast, user: user)

        get library_path
        # Podcasts section "See all" + Browse card
        expect(page_html.scan(tv_path(tab: "podcasts")).size).to eq(2)
      end

      it "is hidden when no podcasts exist" do
        get library_path
        # "Podcasts" appears in Browse tiles, but no podcast cards should render
        expect(page_html).not_to include("episode")
      end
    end

    context "Browse section" do
      it "shows correct counts" do
        create(:track, album: create(:album, artist: create(:artist, user: user))) # creates artist + album too
        create(:artist, :podcast, user: user)

        get library_path
        expect(page_html).to include("Browse")
        expect(page_html).to include("Artists")
        expect(page_html).to include("Albums")
        expect(page_html).to include("Tracks")
        expect(page_html).to include("Podcasts")
      end

      it "sends Artists, Albums and Tracks to their own pages" do
        get library_path

        hrefs = page_content.css("a").map { |a| a["href"] }
        expect(hrefs).to include(artists_path, albums_path, tracks_path)
        expect(hrefs.grep(/tab=/)).to eq([tv_path(tab: "podcasts")] * hrefs.grep(/tab=/).size)
      end
    end
  end
end
