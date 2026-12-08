class API::Subsonic::PlaylistsController < API::Subsonic::BaseController
  VIRTUAL_PLAYLIST_IDS = %w[all podcasts favorites].freeze

  def get_playlists
    playlists = current_user.playlists
    render_subsonic(playlists: {
      playlist: [all_tracks_virtual_entry, podcasts_virtual_entry, favorites_virtual_entry] + playlists.map { |p| playlist_to_entry(p) }
    })
  end

  def get_playlist
    if params[:id] == "all"
      tracks = current_user.tracks.music.streamable.includes(:album, :artist).order(:title)
      render_subsonic(playlist: all_tracks_virtual_entry.merge(
        entry: tracks.map { |t| track_to_child(t) }
      ))
      return
    end

    if params[:id] == "podcasts"
      tracks = recent_podcast_episodes
      render_subsonic(playlist: podcasts_virtual_entry.merge(
        entry: tracks.map { |t| track_to_child(t) }
      ))
      return
    end

    if params[:id] == "favorites"
      tracks = streamable_favorite_tracks.includes(:album, :artist)
      render_subsonic(playlist: favorites_virtual_entry.merge(
        entry: tracks.map { |t| track_to_child(t) }
      ))
      return
    end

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
  # answers like getPlaylist, with the entries in that order.
  def shuffle_playlist
    return render_missing_param(:id) if params[:id].blank?
    return render_subsonic_error(70, "Cannot modify a virtual playlist") if params[:id].in?(VIRTUAL_PLAYLIST_IDS)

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

  def all_tracks_virtual_entry
    {
      id: "all",
      name: "All Tracks",
      songCount: current_user.tracks.music.streamable.count,
      duration: current_user.tracks.music.streamable.sum(:duration).to_i,
      owner: current_user.email_address,
      public: false
    }
  end

  def podcasts_virtual_entry
    tracks = recent_podcast_episodes
    {
      id: "podcasts",
      name: "Podcasts",
      songCount: tracks.size,
      duration: tracks.sum(&:duration).to_i,
      owner: current_user.email_address,
      public: false
    }
  end

  def favorites_virtual_entry
    {
      id: "favorites",
      name: "Favorites",
      songCount: streamable_favorite_tracks.count,
      duration: streamable_favorite_tracks.sum(:duration).to_i,
      owner: current_user.email_address,
      public: false
    }
  end

  def streamable_favorite_tracks
    current_user.favorite_tracks.streamable
  end

  def recent_podcast_episodes
    podcast_artist_ids = current_user.artists.podcast.pluck(:id)
    return Track.none if podcast_artist_ids.empty?

    track_ids = podcast_artist_ids.flat_map do |artist_id|
      current_user.tracks.streamable
        .where(artist_id: artist_id)
        .order(created_at: :desc)
        .limit(5)
        .pluck(:id)
    end

    current_user.tracks.streamable.includes(:album, :artist)
      .where(id: track_ids)
      .order(created_at: :desc)
  end

  def playlist_to_entry(playlist)
    Subsonic::PlaylistSerializer.to_entry(playlist, owner: current_user.email_address)
  end
end
