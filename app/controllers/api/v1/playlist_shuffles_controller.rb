class API::V1::PlaylistShufflesController < API::V1::BaseController
  before_action :set_playlist

  # Saves the playlist's entries in a new random order, numbered 1..N.
  def create
    @playlist.shuffle!

    render json: {shuffled: @playlist.playlist_tracks.size}
  end

  private

  def set_playlist
    @playlist = current_user.playlists.find(params[:playlist_id])
  rescue ActiveRecord::RecordNotFound
    render_not_found
  end
end
