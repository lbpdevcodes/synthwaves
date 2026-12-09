require "rails_helper"

RSpec.describe SmartPlaylistsHelper, type: :helper do
  describe "#smart_playlist_art_classes" do
    it "gives every smart playlist a decor fill, labelled with its own on- role" do
      SmartPlaylistService::DEFINITIONS.each_key do |id|
        fill = helper.smart_playlist_art_classes(id)[/\bbg-(decor-\d)\b/, 1]

        expect(helper.smart_playlist_art_classes(id).split).to include("text-on-#{fill}"), "#{id} has no on- label for its fill"
      end
    end

    it "tells Favorites and Recently Added apart" do
      expect(helper.smart_playlist_art_classes(:favorites)).not_to eq(helper.smart_playlist_art_classes(:recently_added))
    end
  end
end
