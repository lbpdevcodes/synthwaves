require "rails_helper"

RSpec.describe SmartPlaylistSearch do
  describe "#matching_ids" do
    it "keeps every id, in the list's order, when the query is blank" do
      tracks = create_list(:track, 3)
      ids = tracks.map(&:id).reverse

      expect(described_class.new(track_ids: ids, query: " ").matching_ids).to eq(ids)
    end

    it "keeps only the ids whose track matches, in the list's order" do
      first = create(:track, title: "Neon Sunset")
      other = create(:track, title: "Ocean Waves")
      last = create(:track, title: "Neon Rain")

      search = described_class.new(track_ids: [last.id, other.id, first.id], query: "neon")

      expect(search.matching_ids).to eq([last.id, first.id])
    end

    it "leaves out a matching track that isn't on the list" do
      listed = create(:track, title: "Neon Sunset")
      create(:track, title: "Neon Rain")

      expect(described_class.new(track_ids: [listed.id], query: "neon").matching_ids).to eq([listed.id])
    end
  end

  describe "#total" do
    it "counts the whole list, whatever the query" do
      listed = create(:track, title: "Neon Sunset")
      other = create(:track, title: "Ocean Waves")

      expect(described_class.new(track_ids: [listed.id, other.id], query: "neon").total).to eq(2)
    end
  end

  describe "#place" do
    it "is the track's place in the whole list, counted from 1, whatever the query" do
      search = described_class.new(track_ids: [30, 10, 20], query: "neon")

      expect(search.place(20)).to eq(3)
    end
  end
end
