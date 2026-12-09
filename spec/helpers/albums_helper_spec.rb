require "rails_helper"

RSpec.describe AlbumsHelper, type: :helper do
  describe "#album_genres" do
    let(:album) { build(:album, genre: "Electronic") }

    it "names the genres its tracks are tagged with" do
      expect(helper.album_genres(album, ["synthwave", "dark synth"])).to eq("Synthwave, Dark Synth")
    end

    it "falls back to the album's own genre" do
      expect(helper.album_genres(album, [])).to eq("Electronic")
    end

    it "is nil when the album has neither" do
      expect(helper.album_genres(build(:album, genre: nil), [])).to be_nil
    end
  end
end
