class ArtistsController < ApplicationController
  include Orderable
  include ModalForm
  include DestroyRedirect

  # The A–Z list's rows are small, so a page holds most libraries' letters whole.
  ARTISTS_PER_PAGE = 100

  def index
    @query = params[:q]
    @sort = sort_column(Artist, default: "name")
    @direction = sort_direction(default: (@sort == "name") ? "asc" : "desc")
    scope = Current.user.artists.music.includes(albums: {cover_image_attachment: :blob})
      .search(@query)
      .sorted(@sort, @direction)
    @pagy, @artists = pagy(:offset, scope, limit: ARTISTS_PER_PAGE)
  end

  def show
    @artist = Current.user.artists.find(params[:id])
    @albums = @artist.albums.includes(:tracks, cover_image_attachment: :blob).order(:year)
    @top_tracks = @artist.top_tracks.preload(TrackRow::Component::PRELOAD).load
    @favorited_track_ids = Current.user.favorited_ids_for("Track")
  end

  def new
    @artist = Current.user.artists.new
  end

  def create
    @artist = Current.user.artists.new(artist_params)
    if @artist.save
      respond_created @artist, notice: "Artist created."
    else
      render :new, status: :unprocessable_content
    end
  end

  def edit
    @artist = Current.user.artists.find(params[:id])
  end

  def update
    @artist = Current.user.artists.find(params[:id])
    if @artist.update(artist_params)
      respond_saved @artist, notice: "Artist updated."
    else
      render :edit, status: :unprocessable_content
    end
  end

  def destroy
    @artist = Current.user.artists.find(params[:id])
    @artist.destroy
    redirect_after_destroy artist_path(@artist), parent: artists_path, notice: "Artist deleted."
  end

  private

  def artist_params
    params.require(:artist).permit(:name, :category)
  end
end
