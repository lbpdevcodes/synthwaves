module TrackTile
  # A song in the artist page's Top Songs grid, as Apple Music draws one: the
  # cover, the title, and the album and year under it. A tap plays from it,
  # and song_row#playTracks queues its siblings, so the page keeps every tile
  # in one container.
  class Component < ViewComponent::Base
    renders_one :trailing

    def initialize(track:)
      @track = track
    end

    private

    attr_reader :track

    def subtitle = [track.album.title, track.album.year].compact.join(" · ")
  end
end
