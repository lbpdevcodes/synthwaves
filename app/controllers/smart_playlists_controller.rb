class SmartPlaylistsController < ApplicationController
  include InPlaceRefresh

  before_action :set_definition, only: [:show, :shuffle]

  def index
    @definitions = SmartPlaylistService.all_definitions
  end

  def show
    ids = SmartPlaylistService.track_ids(user: Current.user, playlist_id: @playlist_id)
    @search = SmartPlaylistSearch.new(track_ids: ids, query: params[:q])
    @pagy, page_ids = pagy(:offset, @search.matching_ids, limit: 50)
    @tracks = Track.where(id: page_ids).in_order_of(:id, page_ids).preload(TrackRow::Component::PRELOAD)
    @favorited_track_ids = Current.user.favorited_ids_for("Track")
  end

  def shuffle
    SmartPlaylistService.shuffle!(user: Current.user, playlist_id: @playlist_id)
    respond_in_place "Shuffled #{@definition[:name]}.", fallback: smart_playlist_path(@playlist_id)
  end

  private

  def set_definition
    @playlist_id = params[:id].to_sym
    @definition = SmartPlaylistService::DEFINITIONS[@playlist_id]
    redirect_to smart_playlists_path unless @definition
  end
end
