require "rails_helper"

# /music is the Library: where a phone's Library tab lands, and where the
# sidebar's Library heading goes. Its old tabs live on their own pages now.
RSpec.describe "Music", type: :request do
  let(:user) { create(:user) }

  describe "GET /music" do
    it "requires authentication" do
      get music_path
      expect(response).to redirect_to(new_session_path)
    end

    context "when signed in" do
      before { login_user(user) }

      def categories = page_content.css("[data-library-categories] a")

      def category_text(link, part) = link.at_css("[data-category-#{part}]")&.text&.strip

      it "is the Library" do
        get music_path

        expect(page_content.at_css("h1").text.strip).to eq("Library")
      end

      it "lists the library's categories, each linking to its page" do
        get music_path

        expect(categories.to_h { |a| [category_text(a, "label"), a["href"]] }).to eq(
          "Playlists" => playlists_path,
          "Favorites" => smart_playlist_path(:favorites),
          "Artists" => artists_path,
          "Albums" => albums_path,
          "Songs" => tracks_path,
          "Radio" => internet_radio_stations_path,
          "Podcasts" => tv_path(tab: "podcasts"),
          "History" => play_histories_path,
          "Downloads" => downloads_path
        )
      end

      it "counts the user's own artists, albums, songs and playlists" do
        create_list(:track, 3, user: user)
        create(:playlist, user: user)
        create(:track)

        get music_path

        counts = categories.to_h { |a| [category_text(a, "label"), category_text(a, "count")] }
        expect(counts.slice("Artists", "Albums", "Songs", "Playlists")).to eq("Artists" => "3", "Albums" => "3", "Songs" => "3", "Playlists" => "1")
      end

      it "shows the recently added albums, newest first" do
        older = create(:album, user: user, title: "Older Album")
        create(:track, album: older, user: user, created_at: 2.days.ago)
        newer = create(:album, user: user, title: "Newer Album")
        create(:track, album: newer, user: user, created_at: 1.hour.ago)

        get music_path

        section = page_content.at_css("[data-recently-added]").text
        expect(section.index("Newer Album")).to be < section.index("Older Album")
      end

      it "draws the recently added albums as album cards" do
        create(:track, album: create(:album, user: user, title: "OutRun"), user: user)

        get music_path

        titles = page_content.css("[data-recently-added] [data-album-card-title]").map { |title| title.text.strip }
        expect(titles).to eq(["OutRun"])
      end

      it "leaves other users' albums out of recently added" do
        create(:track, album: create(:album, title: "Not Mine"))

        get music_path

        expect(page_html).not_to include("Not Mine")
      end

      it "offers Upload and Import from YouTube" do
        get music_path

        hrefs = page_content.css("a").map { |a| a["href"] }
        expect(hrefs).to include(new_track_path, new_youtube_import_path)
      end

      it "shows the Library for a tab it doesn't know" do
        get music_path(tab: "bogus")

        expect(response).to have_http_status(:ok)
        expect(page_content.at_css("h1").text.strip).to eq("Library")
      end

      {
        "artists" => "/artists",
        "albums" => "/albums",
        "tracks" => "/tracks",
        "playlists" => "/playlists",
        "radio" => "/external_streams",
        "internet_radio" => "/internet-radio"
      }.each do |tab, page|
        it "sends the old #{tab} tab to #{page}, permanently" do
          get music_path(tab: tab)

          expect(response).to have_http_status(:moved_permanently)
          expect(response.location).to eq("http://www.example.com#{page}")
        end
      end

      it "keeps the old tab's filters on the way" do
        get music_path(tab: "internet_radio", category: "jazz", q: "fm")

        expect(response.location).to eq("http://www.example.com/internet-radio?category=jazz&q=fm")
      end
    end
  end
end
