class SearchController < ApplicationController
  NO_RESULTS = {artists: [], albums: [], tracks: []}.freeze

  # What the page's cards and rows read: an artist's avatar is its newest
  # album cover, an album card its cover, a song a TrackRow.
  PAGE_PRELOADS = {
    artists: {albums: {cover_image_attachment: :blob}},
    albums: {cover_image_attachment: :blob},
    tracks: TrackRow::Component::PRELOAD
  }.freeze

  def index
    @query = params[:q].to_s.strip
    @genre = params[:genre].presence
    @year_from = params[:year_from].presence&.to_i
    @year_to = params[:year_to].presence&.to_i
    @favorites_only = params[:favorites_only] == "1"
    @genres = Album.distinct.pluck(:genre).compact.sort
    @results = page_results
    @favorited_track_ids = Current.user.favorited_ids_for("Track")
  end

  def dropdown
    @query = params[:q].to_s.strip
    @results = if @query.present?
      SearchService.call(query: @query, limit: 5, user: Current.user)
    else
      NO_RESULTS
    end
    render layout: false
  end

  private

  def page_results
    return NO_RESULTS if @query.blank?

    results = SearchService.call(
      query: @query, genre: @genre, year_from: @year_from,
      year_to: @year_to, favorites_only: @favorites_only, user: Current.user
    )
    results.to_h { |kind, found| [kind, found.preload(PAGE_PRELOADS.fetch(kind))] }
  end
end
