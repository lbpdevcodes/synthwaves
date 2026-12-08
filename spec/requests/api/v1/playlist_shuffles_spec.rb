require "rails_helper"

RSpec.describe "API::V1::PlaylistShuffles", type: :request do
  let(:user) { create(:user) }
  let(:api_key) { create(:api_key, user: user) }
  let(:token) { JWTService.encode({user_id: user.id, api_key_id: api_key.id}) }
  let(:auth_headers) { {"Authorization" => "Bearer #{token}"} }
  let(:playlist) { create(:playlist, user: user) }

  describe "POST /api/v1/playlists/:playlist_id/shuffle" do
    let(:tracks) { create_list(:track, 4, user: user) }

    before { playlist.add_tracks(tracks) }

    it "saves a new order of the same tracks, numbered 1..N, and answers the count" do
      before_order = playlist.playlist_tracks.map(&:track)

      post "/api/v1/playlists/#{playlist.id}/shuffle", headers: auth_headers

      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq("shuffled" => 4)
      after = playlist.playlist_tracks.reload
      expect(after.map(&:track)).to match_array(tracks)
      expect(after.map(&:track)).not_to eq(before_order)
      expect(after.map(&:position)).to eq([1, 2, 3, 4])
    end

    it "returns not found for another user's playlist" do
      other_playlist = create(:playlist)

      post "/api/v1/playlists/#{other_playlist.id}/shuffle", headers: auth_headers

      expect(response).to have_http_status(:not_found)
    end

    it "returns unauthorized without a token" do
      post "/api/v1/playlists/#{playlist.id}/shuffle"

      expect(response).to have_http_status(:unauthorized)
    end
  end
end
