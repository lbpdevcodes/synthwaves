require "rails_helper"

RSpec.describe "Search", type: :request do
  let(:user) { create(:user) }

  before { login_user(user) }

  describe "GET /search" do
    it "returns success without query" do
      get search_path
      expect(response).to have_http_status(:ok)
    end

    it "returns matching results" do
      create(:artist, name: "The Beatles", user: user)
      get search_path, params: {q: "Beatles"}
      expect(response).to have_http_status(:ok)
      expect(response.body).to include("The Beatles")
    end

    it "offers a download for matching tracks with audio" do
      track = create(:track, title: "Downloadable Anthem", user: user)
      get search_path, params: {q: "Downloadable"}
      expect(Nokogiri::HTML(response.body).at_css("a[href='#{download_track_path(track)}']")).to be_present
    end

    it "shows matching artists on a shelf of round cards" do
      artist = create(:artist, name: "Kavinsky", user: user)

      get search_path, params: {q: "Kavinsky"}

      card = page_content.at_css("[data-search-artists] a[href='#{artist_path(artist)}']")
      expect(card.text).to include("Kavinsky")
      expect(card.at_css(".rounded-full")).to be_present
    end

    it "shows matching albums on a shelf of covers" do
      album = create(:album, title: "OutRun", artist: create(:artist, user: user))

      get search_path, params: {q: "OutRun"}

      expect(page_content.at_css("[data-search-albums] a[href='#{album_path(album)}']").text).to include("OutRun")
    end

    it "lets the matching songs play together" do
      create_list(:track, 2, title: "Nightcall", user: user)

      get search_path, params: {q: "Nightcall"}

      songs = page_content.at_css("[data-controller~='play-all']")
      expect(songs.at_css("button[data-action='play-all#playAll']")).to be_present
      expect(songs.css("[data-track-list-rows] [data-controller~='song-row']").size).to eq(2)
    end

    it "costs the same queries for one matching artist and album as for several, covers included" do
      cover = -> { {io: StringIO.new("fake image"), filename: "cover.png", content_type: "image/png"} }
      add = ->(n) { create(:album, title: "Neon #{n}", artist: create(:artist, name: "Neon #{n}", user: user)).cover_image.attach(cover.call) }
      add.call(1)
      get search_path, params: {q: "Neon"}
      one = queries_during { get search_path, params: {q: "Neon"} }

      (2..4).each { |n| add.call(n) }
      several = queries_during { get search_path, params: {q: "Neon"} }

      expect(several).to eq(one)
    end

    it "costs the same queries for one matching song as for several, covers included" do
      cover = -> { {io: StringIO.new("fake image"), filename: "cover.png", content_type: "image/png"} }
      create(:track, title: "Anthem 1", user: user).album.cover_image.attach(cover.call)
      get search_path, params: {q: "Anthem"}
      one = queries_during { get search_path, params: {q: "Anthem"} }

      (2..4).each { |n| create(:track, title: "Anthem #{n}", user: user).album.cover_image.attach(cover.call) }
      several = queries_during { get search_path, params: {q: "Anthem"} }

      expect(several).to eq(one)
    end

    it "filters by genre" do
      artist = create(:artist, name: "DJ Pulse", user: user)
      create(:album, title: "Electric Nights", artist: artist, genre: "Electronic")
      create(:album, title: "Rock Nights", artist: artist, genre: "Rock")

      get search_path, params: {q: "Nights", genre: "Electronic"}
      expect(response).to have_http_status(:ok)
      expect(response.body).to include("Electric Nights")
      expect(response.body).not_to include("Rock Nights")
    end

    it "filters by year range" do
      artist = create(:artist, name: "Time Traveler", user: user)
      create(:album, title: "Old Times", artist: artist, year: 2010)
      create(:album, title: "New Times", artist: artist, year: 2023)

      get search_path, params: {q: "Times", year_from: 2020, year_to: 2025}
      expect(response).to have_http_status(:ok)
      expect(response.body).to include("New Times")
      expect(response.body).not_to include("Old Times")
    end

    it "filters by favorites only" do
      artist = create(:artist, name: "Fave Band", user: user)
      fav_album = create(:album, title: "Loved It", artist: artist)
      create(:album, title: "Skipped It", artist: artist)
      create(:favorite, user: user, favorable: fav_album)

      get search_path, params: {q: "It", favorites_only: "1"}
      expect(response).to have_http_status(:ok)
      expect(response.body).to include("Loved It")
      expect(response.body).not_to include("Skipped It")
    end

    it "populates genre select options" do
      create(:album, title: "Test", artist: create(:artist, user: user), genre: "Jazz")
      create(:album, title: "Test2", artist: create(:artist, user: user), genre: "Electronic")

      get search_path, params: {q: "Test"}
      expect(response.body).to include("Jazz")
      expect(response.body).to include("Electronic")
    end
  end
end
