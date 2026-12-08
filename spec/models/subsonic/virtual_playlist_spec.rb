require "rails_helper"

RSpec.describe Subsonic::VirtualPlaylist do
  let(:user) { create(:user) }

  describe "#entry" do
    # getPlaylists lists all three on every call the apps make.
    %w[all podcasts favorites].each do |id|
      it "reads the #{id} list's song count and duration in one query" do
        track = create(:track, user: user)
        create(:favorite, user: user, favorable: track)
        create(:track, user: user, artist: create(:artist, :podcast, user: user))
        playlist = described_class.new(user, id)

        expect(queries_during { playlist.entry }).to eq(1)
      end
    end
  end
end
