require "rails_helper"

RSpec.describe "SmartPlaylists", type: :request do
  let(:user) { create(:user) }

  before { login_user(user) }

  describe "GET /smart-playlists" do
    it "returns success" do
      get smart_playlists_path
      expect(response).to have_http_status(:ok)
    end

    it "shows all smart playlist definitions" do
      get smart_playlists_path
      SmartPlaylistService::DEFINITIONS.each_value do |definition|
        expect(response.body).to include(definition[:name])
      end
    end
  end

  describe "GET /smart-playlists/:id" do
    context "with recently added songs" do
      let(:hero_title) { "Recently Added" }
      let(:song_count) { 2 }

      before do
        create_list(:track, 2, user: user)
        get smart_playlist_path(:recently_added)
      end

      it_behaves_like "a page with a collection hero"
    end

    it "returns success for a valid playlist" do
      get smart_playlist_path(:most_played)
      expect(response).to have_http_status(:ok)
    end

    it "shows playlist name and description" do
      get smart_playlist_path(:recently_added)
      expect(page_html).to include("Recently Added")
      expect(response.body).to include("Tracks added in the last 30 days")
    end

    it "shows tracks when they exist" do
      track = create(:track, title: "Neon Highway")
      3.times { create(:play_history, user: user, track: track) }

      get smart_playlist_path(:most_played)
      expect(response.body).to include("Neon Highway")
    end

    it "lists the user's favorited tracks on the Favorites playlist" do
      create(:favorite, user: user, favorable: create(:track, title: "Starred Synth"))
      create(:track, title: "Ignored Synth")

      get smart_playlist_path(:favorites)
      expect(response.body).to include("Starred Synth")
      expect(response.body).not_to include("Ignored Synth")
    end

    it "lets the user un-favorite a track from the Favorites playlist" do
      favorite = create(:favorite, user: user, favorable: create(:track, title: "Starred Synth"))

      get smart_playlist_path(:favorites)
      form = Nokogiri::HTML(response.body).at_css("form[action='#{favorite_path(favorite)}']")
      expect(form&.at_css("input[name='_method'][value='delete']")).to be_present
    end

    it "reads a page of favorites in the same number of queries however many tracks it shows" do
      create(:favorite, user: user, favorable: track_with_cover)
      one_track = queries_during { get smart_playlist_path(:favorites) }
      2.times { create(:favorite, user: user, favorable: track_with_cover) }
      three_tracks = queries_during { get smart_playlist_path(:favorites) }

      expect(three_tracks).to eq(one_track)
    end

    it "reads Most Played in the same number of queries however many tracks it shows" do
      create(:play_history, user: user, track: track_with_cover)
      one_track = queries_during { get smart_playlist_path(:most_played) }
      2.times { create(:play_history, user: user, track: track_with_cover) }
      three_tracks = queries_during { get smart_playlist_path(:most_played) }

      expect(three_tracks).to eq(one_track)
    end

    it "shows favorites 50 at a time, numbered on from the page before" do
      51.times { |i| create(:favorite, user: user, favorable: create(:track, user: user, title: format("Song %02d", i))) }

      get smart_playlist_path(:favorites)
      expect(row_numbers).to eq((1..50).to_a)

      get smart_playlist_path(:favorites, page: 2)
      expect(row_numbers).to eq([51])
    end

    it "opens the next page as a whole page, so it starts at the top" do
      51.times { |i| favorite(format("Song %02d", i)) }

      get smart_playlist_path(:favorites)

      expect(page_content.at_css(".pagy a[href*='page=2']")["data-turbo-frame"]).to eq("_top")
    end

    it "shows empty state when no tracks match" do
      get smart_playlist_path(:heavy_rotation)
      expect(response.body).to include("No tracks match this playlist yet")
    end

    it "redirects for invalid playlist id" do
      get smart_playlist_path(:nonexistent)
      expect(response).to redirect_to(smart_playlists_path)
    end

    context "without authentication" do
      it "redirects to login" do
        delete session_path
        get smart_playlists_path
        expect(response).to redirect_to(new_session_path)
      end
    end
  end

  describe "GET /smart-playlists/:id with a search" do
    it "offers a search box that reloads only the list and leaves focus alone on a plain visit" do
      favorite("Neon Sunset")

      get smart_playlist_path(:favorites)

      form = page_content.at_css("form[action='#{smart_playlist_path(:favorites)}'][method='get']")
      expect(page_content.at_css("turbo-frame##{form["data-turbo-frame"]} [data-controller~='song-row']")).to be_present
      expect(form.at_css("input[name='q']")).not_to have_attribute("autofocus")
    end

    it "lists only the songs on the list that match" do
      favorite("Neon Sunset")
      favorite("Ocean Waves")

      get smart_playlist_path(:favorites, q: "Neon")

      expect(shown_titles).to eq(["Neon Sunset"])
    end

    it "numbers each match by its place in the whole list" do
      favorite("Neon Sunset") # Favorites lists newest first, so the first favorite is third
      favorite("Ocean Waves")
      favorite("Desert Wind")

      get smart_playlist_path(:favorites, q: "Neon")

      expect(row_numbers).to eq([3])
    end

    it "counts the whole list in the hero" do
      favorite("Neon Sunset")
      favorite("Ocean Waves")
      favorite("Desert Wind")

      get smart_playlist_path(:favorites, q: "Neon")

      expect(page_content.at_css("[data-collection-meta]").text).to include("3 songs")
    end

    it "says when nothing on the list matches" do
      favorite("Neon Sunset")

      get smart_playlist_path(:favorites, q: "zzz")

      expect(page_content.text).to include(%(No tracks found for "zzz".))
      expect(page_content.text).not_to include("No tracks match this playlist yet")
    end

    it "offers no search box on an empty list, even one opened with a search" do
      get smart_playlist_path(:heavy_rotation, q: "zzz")

      expect(page_content.at_css("input[name='q']")).to be_nil
      expect(page_content.text).to include("No tracks match this playlist yet")
    end

    it "pages the matches 50 at a time, and the next page keeps the search" do
      51.times { |i| favorite(format("Neon %02d", i)) }
      favorite("Ocean Waves")

      get smart_playlist_path(:favorites, q: "Neon")
      expect(row_numbers).to eq((2..51).to_a)

      get page_content.at_css(".pagy a[href*='page=2']")["href"]
      expect(row_numbers).to eq([52])
    end

    it "lists every song when the search holds no words, only quote marks" do
      favorite("Neon Sunset")
      favorite("Ocean Waves")

      get smart_playlist_path(:favorites, q: %("))

      expect(response).to have_http_status(:ok)
      expect(shown_titles).to contain_exactly("Neon Sunset", "Ocean Waves")
    end

    it "keeps a saved Shuffle's order and places" do
      tracks = Array.new(8) { |i| favorite(i.even? ? "Neon #{i}" : "Ocean #{i}") }
      post shuffle_smart_playlist_path(:favorites)
      order = saved_order(tracks)
      neon = order.select { it.start_with?("Neon") }

      get smart_playlist_path(:favorites, q: "Neon")

      expect(shown_titles).to eq(neon)
      expect(row_numbers).to eq(neon.map { order.index(it) + 1 })
    end
  end

  describe "POST /smart-playlists/:id/shuffle" do
    let(:turbo) { {"Accept" => "text/vnd.turbo-stream.html, text/html"} }

    it "saves a new order and answers in place" do
      favorite("One")

      post shuffle_smart_playlist_path(:favorites), headers: turbo

      expect(user.smart_playlist_shuffles.where(list: "favorites")).to exist
      expect(Nokogiri::HTML(response.body).at_css("turbo-stream[action='refresh']:not([request-id])")).to be_present
      expect(flash[:notice]).to eq("Shuffled Favorites.")
    end

    it "lists the playlist in the new order, numbered from 1" do
      tracks = %w[One Two Three Four Five].map { favorite(it) }

      post shuffle_smart_playlist_path(:favorites), headers: turbo
      get smart_playlist_path(:favorites)

      expect(shown_titles).to eq(saved_order(tracks))
      expect(row_numbers).to eq([1, 2, 3, 4, 5])
    end

    it "keeps the new order across pages" do
      tracks = Array.new(51) { |i| favorite(format("Song %02d", i)) }

      post shuffle_smart_playlist_path(:favorites), headers: turbo
      get smart_playlist_path(:favorites, page: 2)

      expect(shown_titles).to eq(saved_order(tracks).last(1))
      expect(row_numbers).to eq([51])
    end

    it "goes back to the page after a plain form post" do
      post shuffle_smart_playlist_path(:most_played), headers: {"HTTP_REFERER" => smart_playlist_url(:most_played)}

      expect(response).to redirect_to(smart_playlist_url(:most_played))
    end

    it "refuses a playlist that doesn't exist" do
      post shuffle_smart_playlist_path(:nonexistent), headers: turbo

      expect(user.smart_playlist_shuffles).to be_empty
      expect(response).to redirect_to(smart_playlists_path)
    end

    it "is offered on the playlist's page, as Shuffle saved order in the More menu" do
      get smart_playlist_path(:deep_cuts)

      menu = page_content.at_css("[data-collection-hero] [data-controller~='dropdown']")
      expect(menu.at_css("form[action='#{shuffle_smart_playlist_path(:deep_cuts)}'] button").text.strip).to eq("Shuffle saved order")
    end

    context "with two or more tracks in every smart playlist" do
      before do
        played = ->(title, plays) { create(:track, user: user, title: title).tap { |t| create_list(:play_history, plays, user: user, track: t) } }
        [played.call("Hot 1", 3), played.call("Hot 2", 3)].each { create(:favorite, user: user, favorable: it) }
        played.call("Rare 1", 1)
        played.call("Rare 2", 2)
        create(:track, user: user, title: "Fresh 1")
        create(:track, user: user, title: "Fresh 2")
      end

      SmartPlaylistService::DEFINITIONS.each_key do |list|
        it "shuffles #{list} and lists the same tracks in the saved order" do
          members = SmartPlaylistService.call(user: user, playlist_id: list).to_a
          expect(members.size).to be >= 2

          post shuffle_smart_playlist_path(list), headers: turbo
          get smart_playlist_path(list)

          ids = user.smart_playlist_shuffles.find_by!(list: list.to_s).arrange(members.map(&:id))
          expect(shown_titles).to eq(members.index_by(&:id).values_at(*ids).map(&:title))
        end
      end
    end
  end

  # A track on an album of its own with a cover, so each row has its own artist, album and cover to read.
  def track_with_cover
    album = create(:album, :with_cover_image, user: user)
    create(:track, user: user, album: album, artist: album.artist)
  end

  def row_numbers
    Nokogiri::HTML(response.body).css("[data-song-row-target='trackNumber']").map { |n| n.text.to_i }
  end

  def favorite(title)
    create(:favorite, user: user, favorable: create(:track, user: user, title: title)).favorable
  end

  def shown_titles
    Nokogiri::HTML(response.body).css("[data-song-row-target='trackNumber']").map do |number|
      number.ancestors("[data-controller~='song-row']").first["data-song-row-title-value"]
    end
  end

  # The titles of these favorites in the order of the user's saved Shuffle of Favorites.
  def saved_order(tracks)
    ids = user.smart_playlist_shuffles.find_by!(list: "favorites").arrange(tracks.map(&:id))
    tracks.index_by(&:id).values_at(*ids).map(&:title)
  end
end
