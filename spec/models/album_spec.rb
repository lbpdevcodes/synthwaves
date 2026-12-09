require "rails_helper"

RSpec.describe Album, type: :model do
  describe "associations" do
    it { should belong_to(:artist) }
    it { should have_many(:tracks).dependent(:destroy) }
    it { should have_many(:favorites).dependent(:destroy) }
    it { should have_one_attached(:cover_image) }
  end

  describe "validations" do
    subject { build(:album) }

    it { should validate_presence_of(:title) }
    it { should validate_uniqueness_of(:title).scoped_to(:artist_id) }

    it "rejects an artist from another user's library" do
      album = build(:album, user: create(:user), artist: create(:artist))

      expect(album).not_to be_valid
      expect(album.errors[:artist]).to include("must be in the same library")
    end

    it "still saves other changes on an album already filed across libraries" do
      album = create(:album)
      album.update_columns(artist_id: create(:artist).id)

      expect(album.update(title: "Renamed")).to be true
    end
  end

  describe ".search" do
    let!(:abbey_road) { create(:album, title: "Abbey Road") }
    let!(:dark_side) { create(:album, title: "Dark Side of the Moon") }

    it "returns albums matching the query" do
      expect(Album.search("Abbey")).to include(abbey_road)
      expect(Album.search("Abbey")).not_to include(dark_side)
    end

    it "returns no albums when nothing matches" do
      expect(Album.search("Nonexistent")).to be_empty
    end

    it "returns all albums when query is blank" do
      expect(Album.search("")).to include(abbey_road, dark_side)
      expect(Album.search(nil)).to include(abbey_road, dark_side)
    end
  end

  describe ".with_streamable_tracks" do
    it "includes albums that have at least one streamable track" do
      album = create(:album)
      create(:track, album: album, artist: album.artist)

      expect(Album.with_streamable_tracks).to include(album)
    end

    it "excludes albums where all tracks are YouTube-only" do
      album = create(:album)
      create(:track, :youtube, album: album, artist: album.artist)

      expect(Album.with_streamable_tracks).not_to include(album)
    end

    it "includes albums with a mix of streamable and YouTube tracks" do
      album = create(:album)
      create(:track, album: album, artist: album.artist)
      create(:track, :youtube, album: album, artist: album.artist)

      expect(Album.with_streamable_tracks).to include(album)
    end

    it "excludes albums with no tracks" do
      album = create(:album)

      expect(Album.with_streamable_tracks).not_to include(album)
    end
  end

  describe "artist change cascade" do
    it "reassigns all tracks to the new artist when artist_id changes" do
      user = create(:user)
      old_artist = create(:artist, name: "Old Artist", user: user)
      new_artist = create(:artist, name: "New Artist", user: user)
      album = create(:album, artist: old_artist)
      track = create(:track, album: album, artist: old_artist)

      album.update!(artist: new_artist)

      expect(track.reload.artist).to eq(new_artist)
    end

    it "reindexes tracks search when artist changes" do
      user = create(:user)
      old_artist = create(:artist, name: "Old Artist", user: user)
      new_artist = create(:artist, name: "New Artist", user: user)
      album = create(:album, artist: old_artist)
      track = create(:track, album: album, artist: old_artist, title: "Cascade Song")

      album.update!(artist: new_artist)

      expect(Track.search("New Artist")).to include(track)
    end
  end

  describe "category scopes" do
    let!(:music_album) { create(:album, artist: create(:artist, category: "music")) }
    let!(:podcast_album) { create(:album, artist: create(:artist, :podcast)) }

    it ".music returns only albums belonging to music artists" do
      expect(Album.music).to include(music_album)
      expect(Album.music).not_to include(podcast_album)
    end

    it ".podcast returns only albums belonging to podcast artists" do
      expect(Album.podcast).to include(podcast_album)
      expect(Album.podcast).not_to include(music_album)
    end
  end

  describe "#cover_art_id" do
    let(:album) { create(:album) }

    def attach_cover
      album.cover_image.attach(io: StringIO.new("art"), filename: "cover.png", content_type: "image/png")
    end

    it "starts with the album's id" do
      expect(album.cover_art_id).to start_with("#{album.id}-")
    end

    it "changes when a cover is attached" do
      before = album.cover_art_id

      travel(1.minute) { attach_cover }

      expect(album.reload.cover_art_id).not_to eq(before)
    end

    it "changes when the cover is removed" do
      attach_cover
      before = album.reload.cover_art_id

      travel(1.minute) { album.cover_image.purge }

      expect(album.reload.cover_art_id).not_to eq(before)
    end
  end

  describe "cover image variants" do
    it "processes a resized cover through the image processor" do
      album = create(:album)
      album.cover_image.attach(io: file_fixture("test.png").open, filename: "cover.png", content_type: "image/png")

      variant = album.cover_image.variant(resize_to_limit: [1200, 1200]).processed

      expect(variant.image).to be_attached
    end
  end
end
