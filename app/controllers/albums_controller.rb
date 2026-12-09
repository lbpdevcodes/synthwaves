class AlbumsController < ApplicationController
  include Orderable
  include ModalForm
  include DestroyRedirect

  # Enough for a whole album, as Apple shows one; a podcast's album pages on.
  TRACKS_PER_PAGE = 100

  def index
    @query = params[:q]
    @sort = sort_column(Album, default: "created_at")
    @direction = sort_direction
    scope = Current.user.albums.music.includes(:artist, cover_image_attachment: :blob)
      .search(@query)
      .order(@sort => @direction)
    @pagy, @albums = pagy(:offset, scope)
  end

  def show
    @album = Current.user.albums.includes(:artist, tracks: :artist).find(params[:id])
    @sort = sort_column(Track, default: "disc_number")
    @direction = sort_direction(default: "asc")

    scope = if @sort == "disc_number"
      @album.tracks.order(disc_number: @direction, track_number: @direction)
    else
      @album.tracks.order(@sort => @direction)
    end

    @total_tracks = scope.count
    @total_duration = @album.tracks.sum(:duration)
    @display_year = @album.year || @album.tracks.where.not(release_year: nil).pick(:release_year)
    @genre_tags = @album.tracks.joins(:tags).where(tags: {tag_type: "genre"}).distinct.pluck("tags.name").first(5)
    @all_tracks = @album.tracks
    @pagy, @tracks = pagy(:offset, scope.preload(TrackRow::Component::PRELOAD), limit: TRACKS_PER_PAGE)
    @discs = @tracks.group_by(&:disc_number)
    @multi_disc = @sort == "disc_number" && @album.multi_disc?
    @more_albums = @album.more_by_artist.load
    @favorited_track_ids = Current.user.favorited_ids_for("Track")
  end

  def new
    @album = Current.user.albums.new(artist: prefilled_artist)
  end

  def create
    @album = Current.user.albums.new
    if AlbumSave.call(@album, album_params)
      respond_created @album, notice: "Album created."
    else
      render :new, status: :unprocessable_content
    end
  end

  def edit
    @album = Current.user.albums.find(params[:id])
  end

  def destroy
    @album = Current.user.albums.find(params[:id])
    @album.destroy
    redirect_after_destroy album_path(@album), parent: artist_path(@album.artist), notice: "Album deleted."
  end

  def merge
    @album = Current.user.albums.find(params[:id])
    source = Current.user.albums.find(params[:source_album_id])
    AlbumMergeService.call(target: @album, source: source)
    redirect_to @album, notice: "Merged \"#{source.title}\" into this album."
  rescue AlbumMergeService::Error => e
    redirect_to @album, alert: e.message
  end

  def refresh
    album = Current.user.albums.find(params[:id])

    unless album.youtube_playlist_url.present?
      redirect_to album, alert: "This album has no YouTube playlist URL to refresh from."
      return
    end

    # Counted across the library: a music import files each new video under its
    # own artist's album, not necessarily this one.
    track_count_before = Current.user.tracks.count
    YoutubePlaylistImportService.call(album.youtube_playlist_url, category: album.artist.category, api_key: Current.user.youtube_api_key, user: Current.user)
    new_count = Current.user.tracks.count - track_count_before

    if new_count > 0
      redirect_to album, notice: "#{new_count} new #{"episode".pluralize(new_count)} added."
    else
      redirect_to album, notice: "No new episodes found."
    end
  rescue YoutubePlaylistImportService::Error => e
    redirect_to album, alert: "Refresh failed: #{e.message}"
  end

  def download_audio
    album = Current.user.albums.find(params[:id])

    tracks = album.tracks.where.not(youtube_video_id: [nil, ""]).reject { |t| t.audio_file.attached? }

    if album.tracks.where.not(youtube_video_id: [nil, ""]).none?
      redirect_to album, alert: "No YouTube tracks to download."
      return
    end

    if tracks.empty?
      redirect_to album, notice: "All tracks already have audio."
      return
    end

    tracks.each do |track|
      url = "https://www.youtube.com/watch?v=#{track.youtube_video_id}"
      MediaDownloadJob.perform_later(track.id, url, user_id: Current.user.id)
    end

    redirect_to album, notice: "Downloading audio for #{tracks.size} #{"track".pluralize(tracks.size)}."
  end

  def update
    @album = Current.user.albums.find(params[:id])
    if AlbumSave.call(@album, album_params)
      respond_saved @album, notice: "Album updated."
    else
      render :edit, status: :unprocessable_content
    end
  end

  def fetch_cover
    album = Current.user.albums.find(params[:id])

    result = CoverArtSearchService.call(album)

    if result == :not_found
      redirect_to album, alert: "No cover art found."
    else
      redirect_to album, notice: "Cover art updated from #{result} source."
    end
  end

  def create_playlist
    album = Current.user.albums.find(params[:id])
    playlist = Current.user.playlists.create!(name: album.title)
    playlist.add_tracks(album.tracks.order(:disc_number, :track_number))

    redirect_to playlist, notice: "Playlist created from #{album.title}"
  end

  private

  def album_params
    params.require(:album).permit(:title, :artist_name, :year, :genre, :youtube_playlist_url, :cover_image)
  end

  def prefilled_artist
    Current.user.artists.find(params[:artist_id]) if params[:artist_id].present?
  end
end
