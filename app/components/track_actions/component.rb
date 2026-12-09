module TrackActions
  # A track row's actions: favorite and add to playlist, then a More menu
  # with Add to queue, the album and artist, Download and Edit.
  class Component < ViewComponent::Base
    MENU_ITEM = "block w-full text-left px-4 py-2 text-sm text-ink hover:bg-raised hover:text-interactive"

    # The page's own items, after the track's: a playlist adds Remove.
    renders_many :menu_items

    def initialize(track:, favorited:)
      @track = track
      @favorited = favorited
    end

    private

    attr_reader :track, :favorited

    def downloadable? = track.audio_file.attached?
  end
end
