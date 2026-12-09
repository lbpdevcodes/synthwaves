module ArtistBanner
  # The top of an artist page, as Apple Music draws it: a wide band of the
  # artist's picture with the name large at its foot, then Play and Shuffle,
  # the page's own actions and a More menu.
  #
  # We have no artist photos, so the picture is the artist's cover
  # (Artist#cover), blurred to fill the band, under a media scrim and the
  # hero fade so the copy at the foot sits on night. With no cover the band
  # is plain. The band spans <main>'s full width: its negative margins
  # cancel main's padding (application layout: px-5 lg:px-8 pt-6 lg:pt-8).
  class Component < ViewComponent::Base
    renders_one :actions
    renders_one :menu

    def initialize(artist:, cover:)
      @artist = artist
      @cover = cover
    end

    private

    attr_reader :artist, :cover

    def band_ground = cover ? "bg-canvas" : "bg-raised"
  end
end
