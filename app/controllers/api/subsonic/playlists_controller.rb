class API::Subsonic::PlaylistsController < API::Subsonic::BaseController
  VIRTUAL_PLAYLIST_IDS = Subsonic::VirtualPlaylist.ids

  def get_playlists
    virtual = Subsonic::VirtualPlaylist.all(current_user).map(&:entry)
    stored = Subsonic::PlaylistSerializer.to_entries(current_user.playlists, owner: current_user.email_address)
    render_subsonic(playlists: {playlist: virtual + stored})
  end

  def get_playlist
    return render_virtual_playlist(Subsonic::VirtualPlaylist.new(current_user, params[:id])) if params[:id].in?(VIRTUAL_PLAYLIST_IDS)

    render_playlist(current_user.playlists.find(params[:id]))
  rescue ActiveRecord::RecordNotFound
    render_subsonic_error(70, "Playlist not found")
  end

  def create_playlist
    if params[:playlistId].in?(VIRTUAL_PLAYLIST_IDS)
      render_subsonic_error(70, "Cannot modify a virtual playlist")
      return
    end

    if params[:playlistId].present?
      playlist = current_user.playlists.find(params[:playlistId])
      playlist.update!(name: params[:name]) if params[:name].present?
    else
      playlist = current_user.playlists.create!(name: params[:name] || "New Playlist")
    end

    if params[:songId].present?
      song_ids = Array(params[:songId])
      playlist.playlist_tracks.destroy_all
      song_ids.each_with_index do |id, i|
        playlist.playlist_tracks.create!(track_id: id, position: i + 1)
      end
    end

    render_subsonic(playlist: playlist_to_entry(playlist))
  rescue ActiveRecord::RecordNotFound
    render_subsonic_error(70, "Playlist not found")
  end

  def delete_playlist
    if params[:id].in?(VIRTUAL_PLAYLIST_IDS)
      render_subsonic_error(70, "Cannot delete a virtual playlist")
      return
    end

    playlist = current_user.playlists.find(params[:id])
    playlist.destroy!
    render_subsonic
  rescue ActiveRecord::RecordNotFound
    render_subsonic_error(70, "Playlist not found")
  end

  # A synthwaves extension: saves the playlist in a new random order and
  # answers like getPlaylist, with the entries in that order. A virtual
  # playlist (all, podcasts, favorites) keeps its order until the next Shuffle.
  def shuffle_playlist
    return render_missing_param(:id) if params[:id].blank?
    return shuffle_virtual_playlist(Subsonic::VirtualPlaylist.new(current_user, params[:id])) if params[:id].in?(VIRTUAL_PLAYLIST_IDS)

    playlist = current_user.playlists.find(params[:id])
    playlist.shuffle!
    render_playlist(playlist)
  rescue ActiveRecord::RecordNotFound
    render_subsonic_error(70, "Playlist not found")
  end

  private

  # A stored playlist with its playable entries, in saved order.
  def render_playlist(playlist)
    entries = playlist.playlist_tracks.includes(track: [:album, :artist, :audio_file_attachment])
    render_subsonic(playlist: playlist_to_entry(playlist).merge(
      entry: entries.filter_map { |pt| track_to_child(pt.track) if pt.track.audio_file.attached? }
    ))
  end

  def shuffle_virtual_playlist(virtual)
    virtual.shuffle!
    render_virtual_playlist(virtual)
  end

  def render_virtual_playlist(virtual)
    render_subsonic(playlist: virtual.entry.merge(entry: virtual.songs.map { |t| track_to_child(t) }))
  end

  def playlist_to_entry(playlist)
    Subsonic::PlaylistSerializer.to_entry(playlist, owner: current_user.email_address)
  end
end
