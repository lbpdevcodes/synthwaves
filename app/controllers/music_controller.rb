# /music is the Library: the library's categories and what was added lately.
# Its old tabs each have a page of their own, and a link to an old tab still
# lands there, filters and all.
class MusicController < ApplicationController
  TAB_PAGES = {
    "artists" => :artists_path,
    "albums" => :albums_path,
    "tracks" => :tracks_path,
    "playlists" => :playlists_path,
    "radio" => :external_streams_path,
    "internet_radio" => :internet_radio_stations_path
  }.freeze

  def show
    return redirect_to(tab_page, status: :moved_permanently) if tab_page

    @overview = LibraryOverview.new(Current.user)
  end

  private

  def tab_page
    route = TAB_PAGES[params[:tab]]
    route && public_send(route, request.query_parameters.except("tab"))
  end
end
