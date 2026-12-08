# A track row's add-to-playlist menu, fetched when the menu opens. A long list would otherwise carry one form
# per playlist in every row (SYN-92).
class PlaylistMenusController < ApplicationController
  def show
    @track = Current.user.tracks.find(params[:track_id])
  end
end
