require "rails_helper"

RSpec.describe Artist, type: :model do
  describe "associations" do
    it { should belong_to(:user) }
    it { should have_many(:albums).dependent(:destroy) }
    it { should have_many(:tracks).dependent(:destroy) }
    it { should have_many(:favorites).dependent(:destroy) }
  end

  describe "validations" do
    subject { build(:artist) }

    it { should validate_presence_of(:name) }
    it { should validate_uniqueness_of(:name).scoped_to(:user_id) }
  end

  describe "category" do
    it "defaults to music" do
      artist = Artist.new(name: "Test")
      expect(artist.category).to eq("music")
      expect(artist).to be_music
    end

    it "can be set to podcast" do
      artist = create(:artist, :podcast)
      expect(artist).to be_podcast
      expect(artist).not_to be_music
    end

    it "validates category inclusion" do
      artist = build(:artist)
      expect { artist.category = "invalid" }.to raise_error(ArgumentError)
    end
  end

  describe "scopes" do
    let!(:music_artist) { create(:artist, category: "music") }
    let!(:podcast_artist) { create(:artist, :podcast) }

    it ".music returns only music artists" do
      expect(Artist.music).to include(music_artist)
      expect(Artist.music).not_to include(podcast_artist)
    end

    it ".podcast returns only podcast artists" do
      expect(Artist.podcast).to include(podcast_artist)
      expect(Artist.podcast).not_to include(music_artist)
    end

    describe ".search" do
      let!(:artist1) { create(:artist, name: "Pink Floyd") }
      let!(:artist2) { create(:artist, name: "Led Zeppelin") }

      it "returns artists matching the query" do
        results = Artist.search("Pink")
        expect(results).to include(artist1)
        expect(results).not_to include(artist2)
      end

      it "is case-insensitive" do
        results = Artist.search("pink")
        expect(results).to include(artist1)
      end

      it "returns no results when nothing matches" do
        results = Artist.search("Nonexistent")
        expect(results).to be_empty
      end

      it "returns all artists when query is blank" do
        results = Artist.search("")
        expect(results).to include(artist1, artist2)
      end

      it "returns all artists when query is nil" do
        results = Artist.search(nil)
        expect(results).to include(artist1, artist2)
      end
    end
  end

  describe "#top_tracks" do
    let(:user) { create(:user) }
    let(:artist) { create(:artist, user: user) }
    let(:album) { create(:album, artist: artist, year: 1987) }

    def song(title, number, on: album) = create(:track, title: title, artist: artist, album: on, user: user, disc_number: 1, track_number: number)

    def play(track, times) = create_list(:play_history, times, user: user, track: track)

    it "puts the most-played songs first" do
      opener = song("Opener", 1)
      hit = song("Hit", 2)
      play(hit, 3)
      play(opener, 1)

      expect(artist.top_tracks.map(&:title)).to eq(["Hit", "Opener"])
    end

    it "follows album order where the plays are even, oldest album first" do
      later = create(:album, artist: artist, year: 1990)
      song("Later Opener", 1, on: later)
      song("Second", 2)
      song("First", 1)

      expect(artist.top_tracks.map(&:title)).to eq(["First", "Second", "Later Opener"])
    end

    it "lists ten at most" do
      11.times { |n| song("Song #{n}", n + 1) }

      expect(artist.top_tracks.length).to eq(10)
    end

    it "lists only the artist's own songs" do
      song("Mine", 1)
      create(:track, title: "Theirs")

      expect(artist.top_tracks.map(&:title)).to eq(["Mine"])
    end
  end

  describe "#cover" do
    let(:artist) { create(:artist) }

    def album(added:, cover:)
      create(:album, *[(:with_cover_image if cover)].compact, artist: artist, user: artist.user, created_at: added)
    end

    it "is the cover of the most recently added album" do
      album(added: 2.days.ago, cover: true)
      newest = album(added: 1.day.ago, cover: true)

      expect(artist.cover.record).to eq(newest)
    end

    it "passes over a newer album that has no cover" do
      covered = album(added: 2.days.ago, cover: true)
      album(added: 1.day.ago, cover: false)

      expect(artist.cover.record).to eq(covered)
    end

    it "chooses among the albums it is given" do
      covered = album(added: 2.days.ago, cover: true)
      album(added: 1.day.ago, cover: true)

      expect(artist.cover(among: [covered]).record).to eq(covered)
    end

    it "is nil when no album has a cover" do
      album(added: 1.day.ago, cover: false)

      expect(artist.cover).to be_nil
    end
  end

  describe "#index_letter" do
    def letter(name) = build(:artist, name: name).index_letter

    it "is the name's first letter, in capitals" do
      expect(letter("abba")).to eq("A")
    end

    it "drops an accent" do
      expect(letter("Édith Piaf")).to eq("E")
    end

    it "is # for a name that opens with anything but a letter" do
      expect([letter("2Pac"), letter("!!!"), letter("東京事変")]).to all(eq("#"))
    end
  end

  describe ".sorted" do
    it "orders by name whatever the case" do
      %w[beta Charlie Alpha].each { |name| create(:artist, name: name) }

      expect(Artist.sorted("name", "asc").map(&:name)).to eq(%w[Alpha beta Charlie])
      expect(Artist.sorted("name", "desc").map(&:name)).to eq(%w[Charlie beta Alpha])
    end

    it "orders by any other column as it is" do
      older = create(:artist, created_at: 2.days.ago)
      newer = create(:artist, created_at: 1.day.ago)

      expect(Artist.sorted("created_at", "desc")).to eq([newer, older])
    end
  end
end
