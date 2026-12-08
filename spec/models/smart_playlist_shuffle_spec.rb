require "rails_helper"

RSpec.describe SmartPlaylistShuffle do
  let(:user) { create(:user) }
  let(:ids) { (1..20).to_a }

  def shuffle(seed:) = described_class.new(user: user, list: "favorites", seed: seed)

  describe "#arrange" do
    it "keeps every id" do
      expect(shuffle(seed: 7).arrange(ids)).to match_array(ids)
    end

    it "puts the same ids in the same order however they arrive" do
      expect(shuffle(seed: 7).arrange(ids)).to eq(shuffle(seed: 7).arrange(ids.reverse))
    end

    it "orders them differently under another seed" do
      expect(shuffle(seed: 7).arrange(ids)).not_to eq(shuffle(seed: 8).arrange(ids))
    end

    it "orders the ids two lists share the same way in both" do
      evens = ids.select(&:even?)

      expect(shuffle(seed: 7).arrange(ids).select(&:even?)).to eq(shuffle(seed: 7).arrange(evens))
    end

    it "mixes a new id in among the others" do
      places = (1..20).map { |seed| shuffle(seed: seed).arrange(ids + [21]).index(21) }

      expect(places.uniq.size).to be > 5
    end
  end

  describe ".arrange" do
    it "leaves the ids in the list's own order until the user shuffles it" do
      expect(user.smart_playlist_shuffles.arrange(ids, list: :favorites)).to eq(ids)
    end

    it "puts them in the order of the user's shuffle of that list" do
      saved = user.smart_playlist_shuffles.create!(list: "favorites", seed: 7)

      expect(user.smart_playlist_shuffles.arrange(ids, list: :favorites)).to eq(saved.arrange(ids))
    end

    it "ignores the user's shuffle of another list" do
      user.smart_playlist_shuffles.create!(list: "most_played", seed: 7)

      expect(user.smart_playlist_shuffles.arrange(ids, list: :favorites)).to eq(ids)
    end

    it "ignores another user's shuffle" do
      create(:user).smart_playlist_shuffles.create!(list: "favorites", seed: 7)

      expect(user.smart_playlist_shuffles.arrange(ids, list: :favorites)).to eq(ids)
    end
  end

  describe "#reshuffle!" do
    it "saves the shuffle" do
      expect { user.smart_playlist_shuffles.build(list: "favorites").reshuffle!(ids) }
        .to change { user.smart_playlist_shuffles.count }.by(1)
    end

    it "always changes the order of two ids, starting from the list's own order" do
      saved = user.smart_playlist_shuffles.build(list: "favorites")

      30.times do |n|
        shown = user.smart_playlist_shuffles.arrange([1, 2], list: :favorites)
        saved.reshuffle!([1, 2], random: Random.new(n))
        expect(user.smart_playlist_shuffles.arrange([1, 2], list: :favorites)).not_to eq(shown)
      end
    end

    it "saves a list of one or none without looking for a new order" do
      expect { user.smart_playlist_shuffles.build(list: "favorites").reshuffle!([1]) }.not_to raise_error
      expect { user.smart_playlist_shuffles.build(list: "podcasts").reshuffle!([]) }.not_to raise_error
    end
  end

  it "keeps one shuffle per list for each user" do
    user.smart_playlist_shuffles.create!(list: "favorites", seed: 1)

    expect(user.smart_playlist_shuffles.build(list: "favorites", seed: 2)).not_to be_valid
  end
end
